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

import { overlayKb } from "./index.js";
import { entityIn } from "./corpus.js";
import { INJECTION } from "./query.js";
import { makeFocus } from "./focus.js";
import { makePlain } from "../lib/plain.js";

const LABEL = { high: 0.75, medium: 0.55 };

export function confidenceLabel(score) {
  return score >= LABEL.high ? "high" : score >= LABEL.medium ? "medium" : "low";
}

/** How well the answer fits. It is high only when a point itself states everything that was asked, not just its heading or document. */
function confidenceOf(rank, points) {
  const direct = Math.max(...points.map((b) => b.score ?? 0)) >= 1;
  return direct ? Math.max(rank, LABEL.high) : Math.min(rank, LABEL.high - 0.01);
}

const NO_ANSWER_MESSAGE = {
  not_in_kb: "I couldn't find this in the knowledge base, so I won't guess. Try rephrasing with the product or rule name, or browse the sources below.",
  out_of_scope: "This question is outside what Lending Atlas covers: Indian lending, cards, payments regulation and lending infrastructure.",
  low_confidence: "The knowledge base has related material, but not enough to answer this reliably, so I won't guess. The closest sources are listed below.",
  unsafe_input: "I can only answer questions about lending, cards and payments from the knowledge base.",
  advice: "Lending Atlas explains rules and infrastructure; it doesn't recommend specific products or give financial or investment advice. Ask about the rules that apply instead, for example \u201cWhat rules apply to credit card closure?\u201d",
};

// Follow-up cues: a short question that leans on the previous one ("what about NBFCs?", "and for
// gold loans?", "is it the same for them?"). Resolution is deterministic: the previous question is
// appended for retrieval only; the answer is still extractive and checked, so context can widen
// what is searched but never adds an uncited claim.
const FOLLOW_UP = /^(and|also|but|so|then|what about|how about|what if|same|is it|is that|are they|does it|does that|do they|can it|can they|for)\b|\b(it|its|this|that|these|those|they|them|their|same|above|previous|earlier)\b/i;
const POINTS_BACK = /\b(it|this|that|these|those|they|them|same|above|previous|earlier)\b/i;
export function isFollowUp(analysis, context) {
  if (!context?.length) return false;
  const said = analysis.plain ?? analysis.masked, words = said.split(/\s+/).length;
  return (words <= 10 && FOLLOW_UP.test(said)) || analysis.domainHits === 0 || (words <= 4 && !analysis.isQuestion);
}

/**
 * Answers one question. A question that reads like a follow-up is answered together with the one before it; if the
 * sources don't cover the two together, it is tried once more on its own, so a new topic in an old chat isn't refused.
 */
export async function runAnswerWorkflow(p) {
  const together = await answerOnce(p);
  if (!together.contextUsed || together.status !== "no_answer" || together.reason === "advice" || together.reason === "unsafe_input") return together;
  if (POINTS_BACK.test(p.q)) return together; // "Who decides it?" means nothing without the question before
  const alone = await answerOnce({ ...p, context: [] });
  // Neither is covered. A question about something else entirely is refused as such, not as part of the earlier topic.
  return alone.status === "no_answer" && (alone.reason !== "out_of_scope" || FOLLOW_UP.test(p.q)) ? together : alone;
}

