import "../helpers/quiet.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, stem, tokenize, hashedVector, cosineSparse, canonical, numbersIn, fnv1a } from "../../src/lib/text.js";
import { redactPII, redactDeep, encryptPII, decryptPII, loadKeyring, pseudonymize, PIIDecryptError, PIIConfigError } from "../../src/lib/pii.js";
import { securityHeaders, readJson, isSameOrigin, problem, safeEqual, parseCookies } from "../../src/lib/http.js";
import { startTrace, clientClass, log } from "../../src/lib/trace.js";
import { loadConfig, publicConfig } from "../../src/config.js";
import { logLines } from "../helpers/quiet.mjs";

const keyB64 = Buffer.from(new Uint8Array(32).map((_, i) => i + 1)).toString("base64");
const keyring = () => loadKeyring({ PII_KEYRING: JSON.stringify({ current: "k1", keys: { k1: keyB64 } }) });

test("text: normalise, stem, tokenize drop stop words and fold case/diacritics", () => {
  assert.equal(normalize("  Gold   LOAN "), normalize("gold loan"));
  assert.ok(tokenize("What is the maximum LTV for a gold loan").includes("ltv"));
  assert.ok(!tokenize("what is the of after").length);
  assert.equal(stem("loans"), stem("loan"));
});

test("text: hashed vectors are deterministic and cosine is 1 for identical input", () => {
  const toks = tokenize("credit card closure within seven working days");
  const a = hashedVector(toks, {}, 256);
  const b = hashedVector(toks, {}, 256);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(cosineSparse(a, [...b].flat()) - 1) < 1e-9);
  assert.equal(fnv1a("abc"), fnv1a("abc"));
});

test("text: canonical ignores punctuation/space; numbersIn extracts amounts and percents", () => {
  assert.equal(canonical("The LTV is 85 per cent."), canonical("the ltv is 85 per cent"));
  const n = numbersIn("₹2,50,000 at 75 per cent within 7 days");
  assert.ok(n.length >= 3);
});

test("pii: masks Indian identifiers, cards, accounts, UPI ids, email, phone", () => {
  const s = redactPII("PAN ABCDE1234F, Aadhaar 1234 5678 9012, card 4111 1111 1111 1111, a/c no 123456789012, upi ravi@okicici, mail a.b@x.com, call +91 98765 43210");
  for (const raw of ["ABCDE1234F", "1234 5678 9012", "4111 1111 1111 1111", "123456789012", "ravi@okicici", "a.b@x.com", "98765 43210"]) assert.ok(!s.includes(raw), `leaked ${raw}: ${s}`);
  assert.ok(redactPII("What is the LTV for a ₹3 lakh gold loan in 2025?").includes("2025"), "years and amounts are not PII");
});

test("pii: email redaction is linear time and keeps the same matches (CodeQL js/polynomial-redos)", () => {
  assert.equal(redactPII("mail a.b@x.com, c%d+e@sub.d-x.co.in; bad@x, x@y.c and ok@z.org."), "mail [email], [email]; bad@x, x@y.c and [email].");
  assert.equal(redactPII("a@b.com@c.org"), "[email]@c.org", "non-overlapping, leftmost first");
  for (const attack of ["%".repeat(100000), "a@".repeat(50000), "a@a.".repeat(25000), "-".repeat(99999) + "@"]) {
    const t = performance.now();
    redactPII(attack);
    assert.ok(performance.now() - t < 500, `slow on ${JSON.stringify(attack.slice(0, 8))}…`);
  }
});

test("pii: redactDeep masks nested values", () => {
  const out = redactDeep({ a: { b: ["x@y.com"] } });
  assert.ok(!JSON.stringify(out).includes("x@y.com"));
});

test("pii: AES-GCM round trip, context binding and tamper detection", async () => {
  const kr = await keyring();
  const tok = await encryptPII("my PAN is ABCDE1234F", kr, "lending-atlas:query");
  assert.match(tok, /^pii\.v1\.k1\./);
  assert.equal(await decryptPII(tok, kr, "lending-atlas:query"), "my PAN is ABCDE1234F");
  await assert.rejects(decryptPII(tok, kr, "other:context"), PIIDecryptError);
  const parts = tok.split(".");
  parts[4] = parts[4].slice(0, -2) + (parts[4].endsWith("A") ? "BB" : "AA");
  await assert.rejects(decryptPII(parts.join("."), kr, "lending-atlas:query"), PIIDecryptError);
  await assert.rejects(loadKeyring({}), PIIConfigError);
  await assert.rejects(loadKeyring({ PII_KEYRING: JSON.stringify({ current: "k1", keys: { k1: "c2hvcnQ=" } }) }), PIIConfigError);
});

