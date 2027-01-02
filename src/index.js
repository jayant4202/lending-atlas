// Lending Atlas — API gateway Worker (edge layer).
// Responsibilities: routing, W3C tracing, security headers, origin checks, rate limits, idempotency,
// the weekly usage pass, answer caching, request/query logging and a consistent error envelope.
// Business logic lives in the services (src/services/*), reached through the service bus.

import { loadConfig, publicConfig } from "./config.js";
import { makeRepo } from "./db/repo.js";
import { json, problem, readJson, securityHeaders, withHeaders, isSameOrigin } from "./lib/http.js";
import { startTrace, requestFields, randomHex, log } from "./lib/trace.js";
import { redactPII, encryptPII, loadKeyring } from "./lib/pii.js";
import { sha256Hex } from "./lib/pii-helpers.js";
import { normalize } from "./lib/text.js";
import { visitorHash, resolveSubjects, checkApiRate, verifyTurnstile } from "./lib/identity.js";
import { buildBus, sharedServices } from "./services/index.js";
import { loadCatalogue, querySources } from "./services/sources.js";
import { runAnswerWorkflow } from "./services/orchestrator.js";
import { makeQuotaService, QuotaError } from "./services/quota.js";
import { buildMetrics } from "./services/metrics.js";
import { runHealth } from "./services/health.js";
import { resolveRole } from "./services/policy.js";
import { ServiceError } from "./services/bus.js";
import { KB } from "./generated/kb-index.js";
import { BUILD } from "./generated/build.js";
import { EVAL } from "./generated/eval.js";
import { ASSET_PATHS } from "./generated/assets.js";

// Every API route the switch in route() serves. Anything else under /api/ is a 404 before any visitor
// hashing, rate-limit counter or request-log write, so probes such as /api/.env cost no D1 reads or writes.
const API_ROUTES = new Set(["health/live", "health", "config", "kb", "sources", "quota", "metrics", "ask", "feedback"]);
// Routes that are answered without touching D1 and are not written to the D1 request log (Workers Logs
// still records every request with its trace id).
const NO_D1_LOG = new Set(["asset", "not_found", "api_not_found"]);

// A small, self-contained 404 (no assets fetch). noindex so a probed path never lands in a search index.
function notFoundPage(method) {
  const body = '<!doctype html><html lang="en-IN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found · Lending Atlas</title><h1>Page not found</h1><p>There is nothing at this address. <a href="/">Go to Lending Atlas</a>.</p></html>';
  return new Response(method === "HEAD" ? null : body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" } });
}

const SERVICE_LABEL = { query: "question understanding", retrieval: "search", rerank: "ranking", composer: "answer writing", verifier: "answer checking", generator: "live generation", policy: "access control" };
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,64}$/;
const TRACE_ID = /^[0-9a-f]{32}$/;
// Our own checks say so with `x-traffic: test`. It is a label for the dashboard, never a permission: limits, rate
// limits and logging don't read it, so a visitor who sends it only leaves their own question out of the usage figures.
const trafficOf = (request) => (request.headers.get("x-traffic") === "test" ? "test" : "visitor");
const REASONS = new Set(["wrong", "incomplete", "outdated", "irrelevant", "unclear", "other"]);

