// Checker agent. Independently verifies the maker's draft before anything reaches the visitor.
// A bullet is released only if ALL of these hold (enforced in code, not by prompt):
//   1. citation: it points at a chunk that retrieval actually returned for this question
//   2. access:   the caller's role may read the cited document (second RBAC check)
//   3. grounding: extractive mode — the text is verbatim one of the chunk's sentences;
//                generative mode — enough of its content words and ALL of its numbers are in the chunk
//   4. evidence: the source section carries a valid evidence label at or above the citation floor
//                (CITE_MIN_EVIDENCE, default "sourced": only text checked against the regulator is cited)
//   5. relevance: it shares at least one of the question's concepts
// The checker then decides the answer-level verdict: approved, revise (ask the maker again without
// the rejected lines) or reject (fall back to "not in the knowledge base").

import { tokenize, canonical, numbersIn } from "../lib/text.js";

const EVIDENCE_RANK = { uncertain: 0, sourced: 1, tested: 2 };

export function supportScore(claim, sourceText) {
  const c = tokenize(claim);
  if (!c.length) return 0;
  const src = new Set(tokenize(sourceText));
  return c.filter((t) => src.has(t)).length / c.length;
}

export function makeVerifierService(kb, policy) {
  const docById = new Map(kb.docs.map((d) => [d.id, d]));
  return {
    check({ sub, bullets, retrievedIdx, role, mode = "extractive", minClaimSupport = 0.6, minEvidence = "sourced" }) {
      const floor = EVIDENCE_RANK[minEvidence] ?? EVIDENCE_RANK.sourced;
      const allowedIdx = new Set(retrievedIdx);
      const approved = [];
      const rejected = [];
      for (const b of bullets) {
        const chunk = kb.chunks[b.chunkIdx];
        const doc = chunk && docById.get(chunk.docId);
        let reason = null;
        if (!chunk || !allowedIdx.has(b.chunkIdx)) reason = "citation_not_retrieved";
        else if (!policy.canRead({ role, access: doc.access })) reason = "access_denied";
        else if (!(chunk.evidence in EVIDENCE_RANK)) reason = "missing_evidence_label";
        // Public text must meet the floor; internal documents are governed by their owners (same rule as the build).
        else if (doc.access === "public" && EVIDENCE_RANK[chunk.evidence] < floor) reason = "below_evidence_floor";
        else if (mode === "extractive") {
          const verbatim = chunk.lines.some((l) => canonical(l) === canonical(b.text));
          if (!verbatim) reason = "not_verbatim";
        } else {
          const source = chunk.lines.join(" ");
          const nums = numbersIn(b.text);
          const srcNums = new Set(numbersIn(source));
          if (nums.some((n) => !srcNums.has(n))) reason = "number_not_in_source";
          else if (supportScore(b.text, source) < minClaimSupport) reason = "unsupported_claim";
        }
        if (!reason) {
          const set = new Set(tokenize(b.text));
          const relevant = sub.groups.some((g) => set.has(g.t) || g.alts.some((alt) => alt.length && alt.every((x) => set.has(x))));
          if (!relevant) reason = "off_topic";
        }
        if (reason) rejected.push({ chunkIdx: b.chunkIdx, lineIdx: b.lineIdx, reason });
        else approved.push(b);
      }
      const verdict = approved.length === 0 ? "reject" : rejected.length > approved.length ? "revise" : "approve";
      return { verdict, approved, rejected };
    },
  };
}