async function answerOnce({ bus, kb, cfg, role, q, context = [] }) {
  const plain = makePlain(kb.ontology);
  let analysis = await bus.call("query", "analyze", { q, maxChars: cfg.maxQueryChars, maxSubQuestions: cfg.maxSubQuestions });
  if (!analysis.ok) return { invalid: true, code: analysis.code, message: analysis.message };
  let resolvedQuery;
  let contextQuery;
  // Earlier turns pass the same input guard as the question: an injection attempt is never used as context.
  context = context.filter((t) => !INJECTION.test(t.q));
  if (isFollowUp(analysis, context)) {
    const prev = plain(context[context.length - 1].q).text;
    // One combined question: separators removed so the planner can't split the earlier topic off.
    let joined = `${prev} ${analysis.plain}`.replace(/[?;\n]+/g, " ").replace(/\b(and also|also)\b/gi, " ");
    const merged = await bus.call("query", "analyze", { q: joined, maxChars: cfg.maxQueryChars * 2 + 1, maxSubQuestions: 1 });
    if (merged.ok) {
      resolvedQuery = `${analysis.masked} (following on from: ${context[context.length - 1].q})`;
      contextQuery = joined.replace(/\s+/g, " ").trim().slice(-(cfg.maxQueryChars * 2));
      // The follow-up's own words are the focus: they steer ranking and which lines are quoted.
      const own = new Set(analysis.subQueries.flatMap((s) => s.groups.map((g) => g.t)));
      for (const g of merged.subQueries[0].groups) if (own.has(g.t)) g.focus = true;
      // A follow-up that names another institution type replaces the earlier one ("And for banks?" after NBFCs).
      if (entityIn(analysis.plain)) {
        const mg = merged.subQueries[0];
        mg.groups = mg.groups.filter((g) => own.has(g.t) || !entityIn(g.w || g.t));
        joined = joined.split(/\s+/).filter((w) => !entityIn(w) || entityIn(w) === entityIn(analysis.plain)).join(" ");
      }
      merged.subQueries[0].searchText = joined; // full-text search sees the whole resolved question
      merged.subQueries[0].text = analysis.plain;
      analysis = { ...analysis, subQueries: merged.subQueries, domainHits: merged.domainHits, injection: analysis.injection || merged.injection, advice: analysis.advice };
    }
  }

  // Corpus agent: full-text search over every indexed source document in D1. The services that read
  // the index are re-pointed at a request-local view (curated + found passages). If D1 is slow or
  // down the answer falls back to the curated index alone.
  const external = analysis.subQueries.map(() => []);
  let corpusUsed = false;
  if (bus.has("corpus") && !(analysis.injection && analysis.domainHits === 0) && !analysis.advice) {
    try {
      const found = await bus.call("corpus", "search", { subs: analysis.subQueries }, { timeoutMs: cfg.corpusTimeoutMs });
      if (found.chunks.length) {
        kb = overlayKb(kb, found);
        bus.rebind(kb);
        found.perSub.forEach((ids, i) => { external[i] = ids.map((id) => kb.corpusIdx.get(id)).filter((x) => x != null); });
        corpusUsed = true;
      }
    } catch { /* curated index only */ }
  }
  const docById = new Map(kb.docs.map((d) => [d.id, d]));
  for (const sub of analysis.subQueries) {
    sub.entity = entityIn(sub.text);
    for (const g of sub.groups) if (entityIn(g.w || g.t)) g.entityTerm = true;
  }

  // What each part asks about. A follow-up, or a second part without a subject of its own ("and what is the
  // penalty?"), keeps the subject of the question before it.
  const focus = makeFocus(kb.ontology), own = (await bus.call("query", "analyze", { q, maxChars: cfg.maxQueryChars, maxSubQuestions: cfg.maxSubQuestions })).subQueries;
  let earlier = null;
  if (contextQuery) for (const t of context) earlier = focus.question(plain(t.q).text, { earlier: isFollowUp(await bus.call("query", "analyze", { q: t.q, maxChars: cfg.maxQueryChars, maxSubQuestions: 1 }), earlier ? [t] : []) ? earlier : null });
  analysis.subQueries.forEach((sub, i) => {
    const text = contextQuery ? analysis.plain : own[i]?.text || sub.text;
    let asked = focus.question(text, { groups: sub.groups, earlier });
    if (i && !contextQuery && !Object.values(asked.cases).some((x) => x.length)) asked = focus.question(text, { groups: sub.groups, earlier: analysis.subQueries[i - 1].asked, subjectOnly: true });
    sub.asked = asked;
  });

  const base = { query: analysis.masked, kbVersion: kb.version.replace(/\+corpus$/, ""), mode: "extractive", resolvedQuery, contextQuery, contextUsed: Boolean(resolvedQuery), corpusUsed };
  const notices = [];
  if (analysis.piiFound) notices.push("Personal details such as phone, account, card or PAN numbers were removed from your question before it was processed or stored.");

  if (analysis.reworded) notices.push(`Your question was read as: “${analysis.plain}”.`);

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

  for (const [si, sub] of analysis.subQueries.entries()) {
    const { candidates } = await bus.call("retrieval", "search", { sub, allowedAccess, topK: cfg.retrievalTopK, rrfK: cfg.rrfK, external: external[si] });
    const { ranked } = await bus.call("rerank", "rerank", { sub, candidates, topN: cfg.retrievalTopK });
    ranked.slice(0, cfg.rerankTopN).forEach((r) => relatedIdx.push(r.idx));
    const top = ranked[0];

    // No-guess gate: an off-domain question needs a near-complete match. Whether the text answers the
    // question is decided sentence by sentence by the maker and again by the checker.
    const gateReason = !top ? "not_in_kb"
      : sub.domainHits === 0 && top.coverage < 0.75 ? "out_of_scope"
      : top.score < cfg.minConfidence ? "low_confidence" : null;
    if (gateReason) {
      sections.push({ question: sub.text, status: "no_answer", reason: gateReason, bullets: [], confidence: top ? top.score : 0 });
      continue;
    }

    let draft;
    let draftMode = "extractive";
    if (generative) {
      try {
        draft = await bus.call("generator", "generate", { question: sub.text, ranked: ranked.slice(0, cfg.rerankTopN) }, { timeoutMs: cfg.llmTimeoutMs + 2000 });
        draftMode = "generative";
        if (draft.usage) { usage.input_tokens += draft.usage.input_tokens; usage.output_tokens += draft.usage.output_tokens; }
      } catch (e) {
        notices.push("Live generation was unavailable, so this answer was assembled directly from the sources.");
        draft = null;
      }
    }
    if (!draft || !draft.bullets.length) {
      draftMode = "extractive";
      draft = await bus.call("composer", "compose", { sub, ranked, maxBullets: cfg.maxBullets, keep: cfg.answerKeep });
    }
    if (draftMode === "generative") mode = "generative";

    const retrievedIdx = candidates.map((c) => c.idx);
    let review = await bus.call("verifier", "check", { sub, bullets: draft.bullets, retrievedIdx, role, mode: draftMode, minClaimSupport: cfg.minClaimSupport, minEvidence: cfg.citeMinEvidence });
    for (let i = 0; i < cfg.checkerMaxRevisions && review.verdict === "revise"; i++) {
      const exclude = new Set(review.rejected.filter((r) => r.lineIdx >= 0).map((r) => `${r.chunkIdx}:${r.lineIdx}`));
      const redraft = await bus.call("composer", "compose", { sub, ranked, maxBullets: cfg.maxBullets, keep: cfg.answerKeep, exclude });
      const again = await bus.call("verifier", "check", { sub, bullets: redraft.bullets, retrievedIdx, role, mode: "extractive", minEvidence: cfg.citeMinEvidence });
      if (again.approved.length >= review.approved.length) { review = again; draftMode = "extractive"; }
      else break;
    }
    if (review.verdict === "reject") {
      sections.push({ question: sub.text, status: "no_answer", reason: "not_in_kb", bullets: [], confidence: top.score, rejected: review.rejected.length });
      continue;
    }
    sections.push({ question: sub.text, status: "answered", bullets: review.approved, confidence: confidenceOf(ranked.find((r) => r.idx === review.approved[0].chunkIdx).score, review.approved), rejected: review.rejected.length });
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
        section: c.heading, paras: c.ref, docRef: d.ref, url: d.url, issued: d.issued, updated: d.updated, status: d.status, withdrawnOn: d.withdrawnOn || undefined, replacedBy: d.replacedBy || undefined,
        evidence: c.evidence, lastVerified: d.lastVerified, snippet: c.lines.slice(0, 2).join(" "), corpus: Boolean(d.corpus), verification: d.verification,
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
  const withdrawn = citations.filter((c) => c.status === "withdrawn");
  if (withdrawn.length) notices.push(`Withdrawn by the publisher, shown for reference only: ${[...new Set(withdrawn.map((c) => c.short))].join(", ")}.${[...new Set(withdrawn.map((c) => c.replacedBy).filter(Boolean))].map((x) => ` Replaced by: ${x}.`).join("") || " Check the source for what replaced it."}`);
  if (citations.some((c) => c.corpus)) notices.push("Some passages come from the full source corpus: text is quoted word for word from the publisher's page by an automated pipeline, with the paragraph reference shown. Open the source to read it in context.");
  if (stale.length) notices.push(`Some cited sources were last verified more than ${cfg.staleAfterDays} days ago: ${[...new Set(stale.map((c) => c.short))].join(", ")}.`);
  if (citations.some((c) => c.issued < "2025-11-28" && c.issuer === "Reserve Bank of India" && c.docType === "circular")) notices.push("Some cited circulars predate RBI's November 28, 2025 consolidation into entity-wise Master Directions; paragraph numbers may have moved.");

  if (reason === "out_of_scope") relatedIdx.length = 0; // nothing is close to a question about something else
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
    ...base, terms: shortForms(kb.ontology, outSections), mode, status, reason, message: reason ? NO_ANSWER_MESSAGE[reason] : undefined,
    sections: outSections, citations, evidence, notices, related, usage: mode === "generative" ? usage : undefined,
  }, bus);
}

/** Short forms used in the points, spelled out for readers who don't know them. */
function shortForms(ontology, sections) {
  const seen = new Set(sections.flatMap((s) => s.bullets).flatMap((b) => b.text.match(/\b[A-Z][A-Za-z]*[A-Z]\b/g) || []).filter((w) => Object.hasOwn(ontology.acronyms, w.toLowerCase())));
  return [...seen].slice(0, 6).map((short) => ({ short, long: ontology.acronyms[short.toLowerCase()] }));
}

function finish(answer, bus) {
  if (answer.status === "no_answer" && !answer.message) answer.message = NO_ANSWER_MESSAGE[answer.reason] || NO_ANSWER_MESSAGE.not_in_kb;
  answer.steps = bus.spans.map((s) => ({ agent: s.service, step: s.method, ms: s.ms, ok: s.ok }));
  return answer;
}
