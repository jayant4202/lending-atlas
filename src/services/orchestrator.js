// Orchestrator: runs the agentic answer workflow over the service bus.
//
//   planner (query)  →  policy  →  per sub-question: retriever → reranker → no-guess gate
//                    →  maker (composer, or generator when enabled)  →  checker (verifier)
//                    →  revise once if the checker rejects too much  →  presenter (assemble)
//
// Maker–checker: the maker drafts, the checker independently approves or rejects each bullet, and
// only approved bullets are shown. The no-guess gate and the checker are the two places where the
// workflow is allowed to say "not in the knowledge base" instead of answering. See
// docs/engineering/AGENTIC-WORKFLOWS.md for the sequence diagram and failure handling.

const LABEL = { high: 0.75, medium: 0.55 };

export function confidenceLabel(score) {
  return score >= LABEL.high ? "high" : score >= LABEL.medium ? "medium" : "low";
}

const NO_ANSWER_MESSAGE = {
  not_in_kb: "I couldn't find this in the knowledge base, so I won't guess. Try rephrasing with the product or rule name, or browse the sources below.",
  out_of_scope: "This question is outside what Lending Atlas covers: Indian lending, cards, payments regulation and lending infrastructure.",
  low_confidence: "The knowledge base has related material, but not enough to answer this reliably, so I won't guess. The closest sources are listed below.",
  unsafe_input: "I can only answer questions about lending, cards and payments from the knowledge base.",
  advice: "Lending Atlas explains rules and infrastructure; it doesn't recommend specific products or give financial or investment advice. Ask about the rules that apply instead, for example \u201cWhat rules apply to credit card closure?\u201d",
};

