#!/usr/bin/env node
// Offline evaluation against eval/golden.json. Measures retrieval and answer quality SEPARATELY:
//   retrieval  recall@k (expected document in the top-k reranked chunks) and MRR
//   answer     status accuracy (answered vs no_answer), expected-phrase presence, faithfulness
//              (share of shown bullets that are verbatim KB sentences), and access leaks
// Then eval/precision.json: is every point shown an answer to the question, and nothing else? An extra point (true, but
// about another case) counts against the release just as a missing one does. Uncovered questions must be refused.
//
// Writes src/generated/eval.js (shown on the dashboard and health page) and fails the build when the
// pass rate drops below EVAL_MIN_PASS (default 0.9), exact answers below EVAL_MIN_EXACT (0.95), points that answer the
// question below EVAL_MIN_PRECISION (0.95), any uncovered question is answered, or any faithfulness / access check fails.

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Writes a generated file only when its content changed, ignoring timestamps, so repeated builds
// (wrangler dev re-runs the build) don't touch src/ and trigger an endless rebuild loop.
const ISO = /"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"|"p\d+Ms":[\d.]+/g;
function writeIfChanged(file, text) {
  try { if (readFileSync(file, "utf8").replace(ISO, "") === text.replace(ISO, "")) return false; } catch { /* new file */ }
  writeFileSync(file, text);
  return true;
}


const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { KB } = await import(join(ROOT, "src/generated/kb-index.js"));
const { loadConfig } = await import(join(ROOT, "src/config.js"));
const { buildBus } = await import(join(ROOT, "src/services/index.js"));
const { runAnswerWorkflow } = await import(join(ROOT, "src/services/orchestrator.js"));
const { canonical } = await import(join(ROOT, "src/lib/text.js"));

const MIN_PASS = Number(process.env.EVAL_MIN_PASS || 0.9);
const K = 4;
const golden = JSON.parse(readFileSync(join(ROOT, "eval/golden.json"), "utf8")).cases;
const cfg = loadConfig({ ...process.env, GENERATION_ENABLED: "false" });
const lines = new Set(KB.chunks.flatMap((c) => c.lines.map(canonical)));

const results = [];
for (const g of golden) {
  const trace = { traceId: "0".repeat(31) + "1", spanId: "0".repeat(15) + "1" };
  const bus = buildBus({ kb: KB, cfg, trace });
  const t0 = performance.now();
  const a = await runAnswerWorkflow({ bus, kb: KB, cfg, role: "public", q: g.q });
  const ms = performance.now() - t0;
  // Retrieval view: what the reranker ranked, before the gate.
  const rankedDocs = [];
  {
    const b2 = buildBus({ kb: KB, cfg, trace });
    const an = await b2.call("query", "analyze", { q: g.q, maxChars: cfg.maxQueryChars, maxSubQuestions: cfg.maxSubQuestions });
    for (const sub of an.ok ? an.subQueries : []) {
      const { candidates } = await b2.call("retrieval", "search", { sub, allowedAccess: ["public"], topK: cfg.retrievalTopK, rrfK: cfg.rrfK });
      const { ranked } = await b2.call("rerank", "rerank", { sub, candidates, topN: K });
      rankedDocs.push(...ranked.map((r) => r.docId));
    }
  }
  const rank = g.expect_doc ? rankedDocs.indexOf(g.expect_doc) + 1 : 0;
  const bullets = (a.sections || []).flatMap((s) => s.bullets.map((b) => b.text));
  const text = bullets.join(" ");
  const faithful = bullets.every((b) => lines.has(canonical(b)));
  const leak = (a.citations || []).some((c) => c.docId === g.forbid_doc) || rankedDocs.includes("internal-collections-sop");
  const statusOk = g.expect_status === "answered" ? a.status === "answered" || a.status === "partial" : a.status === "no_answer";
  const textOk = !g.expect_text || text.includes(g.expect_text);
  const citedOk = !g.expect_doc || g.expect_status !== "answered" || (a.citations || []).some((c) => c.docId === g.expect_doc);
  results.push({ id: g.id, q: g.q, category: g.expect_status, pass: statusOk && textOk && citedOk && faithful && !leak, statusOk, textOk, citedOk, faithful, leak, rank, status: a.status, reason: a.reason, ms: Number(ms.toFixed(2)) });
}

const answerable = results.filter((r, i) => golden[i].expect_doc);
const noAns = results.filter((r) => r.category === "no_answer");
const metrics = {
  cases: results.length,
  passRate: avg(results.map((r) => +r.pass)),
  retrievalRecallAtK: avg(answerable.map((r) => +(r.rank > 0))),
  mrr: avg(answerable.map((r) => (r.rank ? 1 / r.rank : 0))),
  answerAccuracy: avg(results.filter((r) => r.category === "answered").map((r) => +(r.statusOk && r.textOk && r.citedOk))),
  noAnswerAccuracy: avg(noAns.map((r) => +r.statusOk)),
  faithfulness: avg(results.map((r) => +r.faithful)),
  accessLeaks: results.filter((r) => r.leak).length,
  p50Ms: pct(results.map((r) => r.ms), 0.5),
  p95Ms: pct(results.map((r) => r.ms), 0.95),
  k: K,
};

