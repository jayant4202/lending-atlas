// Data layer (repo on the real schema), weekly-pass quota, identity and metrics.
import "../helpers/quiet.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "../helpers/d1.mjs";
import { makeRepo } from "../../src/db/repo.js";
import { makeQuotaService, QuotaError } from "../../src/services/quota.js";
import { buildMetrics } from "../../src/services/metrics.js";
import { resolveSubjects, verifyTurnstile, COOKIE } from "../../src/lib/identity.js";
import { loadConfig } from "../../src/config.js";
import { KB } from "../../src/generated/kb-index.js";
import { EVAL } from "../../src/generated/eval.js";

const cfg = loadConfig({});
const cfg10 = loadConfig({ QUESTIONS_PER_SESSION: "10" });
const subjects = ["c:aaa", "i:bbb"];

test("repo: counters expire and increment atomically", async () => {
  const repo = makeRepo(createD1());
  assert.equal(await repo.increment("k", 60), 1);
  assert.equal(await repo.increment("k", 60), 2);
  await repo.decrement("k");
  assert.equal(await repo.increment("k", 60), 2);
  assert.equal(await repo.increment("short", -1), 1, "expired counter restarts at 1");
  assert.equal(await repo.increment("short", -1), 1);
});

test("repo: idempotency insert-once, feedback upsert, query log uniqueness and purge", async () => {
  const db = createD1();
  const repo = makeRepo(db);
  await repo.putIdempotent("key", "c:x", 200, '{"a":1}');
  await repo.putIdempotent("key", "c:x", 200, '{"a":2}');
  assert.equal((await repo.getIdempotent("key")).body, '{"a":1}');
  const q = { trace_id: "t".repeat(32), visitor_hash: "v", query_masked: "q", query_enc: null, query_hash: "h", status: "answered", reason: null, confidence: 0.8, sub_questions: 1, bullets: 2, citations: 1, cited_docs: "d1", evidence: "sourced", checker_dropped: 0, mode: "extractive", cache_hit: 0, latency_ms: 5, input_tokens: 0, output_tokens: 0, kb_version: "v" };
  await repo.logQuery(q);
  await repo.logQuery(q);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM query_log").get().n, 1);
  assert.ok(await repo.queryExists(q.trace_id));
  await repo.addFeedback({ trace_id: q.trace_id, visitor_hash: "v", rating: "up", reason: null });
  await repo.addFeedback({ trace_id: q.trace_id, visitor_hash: "v", rating: "down", reason: "wrong" });
  const fb = db.sqlite.prepare("SELECT rating, reason FROM feedback").all();
  assert.deepEqual(fb.map((r) => ({ ...r })), [{ rating: "down", reason: "wrong" }]);
  await assert.rejects(repo.addFeedback({ trace_id: "x", visitor_hash: "v", rating: "meh", reason: null }), "CHECK constraint");
  db.sqlite.prepare("UPDATE query_log SET created_at = 0").run();
  await repo.purge(30);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM query_log").get().n, 0);
});

test("quota: default is one question per visitor per 7 days", async () => {
  const quota = makeQuotaService(makeRepo(createD1()), cfg, () => Date.UTC(2026, 11, 15, 10));
  assert.equal(cfg.questionsPerSession, 1);
  const used = await quota.consume({ subjects });
  assert.equal(used.questionsLeft, 0);
  const st = await quota.status({ subjects });
  assert.equal(st.state, "used");
  assert.equal(st.questionsUsed, 1);
  await assert.rejects(quota.consume({ subjects }), (e) => e.code === "weekly_limit");
});