test("pii: pseudonymize is keyed and stable", async () => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("k"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  assert.equal(await pseudonymize("1.2.3.4", key), await pseudonymize("1.2.3.4", key));
  assert.notEqual(await pseudonymize("1.2.3.4", key), await pseudonymize("1.2.3.5", key));
});

test("http: security headers lock down scripts, frames and permissions", () => {
  const h = securityHeaders({});
  assert.match(h["Content-Security-Policy"], /default-src 'self'/);
  assert.match(h["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.doesNotMatch(h["Content-Security-Policy"], /unsafe-inline|unsafe-eval/);
  assert.match(h["Permissions-Policy"], /microphone=\(self\)/);
  assert.equal(h["X-Frame-Options"], "DENY");
  assert.match(securityHeaders({ turnstile: true })["Content-Security-Policy"], /challenges\.cloudflare\.com/);
});

test("http: readJson enforces type, size and object shape", async () => {
  const mk = (body, type = "application/json") => new Request("https://x/", { method: "POST", headers: { "content-type": type }, body });
  assert.equal((await readJson(mk("{}", "text/plain"))).response.status, 415);
  assert.equal((await readJson(mk(JSON.stringify({ q: "x".repeat(5000) }), "application/json"), 1024)).response.status, 413);
  assert.equal((await readJson(mk("[1]"))).response.status, 400);
  assert.equal((await readJson(mk("{bad"))).response.status, 400);
  assert.deepEqual((await readJson(mk('{"q":"a"}'))).value, { q: "a" });
});

test("http: origin check, problem envelope, constant-time compare, cookies", async () => {
  const url = new URL("https://la.test/api/ask");
  assert.ok(isSameOrigin(new Request(url, { headers: { origin: "https://la.test" } }), url));
  assert.ok(!isSameOrigin(new Request(url, { headers: { origin: "https://evil.test" } }), url));
  const p = await problem(503, "x", "msg").json();
  assert.deepEqual(p.error, { code: "x", message: "msg", retryable: true });
  assert.ok(safeEqual("abc", "abc") && !safeEqual("abc", "abd") && !safeEqual("abc", "abcd"));
  assert.deepEqual(parseCookies("a=1; la_vid=x.y"), { a: "1", la_vid: "x.y" });
});

test("trace: continues a valid traceparent, rejects malformed or zero ids", () => {
  const t = startTrace(new Request("https://x", { headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" } }));
  assert.equal(t.traceId, "0af7651916cd43dd8448eb211c80319c");
  assert.equal(t.parentSpanId, "b7ad6b7169203331");
  const z = startTrace(new Request("https://x", { headers: { traceparent: `00-${"0".repeat(32)}-b7ad6b7169203331-01` } }));
  assert.notEqual(z.traceId, "0".repeat(32));
  assert.match(startTrace(new Request("https://x")).traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  assert.equal(clientClass("curl/8"), "bot");
});

test("trace: log lines are JSON and redact PII", () => {
  log("info", "t", { note: "email me at a@b.com" });
  const line = logLines.at(-1);
  assert.doesNotMatch(line, /a@b\.com/);
  assert.equal(JSON.parse(line).event, "t");
});

test("config: safe defaults, clamping and no secrets in public config", () => {
  const d = loadConfig({});
  assert.equal(d.generationEnabled, false, "live generation is off by default");
  assert.equal(d.sessionsPerWindow, 1);
  assert.equal(d.quotaWindowDays, 7);
  const c = loadConfig({ QUESTIONS_PER_SESSION: "999999", MIN_COVERAGE: "-3", MAX_QUERY_CHARS: "abc", REPO_URL: "javascript:alert(1)" });
  assert.equal(c.questionsPerSession, 1000);
  assert.equal(c.minCoverage, 0.1);
  assert.equal(c.maxQueryChars, 400);
  assert.match(c.repoUrl, /^https:\/\/github\.com/);
  const pub = JSON.stringify(publicConfig(loadConfig({ ANTHROPIC_API_KEY: "sk-secret", VISITOR_HASH_KEY: "vk", GENERATION_ENABLED: "true" }), null));
  assert.doesNotMatch(pub, /sk-secret|vk"/);
  assert.match(pub, /"mode":"generative"/);
});