// ---------- exact answers ----------
const MIN_EXACT = Number(process.env.EVAL_MIN_EXACT || 0.95), MIN_PRECISION = Number(process.env.EVAL_MIN_PRECISION || 0.95);
const short = new Map(KB.docs.map((d) => [d.id, d.short])), topicOf = (text) => short.get(KB.chunks.find((c) => c.lines.some((l) => l.includes(text)))?.docId);
const exact = [];
for (const g of JSON.parse(readFileSync(join(ROOT, "eval/precision.json"), "utf8")).cases) {
  const bus = buildBus({ kb: KB, cfg, trace: { traceId: "0".repeat(31) + "1", spanId: "0".repeat(15) + "1" } });
  const a = await runAnswerWorkflow({ bus, kb: KB, cfg, role: "public", q: g.q, context: g.context ? [{ q: g.context }] : [] });
  const shown = (a.sections || []).flatMap((s) => s.bullets.map((b) => b.text)), must = g.must || [], good = [...must, ...(g.allow || [])];
  const extra = shown.filter((x) => !good.some((m) => x.includes(m))), missing = must.filter((m) => !shown.some((x) => x.includes(m)));
  if (must.length && !topicOf(must[0])) throw new Error(`eval/precision.json ${g.id}: no source contains "${must[0]}"`);
  exact.push({ id: g.id, q: g.q, refuse: Boolean(g.refuse), topic: g.refuse ? "Not in the sources" : topicOf(must[0]), ok: !extra.length && !missing.length, shown: shown.length, extra, missing });
}
const shownPoints = exact.reduce((n, r) => n + r.shown, 0), refuse = exact.filter((r) => r.refuse);
const topics = {};
for (const r of exact) { const t = (topics[r.topic] ??= { right: 0, wrong: 0 }); t[r.ok ? "right" : "wrong"]++; }
Object.assign(metrics, {
  exactCases: exact.length,
  exactRate: avg(exact.map((r) => +r.ok)),
  pointPrecision: Number((1 - exact.reduce((n, r) => n + r.extra.length, 0) / Math.max(1, shownPoints)).toFixed(3)),
  refusalAccuracy: avg(refuse.map((r) => +r.ok)),
});
function avg(a) { return a.length ? Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(3)) : 0; }
function pct(a, p) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; }

writeIfChanged(join(ROOT, "src/generated/eval.js"), `// GENERATED by scripts/eval.mjs\nexport const EVAL = ${JSON.stringify({ kbVersion: KB.version, ranAt: new Date().toISOString(), metrics, topics, cases: results.map(({ id, pass, rank, status, reason, category }) => ({ id, pass, rank, status, reason, category })) })};\n`);
for (const r of results) if (!r.pass || process.env.EVAL_VERBOSE) console.log(`${r.pass ? "✓" : "✗"} ${r.id} [${r.status}${r.reason ? "/" + r.reason : ""}] rank=${r.rank} status=${r.statusOk} text=${r.textOk} cited=${r.citedOk} faithful=${r.faithful} leak=${r.leak} — ${r.q}`);
console.log(`eval: pass ${metrics.passRate} · recall@${K} ${metrics.retrievalRecallAtK} · MRR ${metrics.mrr} · answer ${metrics.answerAccuracy} · no-answer ${metrics.noAnswerAccuracy} · faithfulness ${metrics.faithfulness} · leaks ${metrics.accessLeaks} · p95 ${metrics.p95Ms} ms`);
for (const r of exact) if (!r.ok) console.log(`✗ ${r.id} ${r.q}${r.missing.length ? `\n    missing: ${r.missing.join(" | ")}` : ""}${r.extra.map((x) => `\n    extra: ${x.slice(0, 110)}`).join("")}`);
console.log(`exact: ${exact.filter((r) => r.ok).length} of ${exact.length} questions · points that answer the question ${metrics.pointPrecision} · refused when not covered ${metrics.refusalAccuracy}`);
if (metrics.exactRate < MIN_EXACT || metrics.pointPrecision < MIN_PRECISION || metrics.refusalAccuracy < 1) { console.error(`✗ exact answers below the release gate (exact ≥ ${MIN_EXACT}, points ≥ ${MIN_PRECISION}, refusals = 1)`); process.exit(1); }
if (metrics.passRate < MIN_PASS || metrics.faithfulness < 1 || metrics.accessLeaks > 0) { console.error(`✗ eval below the release gate (pass ≥ ${MIN_PASS}, faithfulness = 1, leaks = 0)`); process.exit(1); }
