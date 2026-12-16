// Retrieval agent: hybrid search over the knowledge index.
//   - Keyword leg: BM25 over the inverted index (exact terms, reference numbers, acronyms).
//   - Semantic leg: cosine similarity on hashed n-gram vectors (no model call, deterministic, free).
//     Model embeddings (Workers AI + Vectorize) are on the roadmap; they slot in behind search().
//   - Corpus leg: when the source corpus is on, D1 full-text (FTS5 BM25) results for the question
//     arrive ranked as `external` and fuse as a third leg (services/corpus.js).
//   - Fusion: Reciprocal Rank Fusion, so no leg's raw score scale dominates.
//   - Access control and freshness filters are applied BEFORE scoring (pre-filter), so a chunk the
//     caller cannot read is never a candidate.

import { hashedVector, cosineSparse } from "../lib/text.js";

const K1 = 1.2;
const B = 0.75;

export function makeRetrievalService(kb) {
  // Postings are flat arrays [chunkIdx, tf, chunkIdx, tf, ...]; keep them as typed arrays for speed.
  const postings = {};
  for (const [t, arr] of Object.entries(kb.postings)) postings[t] = Int32Array.from(arr);

  function bm25(terms, allowed) {
    const scores = new Map();
    for (const { t, w } of terms) {
      const p = postings[t];
      if (!p) continue;
      const idf = kb.idf[t];
      for (let i = 0; i < p.length; i += 2) {
        const idx = p[i];
        if (!allowed(idx)) continue;
        const tf = p[i + 1];
        const len = kb.chunks[idx].len;
        const s = w * idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * len) / kb.avgdl)));
        scores.set(idx, (scores.get(idx) || 0) + s);
      }
    }
    return scores;
  }

  function vectorScores(terms, allowed) {
    const toks = [];
    for (const { t, w } of terms) { toks.push(t); if (w >= 1) toks.push(t); } // original words count double
    const qv = hashedVector(toks, kb.idf, kb.vectorDim);
    const scores = new Map();
    kb.vectors.forEach((vec, idx) => {
      if (!allowed(idx)) return;
      const s = cosineSparse(qv, vec);
      if (s > 0.02) scores.set(idx, s);
    });
    return scores;
  }

  const ranked = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

  return {
    /**
     * @param {{ sub: object, allowedAccess: string[], topK: number, rrfK: number, includeSuperseded?: boolean }} p
     * @returns {{ candidates: Array<{idx:number, bm25:number, vec:number, rrf:number, bm25Rank:number|null, vecRank:number|null}>, provider: string }}
     */
    async search({ sub, allowedAccess, topK, rrfK, includeSuperseded = false, external = [] }) {
      const access = new Set(allowedAccess);
      const allowed = (idx) => {
        const c = kb.chunks[idx];
        return access.has(c.access) && (includeSuperseded || c.status !== "superseded");
      };
      const kw = ranked(bm25(sub.terms, allowed));
      const sem = ranked(vectorScores(sub.terms, allowed));
      const fts = external.filter((idx) => kb.chunks[idx] && allowed(idx)).map((idx, i) => [idx, 1 / (i + 1)]);
      const fused = new Map();
      const add = (list, key) => list.slice(0, topK * 3).forEach(([idx, score], rank) => {
        const e = fused.get(idx) || { idx, bm25: 0, vec: 0, fts: 0, rrf: 0, bm25Rank: null, vecRank: null, ftsRank: null };
        e[key] = score;
        e[`${key === "bm25" ? "bm25" : key === "vec" ? "vec" : "fts"}Rank`] = rank + 1;
        e.rrf += 1 / (rrfK + rank + 1);
        fused.set(idx, e);
      });
      add(kw, "bm25");
      add(sem, "vec");
      add(fts, "fts");
      const candidates = [...fused.values()].sort((a, b) => b.rrf - a.rrf).slice(0, topK);
      return { candidates, provider: fts.length ? "bm25+hashed-vector+fts5" : "bm25+hashed-vector" };
    },
  };
}
