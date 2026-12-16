#!/usr/bin/env node
// Loads corpus-build/ into D1, incrementally and within a daily write budget.
//
//   node scripts/corpus/load.mjs --local [--persist-to .wrangler/dev]   # local dev / e2e database
//   node scripts/corpus/load.mjs --remote --yes                          # production (the owner runs this)
//   node scripts/corpus/load.mjs --sql-only                              # only write corpus-build/load.sql
//   --max-rows N    cap on D1 rows written by this run.
//
// Free-plan budget (remote): D1 allows CORPUS_D1_DAILY_ROWS (100,000) rows written a day per account. Before
// writing, the loader asks D1 how many rows were written in the last 24 hours (`wrangler d1 info`, read-only)
// and uses only what is left after CORPUS_APP_RESERVE_ROWS (15,000) for the live app, capped by
// CORPUS_REMOTE_MAX_ROWS (85,000). If D1 can't be asked, it falls back to a local ledger of its own runs and
// a 50,000 cap. After a run it measures the real cost per passage and uses that next time
// (corpus-build/load-ledger.json). When the budget is used, the rest waits for the next run. Nothing is paid for.
//
// Layout (migrations/0002_corpus.sql): one corpus_doc row per document, one corpus_text row per DISTINCT
// passage with every place it appears in `refs`. Only what changed is written: new passages are inserted,
// passages whose places changed get a one-row update (no re-indexing), and passages no longer in the build
// are deleted. Documents are loaded newest first; a document waits until all its new passages fit.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { toTexts } from "./texts.mjs";

