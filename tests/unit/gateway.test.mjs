// Gateway integration tests: the Worker's fetch handler end to end with a real schema (node:sqlite D1).
import { logLines } from "../helpers/quiet.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../../src/index.js";
import { makeEnv, call, ask } from "../helpers/gateway.mjs";

const KEYRING = JSON.stringify({ current: "k1", keys: { k1: Buffer.alloc(32, 7).toString("base64") } });

test("every response carries security headers and a W3C trace id", async () => {
  const env = makeEnv();
  for (const path of ["/", "/api/health/live", "/api/nope"]) {
    const r = await call(env, path);
    assert.match(r.headers.get("content-security-policy"), /default-src 'self'/, path);
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.match(r.headers.get("traceparent"), /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    assert.match(r.headers.get("x-trace-id"), /^[0-9a-f]{32}$/);
  }
  const r = await call(env, "/api/ask", { headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" } });
  assert.equal(r.headers.get("x-trace-id"), "0af7651916cd43dd8448eb211c80319c", "caller's trace is continued");
});

test("scanner probes get a plain 404 with no assets fetch, D1 read or D1 write (Cloudflare Workers issues: potential vulnerability scan)", async () => {
  const env = makeEnv();
  let assetFetches = 0;
  const assets = env.ASSETS.fetch;
  env.ASSETS.fetch = (req) => { assetFetches++; return assets(req); };
  let d1Calls = 0;
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (...a) => { d1Calls++; return prepare(...a); };
  const probes = ["/.env", "/.env.local", "/system/.env", "/.git/HEAD", "/.git/config", "/.gitlab-ci.yml", "/actuator/env", "/actuator/heapdump", "/phpinfo.php", "/wp-login.php", "/wp-admin/phpinfo.php", "/nope", "/index.php"];
  for (const path of probes) {
    const r = await call(env, path);
    assert.equal(r.status, 404, path);
    assert.match(r.headers.get("content-type"), /^text\/html/, path);
    assert.equal(r.headers.get("x-robots-tag"), "noindex", path);
    assert.ok(!r.text.includes("Lending Atlas: AI") && r.text.length < 600, `${path} is not the home page`);
    assert.match(r.headers.get("content-security-policy"), /default-src 'self'/, `${path} keeps the security headers`);
  }
  for (const path of ["/api/.env", "/api/v1/.env", "/api/v2/.env", "/api/"]) {
    const r = await call(env, path);
    assert.equal(r.status, 404, path);
    assert.equal(r.json.error.code, "not_found", path);
  }
  assert.equal(assetFetches, 0, "no probe reaches the assets binding");
  assert.equal(d1Calls, 0, "no probe reads or writes D1 (rate limit, request log)");
  assert.equal((await call(env, "/")).status, 200, "the home page is still served");
  assert.equal((await call(env, "/app.js")).status, 200, "real assets are still served");
  assert.equal(assetFetches, 2);
  const off = makeEnv({ STRICT_ASSET_PATHS: "false" });
  assert.equal((await call(off, "/.env")).status, 200, "STRICT_ASSET_PATHS=false hands unknown paths to the assets binding again");
});

test("ask: answers, sets the visitor cookie, logs the request and the masked question", async () => {
  const env = makeEnv({ PII_KEYRING: KEYRING });
  const r = await ask(env, "My PAN is ABCDE1234F. When does a term loan become an NPA?");
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "answered");
  assert.match(r.json.traceId, /^[0-9a-f]{32}$/);
  assert.equal(r.json.usage.questionsUsed, 1);
  assert.match(r.cookie, /^la_vid=[0-9a-f]{32}\.[0-9a-f]{32}$/);
  const row = env.DB.sqlite.prepare("SELECT * FROM query_log").get();
  assert.ok(!row.query_masked.includes("ABCDE1234F"), "stored question is masked");
  assert.match(row.query_enc, /^pii\.v1\.k1\./, "unmasked question is stored only encrypted");
  assert.equal(row.status, "answered");
  const req = env.DB.sqlite.prepare("SELECT route, status, trace_id FROM request_log WHERE route = 'api_ask'").get();
  assert.equal(req.trace_id, r.json.traceId);
  assert.ok(!logLines.join("\n").includes("ABCDE1234F"), "PII never reaches the logs");
});

test("ask: validates input and method", async () => {
  const env = makeEnv();
  assert.equal((await ask(env, "")).json.error.code, "empty_query");
  assert.equal((await ask(env, "x".repeat(401))).json.error.code, "query_too_long");
  assert.equal((await call(env, "/api/ask", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await call(env, "/api/ask")).status, 405);
  assert.equal((await call(env, "/api/ask", { method: "POST", body: { q: "npa" }, headers: { origin: "https://evil.test" } })).status, 403);
  assert.equal((await call(env, "/", { method: "POST", body: {} })).status, 405);
});

test("ask: Idempotency-Key replays the first answer without using another question", async () => {
  const env = makeEnv();
  const first = await ask(env, "What is the maximum LTV for a gold loan?", { headers: { "idempotency-key": "retry-key-123" } });
  const replay = await ask(env, "What is the maximum LTV for a gold loan?", { headers: { "idempotency-key": "retry-key-123" }, cookie: first.cookie });
  assert.equal(replay.headers.get("idempotent-replay"), "true");
  assert.equal(replay.json.traceId, first.json.traceId);
  const q = await call(env, "/api/quota", { cookie: first.cookie });
  assert.equal(q.json.questionsUsed, 1);
  assert.equal((await ask(env, "npa", { headers: { "idempotency-key": "bad key!" } })).status, 400);
});

test("ask: weekly pass — one question by default, then a clear 429 with the reopening time", async () => {
  const env = makeEnv();
  let cookie;
  for (let i = 0; i < 1; i++) {
    const r = await ask(env, "When does a term loan become an NPA?", { cookie });
    assert.equal(r.status, 200, `question ${i + 1}`);
    cookie ||= r.cookie;
  }
  const r = await ask(env, "When does a term loan become an NPA?", { cookie });
  assert.equal(r.status, 429);
  assert.equal(r.json.error.code, "weekly_limit");
  assert.ok(r.json.error.retryAt && Number(r.headers.get("retry-after")) > 0);
  const other = await ask(env, "What is an NPA?", { ip: "198.51.100.1" });
  assert.equal(other.status, 200, "a different visitor is unaffected");
});

test("ask: no-answer for off-topic questions still counts but never guesses", async () => {
  const env = makeEnv();
  const r = await ask(env, "Who won the cricket world cup?");
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "no_answer");
  assert.equal(r.json.citations.length, 0);
  assert.ok(r.json.message);
});

test("ask: fails closed with a clear 503 when the database is down; reads keep working", async () => {
  const env = makeEnv();
  env.DB.failing = true;
  const r = await ask(env, "What is an NPA?");
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "quota_unavailable");
  assert.equal(r.json.error.retryable, true);
  assert.equal((await call(env, "/api/config")).status, 200);
  const h = await call(env, "/api/health");
  assert.equal(h.status, 200);
  assert.equal(h.json.status, "degraded");
  assert.equal(h.json.services.find((s) => s.id === "database").status, "down");
});

test("ask: production without VISITOR_HASH_KEY pauses questions (fails closed)", async () => {
  const env = makeEnv({ ENVIRONMENT: "production", VISITOR_HASH_KEY: undefined });
  const r = await ask(env, "What is an NPA?");
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "quota_unavailable");
  const h = await call(env, "/api/health");
  assert.equal(h.json.services.find((s) => s.id === "quota").status, "down");
});

