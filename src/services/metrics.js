// Metrics service: KPIs and chart datasets for the dashboard. Aggregates only; question text never
// leaves the database through this service. Retrieval quality (offline eval) and answer quality
// (live outcomes and feedback) are reported separately, as the PM brief requires.

const pct = (a, p) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const ratio = (a, b) => (b ? Number((a / b).toFixed(3)) : null);

// Plain-language labels for stored codes (the codes stay unchanged in the database and the API rows).
const HUMAN = { answered: "Answered", partial: "Partly answered", no_answer: "Not covered", not_in_kb: "Not in verified sources", low_confidence: "Match too weak", out_of_scope: "Outside lending and payments", advice: "Asked for advice", unsafe_input: "Blocked input" };

// What visitors can see: restricted documents are not part of the library the site describes.
function publicStats(kb) {
  const docs = kb.docs.filter((d) => d.access === "public");
  const chunks = kb.chunks.filter((c) => c.access === "public");
  const count = (list) => list.reduce((o, k) => { o[k] = (o[k] || 0) + 1; return o; }, {});
  return { docs: docs.length, chunks: chunks.length, byType: count(docs.map((d) => d.docType)), byEvidence: count(docs.map((d) => d.evidence)), byProduct: count(docs.flatMap((d) => d.products)), byYear: count(docs.map((d) => d.issued.slice(0, 4))), byDoc: Object.fromEntries(docs.map((d) => [d.short, chunks.filter((c) => c.docId === d.id).length])), sectionEvidence: count(chunks.map((c) => c.evidence)) };
}

export function kbDatasets(kb) {
  const pub = publicStats(kb);
  const entries = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  return [
    { id: "kb_docs_by_type", label: "Knowledge base: documents by type", group: "Knowledge base", kind: "category", unit: "documents", rows: entries(pub.byType) },
    { id: "kb_docs_by_evidence", label: "Knowledge base: documents by evidence level", group: "Knowledge base", kind: "category", unit: "documents", rows: entries(pub.byEvidence) },
    { id: "kb_sections_by_evidence", label: "Knowledge base: sections by evidence level", group: "Knowledge base", kind: "category", unit: "sections", rows: entries(pub.sectionEvidence) },
    { id: "kb_docs_by_product", label: "Knowledge base: documents per product", group: "Knowledge base", kind: "category", unit: "documents", rows: entries(pub.byProduct).slice(0, 15) },
    { id: "kb_docs_by_year", label: "Knowledge base: documents by year of issue", group: "Knowledge base", kind: "category", chart: "column", unit: "documents", rows: Object.entries(pub.byYear).sort().map(([label, value]) => ({ label, value })) },
    { id: "kb_sections_by_doc", label: "Knowledge base: passages per source", group: "Knowledge base", kind: "category", unit: "passages", rows: entries(pub.byDoc) },
    { id: "kb_docs_by_access", label: "Knowledge base: documents by access level", group: "Knowledge base", kind: "category", unit: "documents", rows: [{ label: "public", value: pub.docs }] },
  ];
}

export function evalDatasets(evalResult) {
  if (!evalResult) return [];
  const m = evalResult.metrics;
  return [
    { id: "eval_quality", label: "Offline evaluation: retrieval vs answer quality", group: "Quality (offline eval)", kind: "category", unit: "%", rows: [
      { label: `Retrieval recall@${m.k}`, value: Math.round(m.retrievalRecallAtK * 100) },
      { label: "Retrieval MRR", value: Math.round(m.mrr * 100) },
      { label: "Answer accuracy", value: Math.round(m.answerAccuracy * 100) },
      { label: "No-answer accuracy", value: Math.round(m.noAnswerAccuracy * 100) },
      { label: "Faithfulness", value: Math.round(m.faithfulness * 100) },
      ...(m.exactCases ? [{ label: "Points that answer the question", value: Math.round(m.pointPrecision * 100) }, { label: "Refused when not covered", value: Math.round(m.refusalAccuracy * 100) }] : []),
    ] },
    ...(evalResult.topics ? [{ id: "eval_by_topic", label: "Offline evaluation: exact answers by source", group: "Quality (offline eval)", kind: "category", unit: "questions", series: ["right", "wrong"], rows: Object.entries(evalResult.topics).map(([label, values]) => ({ label, value: values.right + values.wrong, values })).sort((a, b) => b.value - a.value) }] : []),
  ];
}