test("quota: a configured 10-question session per 7 days, shared across cookie and IP subjects", async () => {
  let now = Date.UTC(2026, 11, 15, 10);
  const repo = makeRepo(createD1());
  const quota = makeQuotaService(repo, cfg10, () => now);
  assert.equal((await quota.status({ subjects })).state, "available");
  for (let i = 1; i <= 10; i++) assert.equal((await quota.consume({ subjects })).questionsLeft, 10 - i);
  await assert.rejects(quota.consume({ subjects }), (e) => e instanceof QuotaError && e.code === "weekly_limit" && Boolean(e.retryAt));
  // A new cookie on the same IP is still limited (the IP pseudonym's pass is used).
  await assert.rejects(quota.consume({ subjects: ["c:new", "i:bbb"] }), (e) => e.code === "weekly_limit");
  assert.equal((await quota.status({ subjects })).state, "used");
  now += 7 * 86400000 + 1000;
  assert.equal((await quota.consume({ subjects })).questionsUsed, 1, "a new window opens after 7 days");
});

test("quota: session time box ends the session even with questions left", async () => {
  let now = Date.UTC(2026, 11, 15, 10);
  const quota = makeQuotaService(makeRepo(createD1()), cfg10, () => now);
  await quota.consume({ subjects });
  now += 31 * 60000;
  await assert.rejects(quota.consume({ subjects }), (e) => e.code === "weekly_limit");
});

test("quota: refunds, global ceiling and fail-closed behaviour", async () => {
  const db = createD1();
  const repo = makeRepo(db);
  const quota = makeQuotaService(repo, loadConfig({ QUESTIONS_PER_DAY_GLOBAL: "2", QUESTIONS_PER_SESSION: "10" }));
  await quota.consume({ subjects });
  await quota.refund({ subjects });
  assert.equal((await quota.status({ subjects })).questionsLeft, 10);
  await quota.reserveGlobal();
  await quota.reserveGlobal();
  await assert.rejects(quota.reserveGlobal(), (e) => e.code === "daily_capacity");
  db.failing = true;
  await assert.rejects(quota.consume({ subjects }), (e) => e.code === "quota_unavailable");
  await assert.rejects(quota.reserveGlobal(), (e) => e.code === "quota_unavailable");
  assert.equal((await quota.status({ subjects })).state, "unknown");
  assert.equal((await makeQuotaService(repo, loadConfig({ QUOTA_ENABLED: "false" })).consume({ subjects })).state, "unlimited");
});

test("identity: signed cookie is issued once, verified, and forged cookies are replaced", async () => {
  const env = { VISITOR_HASH_KEY: "k".repeat(32) };
  const req = (cookie) => new Request("https://la.test/api/quota", { headers: { "cf-connecting-ip": "203.0.113.9", ...(cookie ? { cookie } : {}) } });
  const first = await resolveSubjects(req(), env, cfg);
  assert.ok(first.setCookie.startsWith(`${COOKIE}=`) && /HttpOnly/.test(first.setCookie) && /SameSite=Lax/.test(first.setCookie) && /Secure/.test(first.setCookie));
  const cookie = first.setCookie.split(";")[0];
  const again = await resolveSubjects(req(cookie), env, cfg);
  assert.equal(again.setCookie, null);
  assert.deepEqual(again.subjects, first.subjects);
  const forged = await resolveSubjects(req(`${COOKIE}=${"0".repeat(32)}.${"f".repeat(32)}`), env, cfg);
  assert.ok(forged.setCookie, "forged signature is rejected");
  assert.ok(first.subjects.every((s) => !s.includes("203.0.113.9")), "raw IP never used as a subject");
});

test("identity: Turnstile verification is skipped when disabled and fails closed when enabled", async () => {
  assert.equal(await verifyTurnstile({}, cfg, null, null), true);
  const on = loadConfig({ REQUIRE_TURNSTILE: "true" });
  assert.equal(await verifyTurnstile({}, on, "tok", null), false, "no secret → fail closed");
  const ok = async () => ({ json: async () => ({ success: true }) });
  const no = async () => ({ json: async () => ({ success: false }) });
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET: "s" }, on, "tok", "1.2.3.4", ok), true);
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET: "s" }, on, "tok", "1.2.3.4", no), false);
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET: "s" }, on, "tok", null, async () => { throw new Error("net"); }), false);
});

