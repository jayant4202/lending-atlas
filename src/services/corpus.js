// Corpus agent: full-text search (SQLite FTS5, BM25 ranking) over the source corpus in D1.
//
// The curated knowledge index ships inside the Worker; the corpus (every Master Direction,
// notification and, later, payment-network circular) is too large for that, so it lives in D1 and
// is searched per question. Results join the request's own view of the index (see overlayKb in
// services/index.js), so the same reranker, maker and checker handle them: corpus text is still
// cited only verbatim, with its paragraph reference, and only from documents that are in force.
//
// Entity-wise directions repeat the same paragraph for banks, NBFCs, co-operative banks and so on.
// Identical paragraphs (same text hash) collapse to one candidate, preferring the entity type the
// question names, so a single rule doesn't crowd out every other source.

import { isStopWord } from "../lib/text.js";

const ENTITY_HINTS = [
  [/\bnbfcs?\b|non[- ]banking/i, "Non-Banking Financial Companies"],
  [/small finance bank/i, "Small Finance Banks"],
  [/payments? bank/i, "Payments Banks"],
  [/urban co-?op|\bucbs?\b/i, "Urban Co-operative Banks"],
  [/rural co-?op|state co-?op|district central/i, "Rural Co-operative Banks"],
  [/regional rural|\brrbs?\b/i, "Regional Rural Banks"],
  [/local area bank/i, "Local Area Banks"],
  [/\baifis?\b|all india financial/i, "All India Financial Institutions"],
  [/asset reconstruction|\barcs?\b/i, "Asset Reconstruction Companies"],
  [/credit information compan|\bcics?\b/i, "Credit Information Companies"],
  [/payment system operator|non-bank (pso|payment)/i, "Payment System Operators"],
  [/\b(scheduled |commercial )?banks?\b/i, "Commercial Banks"], // last: the specific bank types above win
];
const DEFAULT_ENTITY = "Commercial Banks";
/** The institution type a question names, if any (e.g. "NBFCs" → Non-Banking Financial Companies). */
export const entityIn = (text) => ENTITY_HINTS.find(([re]) => re.test(text))?.[1] || null;
const SAFE = /^[\p{L}\p{N}]{2,40}$/u;
const parse = (s, d = []) => { try { return JSON.parse(s); } catch { return d; } };

/**
 * Search concepts of a planned sub-question: per planner group, the question's word plus its single-word
 * synonyms and multi-word synonyms as phrases. Entity words (handled by the documents' entity tags) and
 * numbers (rarely written the same way) are left to the reranker.
 */
// Words that shape a question but are not what the answer contains ("how often", "what do the rules say"),
// and units that travel with numbers. Required in an AND they would hide the passage that answers.
const ASKING = new Set("often say says said tell explain describe mean means meaning define rule rules norm norms guideline guidelines provision provisions regulation regulations rbi please kindly detail details list rs inr lakh lakhs crore crores per cent percent".split(" "));

export function termGroups(sub) {
  const out = [];
  const seen = new Set();
  for (const g of sub.groups || []) {
    if (g.entityTerm || g.numeric) continue;
    const alts = new Set();
    const w = String(g.w || "").toLowerCase();
    if (ASKING.has(w)) continue;
    if (SAFE.test(w) && !isStopWord(w)) alts.add(w);
    for (const alt of g.alts || []) {
      const ws = alt.map((x) => String(x).toLowerCase());
      if (!ws.every((x) => SAFE.test(x))) continue;
      if (ws.length === 1 && ws[0].length > 2 && !isStopWord(ws[0])) alts.add(ws[0]);
      else if (ws.length > 1 && ws.length <= 4) alts.add(ws.join(" "));
    }
    const key = [...alts].sort().join("|");
    if (!alts.size || seen.has(key)) continue;
    seen.add(key);
    out.push({ terms: [...alts].slice(0, 6), own: alts.has(w) ? w : null });
  }
  return out.slice(0, 8);
}

