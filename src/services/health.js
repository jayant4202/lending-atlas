// Health service: checks every component and reports operational / degraded / down, with timings.
// Used by GET /api/health (status page, smoke tests, CI deploy wait) and kept cheap: no model calls.

import { runAnswerWorkflow } from "./orchestrator.js";
import { makeCorpusService } from "./corpus.js";

const CANARY = { q: "When does a term loan become an NPA?", expectDoc: "rbi-irac-commercial-banks-2025" };

async function timed(fn) {
  const t = Date.now();
  try {
    const detail = await fn();
    return { ok: true, ms: Date.now() - t, detail };
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: e?.message?.slice(0, 120) || "failed" };
  }
}

export async function runHealth({ kb, cfg, repo, env, build, evalResult, makeBus }) {
  const services = [];
  const add = (id, name, status, ms, detail) => services.push({ id, name, status, ms, detail });

  add("gateway", "API gateway", "operational", 0, `Worker ${build.version}, ${cfg.environment}`);
  add("knowledge", "Knowledge index", kb.stats.chunks > 0 ? "operational" : "down", 0, `${kb.docs.filter((d) => d.access === "public").length} public documents, ${kb.chunks.filter((c) => c.access === "public").length} passages, version ${kb.version}`);

  // End-to-end canary through the real agent pipeline (retrieval → rerank → maker → checker).
  const canary = await timed(async () => {
    const bus = makeBus({ corpus: false }); // the canary pins the curated index, so its expected source is stable
    const a = await runAnswerWorkflow({ bus, kb, cfg: { ...cfg, generationEnabled: false }, role: "public", q: CANARY.q });
    if (a.status === "no_answer" || !a.citations.some((c) => c.docId === CANARY.expectDoc)) throw new Error("canary question was not answered from the expected source");
    return a.steps;
  });
  const stepOk = (svc) => canary.ok && canary.detail.some((s) => s.agent === svc && s.ok);
  add("retrieval", "Hybrid retrieval (BM25 + vectors)", stepOk("retrieval") ? "operational" : "down", canary.ms, canary.ok ? "Canary question retrieved the expected source" : canary.error);
  add("agents", "Answer agents (planner, maker, checker)", stepOk("composer") && stepOk("verifier") ? "operational" : "down", canary.ms, canary.ok ? "Maker–checker approved a grounded answer" : canary.error);

  let db = { ok: false, error: "no database binding" };
  if (repo.available) db = await timed(() => repo.ping());
  add("database", "Database (D1)", db.ok ? (db.ms > 1500 ? "degraded" : "operational") : "down", db.ms ?? 0, db.ok ? "Read check passed" : db.error);
  const quotaStatus = !cfg.quotaEnabled ? "operational" : !db.ok ? "down" : cfg.hasVisitorKey || cfg.environment !== "production" ? "operational" : "down";
  add("quota", "Usage limits", quotaStatus, db.ms ?? 0, !db.ok ? "Questions are paused while limits can't be checked (fails closed)" : !cfg.hasVisitorKey && cfg.environment === "production" ? "VISITOR_HASH_KEY is not set, so questions are paused (fails closed)" : `${cfg.questionsPerSession} question${cfg.questionsPerSession === 1 ? "" : "s"} per visitor every ${cfg.quotaWindowDays} days`);
  if (cfg.corpusEnabled) {
    const cs = db.ok ? await timed(() => makeCorpusService(env.DB, cfg).stats()) : { ok: false, error: "no database" };
    const n = cs.ok ? cs.detail : null;
    add("corpus", "Source corpus (full-text)", !cs.ok ? "degraded" : n.docs ? "operational" : "disabled", cs.ms ?? 0,
      !cs.ok ? "Corpus search unavailable; answers use the curated index only" : n.docs ? `${n.docs} documents (${n.inForce} in force), ${n.chunks} passages, fetched up to ${n.verifiedOn}` : "Corpus not loaded yet; answers use the curated index only");
  } else add("corpus", "Source corpus (full-text)", "disabled", 0, "Turned off by the operator (CORPUS_ENABLED)");
  add("feedback", "Feedback and analytics", db.ok ? "operational" : "degraded", db.ms ?? 0, db.ok ? "Logging and metrics available" : "Answers still work; feedback and metrics are paused");
  const genOn = cfg.generationEnabled && cfg.hasAnthropicKey;
  add("generation", "Live AI generation", genOn ? "operational" : "disabled", 0, genOn ? `Model ${cfg.model}` : "Off by design: answers are assembled from verified sources, with no model call");
  add("voice", "Voice input", cfg.voiceInput ? "operational" : "disabled", 0, cfg.voiceInput ? "Uses your browser's speech recognition; availability depends on the browser" : "Turned off by the operator");

  let recent = null;
  if (db.ok) {
    try {
      const r = await repo.recentHealth(Date.now() - 86400000);
      recent = { requests: r?.requests || 0, errors: r?.errors || 0, errorRate: r?.requests ? Number(((r.errors || 0) / r.requests).toFixed(4)) : 0, avgMs: r?.avg_ms ?? null };
    } catch { recent = null; }
  }

  const core = services.filter((s) => ["gateway", "knowledge", "retrieval", "agents"].includes(s.id));
  const status = core.some((s) => s.status === "down") ? "down"
    : services.some((s) => s.status === "down" || s.status === "degraded") ? "degraded" : "operational";
  return {
    status,
    version: build.version,
    commit: build.commit,
    builtAt: build.builtAt,
    kbVersion: kb.version,
    environment: cfg.environment,
    checkedAt: new Date().toISOString(),
    services,
    last24h: recent,
    eval: evalResult ? { passRate: evalResult.metrics.passRate, faithfulness: evalResult.metrics.faithfulness, ranAt: evalResult.ranAt } : null,
  };
}
