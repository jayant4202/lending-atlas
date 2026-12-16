// Loads corpus rows (docs + chunks in the corpus-build/ shape) into a D1 stand-in for tests, through
// the same distinct-text transform the production loader uses.
import { toTexts } from "../../scripts/corpus/texts.mjs";
import { commonTerms } from "../../scripts/corpus/terms.mjs";

export function loadCorpus(db, docs, chunks, { minDf } = {}) {
  const s = db.sqlite;
  const insDoc = s.prepare(`INSERT INTO corpus_doc (id, source, issuer, doc_type, title, short, ref, dept_ref, department, issued_on, updated_on, status, withdrawn_on, url, entities, products, topics, evidence, verification, indexed, chunk_count, content_hash, fetched_at, verified_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insText = s.prepare("INSERT INTO corpus_text (rowid, hash, heading, body, refs, rev) VALUES (?, ?, ?, ?, ?, ?)");
  for (const d of docs) insDoc.run(d.id, d.source, d.issuer, d.doc_type, d.title, d.short ?? null, d.ref ?? null, d.dept_ref ?? null, d.department ?? null, d.issued_on ?? null, d.updated_on ?? null, d.status, d.withdrawn_on ?? null, d.url, JSON.stringify(d.entities || []), JSON.stringify(d.products || []), JSON.stringify(d.topics || []), d.evidence || "sourced", d.verification || "automated-verbatim", d.indexed ?? 1, d.chunk_count ?? 0, d.content_hash || "x", d.fetched_at || 0, d.verified_on || "2026-12-15");
  const texts = toTexts(chunks.map((c) => ({ ...c, text_hash: c.text_hash || c.id })));
  for (const t of texts.values()) insText.run(t.rowid, t.hash, t.heading, t.body, JSON.stringify(t.refs), t.rev);
  const insTerm = s.prepare("INSERT INTO corpus_term (term, df) VALUES (?, ?)");
  for (const [term, df] of commonTerms(texts.values(), minDf != null ? { minDf } : {}).terms) insTerm.run(term, df);
}