sharedServices(KB); // built while the Worker starts, so the first question doesn't pay for it

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const trace = startTrace(request);
    const cfg = loadConfig(env);
    const repo = makeRepo(env.DB);
    const state = { route: "unknown", visitor: null, errorCode: null, setCookie: null, traffic: trafficOf(request) };

    let response;
    try {
      response = await route(request, url, env, ctx, cfg, repo, trace, state);
    } catch (e) {
      const storage = /\bD1_|SQLITE|database|storage|network connection lost/i.test(`${e?.name} ${e?.message}`);
      state.errorCode = e instanceof ServiceError ? `service_${e.service}` : storage ? "storage_unavailable" : "internal";
      log("error", "unhandled", { trace_id: trace.traceId, code: state.errorCode, message: redactPII(String(e?.message || "")), stack: e?.stack?.slice(0, 400) });
      response = e instanceof ServiceError
        ? problem(503, "service_unavailable", `The ${SERVICE_LABEL[e.service] || e.service} service is temporarily unavailable. Please try again in a moment. Reference: ${trace.traceId}`, { service: e.service, traceId: trace.traceId }, { "retry-after": "5" })
        : storage
          ? problem(503, "storage_unavailable", `The service is temporarily unavailable. Please try again in a moment. Reference: ${trace.traceId}`, { traceId: trace.traceId }, { "retry-after": "5" })
          : problem(500, "internal", `Something went wrong on our side. Reference: ${trace.traceId}`, { traceId: trace.traceId });
    }
    response = withHeaders(response, {
      ...securityHeaders({ turnstile: cfg.requireTurnstile, upgradeInsecure: cfg.environment === "production", webAnalytics: cfg.webAnalytics }),
      traceparent: trace.traceparent,
      "x-trace-id": trace.traceId,
    });
    // With Web Analytics off, stop the Cloudflare edge injecting its beacon into HTML: the CSP would block it
    // (two console errors per page view) and the Privacy page promises no tracking. no-transform is the
    // documented opt-out; it only stops the edge rewriting the page, caching is unchanged.
    if (!cfg.webAnalytics && (response.headers.get("content-type") || "").startsWith("text/html")) {
      const cc = response.headers.get("cache-control");
      if (!/no-transform/i.test(cc || "")) response.headers.set("cache-control", cc ? `${cc}, no-transform` : "no-transform");
    }
    if (state.setCookie) response.headers.append("set-cookie", state.setCookie);

    const fields = { ...requestFields(request, url, trace), route: state.route, status: response.status, duration_ms: Date.now() - started, visitor_hash: state.visitor, error_code: state.errorCode, traffic: state.traffic };
    log(response.status >= 500 ? "error" : response.status >= 400 ? "warn" : "info", "request", fields);
    if (cfg.requestLogEnabled && repo.available && !NO_D1_LOG.has(state.route)) {
      ctx.waitUntil(repo.logRequest(fields).catch((e) => log("warn", "request_log_failed", { message: e?.message })));
    }
    return response;
  },

  // Daily cron: retention purge (logs, feedback, expired passes, idempotency records, counters).
  async scheduled(_event, env, ctx) {
    const cfg = loadConfig(env);
    const repo = makeRepo(env.DB);
    if (!repo.available) return;
    ctx.waitUntil(repo.purge(cfg.logRetentionDays).then(() => log("info", "purge_done", { retention_days: cfg.logRetentionDays }), (e) => log("error", "purge_failed", { message: e?.message })));
  },
};