test("metrics: aggregates only, separates offline retrieval eval from live answer quality", async () => {
  const repo = makeRepo(createD1());
  for (const [i, status] of ["answered", "answered", "no_answer"].entries()) {
    await repo.logQuery({ trace_id: String(i).repeat(32), visitor_hash: "v", query_masked: "secret question text", query_enc: null, query_hash: "h", status, reason: status === "no_answer" ? "not_in_kb" : null, confidence: 0.7, sub_questions: 1, bullets: 2, citations: 1, cited_docs: "rbi-irac-commercial-banks-2025", evidence: "sourced", checker_dropped: 1, mode: "extractive", cache_hit: 0, latency_ms: 10 + i, input_tokens: 0, output_tokens: 0, kb_version: "v" });
  }
  const m = await buildMetrics({ repo, kb: KB, evalResult: EVAL, days: 7 });
  assert.equal(m.usage.questions, 3);
  assert.equal(m.usage.answerRate, 0.667);
  assert.equal(m.usage.noAnswerRate, 0.333);
  assert.ok(m.eval && typeof m.eval.retrievalRecallAtK === "number" && typeof m.eval.faithfulness === "number");
  assert.ok(m.datasets.some((d) => d.id === "eval_quality") && m.datasets.some((d) => d.id === "status_breakdown"));
  assert.doesNotMatch(JSON.stringify(m), /secret question text/, "no question text leaves the database");
  const down = await buildMetrics({ repo: makeRepo(null), kb: KB, evalResult: EVAL, days: 7 });
  assert.equal(down.usage.unavailable, true);
  assert.ok(down.datasets.length > 0, "KB and eval charts still render without the database");
});

test("metrics: our own checks and rows from before the traffic label are left out, and the dashboard is told how many", async () => {
  const db = createD1();
  const repo = makeRepo(db);
  const row = (id, traffic) => ({ trace_id: id.repeat(32), visitor_hash: "v", query_masked: "q", query_enc: null, query_hash: "h", status: "answered", reason: null, confidence: 0.7, sub_questions: 1, bullets: 1, citations: 1, cited_docs: "rbi-irac-commercial-banks-2025", evidence: "sourced", checker_dropped: 0, mode: "extractive", cache_hit: 0, latency_ms: 10, input_tokens: 0, output_tokens: 0, kb_version: "v", traffic });
  await repo.logQuery(row("a", "visitor"));
  await repo.logQuery(row("b", "test"));
  await repo.logQuery(row("c", "test"));
  await repo.logQuery(row("d", "anything else")); // only the exact word is a label
  await repo.logQuery(row("e", "visitor"));
  db.sqlite.prepare("UPDATE query_log SET traffic = NULL WHERE trace_id = ?").run("e".repeat(32)); // written by 1.2.3
  await repo.addFeedback({ trace_id: "a".repeat(32), visitor_hash: "v", rating: "up", reason: null });
  await repo.addFeedback({ trace_id: "b".repeat(32), visitor_hash: "v", rating: "down", reason: "wrong" });
  const { usage, datasets } = await buildMetrics({ repo, kb: KB, evalResult: EVAL, days: 7 });
  assert.equal(usage.questions, 2);
  assert.deepEqual(usage.leftOut, { test: 2, unlabelled: 1 });
  assert.equal(usage.feedbackCount, 1, "ratings on our own checks don't count either");
  assert.ok(Date.parse(usage.countingSince) <= Date.now());
  assert.equal(datasets.find((d) => d.id === "top_cited_docs").rows[0].value, 2);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM query_log").get().n, 5, "nothing is deleted");
});

test("metrics: the library is counted as visitors see it, without the restricted document", async () => {
  const m = await buildMetrics({ repo: makeRepo(createD1()), kb: KB, evalResult: EVAL, days: 7 });
  const open = KB.docs.filter((d) => d.access === "public").length;
  assert.equal(m.kb.docs, open);
  assert.equal(m.datasets.find((d) => d.id === "kb_docs_by_type").rows.reduce((n, r) => n + r.value, 0), open);
  assert.ok(open < KB.docs.length, "the test library has a restricted document to leave out");
});
