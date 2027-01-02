// Hostile input: text built to make a pattern slow, and JSON whose fields are not the type they should be.
import test from "node:test";
import assert from "node:assert/strict";
import { redactPII } from "../../src/lib/pii.js";
import worker from "../../src/index.js";
import { readJson } from "../../src/lib/http.js";
import { makeRepo } from "../../src/db/repo.js";
import { createD1 } from "../helpers/d1.mjs";
import { makeEnv, call, ask } from "../helpers/gateway.mjs";

test("account-number masking stays fast on long runs of spaces", () => {
  const start = performance.now();
  redactPII(`account${" ".repeat(20000)}x`);
  assert.ok(performance.now() - start < 500, "masking took too long");
});

test("account numbers are still masked however they are introduced", () => {
  for (const lead of ["account ", "a/c no. ", "acct number: ", "account # - ", `account${" ".repeat(30)}`]) {
    assert.ok(!redactPII(`my ${lead}123456789 please`).includes("123456789"), lead);
  }
});

test("feedback with a reference that isn't text is refused with 400, not an error", async () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  for (const traceId of [{ toString: 1 }, ["a".repeat(32)], 7, null]) {
    const res = await worker.fetch(new Request("https://app.test/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ traceId, rating: "up" }) }), {}, ctx);
    assert.equal(res.status, 400, JSON.stringify(traceId));
  }
});

test("a body sent without a length is cut off at the cap, not read whole", async () => {
  let sent = 0;
  const endless = new ReadableStream({ pull(c) { sent += 1024; c.enqueue(new Uint8Array(1024).fill(97)); } });
  const res = await readJson(new Request("https://app.test/", { method: "POST", headers: { "content-type": "application/json" }, body: endless, duplex: "half" }), 4096);
  assert.equal(res.response.status, 413);
  assert.ok(sent < 20000, `read ${sent} bytes`);
});

test("a repeated caller trace id can't hide a question from the log", async () => {
  const env = makeEnv({ QUESTIONS_PER_SESSION: "10" }), headers = { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" };
  const a = await ask(env, "When does a term loan become an NPA?", { headers });
  const b = await ask(env, "What is the maximum LTV for a gold loan?", { headers });
  assert.notEqual(a.json.traceId, b.json.traceId);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM query_log").get().n, 2);
  assert.equal((await call(env, "/api/feedback", { method: "POST", body: { traceId: b.json.traceId, rating: "up" } })).status, 200);
});

test("questions sent together can't go past the limit, with one cookie or with none", async () => {
  const env = makeEnv(), first = await call(env, "/api/quota"), q = "When does a term loan become an NPA?";
  const same = await Promise.all(Array.from({ length: 6 }, () => ask(env, q, { cookie: first.cookie, ip: "198.51.100.20" })));
  assert.equal(same.filter((r) => r.status === 200).length, 1);
  const none = await Promise.all(Array.from({ length: 6 }, () => ask(env, q, { ip: "198.51.100.21" })));
  assert.equal(none.filter((r) => r.status === 200).length, 1);
});

test("a late write of an old pass doesn't lower the count", async () => {
  const repo = makeRepo(createD1()), at = Date.now(), pass = { subject: "c:x", started_at: at, session_ends_at: at + 1e6, window_ends_at: at + 1e7, sessions_used: 1, questions_used: 0 };
  await repo.upsertPass(pass);
  await repo.consumeQuestion("c:x", 5);
  await repo.upsertPass(pass);
  assert.equal((await repo.getPasses(["c:x"]))[0].questions_used, 1);
});

test("a question the sources don't cover isn't counted, a few times a week; off-topic ones are", async () => {
  const env = makeEnv({ FREE_REFUSALS_PER_WINDOW: "2" }), q = "What is the RBI rule on loans against cryptocurrency?";
  let cookie;
  for (let i = 0; i < 2; i++) {
    const r = await ask(env, q, { cookie });
    cookie ||= r.cookie;
    assert.equal(r.json.status, "no_answer");
    assert.equal(r.json.uncounted, true);
    assert.equal(r.json.usage.questionsLeft, 1);
  }
  const last = await ask(env, q, { cookie });
  assert.equal(last.json.uncounted, false);
  assert.equal(last.json.usage.questionsLeft, 0);
  assert.equal((await ask(env, q, { cookie })).status, 429);
  const off = await ask(env, "Who won the cricket world cup?", { ip: "198.51.100.30" });
  assert.equal(off.json.uncounted, false);
});