const quote = (t) => `"${t}"`;
const anyOf = (terms) => (terms.length === 1 ? quote(terms[0]) : `(${terms.map(quote).join(" OR ")})`);

/**
 * FTS5 queries from strictest to loosest. D1 counts rows read (5 million a day free), and ranking an OR of common words scores
 * every passage containing any of them (25,000 for a broad question), so: first every concept (AND), then
 * drop the most common concept, one at a time; last, any of the rare words. A query made only of common
 * words is never run on its own.
 * @param {Array<{terms:string[]}>} groups from termGroups
 * @param {(word:string) => number} dfOf passages containing the word (0 = rare: not in corpus_term)
 */
export function ftsPlan(groups, dfOf, { maxDrops = 4 } = {}) {
  const termDf = (t) => Math.min(...t.split(" ").map((w) => dfOf(w)));
  // A concept is as common as the question's own word: a common synonym ("customer" for KYC) mustn't make
  // a rare, decisive word the first to go.
  const scored = groups.map((g) => ({ ...g, df: g.own ? termDf(g.own) : Math.max(...g.terms.map(termDf)) })).sort((a, b) => b.df - a.df);
  const plan = [];
  for (let i = 0; i <= Math.min(maxDrops, scored.length - 1); i++) {
    const rest = scored.slice(i);
    if (rest.every((g) => g.df > 0) && rest.length < 2) break;
    plan.push(rest.map((g) => anyOf(g.terms)).join(" AND "));
  }
  const rare = [...new Set(scored.flatMap((g) => g.terms.filter((t) => termDf(t) === 0)))].slice(0, 16);
  const loose = rare.length ? rare.map(quote).join(" OR ") : null;
  if (loose && !plan.includes(loose)) plan.push(loose);
  return plan;
}

