#!/usr/bin/env node
// Builds the source corpus from the crawl cache (.corpus-cache/) into corpus-build/ (git-ignored):
//   corpus-build/docs.json      one record per document (catalogue: metadata, status, tags, hash)
//   corpus-build/chunks.ndjson  verbatim, paragraph-numbered chunks for full-text search
//   corpus-build/report.json    counts, withdrawn documents, parse failures (for the release record)
// Then `node scripts/corpus/load.mjs` writes them to D1 incrementally (only changed documents).
//
// Evidence: text is extracted verbatim from the publisher's own HTML page, with the paragraph
// numbers the page itself uses, so it is labelled `sourced` with verification `automated-verbatim`.
// A sample is spot-checked by hand each release (docs/engineering/VERIFICATION.md).
// Config (env): CORPUS_CACHE_DIR, CORPUS_OUT_DIR, CORPUS_MAX_LINES (lines per chunk, 2–40, default 8).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseRbiPage, decode, shortTitle } from "./parse-rbi.mjs";
import { tagDocument, entityFromTitle } from "./tags.mjs";
import { toTexts } from "./texts.mjs";
import { commonTerms } from "./terms.mjs";

const CACHE = process.env.CORPUS_CACHE_DIR || ".corpus-cache";
const OUT = process.env.CORPUS_OUT_DIR || "corpus-build";
const MAX_LINES = Math.min(40, Math.max(2, Number(process.env.CORPUS_MAX_LINES) || 8));
const today = new Date().toISOString().slice(0, 10);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const RBI = "https://www.rbi.org.in/Scripts/";

// Master Directions index: department and date per id.
const indexMeta = new Map();
const idxFile = path.join(CACHE, "rbi/md-index.html");
if (fs.existsSync(idxFile)) {
  const s = fs.readFileSync(idxFile, "utf8");
  const re = /<td class="tableheader" colspan="4" align="left"><b>([^<]+)<\/b><\/td>|href=BS_ViewMasDirections\.aspx\?id=(\d+)>\s*([^<]+)<\/a>/g;
  let dept = null, date = null, m;
  while ((m = re.exec(s))) {
    if (m[1]) { if (/^[A-Z][a-z]{2} \d{2}, \d{4}$/.test(m[1].trim())) date = m[1].trim(); else dept = decode(m[1].trim()); continue; }
    if (!indexMeta.has(m[2])) indexMeta.set(m[2], { dept, date, title: decode(m[3]).replace(/\s+/g, " ").trim() });
  }
}

const docs = [];
const chunks = [];
// Search serves in-force and draft text only, so withdrawn documents are listed (title, link, status) but
// their text is not indexed unless CORPUS_INDEX_WITHDRAWN=true. Saves about a fifth of the load writes.
const INDEX_WITHDRAWN = process.env.CORPUS_INDEX_WITHDRAWN === "true";
// Passages without a single line of this many words are table fragments, not rules (0 keeps everything).
const MIN_WORDS = Math.min(20, Math.max(0, Number.parseInt(process.env.CORPUS_MIN_SENTENCE_WORDS ?? "5", 10) || 0));
const wordCount = (s) => s.split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length;
// Letter sign-offs in circulars: "Yours faithfully,", "(A. B. Name)", "Chief General Manager".
const SIGN_OFF_RE = /^(yours (faithfully|sincerely)\b.{0,3}$|\(?(chief |deputy |principal chief |executive )?(general manager|director)( in[- ]charge)?\)?\.?$)/i;
const SIGNATORY = /^\([A-Z][a-zA-Z.]*( [A-Z][a-zA-Z.]*){1,4}\)$/; // "(Manoranjan Mishra)": case-sensitive on purpose
const SIGN_OFF = { test: (s) => SIGN_OFF_RE.test(s) || SIGNATORY.test(s) };
const report = { builtAt: new Date().toISOString(), sources: {}, withdrawn: [], failed: [], skipped: 0, tableFragments: 0 };

function docType(source, title) {
  if (/\bdraft\b/i.test(title)) return "draft";
  if (/amendment/i.test(title)) return "amendment";
  if (source === "rbi-md" || /master direction/i.test(title) || /\) Directions, \d{4}/.test(title)) return "master-direction";
  if (/master circular/i.test(title)) return "master-circular";
  return "notification";
}