// Source corpus composition (D1): what the full-text corpus holds, by year, document type and the
// institution types it applies to. Aggregates over public reference data only.
async function corpusDatasets(db) {
  if (!db) return [];
  try {
    const [years, types, entities, issuers] = await Promise.all([
      db.prepare("SELECT substr(issued_on, 1, 4) AS label, COUNT(*) AS value FROM corpus_doc WHERE issued_on IS NOT NULL GROUP BY 1 ORDER BY 1").all(),
      db.prepare("SELECT doc_type AS label, COUNT(*) AS value FROM corpus_doc GROUP BY 1 ORDER BY 2 DESC").all(),
      db.prepare("SELECT j.value AS label, COUNT(*) AS value FROM corpus_doc, json_each(corpus_doc.entities) AS j GROUP BY 1 ORDER BY 2 DESC LIMIT 14").all(),
      db.prepare("SELECT issuer AS label, COUNT(*) AS value, SUM(chunk_count) AS passages FROM corpus_doc GROUP BY 1 ORDER BY 2 DESC").all(),
    ]);
    if (!issuers.results?.length) return [];
    const TYPE = { "master-direction": "Master Directions", "master-circular": "Master Circulars", amendment: "Amendments", draft: "Drafts", notification: "Notifications", circular: "Circulars", publication: "Publications" };
    return [
      { id: "corpus_docs_by_year", label: "Source corpus: documents by year of issue", group: "Knowledge base", kind: "series", chart: "bar", unit: "documents", rows: years.results.filter((r) => /^\d{4}$/.test(r.label)).map((r) => ({ label: r.label, value: r.value })) },
      { id: "corpus_docs_by_type", label: "Source corpus: documents by type", group: "Knowledge base", kind: "category", unit: "documents", rows: types.results.map((r) => ({ label: TYPE[r.label] || r.label, value: r.value })) },
      { id: "corpus_docs_by_entity", label: "Source corpus: documents per institution type", group: "Knowledge base", kind: "category", unit: "documents", rows: entities.results.map((r) => ({ label: r.label, value: r.value })) },
      { id: "corpus_docs_by_issuer", label: "Source corpus: documents per organisation", group: "Knowledge base", kind: "category", unit: "documents", rows: issuers.results.map((r) => ({ label: r.label, value: r.value })) },
    ];
  } catch {
    return [];
  }
}

