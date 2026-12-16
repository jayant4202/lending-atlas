// Document frequency of the corpus's common words, for the corpus agent's query relaxation (corpus_term).
// Counted with the same SQLite FTS5 tokenizer D1 uses (porter unicode61), so "banks" and "banking" share
// the count of their stem. Only words above the threshold are kept: any word not listed is rare.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { words, isStopWord } from "../../src/lib/text.js";

const MIGRATION = fileURLToPath(new URL("../../migrations/0002_corpus.sql", import.meta.url));
const SAFE = /^[\p{L}\p{N}]{2,40}$/u;
const round2 = (n) => { const p = 10 ** Math.max(0, String(Math.round(n)).length - 2); return Math.round(n / p) * p; };

/**
 * @param {Iterable<{heading:string, body:string}>} texts distinct passages (scripts/corpus/texts.mjs)
 * @param {{share?:number, minDf?:number, candidates?:number}} o keep words in more than max(share × passages, minDf) passages
 * @returns {{passages:number, threshold:number, terms:Array<[string, number]>}} df rounded to 2 significant digits, so refreshes rewrite few rows
 */
export function commonTerms(texts, { share = 0.02, minDf = 50, candidates = 5000 } = {}) {
  const list = [...texts];
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(MIGRATION, "utf8"));
  const ins = db.prepare("INSERT INTO corpus_text (rowid, hash, heading, body, refs, rev) VALUES (?, ?, ?, ?, '[]', '')");
  const freq = new Map();
  db.exec("BEGIN");
  list.forEach((t, i) => {
    ins.run(i + 1, String(i), t.heading, t.body);
    for (const w of new Set(words(`${t.heading} ${t.body}`).map((x) => x.toLowerCase()))) if (SAFE.test(w) && !isStopWord(w)) freq.set(w, (freq.get(w) || 0) + 1);
  });
  db.exec("COMMIT");
  const threshold = Math.max(Math.round(share * list.length), minDf);
  const count = db.prepare("SELECT COUNT(*) AS n FROM corpus_fts WHERE corpus_fts MATCH ?");
  const terms = [];
  // A word's stem count is at least its own count, so words rarer than the threshold on their own are
  // checked too (their stem may be common); the candidate cap bounds the work.
  for (const [w] of [...freq].sort((a, b) => b[1] - a[1]).slice(0, candidates)) {
    const n = count.get(`"${w}"`).n;
    if (n > threshold) terms.push([w, round2(n)]);
  }
  db.close();
  terms.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { passages: list.length, threshold, terms };
}