const OUT = process.env.CORPUS_OUT_DIR || "corpus-build";
const args = process.argv.slice(2);
const remote = args.includes("--remote");
const sqlOnly = args.includes("--sql-only");
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const persist = opt("--persist-to");
const clampInt = (v, lo, hi, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
if (remote && !args.includes("--yes")) { console.error("Refusing to write to the production database without --yes."); process.exit(2); }

// Estimated rows written per operation (row + full-text index entries), with a safety margin over what
// SQLite's shadow tables show locally (D1 also counts index pages rewritten during merges). See SETUP.
const today = new Date().toISOString().slice(0, 10); // D1 daily limits reset at 00:00 UTC
const ledgerFile = path.join(OUT, "load-ledger.json");
const ledger = fs.existsSync(ledgerFile) ? JSON.parse(fs.readFileSync(ledgerFile, "utf8")) : {};
const target = remote ? "remote" : `local:${persist || "default"}`;
const measuredCost = Number(ledger[target]?.rowsPerText) || 0;
// Measured locally: 8.65 rows per passage with 32,000-byte index pages; 9 leaves a margin. A figure measured
// on production after the first run replaces it.
const COST = { textInsert: measuredCost || clampInt(process.env.CORPUS_ROWS_PER_TEXT, 1, 50, 9), textUpdate: 1, textDelete: 9, docWrite: 2, docDelete: 1 };

const docs = JSON.parse(fs.readFileSync(path.join(OUT, "docs.json"), "utf8"));
const indexedIds = new Set(docs.filter((d) => d.indexed !== 0).map((d) => d.id));
// Text of catalogue-only documents (indexed = 0, e.g. withdrawn) is never searched, so it is never written.
const chunks = fs.readFileSync(path.join(OUT, "chunks.ndjson"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => indexedIds.has(c.doc_id));
const texts = toTexts(chunks);
const textsOfDoc = new Map();
for (const t of texts.values()) for (const [docId] of t.refs) (textsOfDoc.get(docId) || textsOfDoc.set(docId, new Set()).get(docId)).add(t.hash);

const WRANGLER = ["node_modules/wrangler/wrangler-dist/cli.js", "d1", "execute", "lending-atlas", remote ? "--remote" : "--local", ...(persist ? ["--persist-to", persist] : [])];
const run = (argv) => execFileSync(process.env.CORPUS_NODE || "node", argv, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const wrangler = (extra) => run([...WRANGLER, ...extra]);
/** Rows written to the production database in the last 24 hours, from D1 itself (read-only). */
const writtenLast24h = () => { try { const o = run(["node_modules/wrangler/wrangler-dist/cli.js", "d1", "info", "lending-atlas", "--json"]); return Number(JSON.parse(o.slice(o.indexOf("{"))).rows_written_24h); } catch { return NaN; } };

let dayBudget;
let usedToday = 0;
let source;
if (opt("--max-rows") != null) { dayBudget = clampInt(opt("--max-rows"), 1, 1e9, Infinity); source = "--max-rows"; }
else if (!remote) { dayBudget = Infinity; source = "local (no limit)"; }
else {
  const daily = clampInt(process.env.CORPUS_D1_DAILY_ROWS, 1000, 1e9, 100000);
  const reserve = clampInt(process.env.CORPUS_APP_RESERVE_ROWS, 0, 1e9, 15000);
  const cap = clampInt(process.env.CORPUS_REMOTE_MAX_ROWS, 1000, 1e9, 85000);
  usedToday = sqlOnly ? 0 : writtenLast24h();
  if (sqlOnly) { dayBudget = Math.min(cap, daily - reserve); source = "dry run: D1 not asked, assumes nothing written today"; }
  else if (Number.isFinite(usedToday)) { dayBudget = Math.min(cap, daily - reserve); source = `D1 reports ${usedToday} rows written in the last 24 h; ${reserve} kept for the app`; }
  else { usedToday = ledger[target]?.date === today ? ledger[target].rows : 0; dayBudget = Math.min(cap, 50000); source = "D1 usage unavailable: local ledger and a 50,000 cap"; }
}
let budget = Math.max(0, dayBudget - usedToday);

const readRows = (q) => { const out = wrangler(["--json", "--command", q]); return JSON.parse(out.slice(out.indexOf("[")))[0]?.results || []; };

let existingDocs = new Map();
let existingTexts = new Map();
let existingTerms = new Map();
if (!sqlOnly) {
  try {
    existingDocs = new Map(readRows("SELECT id, content_hash FROM corpus_doc").map((r) => [r.id, r.content_hash]));
    existingTexts = new Map(readRows("SELECT hash, rev FROM corpus_text").map((r) => [r.hash, r.rev]));
    existingTerms = new Map(readRows("SELECT term, df FROM corpus_term").map((r) => [r.term, Number(r.df)]));
  } catch (e) {
    console.error("Couldn't read the corpus tables. Apply migrations first (0002_corpus.sql).", String(e.stderr || e.message).slice(0, 400));
    process.exit(1);
  }
}

const q = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const j = (v) => q(JSON.stringify(v ?? []));
const DOC_COLS = ["id", "source", "issuer", "doc_type", "title", "short", "ref", "dept_ref", "department", "issued_on", "updated_on", "status", "withdrawn_on", "url", "entities", "products", "topics", "evidence", "verification", "indexed", "chunk_count", "content_hash", "fetched_at", "verified_on"];
const JSON_COLS = new Set(["entities", "products", "topics"]);
const sql = [];
let rows = 0;
const spend = (n) => { budget -= n; rows += n; };
const stats = { terms: 0, textsInserted: 0, textsUpdated: 0, textsDeleted: 0, docsWritten: 0, docsDeleted: 0, docsDeferred: 0 };

// 1. Cheap housekeeping first: removed documents and passages, and passages whose places changed.
const docIds = new Set(docs.map((d) => d.id));
for (const id of existingDocs.keys()) if (!docIds.has(id) && budget >= COST.docDelete) { sql.push(`DELETE FROM corpus_doc WHERE id = ${q(id)};`); spend(COST.docDelete); stats.docsDeleted++; }
for (const hash of existingTexts.keys()) if (!texts.has(hash) && budget >= COST.textDelete) { sql.push(`DELETE FROM corpus_text WHERE hash = ${q(hash)};`); spend(COST.textDelete); stats.textsDeleted++; }
for (const t of texts.values()) {
  const rev = existingTexts.get(t.hash);
  if (rev && rev !== t.rev && budget >= COST.textUpdate) { sql.push(`UPDATE corpus_text SET refs = ${j(t.refs)}, rev = ${q(t.rev)} WHERE rowid = ${t.rowid};`); spend(COST.textUpdate); stats.textsUpdated++; }
}

// Common-word counts for query relaxation: a few hundred one-row writes, only where a count changed.
const termsFile = path.join(OUT, "terms.json");
if (fs.existsSync(termsFile)) {
  const { terms } = JSON.parse(fs.readFileSync(termsFile, "utf8"));
  const want = new Map(terms);
  for (const [term, df] of want) if (existingTerms.get(term) !== df && budget >= 1) { sql.push(`INSERT OR REPLACE INTO corpus_term (term, df) VALUES (${q(term)}, ${df});`); spend(1); stats.terms++; }
  for (const term of existingTerms.keys()) if (!want.has(term) && budget >= 1) { sql.push(`DELETE FROM corpus_term WHERE term = ${q(term)};`); spend(1); stats.terms++; }
}

// 2. Documents newest first, each with the passages it needs that aren't in D1 yet.
const scheduled = new Set();
const pending = docs.filter((d) => existingDocs.get(d.id) !== d.content_hash).sort((a, b) => String(b.issued_on).localeCompare(String(a.issued_on)));
for (const d of pending) {
  const need = [...(textsOfDoc.get(d.id) || [])].filter((h) => !existingTexts.has(h) && !scheduled.has(h));
  const cost = COST.docWrite + need.length * COST.textInsert;
  if (cost > budget) { stats.docsDeferred++; continue; }
  spend(cost);
  for (const h of need) {
    const t = texts.get(h);
    scheduled.add(h);
    sql.push(`INSERT INTO corpus_text (rowid, hash, heading, body, refs, rev) VALUES (${t.rowid}, ${q(t.hash)}, ${q(t.heading)}, ${q(t.body)}, ${j(t.refs)}, ${q(t.rev)});`);
    stats.textsInserted++;
  }
  // The document row goes last, so a document is listed only once all its passages are in.
  sql.push(`INSERT OR REPLACE INTO corpus_doc (${DOC_COLS.join(", ")}) VALUES (${DOC_COLS.map((c) => (JSON_COLS.has(c) ? j(d[c]) : q(d[c]))).join(", ")});`);
  stats.docsWritten++;
}

fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, "load.sql");
fs.writeFileSync(file, sql.join("\n") + "\n");
const fmt = (x) => Number(x).toLocaleString("en-IN");
console.log(`corpus load (${target}): ${stats.docsWritten} documents written, ${stats.docsDeferred} waiting, ${stats.docsDeleted} removed; passages ${stats.textsInserted} new, ${stats.textsUpdated} updated, ${stats.textsDeleted} removed; ${stats.terms} common-word counts`);
console.log(`  about ${fmt(rows)} D1 rows written (estimate at ${COST.textInsert} per passage${measuredCost ? ", measured" : ""}); budget ${dayBudget === Infinity ? "unlimited" : `${fmt(Math.max(0, dayBudget - usedToday))} of ${fmt(dayBudget)}`} (${source}); ${(fs.statSync(file).size / 1e6).toFixed(1)} MB SQL`);
if (stats.docsDeferred) console.log(`  ${stats.docsDeferred} documents wait for the next run (the budget resets at 00:00 UTC). A document appears only with all its passages.`);
if (sqlOnly || !sql.length) process.exit(0);

const out = wrangler(["--file", file, ...(remote ? ["--yes"] : [])]);
// Measure what the run really cost (D1's own counter) so the next run's estimate is exact.
let rowsPerText = measuredCost || undefined;
if (remote && Number.isFinite(usedToday) && stats.textsInserted >= 500) {
  const after = writtenLast24h();
  if (Number.isFinite(after) && after > usedToday) {
    rowsPerText = Math.max(1, Math.ceil(((after - usedToday) - stats.docsWritten * COST.docWrite - stats.textsUpdated) / stats.textsInserted * 10) / 10);
    console.log(`  measured: ${fmt(after - usedToday)} rows written by this run, ${rowsPerText} per passage`);
  }
}
ledger[target] = { date: today, rows: (ledger[target]?.date === today ? ledger[target].rows : 0) + rows, rowsPerText, at: new Date().toISOString() };
fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
const measured = [...out.matchAll(/rows?[_ ]written["\s:]+(\d+)/gi)].reduce((a, m) => a + Number(m[1]), 0);
process.stdout.write(out.split("\n").slice(-6).join("\n") + "\n");
if (measured) console.log(`  D1 reported ${fmt(measured)} rows written (estimate was ${fmt(rows)}).`);
console.log(stats.docsDeferred ? `✓ corpus partly loaded; run again after 00:00 UTC to continue (${stats.docsDeferred} documents left)` : "✓ corpus fully loaded");