export async function buildMetrics({ repo, kb, evalResult, days, db = null }) {
  const since = Date.now() - days * 86400000;
  const pub = publicStats(kb);
  const base = {
    range: { days, since: new Date(since).toISOString() },
    kb: { version: kb.version, docs: pub.docs, chunks: pub.chunks, terms: kb.stats.terms, oldestVerified: kb.stats.oldestVerified },
    eval: evalResult ? { ...evalResult.metrics, ranAt: evalResult.ranAt, kbVersion: evalResult.kbVersion } : null,
  };
  let usage = null;
  let usageDatasets = [];
  if (repo.available) {
    try {
      const m = await repo.metrics(since);
      const t = m.totals || {};
      const status = Object.fromEntries(m.byStatus.map((r) => [r.status, r.n]));
      const answered = (status.answered || 0) + (status.partial || 0);
      const up = m.feedback.filter((f) => f.rating === "up").reduce((a, f) => a + f.n, 0);
      const down = m.feedback.filter((f) => f.rating === "down").reduce((a, f) => a + f.n, 0);
      const docCounts = {};
      for (const row of m.docs) for (const id of String(row.cited_docs).split(",")) if (id) docCounts[id] = (docCounts[id] || 0) + 1;
      const shortName = new Map(kb.docs.map((d) => [d.id, d.short]));
      const missing = Object.keys(docCounts).filter((id) => !shortName.has(id)).slice(0, 20);
      if (db && missing.length) {
        try {
          const r = await db.prepare(`SELECT id, short FROM corpus_doc WHERE id IN (${missing.map((_, i) => `?${i + 1}`).join(", ")})`).bind(...missing).all();
          for (const row of r.results || []) shortName.set(row.id, row.short);
        } catch { /* ids shown as-is */ }
      }
      usage = {
        questions: t.questions || 0,
        visitors: t.visitors || 0,
        answerRate: ratio(answered, t.questions),
        noAnswerRate: ratio(status.no_answer || 0, t.questions),
        avgLatencyMs: t.avg_latency == null ? null : Math.round(t.avg_latency),
        p95LatencyMs: pct(m.latencies, 0.95),
        cacheHitRate: ratio(t.cache_hits || 0, t.questions),
        helpfulRate: ratio(up, up + down),
        feedbackCount: up + down,
        checkerRejectionRate: ratio(t.checker_dropped || 0, (t.bullets || 0) + (t.checker_dropped || 0)),
        avgConfidence: t.avg_confidence == null ? null : Number(t.avg_confidence.toFixed(3)),
        tokens: { input: t.input_tokens || 0, output: t.output_tokens || 0 },
        requests: m.requests?.requests || 0,
        errorRate: ratio(m.requests?.errors_5xx || 0, m.requests?.requests || 0),
        rateLimited: m.requests?.limited || 0,
        // Said on the dashboard: how many questions these figures leave out, and since when visitors are counted.
        leftOut: { test: m.left?.test || 0, unlabelled: m.left?.unlabelled || 0 },
        countingSince: m.since ? new Date(m.since).toISOString() : null,
      };
      usageDatasets = [
        { id: "questions_by_day", label: "Questions per day", group: "Usage", kind: "series", unit: "questions", rows: m.daily.map((d) => ({ label: d.day, value: d.questions })) },
        { id: "answered_by_day", label: "Answered vs not covered, per day", group: "Usage", kind: "stacked", unit: "questions", series: ["answered", "no_answer"], rows: m.daily.map((d) => ({ label: d.day, values: { answered: d.answered, no_answer: d.no_answer } })) },
        { id: "answer_rate_by_day", label: "Answer rate per day", group: "Quality (live)", kind: "series", unit: "%", rows: m.daily.map((d) => ({ label: d.day, value: d.questions ? Math.round((d.answered / d.questions) * 100) : null })) },
        { id: "latency_by_day", label: "Average answer latency per day", group: "Performance", kind: "series", unit: "ms", rows: m.daily.map((d) => ({ label: d.day, value: d.avg_latency })) },
        { id: "status_breakdown", label: "Answer outcomes", group: "Quality (live)", kind: "category", unit: "questions", rows: m.byStatus.map((r) => ({ label: HUMAN[r.status] || r.status, value: r.n })) },
        { id: "no_answer_reasons", label: "Why questions went unanswered", group: "Quality (live)", kind: "category", unit: "questions", rows: m.byReason.filter((r) => r.reason !== "answered").map((r) => ({ label: HUMAN[r.reason] || r.reason, value: r.n })) },
        { id: "feedback", label: "Visitor feedback", group: "Quality (live)", kind: "category", unit: "ratings", rows: m.feedback.map((f) => ({ label: f.rating === "up" ? "helpful" : `not helpful: ${f.reason}`, value: f.n })) },
        { id: "top_cited_docs", label: "Most cited sources", group: "Knowledge base", kind: "category", unit: "citations", rows: Object.entries(docCounts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n]) => ({ label: shortName.get(id) || id, value: n })) },
      ];
    } catch (e) {
      usage = { unavailable: true };
    }
  } else {
    usage = { unavailable: true };
  }
  return { ...base, usage, datasets: [...usageDatasets, ...evalDatasets(evalResult), ...kbDatasets(kb), ...(await corpusDatasets(db))] };
}