test("ask: daily site-wide ceiling returns 503 daily_capacity", async () => {
  const env = makeEnv({ QUESTIONS_PER_DAY_GLOBAL: "1" });
  assert.equal((await ask(env, "What is an NPA?")).status, 200);
  const r = await ask(env, "What is an NPA?", { ip: "198.51.100.2" });
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "daily_capacity");
});

test("api rate limit per visitor per minute returns 429", async () => {
  const env = makeEnv({ API_REQUESTS_PER_VISITOR_PER_MINUTE: "5" });
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await call(env, "/api/config")).status);
  assert.deepEqual(codes.slice(0, 5), [200, 200, 200, 200, 200]);
  assert.equal(codes[6], 429);
});

test("feedback: validated, tied to a real answer, one rating per visitor per answer", async () => {
  const env = makeEnv();
  const a = await ask(env, "When does a term loan become an NPA?");
  const send = (body) => call(env, "/api/feedback", { method: "POST", body, cookie: a.cookie });
  assert.equal((await send({ traceId: a.json.traceId, rating: "down", reason: "wrong" })).status, 200);
  assert.equal((await send({ traceId: a.json.traceId, rating: "up" })).status, 200);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) n FROM feedback").get().n, 1);
  assert.equal((await send({ traceId: "f".repeat(32), rating: "up" })).status, 404);
  assert.equal((await send({ traceId: a.json.traceId, rating: "meh" })).status, 400);
  assert.equal((await send({ traceId: "<script>", rating: "up" })).status, 400);
});

