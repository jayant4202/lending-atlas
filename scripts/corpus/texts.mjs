// Turns per-document passages (corpus-build/chunks.ndjson) into distinct-text rows for D1's
// corpus_text table: each verbatim passage once, with every document and paragraph it appears in.
// Shared by the loader and the test fixture so both write exactly the same shape.
import crypto from "node:crypto";

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** Stable 52-bit integer rowid for a text hash (fits a JS number and an SQLite INTEGER). */
export const rowidOf = (hash) => Number.parseInt(sha(`t|${hash}`).slice(0, 13), 16);

/**
 * @param {Iterable<{doc_id:string, seq:number, para?:string, chapter?:string, heading:string, lines:string[], body?:string, text_hash:string}>} chunks
 * @returns {Map<string, {rowid:number, hash:string, heading:string, body:string, refs:Array, rev:string}>}
 */
export function toTexts(chunks) {
  const texts = new Map();
  const rowids = new Map();
  for (const c of chunks) {
    let t = texts.get(c.text_hash);
    if (!t) {
      const rowid = rowidOf(c.text_hash);
      if (rowids.has(rowid) && rowids.get(rowid) !== c.text_hash) throw new Error(`rowid collision: ${c.text_hash} vs ${rowids.get(rowid)}`);
      rowids.set(rowid, c.text_hash);
      t = { rowid, hash: c.text_hash, heading: c.heading || "", body: c.lines.join("\n"), refs: [] };
      texts.set(c.text_hash, t);
    }
    t.refs.push([c.doc_id, c.seq, c.para ?? null, c.chapter ?? null]);
  }
  for (const t of texts.values()) {
    t.refs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
    t.rev = sha(JSON.stringify([t.heading, t.body, t.refs])).slice(0, 16);
  }
  return texts;
}
