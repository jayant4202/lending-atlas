// Maker agent (extractive composer). Builds the answer ONLY from sentences that exist in the retrieved
// chunks: it selects and orders them, it never writes new text, and it costs no model tokens. A sentence is
// chosen only if it answers the question asked (services/focus.js), so a true sentence about a neighbouring
// case is left out. If none qualifies the draft is empty and the workflow says "not covered".
//
// Output per sub-question: bullets [{ text, chunkIdx, lineIdx, evidence, score }], the most direct source first.

import { makeFocus } from "./focus.js";

export function makeComposerService(kb) {
  const focus = makeFocus(kb.ontology), docById = new Map(kb.docs.map((d) => [d.id, d]));
  return {
    /** @param {{ sub, ranked, maxBullets, keep?: number, exclude?: Set<string> }} p  keep: how close to the best a sentence must score; exclude: "idx:line" keys the checker rejected */
    compose({ sub, ranked, maxBullets, keep: closeness = 0.8, exclude = new Set() }) {
      const asked = sub.asked || focus.question(sub.text, { groups: sub.groups });
      let fits = [];
      ranked.forEach((r, rank) => {
        const c = kb.chunks[r.idx], doc = docById.get(c.docId);
        c.lines.forEach((text, li) => {
          if (exclude.has(`${r.idx}:${li}`)) return;
          const j = focus.judge(asked, { line: text, heading: c.heading, doc });
          if (j.ok) fits.push({ j, old: doc.status !== "in-force", text, chunkIdx: r.idx, lineIdx: li, evidence: c.evidence, score: Number(j.score.toFixed(3)), rank });
        });
      });
      if (!fits.length) return { bullets: [] };
      // Where some sentences answer more directly than others, only those are kept.
      const direct = fits.some((f) => f.j.named);
      for (const k of direct ? ["band", "named", "main"] : ["band", "kin", "rest", "main"]) if (fits.some((f) => f.j[k])) fits = fits.filter((f) => f.j[k]);
      const best = Math.max(...fits.map((f) => f.score));
      const near = fits.filter((f) => f.score >= best * closeness);
      // A rule no longer in force is shown, with a warning, only when it answers as well as those that are, under a heading about the thing asked.
      const current = Math.max(0, ...near.filter((f) => !f.old).map((f) => f.score));
      const keep = near.filter((f) => !f.old || !current || (f.score >= current && f.j.about)).sort((a, b) => b.score - a.score || a.rank - b.rank || a.lineIdx - b.lineIdx).slice(0, maxBullets);
      const first = new Map(); // passages in order of their best sentence, sentences in the source's own order
      for (const f of keep) if (!first.has(f.chunkIdx)) first.set(f.chunkIdx, first.size);
      keep.sort((a, b) => first.get(a.chunkIdx) - first.get(b.chunkIdx) || a.lineIdx - b.lineIdx);
      return { bullets: keep.map(({ rank, j, old, ...b }) => b) };
    },
  };
}