function addDoc(source, rawId, url, parsed, meta = {}) {
  // An ID with no published notice renders an empty template: skipped, not a parse failure.
  if (parsed && !parsed.title) { report.skipped++; return; }
  if (!parsed || !parsed.sections.length || !parsed.title) { report.failed.push(`${source}:${rawId}`); return; }
  // The page header can lag the index; the index title carries "(Updated as on …)".
  const title = (meta.title || parsed.title).replace(/\s*\(Updated as on [^)]+\)\s*$/i, "").trim();
  const upd = /\(Updated as on ([^)]+)\)/i.exec(meta.title || "");
  const id = `${source}-${rawId}`;
  const type = docType(source, title);
  const tags = tagDocument(title, parsed.sections.map((s) => `${s.heading} ${s.lines.slice(0, 3).map((l) => l.text).join(" ")}`).join(" "));
  const entities = [...new Set([...(meta.dept ? [meta.dept] : []), ...entityFromTitle(title)])];
  // Leading table-of-contents rows are navigation, not content.
  const sections = parsed.sections.filter((s, i) => !(i === 0 && s.para == null && s.lines.filter((l) => /^\d+\.\s/.test(l.text) || /^Chapter /i.test(l.text)).length > s.lines.length / 2));
  let seq = 0;
  let lastNum = null; // consolidated (2025+) directions number paragraphs inline under lettered headings
  const docChunks = [];
  // Placeholder lines left where a paragraph was removed ("Deleted vide …", "[Omitted]") and editorial
  // amendment notes ("Inserted with effect from … vide …", "Substituted vide …") carry no rule of their own.
  const STUB = /^\(?[\divxlc]*[.)]?\s*\[?\s*(deleted|omitted|withdrawn)\b[^\]]{0,200}\]?\.?$|^\(?[\divxlc]*[.)]?\s*\[?\s*(deleted|omitted|withdrawn|inserted|substituted|amended|added|renumbered|modified)\s+(vide|by|with effect)\b/i;
  for (const s of sections) s.lines = s.lines.filter((l) => !STUB.test(l.text.trim()) && !SIGN_OFF.test(l.text.trim()));
  for (const s of sections) {
    for (let i = 0; i < s.lines.length; i += MAX_LINES) {
      const part = s.lines.slice(i, i + MAX_LINES);
      const subs = [...new Set(part.map((l) => l.sub).filter(Boolean))];
      const nums = part.map((l) => (/^(\d{1,3}(?:\.\d{1,3})*)\.?\s+\S/.exec(l.text) || [])[1]).filter(Boolean);
      const inline = nums.length ? `para ${nums[0]}${nums.length > 1 && nums.at(-1) !== nums[0] ? `–${nums.at(-1)}` : ""}` : lastNum ? `para ${lastNum} (contd.)` : null;
      if (nums.length) lastNum = nums.at(-1);
      const para = s.para ? (/^\d/.test(s.para) ? `para ${s.para}${subs.length ? `(${subs.slice(0, 3).join(", ")}${subs.length > 3 ? ", …" : ""})` : ""}` : s.para) : inline;
      const lines = part.map((l) => l.text);
      // Table fragments ("October / November / December", district lists, year columns) carry no rule and,
      // with a matching heading, outrank the text that does. A passage needs one line of MIN_WORDS words.
      if (MIN_WORDS && !lines.some((l) => wordCount(l) >= MIN_WORDS)) { report.tableFragments++; continue; }
      const body = lines.join(" ");
      docChunks.push({ id: `${id}#${seq}`, doc_id: id, seq: seq++, para, heading: s.heading.slice(0, 200), chapter: s.chapter, lines, body, text_hash: sha(`${s.heading}|${body}`) });
    }
  }
  const content_hash = sha(JSON.stringify([title, parsed.withdrawn, docChunks.map((c) => c.text_hash)]));
  const status = type === "draft" ? "draft" : parsed.withdrawn ? "withdrawn" : "in-force";
  if (parsed.withdrawn) report.withdrawn.push({ id, title, on: parsed.withdrawn });
  const dateFromIndex = meta.date ? new Date(`${meta.date} UTC`).toISOString().slice(0, 10) : null;
  docs.push({
    id, source, issuer: "Reserve Bank of India", doc_type: type, title, short: shortTitle(title), ref: parsed.ref, dept_ref: parsed.deptRef,
    department: meta.dept || null, issued_on: parsed.issued || dateFromIndex, updated_on: upd ? new Date(`${upd[1]} UTC`).toISOString().slice(0, 10) : null,
    status, withdrawn_on: parsed.withdrawn, url, entities, products: tags.products, topics: tags.topics,
    evidence: "sourced", verification: "automated-verbatim", indexed: parsed.withdrawn && !INDEX_WITHDRAWN ? 0 : 1, chunk_count: docChunks.length, content_hash,
    fetched_at: Math.round(fs.statSync(meta.file).mtimeMs), verified_on: new Date(fs.statSync(meta.file).mtimeMs).toISOString().slice(0, 10),
  });
  chunks.push(...docChunks);
  report.sources[source] = (report.sources[source] || 0) + 1;
}