async function route(request, url, env, ctx, cfg, repo, trace, state) {
  const { pathname } = url;
  const method = request.method;
  const makeBus = (opts = {}) => buildBus({ kb: KB, env, cfg, trace, ...opts });

  if (!pathname.startsWith("/api/")) {
    if (method !== "GET" && method !== "HEAD") return problem(405, "method_not_allowed", "Method not allowed.", {}, { allow: "GET, HEAD" });
    if (cfg.strictAssetPaths && !ASSET_PATHS.has(pathname)) { state.route = "not_found"; return notFoundPage(method); }
    state.route = "asset";
    if (!env.ASSETS) return problem(503, "assets_unavailable", "The site files are not available.");
    return env.ASSETS.fetch(request);
  }

  const api = pathname.slice(5);
  if (!API_ROUTES.has(api)) { state.route = "api_not_found"; return problem(404, "not_found", "No such API route."); }
  state.route = `api_${api.replace(/[^a-z]/g, "_") || "root"}`;
  state.visitor = await visitorHash(request, env);
  const allow = (m) => (Array.isArray(m) ? m : [m]).includes(method);

  // Per-visitor request rate limit for every API route (reads fail open, questions fail closed later).
  if (repo.available && !(await checkApiRate(repo, cfg, state.visitor))) {
    state.errorCode = "rate_limited";
    return problem(429, "rate_limited", "You're sending requests too quickly. Please wait a minute and try again.", {}, { "retry-after": "60" });
  }

  switch (api) {
    case "health/live":
      if (!allow(["GET", "HEAD"])) break;
      return json({ ok: true, version: BUILD.version, commit: BUILD.commit, kbVersion: KB.version });

    case "health": {
      if (!allow(["GET", "HEAD"])) break;
      const h = await runHealth({ kb: KB, cfg, repo, env, build: BUILD, evalResult: EVAL, makeBus });
      return json(h, h.status === "down" ? 503 : 200);
    }

    case "config":
      if (!allow("GET")) break;
      return json(publicConfig(cfg, KB, BUILD.version), 200, { "cache-control": "public, max-age=60" });

    case "kb": {
      if (!allow("GET")) break;
      // Public view only: restricted documents (and their section counts) are never listed.
      const publicDocs = KB.docs.filter((d) => d.access === "public");
      const publicChunks = KB.chunks.filter((c) => c.access === "public").length;
      return json({
        version: KB.version,
        builtAt: KB.builtAt,
        stats: { docs: publicDocs.length, chunks: publicChunks },
        docs: publicDocs.map(({ id, title, short, issuer, docType, ref, issued, updated, status, url: link, products, topics, evidence, lastVerified, sections, chunks }) =>
          ({ id, title, short, issuer, docType, ref, issued, updated, status, url: link, products, topics, evidence, lastVerified,
             sections: Array.isArray(sections) ? sections.length : sections, chunks: Array.isArray(chunks) ? chunks.length : chunks })),
      }, 200, { "cache-control": "public, max-age=300" });
    }

    case "sources": {
      if (!allow("GET")) break;
      const docs = await loadCatalogue({ kb: KB, env, cfg });
      return json(querySources({ docs, params: url.searchParams, pageSize: cfg.sourcesPageSize }), 200, { "cache-control": "public, max-age=120" });
    }

    case "quota": {
      if (!allow("GET")) break;
      const { subjects, setCookie } = await resolveSubjects(request, env, cfg);
      state.setCookie = setCookie;
      return json(await makeQuotaService(repo, cfg).status({ subjects }));
    }

    case "metrics": {
      if (!allow("GET")) break;
      const days = Math.min(90, Math.max(1, Number.parseInt(url.searchParams.get("days") || "7", 10) || 7));
      return json(await buildMetrics({ repo, kb: KB, evalResult: EVAL, days, db: cfg.corpusEnabled && repo.available ? env.DB : null }), 200, { "cache-control": "private, no-cache" });
    }

    case "ask":
      if (!allow("POST")) break;
      return ask(request, url, env, ctx, cfg, repo, trace, state, makeBus);

    case "feedback": {
      if (!allow("POST")) break;
      if (!isSameOrigin(request, url, cfg.corsOrigins)) return problem(403, "forbidden_origin", "Requests must come from this site.");
      const body = await readJson(request, 1024);
      if (!body.ok) return body.response;
      const { traceId, rating, reason } = body.value;
      if (typeof traceId !== "string" || !TRACE_ID.test(traceId) || !["up", "down"].includes(rating) || (reason != null && !REASONS.has(reason))) {
        return problem(400, "bad_feedback", "Feedback needs an answer reference, a rating of up or down, and an optional listed reason.");
      }
      if (!repo.available) return problem(503, "storage_unavailable", "Feedback can't be saved right now.");
      if (!(await repo.queryExists(traceId))) return problem(404, "unknown_answer", "That answer can't be found; it may have expired.");
      await repo.addFeedback({ trace_id: traceId, visitor_hash: state.visitor, rating, reason: rating === "down" ? reason || "other" : null });
      log("info", "feedback", { trace_id: trace.traceId, answer_trace: traceId, rating, reason });
      return json({ ok: true });
    }

    default:
      return problem(404, "not_found", "No such API route.");
  }
  return problem(405, "method_not_allowed", "Method not allowed.");
}