test("read APIs: config hides secrets, kb lists only public docs, metrics and health respond", async () => {
  const env = makeEnv({ ANTHROPIC_API_KEY: "sk-not-real", INTERNAL_ROLE_TOKEN: "x".repeat(40) });
  const cfg = await call(env, "/api/config");
  assert.doesNotMatch(cfg.text, /sk-not-real|xxxxxxxx|test-visitor-key/);
  assert.equal(cfg.json.generation.enabled, false, "live generation stays off unless enabled");
  const kb = await call(env, "/api/kb");
  assert.ok(kb.json.docs.length > 10 && kb.json.docs.every((d) => d.id !== "internal-collections-sop"));
  assert.equal((await call(env, "/api/metrics?days=999")).json.range.days, 90, "range clamped");
  const h = await call(env, "/api/health");
  assert.equal(h.json.status, "operational");
  assert.equal(h.json.services.find((s) => s.id === "generation").status, "disabled");
  assert.equal((await call(env, "/api/health/live")).json.ok, true);
});

test("internal role can retrieve restricted docs only with the secret token", async () => {
  const token = "r".repeat(40);
  const env = makeEnv({ INTERNAL_ROLE_TOKEN: token, QUESTIONS_PER_SESSION: "50" });
  const q = "What is the internal collections escalation matrix?";
  const pub = await ask(env, q);
  assert.ok(!pub.json.citations.some((c) => c.docId === "internal-collections-sop"));
  const internal = await ask(env, q, { headers: { "x-role-token": token }, cookie: pub.cookie });
  assert.ok(internal.json.citations.some((c) => c.docId === "internal-collections-sop"));
});

test("scheduled purge runs and tolerates a missing database", async () => {
  const env = makeEnv();
  const waits = [];
  await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  await worker.scheduled({}, { ...env, DB: undefined }, { waitUntil: () => {} });
});

test("service failure maps to a 503 that names the service and a reference id", async () => {
  const env = makeEnv({ RETRIEVAL_SERVICE: { search: () => { throw new Error("index offline"); } } });
  const r = await ask(env, "What is an NPA?");
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "service_unavailable");
  assert.equal(r.json.error.service, "retrieval");
  assert.match(r.json.error.message, /search service is temporarily unavailable/);
  assert.match(r.json.error.traceId, /^[0-9a-f]{32}$/);
  const q = await call(env, "/api/quota", { cookie: r.cookie });
  assert.equal(q.json.questionsUsed ?? 0, 0, "the failed question is refunded");
});

test("x-traffic: test labels the log rows and gives no way around limits, rate limits or logging", async () => {
  const env = makeEnv({ API_REQUESTS_PER_VISITOR_PER_MINUTE: "6" });
  const headers = { "x-traffic": "test" };
  const first = await ask(env, "When does a term loan become an NPA?", { headers });
  assert.equal(first.status, 200);
  const again = await ask(env, "When does a term loan become an NPA?", { headers, cookie: first.cookie });
  assert.equal(again.status, 429, "the weekly limit still applies");
  assert.equal(again.json.error.code, "weekly_limit");
  const rows = (table) => env.DB.sqlite.prepare(`SELECT traffic, COUNT(*) n FROM ${table} GROUP BY traffic`).all().map((r) => ({ ...r }));
  assert.deepEqual(rows("query_log"), [{ traffic: "test", n: 1 }], "the question is logged");
  assert.deepEqual(rows("request_log"), [{ traffic: "test", n: 2 }], "both requests are logged");
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await call(env, "/api/config", { headers })).status);
  assert.equal(codes.at(-1), 429, "the rate limit still applies");
  const visitor = await ask(env, "What is an NPA?", { ip: "198.51.100.9" });
  assert.equal(visitor.status, 200);
  assert.deepEqual(rows("query_log"), [{ traffic: "test", n: 1 }, { traffic: "visitor", n: 1 }]);
  const forged = await ask(env, "What is an NPA?", { ip: "198.51.100.10", headers: { "x-traffic": "admin" } });
  assert.equal(forged.status, 200);
  assert.equal(rows("query_log").find((r) => r.traffic === "visitor").n, 2, "any other value is a visitor");
});
