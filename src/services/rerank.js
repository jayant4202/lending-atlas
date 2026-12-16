// Reranker agent. Re-scores the fused candidates with features a first-pass retriever cannot see,
// in the spirit of a cross-encoder: it looks at the query and the chunk together.
//   coverage  share of the user's own concepts present in the chunk (an expansion counts for its word)
//   fused     reciprocal-rank-fusion score, normalised to the best candidate
//   heading   share of concepts in the section heading (strong signal of topicality)
//   phrase    adjacent query words appearing adjacently in the chunk
//   product   the chunk is tagged with a product the question names
// The weights are configurable and were tuned on eval/golden.json (docs/product/PROMPT-EVALUATION.md).

import { tokenize, bigrams } from "../lib/text.js";

export const DEFAULT_WEIGHTS = Object.freeze({ coverage: 0.5, fused: 0.25, heading: 0.12, phrase: 0.08, product: 0.05 });

export function makeRerankService(kb, weights = DEFAULT_WEIGHTS) {
  const docById = new Map(kb.docs.map((d) => [d.id, d]));
  const cache = new Map();
  function chunkFeatures(idx) {
    let f = cache.get(idx);
    if (!f) {
      const c = kb.chunks[idx];
      const d = docById.get(c.docId);
      const body = tokenize(c.lines.join(" "));
      const ctx = tokenize(`${c.heading} ${d.title} ${d.short} ${c.topics.join(" ").replace(/-/g, " ")}`);
      f = { all: new Set([...body, ...ctx]), heading: new Set(tokenize(`${c.heading} ${d.short}`)), bigrams: new Set(bigrams(body)) };
      cache.set(idx, f);
    }
    return f;
  }

  const covered = (g, set) => set.has(g.t) || g.alts.some((alt) => alt.length && alt.every((x) => set.has(x)));

  return {
    rerank({ sub, candidates, topN }) {
      const groups = sub.groups.filter((g) => !g.numeric);
      const denom = Math.max(1, groups.length);
      const maxRrf = Math.max(...candidates.map((c) => c.rrf), 1e-9);
      const qBigrams = bigrams(sub.groups.map((g) => g.t));
      const focusGroups = groups.filter((g) => g.focus);
      const scored = candidates.map((cand) => {
        const f = chunkFeatures(cand.idx);
        const c = kb.chunks[cand.idx];
        const entityOk = Boolean(sub.entity && c.entities?.includes(sub.entity));
        const cov = (g, set) => covered(g, set) || (entityOk && g.entityTerm);
        const coverage = groups.filter((g) => cov(g, f.all)).length / denom;
        const heading = groups.filter((g) => covered(g, f.heading)).length / denom;
        const phrase = qBigrams.length ? qBigrams.filter((b) => f.bigrams.has(b)).length / qBigrams.length : 0;
        // Product match counts fully for focused documents and weakly for broad ones tagged with many products.
        const product = sub.products.length && sub.products.some((p) => c.products.includes(p)) ? (c.products.length <= 3 ? 1 : 0.3) : 0;
        const fused = cand.rrf / maxRrf;
        // A withdrawn document may still be retrieved (the presenter warns), but in-force text ranks first.
        const d = docById.get(c.docId);
        // Follow-ups: the new words must be covered too, not only the earlier question's.
        const focus = focusGroups.length ? focusGroups.filter((g) => cov(g, f.all)).length / focusGroups.length : 1;
        // A named institution type: entity-specific text for another type ranks lower.
        const entityMismatch = sub.entity && d?.entities?.length && !d.entities.includes(sub.entity);
        const score = (weights.coverage * coverage + weights.fused * fused + weights.heading * heading + weights.phrase * phrase + weights.product * product)
          * (d?.status === "withdrawn" ? 0.7 : 1) * (0.7 + 0.3 * focus) * (entityMismatch ? 0.8 : 1);
        return { ...cand, chunkId: c.id, docId: c.docId, coverage, heading, phrase, product, fused, score: Number(score.toFixed(4)) };
      });
      scored.sort((a, b) => b.score - a.score || b.rrf - a.rrf);
      return { ranked: scored.slice(0, topN), considered: scored.length };
    },
  };
}
