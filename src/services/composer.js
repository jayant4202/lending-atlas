// Maker agent (extractive composer). Builds the answer ONLY from sentences that exist in the
// retrieved chunks: it selects and orders them, it never writes new text. That makes the
// default mode hallucination-free by construction and costs zero model tokens. The checker still
// verifies every bullet, so a bug here cannot leak unsupported text.
//
// Output per sub-question: bullets [{ text, chunkIdx, lineIdx, evidence }] in source order.

import { tokenize } from "../lib/text.js";

export function makeComposerService(kb) {
  const lineTokens = new Map();
  const toks = (idx, li) => {
    const key = idx * 100 + li;
    let s = lineTokens.get(key);
    if (!s) { s = new Set(tokenize(kb.chunks[idx].lines[li])); lineTokens.set(key, s); }
    return s;
  };
  const covered = (g, set) => set.has(g.t) || g.alts.some((alt) => alt.length && alt.every((x) => set.has(x)));

  return {
    /**
     * @param {{ sub, ranked, maxBullets, exclude?: Set<string> }} p  exclude: "idx:line" keys the checker rejected
     */
    compose({ sub, ranked, maxBullets, exclude = new Set() }) {
      const groups = sub.groups;
      const denom = Math.max(1, groups.filter((g) => !g.numeric).length);
      const lines = [];
      ranked.forEach((r, rank) => {
        const c = kb.chunks[r.idx];
        const entityOk = Boolean(sub.entity && c.entities?.includes(sub.entity));
        c.lines.forEach((text, li) => {
          if (exclude.has(`${r.idx}:${li}`)) return;
          const base = toks(r.idx, li);
          const set = entityOk ? new Set([...base, ...groups.filter((g) => g.entityTerm).map((g) => g.t)]) : base;
          const hits = groups.filter((g) => !g.numeric && covered(g, set)).length;
          const numHit = groups.some((g) => g.numeric && set.has(g.t)) ? 0.15 : 0;
          const focusN = groups.filter((g) => g.focus).length;
          const focusHit = focusN ? (groups.filter((g) => g.focus && (set.has(g.t) || g.alts.some((alt) => alt.length && alt.every((x) => set.has(x))))).length / focusN) * 0.3 : 0;
          // Relevance of the line, discounted by the chunk's rank and helped by the chunk's own score.
          const score = (hits / denom + numHit + focusHit) * (1 - rank * 0.12) + r.score * 0.35;
          lines.push({ idx: r.idx, li, text, hits, score, rank, evidence: c.evidence });
        });
      });
      if (!lines.length) return { bullets: [] };
      const best = Math.max(...lines.map((l) => l.score));
      // Keep lines close to the best one; always keep the best line of the top chunk.
      let keep = lines.filter((l) => (l.hits > 0 && l.score >= best * 0.62) || (l.rank === 0 && l.hits > 0 && l.score >= best * 0.5));
      keep.sort((a, b) => b.score - a.score);
      keep = keep.slice(0, maxBullets);
      // Present in reading order: by chunk rank, then by position in the source section.
      keep.sort((a, b) => a.rank - b.rank || a.li - b.li);
      return { bullets: keep.map((l) => ({ text: l.text, chunkIdx: l.idx, lineIdx: l.li, evidence: l.evidence, score: Number(l.score.toFixed(3)) })) };
    },
  };
}