export function makeCorpusService(db, cfg = {}) {
  const limit = cfg.corpusTopK || 8;
  const scan = Math.max(limit * 6, 60); // distinct passages; status and entity are applied after the catalogue read
  const minHits = cfg.corpusMinHits || 6; // stop relaxing once a query finds this many passages
  return {
    async stats() {
      const r = await db.prepare("SELECT COUNT(*) AS docs, COALESCE(SUM(chunk_count), 0) AS chunks, SUM(CASE WHEN status = 'in-force' THEN 1 ELSE 0 END) AS inForce, MAX(verified_on) AS verifiedOn FROM corpus_doc WHERE indexed = 1").first();
      return { docs: Number(r?.docs || 0), chunks: Number(r?.chunks || 0), inForce: Number(r?.inForce || 0), verifiedOn: r?.verifiedOn || null };
    },

    /**
     * @param {{ subs: Array<{text:string, groups:Array}>, includeDrafts?: boolean }} p
     * @returns {{ docs: object[], chunks: object[], perSub: string[][] }}
     */
    async search({ subs, includeDrafts = false }) {
      // 1. FTS over distinct passages. 2. One catalogue read for every document those passages appear
      //    in. 3. Per passage, the best occurrence: an allowed status, preferring the institution type
      //    the question names (default Commercial Banks).
      const perSub = [];
      const hits = [];
      const docIds = new Set();
      const groupsOf = subs.map(termGroups);
      const vocab = [...new Set(groupsOf.flat().flatMap((g) => g.terms.flatMap((t) => t.split(" "))))];
      const df = new Map(vocab.length ? ((await db.prepare("SELECT term, df FROM corpus_term WHERE term IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(vocab)).all()).results || []).map((r) => [r.term, Number(r.df)]) : []);
      const ftsStmt = db.prepare(
        `SELECT t.hash, t.heading, t.body, t.refs, bm25(corpus_fts, 2.0, 1.0) AS rank
           FROM corpus_fts JOIN corpus_text t ON t.rowid = corpus_fts.rowid
          WHERE corpus_fts MATCH ?1 ORDER BY rank LIMIT ?2`);
      for (const groups of groupsOf) {
        const plan = ftsPlan(groups, (w) => df.get(w) || 0);
        if (!plan.length) { hits.push(null); continue; }
        const rows = [];
        const seen = new Set();
        for (const [tier, match] of plan.entries()) {
          for (const r of (await ftsStmt.bind(match, scan).all()).results || []) if (!seen.has(r.hash)) { seen.add(r.hash); rows.push({ ...r, tier }); }
          if (rows.length >= minHits) break;
        }
        for (const r of rows) { r.refs = parse(r.refs); for (const ref of r.refs) docIds.add(ref[0]); }
        hits.push(rows);
      }
      if (!docIds.size) return { docs: [], chunks: [], perSub: subs.map(() => []) };
      const docRows = (await db.prepare("SELECT * FROM corpus_doc WHERE indexed = 1 AND id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify([...docIds])).all()).results || [];
      const docById = new Map(docRows.map((d) => [d.id, { ...d, ents: parse(d.entities) }]));

      const chunkRows = new Map();
      const usedDocs = new Set();
      subs.forEach((sub, i) => {
        const rows = hits[i];
        if (!rows) { perSub.push([]); return; }
        const statuses = includeDrafts || /\bdraft\b/i.test(sub.text) ? new Set(["in-force", "draft"]) : new Set(["in-force"]);
        const want = ENTITY_HINTS.find(([re]) => re.test(sub.text))?.[1] || DEFAULT_ENTITY;
        const picked = [];
        for (const r of rows) {
          let best = null;
          for (const [docId, seq, para, chapter] of r.refs) {
            const d = docById.get(docId);
            if (!d || !statuses.has(d.status)) continue;
            const fits = d.ents.includes(want);
            const issued = String(d.issued_on || "");
            if (!best || (fits && !best.fits) || (fits === best.fits && issued > best.issued)) best = { docId, seq, para, chapter, fits, issued };
          }
          if (best) picked.push({ ...best, hash: r.hash, heading: r.heading, lines: String(r.body).split("\n"), rank: r.rank, tier: r.tier, id: `${best.docId}#${best.seq}` });
        }
        // bm25() is negative (lower is better): text for the named institution type gets a 30% boost, not a
        // blanket win, so a passage that only mentions the entity can't outrank the one that answers.
        // Stricter queries first (their bm25 scores aren't comparable with a looser query's).
        picked.sort((a, b) => a.tier - b.tier || a.rank * (a.fits ? 1.3 : 1) - b.rank * (b.fits ? 1.3 : 1));
        const top = picked.slice(0, limit);
        for (const p of top) { chunkRows.set(p.id, p); usedDocs.add(p.docId); }
        perSub.push(top.map((p) => p.id));
      });
      const docs = [...usedDocs].map((id) => docById.get(id)).map((d) => ({
        id: d.id, title: d.title, short: d.short || d.title, issuer: d.issuer, docType: d.doc_type, ref: d.ref || d.dept_ref, url: d.url,
        issued: d.issued_on, updated: d.updated_on, status: d.status, withdrawnOn: d.withdrawn_on, access: "public", evidence: d.evidence, lastVerified: d.verified_on,
        products: parse(d.products), topics: parse(d.topics), entities: d.ents, department: d.department, verification: d.verification, corpus: true,
      }));
      const byId = new Map(docs.map((d) => [d.id, d]));
      const chunks = [...chunkRows.values()].map((p) => {
        const d = byId.get(p.docId);
        return { id: p.id, docId: p.docId, heading: p.heading, ref: p.para, lines: p.lines, access: "public", status: d.status, evidence: d.evidence || "sourced", products: d.products, topics: d.topics, entities: d.entities, corpus: true };
      });
      return { docs, chunks, perSub };
    },
  };
}