async function ask(request, url, env, ctx, cfg, repo, trace, state, makeBus) {
  const started = Date.now();
  if (!isSameOrigin(request, url, cfg.corsOrigins)) return problem(403, "forbidden_origin", "Requests must come from this site.");
  const body = await readJson(request, cfg.maxBodyBytes);
  if (!body.ok) return body.response;
  const q = typeof body.value.q === "string" ? body.value.q.trim() : "";
  if (!q) return problem(400, "empty_query", "Type or say a question first.");
  if (q.length > cfg.maxQueryChars) return problem(400, "query_too_long", `Please keep questions under ${cfg.maxQueryChars} characters.`);
  // Chat context: earlier questions in the same chat, sent by the browser (the server keeps no chat
  // history). Validated, capped and PII-masked like the question itself; it only widens retrieval.
  const rawCtx = body.value.context;
  if (rawCtx != null && (!Array.isArray(rawCtx) || rawCtx.length > 20 || rawCtx.some((t) => !t || typeof t.q !== "string" || t.q.length > cfg.maxQueryChars * 2))) {
    return problem(400, "bad_context", "Chat context must be a short list of earlier questions.");
  }
  const context = (rawCtx || []).slice(-cfg.chatContextTurns).map((t) => ({ q: redactPII(t.q.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()) })).filter((t) => t.q);

  const quota = makeQuotaService(repo, cfg);
  const { subjects, setCookie } = await resolveSubjects(request, env, cfg);
  state.setCookie = setCookie;
  // Fail closed: without the database, or without a stable hashing key in production (limits would
  // reset whenever the Worker restarts), questions are paused rather than left unlimited.
  if (cfg.quotaEnabled && cfg.environment === "production" && !cfg.hasVisitorKey) return problem(503, "quota_unavailable", "Usage limits aren't configured, so questions are paused. Please try again later.");
  if (cfg.quotaEnabled && !repo.available) return problem(503, "quota_unavailable", "Usage limits can't be checked right now, so questions are paused. Please try again in a minute.");

  // Idempotency: the same key from the same visitor replays the first response and costs nothing.
  const idemHeader = request.headers.get("idempotency-key");
  let idemKey = null;
  if (idemHeader != null) {
    if (!IDEMPOTENCY_KEY.test(idemHeader)) return problem(400, "bad_idempotency_key", "Idempotency-Key must be 8–64 letters, digits, - or _.");
    idemKey = await sha256Hex(`${subjects[0]}|${idemHeader}`);
    if (repo.available) {
      const prior = await repo.getIdempotent(idemKey).catch(() => null);
      if (prior) return new Response(prior.body, { status: prior.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "idempotent-replay": "true" } });
    }
  }

  // Bot protection on the first question of a session (when enabled).
  if (cfg.requireTurnstile) {
    const st = await quota.status({ subjects });
    if (st.state !== "in_session" && !(await verifyTurnstile(env, cfg, body.value.turnstileToken, request.headers.get("cf-connecting-ip")))) {
      return problem(403, "turnstile_failed", "Please complete the human check, then ask again.");
    }
  }

  let usage;
  try {
    await quota.reserveGlobal();
    usage = await quota.consume({ subjects });
  } catch (e) {
    if (!(e instanceof QuotaError)) throw e;
    state.errorCode = e.code;
    const status = e.code === "weekly_limit" ? 429 : 503;
    return problem(status, e.code, e.message, { retryAt: e.retryAt, usage: await quota.status({ subjects }) }, e.retryAt ? { "retry-after": String(Math.max(60, Math.round((Date.parse(e.retryAt) - Date.now()) / 1000))) } : { "retry-after": "60" });
  }

  const role = resolveRole(request, env);
  const masked = redactPII(q);
  const cacheKey = cfg.answerCacheSeconds > 0 && role === "public" && !cfg.generationEnabled
    ? new Request(`https://cache.lending-atlas.internal/answer/${BUILD.version}/${KB.version}/${await sha256Hex(normalize(masked) + (context.length ? `|ctx|${normalize(context.at(-1).q)}` : ""))}`)
    : null;
  const cache = typeof caches !== "undefined" ? caches.default : null;

  let answer = null;
  let cacheHit = false;
  if (cacheKey && cache) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) {
      answer = await hit.json();
      cacheHit = true;
      // The cached answer was checked when it was made; this request only read it from the edge cache.
      answer.steps = [{ agent: "gateway", step: "cache.hit", ms: Date.now() - started, ok: true }];
    }
  }
  if (!answer) {
    // Spend control: live generation (paid) runs only under a site-wide daily cap that fails closed
    // to the free extractive path. Per-visitor spend is bounded by the weekly question quota.
    const allowGeneration = cfg.generationEnabled && cfg.hasAnthropicKey ? await reserveGeneration(repo, cfg) : false;
    try {
      answer = await runAnswerWorkflow({ bus: makeBus({ allowGeneration }), kb: KB, cfg, role, q, context });
    } catch (e) {
      await quota.refund({ subjects });
      throw e;
    }
    if (answer.invalid) {
      await quota.refund({ subjects });
      return problem(400, answer.code, answer.message);
    }
    if (cacheKey && cache) {
      const { steps, ...cacheable } = answer;
      ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(cacheable), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${cfg.answerCacheSeconds}` } })).catch(() => {}));
    }
  }

  // The sources didn't cover it: the visitor keeps the question, up to a limit. Off-topic questions still count.
  let uncounted = false;
  if (answer.status === "no_answer" && ["not_in_kb", "low_confidence"].includes(answer.reason)) {
    const back = await quota.forgive({ subjects });
    if (back) { usage = back; uncounted = true; }
  }

  const latency = Date.now() - started;
  // The answer's own reference is made here when the trace id came from the caller: a repeated id must not hide a
  // question from the log. The log line below ties the two together.
  const ref = trace.continued ? randomHex(16) : trace.traceId;
  const payload = { ...answer, traceId: ref, cached: cacheHit, latencyMs: latency, usage, uncounted };
  const text = JSON.stringify(payload);

  if (repo.available) {
    if (idemKey) ctx.waitUntil(repo.putIdempotent(idemKey, subjects[0], 200, text).catch(() => {}));
    if (cfg.queryLogEnabled) ctx.waitUntil(logQuery({ env, cfg, repo, ref, state, q, answer, latency, cacheHit }));
  }
  log("info", "answer", { trace_id: trace.traceId, answer_ref: ref, status: answer.status, reason: answer.reason, citations: answer.citations?.length || 0, cache_hit: cacheHit, latency_ms: latency, mode: answer.mode });
  return new Response(text, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function reserveGeneration(repo, cfg) {
  if (!repo.available || cfg.generationsPerDayGlobal <= 0) return false;
  try {
    const key = `gen:day:${new Date().toISOString().slice(0, 10)}`;
    const n = await repo.increment(key, 2 * 86400);
    if (n > cfg.generationsPerDayGlobal) { await repo.decrement(key); return false; }
    return true;
  } catch {
    return false;
  }
}

async function logQuery({ env, cfg, repo, ref, state, q, answer, latency, cacheHit }) {
  try {
    let enc = null;
    if (cfg.queryStoreEncrypted && env.PII_KEYRING) {
      try { enc = await encryptPII(q, await loadKeyring(env), "lending-atlas:query"); } catch { enc = null; }
    }
    const sections = answer.sections || [];
    await repo.logQuery({
      trace_id: ref, visitor_hash: state.visitor, traffic: state.traffic, query_masked: (answer.query || redactPII(q)).slice(0, cfg.maxQueryChars), query_enc: enc,
      query_hash: await sha256Hex(normalize(answer.query || "")), status: answer.status, reason: answer.reason || null,
      confidence: sections.length ? Math.max(...sections.map((s) => s.confidence?.score || 0)) : 0,
      sub_questions: sections.length || 1, bullets: sections.reduce((a, s) => a + s.bullets.length, 0), citations: answer.citations?.length || 0,
      cited_docs: [...new Set((answer.citations || []).map((c) => c.docId))].join(","), evidence: answer.evidence || null,
      checker_dropped: 0, mode: answer.mode || "extractive", cache_hit: cacheHit ? 1 : 0, latency_ms: latency,
      input_tokens: answer.usage?.input_tokens || 0, output_tokens: answer.usage?.output_tokens || 0, kb_version: answer.kbVersion || KB.version,
    });
  } catch (e) {
    log("warn", "query_log_failed", { message: e?.message });
  }
}