for (const [dir, source, urlOf] of [
  ["rbi/md", "rbi-md", (id) => `${RBI}BS_ViewMasDirections.aspx?id=${id}`],
  ["rbi/notif", "rbi-notif", (id) => `${RBI}NotificationUser.aspx?Id=${id}&Mode=0`],
]) {
  const full = path.join(CACHE, dir);
  if (!fs.existsSync(full)) continue;
  for (const f of fs.readdirSync(full).filter((x) => x.endsWith(".html"))) {
    const rawId = f.replace(/\.html$/, "");
    // The notification viewer also serves Master Directions under the same id: keep one copy.
    if (source === "rbi-notif" && fs.existsSync(path.join(CACHE, "rbi/md", f))) { report.duplicates = (report.duplicates || 0) + 1; continue; }
    const file = path.join(full, f);
    const html = fs.readFileSync(file, "utf8");
    if (!html.includes('class="tablecontent2"')) { report.skipped++; continue; }
    let parsed;
    try { parsed = parseRbiPage(html, { kind: source }); } catch (e) { report.failed.push(`${source}:${rawId} ${e.message}`); continue; }
    addDoc(source, rawId, urlOf(rawId), parsed, { ...(source === "rbi-md" ? indexMeta.get(rawId) : {}), file });
  }
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "docs.json"), JSON.stringify(docs));
fs.writeFileSync(path.join(OUT, "chunks.ndjson"), chunks.map((c) => JSON.stringify(c)).join("\n") + "\n");
// Common-word document frequencies over the text that will be searched (indexed documents only).
const indexedIds = new Set(docs.filter((d) => d.indexed !== 0).map((d) => d.id));
const terms = commonTerms(toTexts(chunks.filter((c) => indexedIds.has(c.doc_id))).values(), { share: Number(process.env.CORPUS_COMMON_SHARE) || 0.02 });
fs.writeFileSync(path.join(OUT, "terms.json"), JSON.stringify(terms));
report.commonTerms = terms.terms.length;
report.docs = docs.length;
report.chunks = chunks.length;
report.uniqueChunks = new Set(chunks.map((c) => c.text_hash)).size;
report.byType = docs.reduce((a, d) => ((a[d.doc_type] = (a[d.doc_type] || 0) + 1), a), {});
report.byStatus = docs.reduce((a, d) => ((a[d.status] = (a[d.status] || 0) + 1), a), {});
report.bytes = chunks.reduce((a, c) => a + c.body.length, 0);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
console.log(`✓ corpus: ${docs.length} documents, ${chunks.length} chunks (${report.uniqueChunks} unique), ${(report.bytes / 1e6).toFixed(1)} MB text; withdrawn ${report.withdrawn.length}; failed ${report.failed.length}; skipped ${report.skipped}; table fragments dropped ${report.tableFragments}`);
console.log("  by type:", JSON.stringify(report.byType), "by status:", JSON.stringify(report.byStatus));