export async function runAnswerWorkflow({ bus, kb, cfg, role, q }) {
  const docById = new Map(kb.docs.map((d) => [d.id, d]));
  const analysis = await bus.call("query", "analyze", { q, maxChars: cfg.maxQueryChars, maxSubQuestions: cfg.maxSubQuestions });
  if (!analysis.ok) return { invalid: true, code: analysis.code, message: analysis.message };

  const base = { query: analysis.masked, kbVersion: kb.version, mode: "extractive" };
  const notices = [];
  if (analysis.piiFound) notices.push("Personal details such as phone, account, card or PAN numbers were removed from your question before it was processed or stored.");

  if (analysis.injection && analysis.domainHits === 0) {
    return finish({ ...base, status: "no_answer", reason: "unsafe_input", sections: [], citations: [], notices, related: [] }, bus);
  }
  if (analysis.advice) {
    return finish({ ...base, status: "no_answer", reason: "advice", sections: [], citations: [], notices, related: [] }, bus);
  }

  const allowedAccess = await bus.call("policy", "allowedAccess", { role });
  const generative = bus.has("generator") && (await bus.call("generator", "enabled", {}));
  const sections = [];
  const relatedIdx = [];
  const usage = { input_tokens: 0, output_tokens: 0 };
  let mode = "extractive";

  for (const sub of analysis.subQueries) {
    const { candidates } = await bus.call("retrieval", "search", { sub, allowedAccess, topK: cfg.retrievalTopK, rrfK: cfg.rrfK });
    const { ranked } = await bus.call("rerank", "rerank", { sub, candidates, topN: cfg.rerankTopN });
    ranked.forEach((r) => relatedIdx.push(r.idx));
    const top = ranked[0];

    // No-guess gate: the best chunk must cover enough of the question's concepts and score well
    // enough; an off-domain question needs a near-complete match.
    const gateReason = !top ? "not_in_kb"
      : sub.domainHits === 0 && top.coverage < 0.75 ? "out_of_scope"
      : top.coverage < cfg.minCoverage ? "not_in_kb"
      : top.score < cfg.minConfidence ? "low_confidence" : null;
    if (gateReason) {
      sections.push({ question: sub.text, status: "no_answer", reason: gateReason, bullets: [], confidence: top ? top.score : 0 });
      continue;
    }
    // Only chunks close to the best one may be cited (keeps weakly related sections out).
    const usable = ranked.filter((r) => r.coverage >= Math.max(cfg.minCoverage * 0.8, top.coverage - 0.25) && r.score >= top.score * 0.6);

    let draft;
    let draftMode = "extractive";
    if (generative) {
      try {
        draft = await bus.call("generator", "generate", { question: sub.text, ranked: usable }, { timeoutMs: cfg.llmTimeoutMs + 2000 });
        draftMode = "generative";
        if (draft.usage) { usage.input_tokens += draft.usage.input_tokens; usage.output_tokens += draft.usage.output_tokens; }
      } catch (e) {
        notices.push("Live generation was unavailable, so this answer was assembled directly from the sources.");
        draft = null;
      }
    }
    if (!draft || !draft.bullets.length) {
      draftMode = "extractive";
      draft = await bus.call("composer", "compose", { sub, ranked: usable, maxBullets: cfg.maxBullets });
    }
    if (draftMode === "generative") mode = "generative";

    const retrievedIdx = candidates.map((c) => c.idx);
    let review = await bus.call("verifier", "check", { sub, bullets: draft.bullets, retrievedIdx, role, mode: draftMode, minClaimSupport: cfg.minClaimSupport, minEvidence: cfg.citeMinEvidence });
    for (let i = 0; i < cfg.checkerMaxRevisions && review.verdict === "revise"; i++) {
      const exclude = new Set(review.rejected.filter((r) => r.lineIdx >= 0).map((r) => `${r.chunkIdx}:${r.lineIdx}`));
      const redraft = await bus.call("composer", "compose", { sub, ranked: usable, maxBullets: cfg.maxBullets, exclude });
      const again = await bus.call("verifier", "check", { sub, bullets: redraft.bullets, retrievedIdx, role, mode: "extractive", minEvidence: cfg.citeMinEvidence });
      if (again.approved.length >= review.approved.length) { review = again; draftMode = "extractive"; }
      else break;
    }
    if (review.verdict === "reject") {
      sections.push({ question: sub.text, status: "no_answer", reason: "low_confidence", bullets: [], confidence: top.score, rejected: review.rejected.length });
      continue;
    }
    sections.push({ question: sub.text, status: "answered", bullets: review.approved, confidence: top.score, rejected: review.rejected.length });
  }

  // ---- Presenter: number citations in order of first use, attach source metadata ----
  const citeNo = new Map();
  const citations = [];
  const cite = (idx) => {
    if (!citeNo.has(idx)) {
      const c = kb.chunks[idx];
      const d = docById.get(c.docId);
      citeNo.set(idx, citations.length + 1);
      citations.push({
        n: citations.length + 1, chunkId: c.id, docId: d.id, title: d.title, short: d.short, issuer: d.issuer, docType: d.docType,
        section: c.heading, paras: c.ref, docRef: d.ref, url: d.url, issued: d.issued, updated: d.updated, status: d.status,
        evidence: c.evidence, lastVerified: d.lastVerified, snippet: c.lines.slice(0, 2).join(" "),
      });
    }
    return citeNo.get(idx);
  };
  const outSections = sections.map((s) => ({
    question: s.question,
    status: s.status,
    reason: s.reason,
    confidence: { score: Number((s.confidence || 0).toFixed(3)), label: confidenceLabel(s.confidence || 0) },
    bullets: s.bullets.map((b) => ({ text: b.text, cite: [cite(b.chunkIdx)], evidence: b.evidence })),
  }));

  const answered = outSections.filter((s) => s.status === "answered");
  const status = answered.length === 0 ? "no_answer" : answered.length === outSections.length ? "answered" : "partial";
  const reasons = outSections.filter((s) => s.status !== "answered").map((s) => s.reason);
  const reason = status === "no_answer" ? (reasons.includes("low_confidence") ? "low_confidence" : reasons.includes("not_in_kb") ? "not_in_kb" : "out_of_scope") : undefined;

  // Evidence level of the whole answer = the weakest level of any bullet shown.
  const levels = answered.flatMap((s) => s.bullets.map((b) => b.evidence));
  const evidence = levels.includes("uncertain") ? "uncertain" : levels.includes("sourced") ? "sourced" : levels.length ? "tested" : null;
  if (levels.includes("uncertain")) notices.push("Points marked “uncertain” are summaries or industry practice that were not checked line by line against the regulator's text this release. Verify them at the source before relying on them.");
  if (analysis.timeSensitive && status !== "no_answer") notices.push(`This knowledge base is a point-in-time snapshot (sources verified up to ${kb.stats.oldestVerified} or later). Check the linked source for changes since then.`);
  const stale = citations.filter((c) => (Date.now() - Date.parse(c.lastVerified + "T00:00:00Z")) / 86400000 > cfg.staleAfterDays);
  if (stale.length) notices.push(`Some cited sources were last verified more than ${cfg.staleAfterDays} days ago: ${stale.map((c) => c.short).join(", ")}.`);
  if (citations.some((c) => c.issued < "2025-11-28" && c.issuer === "Reserve Bank of India" && c.docType === "circular")) notices.push("Some cited circulars predate RBI's November 28, 2025 consolidation into entity-wise Master Directions; paragraph numbers may have moved.");

  // Related reading: sections retrieved but not cited (follow-ups) and, for no-answers, nearest docs.
  const seenDocs = new Set();
  const related = [];
  for (const idx of relatedIdx) {
    if (citeNo.has(idx)) continue;
    const c = kb.chunks[idx];
    const d = docById.get(c.docId);
    const key = `${d.id}|${c.heading}`;
    if (seenDocs.has(key)) continue;
    seenDocs.add(key);
    related.push({ docId: d.id, short: d.short, section: c.heading, url: d.url, question: `${c.heading} — ${d.short}` });
    if (related.length >= 3) break;
  }

  return finish({
    ...base, mode, status, reason, message: reason ? NO_ANSWER_MESSAGE[reason] : undefined,
    sections: outSections, citations, evidence, notices, related, usage: mode === "generative" ? usage : undefined,
  }, bus);
}

function finish(answer, bus) {
  if (answer.status === "no_answer" && !answer.message) answer.message = NO_ANSWER_MESSAGE[answer.reason] || NO_ANSWER_MESSAGE.not_in_kb;
  answer.steps = bus.spans.map((s) => ({ agent: s.service, step: s.method, ms: s.ms, ok: s.ok }));
  return answer;
}
