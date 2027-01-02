#!/usr/bin/env node
// Ingestion pipeline (build time). Reads kb/docs/*.md (and kb/restricted/*.md), validates metadata,
// cleans and de-duplicates text, chunks by section, builds the BM25 inverted index and hashed
// vectors, and writes src/generated/kb-index.js plus src/generated/build.js. Fails the build on any
// invalid document, so a bad source never reaches production. See docs/engineering/RETRIEVAL.md.
//
// Run: node scripts/build-kb.mjs   (wrangler runs it automatically: wrangler.jsonc → build.command)

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, dirname, basename, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenize, bigrams, hashedVector, cleanLine, canonical } from "../src/lib/text.js";

// Writes a generated file only when its content changed, ignoring timestamps, so repeated builds
// (wrangler dev re-runs the build) don't touch src/ and trigger an endless rebuild loop.
const ISO = /"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"|"p\d+Ms":[\d.]+/g;
function writeIfChanged(file, text) {
  try { if (readFileSync(file, "utf8").replace(ISO, "") === text.replace(ISO, "")) return false; } catch { /* new file */ }
  writeFileSync(file, text);
  return true;
}


const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "src", "generated");
const env = process.env;
const VECTOR_DIM = clampInt(env.KB_VECTOR_DIM, 1024, 128, 8192);
const MAX_LINES_PER_CHUNK = clampInt(env.KB_MAX_LINES_PER_CHUNK, 8, 2, 40);
const STALE_DAYS = clampInt(env.KB_STALE_DAYS, 120, 7, 3650);
const INCLUDE_RESTRICTED = env.KB_INCLUDE_RESTRICTED !== "false";
// Editorial documents without their own url link to their source file in the repository.
const SOURCE_BASE = env.KB_SOURCE_BASE_URL || "https://github.com/jayant4202/lending-atlas/blob/lending-atlas-main/";
const ALLOWED_HOSTS = /^(www\.)?(rbi\.org\.in|website\.rbi\.org\.in|cms\.rbi\.org\.in|github\.com)$/;
const EVIDENCE = new Set(["tested", "sourced", "uncertain"]);
// A section may not claim stronger evidence than its document (tested > sourced > uncertain).
const EVIDENCE_RANK = { uncertain: 0, sourced: 1, tested: 2 };
// Public answers may cite only text at or above this level. Sections below it are left out of the
// index, and documents with nothing left are excluded (logged). Internal documents are governed by
// their owners and are not filtered. Default "sourced": checked against the regulator's text.
const MIN_EVIDENCE = ["sourced", "tested"].includes(env.KB_MIN_EVIDENCE) ? env.KB_MIN_EVIDENCE : "sourced";
const ACCESS = new Set(["public", "internal"]);
const STATUS = new Set(["in-force", "superseded", "withdrawn", "draft"]);
const REQUIRED = ["id", "title", "issuer", "doc_type", "issued", "status", "products", "topics", "access", "owner", "region", "evidence", "last_verified"];

function clampInt(v, d, min, max) {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
}

/** Minimal front-matter parser: `key: value` and `key: [a, b]`. No YAML dependency, no code execution. */
export function parseFrontMatter(src, file) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(src.replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`${file}: missing front matter`);
  const meta = {};
  for (const raw of m[1].split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`${file}: bad front matter line "${line}"`);
    const [, k, v] = kv;
    meta[k] = v.startsWith("[") ? v.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim()).filter(Boolean) : v.trim();
  }
  return { meta, body: m[2] };
}

/** Splits a body into sections: `## Heading`, optional `> evidence: x · ref` line, then one sentence per line. */
export function parseSections(body, file) {
  const sections = [];
  let cur = null;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("## ")) {
      cur = { heading: cleanLine(line.slice(3)), evidence: null, ref: "", lines: [] };
      sections.push(cur);
    } else if (line.startsWith("> evidence:")) {
      if (!cur) throw new Error(`${file}: evidence line outside a section`);
      const [ev, ...ref] = line.slice("> evidence:".length).split("·");
      cur.evidence = ev.trim();
      cur.ref = ref.join("·").trim();
    } else if (line && cur) {
      const c = cleanLine(line);
      if (c) cur.lines.push(c);
    } else if (line && !cur) {
      throw new Error(`${file}: text before the first section heading`);
    }
  }
  return sections;
}

export function validate(meta, sections, file) {
  const errs = [];
  for (const k of REQUIRED) if (meta[k] == null || meta[k] === "" || (Array.isArray(meta[k]) && !meta[k].length)) errs.push(`missing ${k}`);
  if (meta.id && meta.id !== basename(file, ".md")) errs.push(`id "${meta.id}" must match the file name`);
  if (meta.id && !/^[a-z0-9-]{3,80}$/.test(meta.id)) errs.push("id must be lowercase letters, digits and hyphens");
  if (meta.evidence && !EVIDENCE.has(meta.evidence)) errs.push(`evidence must be one of ${[...EVIDENCE]}`);
  if (meta.access && !ACCESS.has(meta.access)) errs.push(`access must be one of ${[...ACCESS]}`);
  if (meta.status && !STATUS.has(meta.status)) errs.push(`status must be one of ${[...STATUS]}`);
  for (const d of ["issued", "updated", "last_verified"]) if (meta[d] && !/^\d{4}-\d{2}-\d{2}$/.test(meta[d])) errs.push(`${d} must be YYYY-MM-DD`);
  if (meta.url) {
    try {
      const u = new URL(meta.url);
      if (u.protocol !== "https:" || !ALLOWED_HOSTS.test(u.hostname)) errs.push(`url host not allowed: ${u.hostname}`);
    } catch { errs.push("url is not valid"); }
  }
  if (!sections.length) errs.push("no sections");
  for (const s of sections) {
    if (!s.evidence || !EVIDENCE.has(s.evidence)) errs.push(`section "${s.heading}" needs "> evidence: tested|sourced|uncertain"`);
    if (!s.lines.length) errs.push(`section "${s.heading}" is empty`);
    if (s.evidence === "sourced" && !s.ref) errs.push(`section "${s.heading}" is sourced but names no paragraph or annex reference ("> evidence: sourced · para 9")`);
    if (EVIDENCE.has(s.evidence) && EVIDENCE.has(meta.evidence) && EVIDENCE_RANK[s.evidence] > EVIDENCE_RANK[meta.evidence]) errs.push(`section "${s.heading}" claims ${s.evidence} evidence but the document is ${meta.evidence}`);
    for (const l of s.lines) if (l.length > 600) errs.push(`section "${s.heading}" has a line over 600 characters; split it`);
  }
  if (errs.length) throw new Error(`${file}:\n  - ${errs.join("\n  - ")}`);
}

export function buildIndex({ includeRestricted = INCLUDE_RESTRICTED, now = new Date(), minEvidence = MIN_EVIDENCE } = {}) {
  const floor = EVIDENCE_RANK[minEvidence];
  const excluded = [];
  const dirs = [join(ROOT, "kb", "docs"), ...(includeRestricted ? [join(ROOT, "kb", "restricted")] : [])];
  const docs = [];
  const chunks = [];
  const warnings = [];
  const seenLines = new Map(); // canonical line -> doc id (de-duplication across sources)
  const hash = createHash("sha256");
  hash.update(`min-evidence:${minEvidence}`);

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".md")).sort()) {
      const file = join(dir, f);
      const src = readFileSync(file, "utf8");
      hash.update(src);
      const { meta, body } = parseFrontMatter(src, f);
      const allSections = parseSections(body, f);
      validate(meta, allSections, f);
      const sections = meta.access === "public" ? allSections.filter((s) => EVIDENCE_RANK[s.evidence] >= floor) : allSections;
      if (!sections.length) { excluded.push(meta.id); continue; }
      // "Is it still in force?" is answered from the document's own status, so the two can't disagree.
      if (meta.status === "withdrawn" && meta.withdrawn_on) sections.push({ heading: "Is it still in force?", evidence: meta.evidence, ref: "status of the document", lines: [cleanLine(`The ${(meta.short || meta.title).replace(/^The /, "")} were withdrawn on ${new Date(`${meta.withdrawn_on}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })} and are no longer in force.`)] });
      if (docs.some((d) => d.id === meta.id)) throw new Error(`${f}: duplicate id ${meta.id}`);
      const ageDays = Math.floor((now - new Date(meta.last_verified + "T00:00:00Z")) / 86400000);
      if (ageDays > STALE_DAYS) warnings.push(`${meta.id}: last verified ${ageDays} days ago (limit ${STALE_DAYS})`);

      const doc = {
        id: meta.id, title: meta.title, short: meta.short || meta.title, issuer: meta.issuer, docType: meta.doc_type,
        ref: meta.ref || "", issued: meta.issued, updated: meta.updated || "", status: meta.status,
        withdrawnOn: meta.withdrawn_on || "", replacedBy: meta.replaced_by || "",
        url: meta.url || `${SOURCE_BASE}${relative(ROOT, file).split(sep).join("/")}`, products: meta.products, topics: meta.topics,
        appliesTo: meta.applies_to || [], notProducts: meta.not_products || [], access: meta.access, owner: meta.owner, region: meta.region,
        evidence: meta.evidence, lastVerified: meta.last_verified, sections: sections.length, chunks: 0,
      };
      docs.push(doc);

      for (const s of sections) {
        const lines = [];
        for (const l of s.lines) {
          const c = canonical(l);
          if (seenLines.has(c)) { warnings.push(`${meta.id}: duplicate line removed (also in ${seenLines.get(c)}): "${l.slice(0, 60)}…"`); continue; }
          seenLines.set(c, meta.id);
          lines.push(l);
        }
        for (let i = 0, part = 1; i < lines.length; i += MAX_LINES_PER_CHUNK, part++) {
          const slice = lines.slice(i, i + MAX_LINES_PER_CHUNK);
          const multi = lines.length > MAX_LINES_PER_CHUNK;
          chunks.push({
            id: `${meta.id}#${chunks.filter((c) => c.docId === meta.id).length + 1}`,
            docId: meta.id, heading: multi ? `${s.heading} (part ${part})` : s.heading,
            evidence: s.evidence, ref: s.ref, lines: slice, access: meta.access, status: meta.status,
            products: meta.products, topics: meta.topics,
          });
          doc.chunks++;
        }
      }
    }
  }
  if (!docs.length) throw new Error("knowledge base is empty");

  // ---- Inverted index (BM25) ----
  // Indexed text: body lines + heading (x2) + document title + short title + topics + products, so
  // section and document context stay attached to every chunk (contextual chunking).
  const docById = Object.fromEntries(docs.map((d) => [d.id, d]));
  const tokenLists = chunks.map((c) => {
    const d = docById[c.docId];
    const ctx = `${c.heading} ${c.heading} ${d.title} ${d.short} ${c.topics.join(" ").replace(/-/g, " ")} ${c.products.join(" ").replace(/-/g, " ")}`;
    return tokenize(`${c.lines.join(" ")} ${ctx}`);
  });
  const df = {};
  const postings = {};
  tokenLists.forEach((toks, i) => {
    const tf = {};
    for (const t of toks) tf[t] = (tf[t] || 0) + 1;
    for (const [t, n] of Object.entries(tf)) {
      df[t] = (df[t] || 0) + 1;
      (postings[t] ||= []).push(i, n);
    }
    chunks[i].len = toks.length;
  });
  const N = chunks.length;
  const idf = {};
  for (const [t, n] of Object.entries(df)) idf[t] = Number(Math.log(1 + (N - n + 0.5) / (n + 0.5)).toFixed(4));
  const avgdl = tokenLists.reduce((a, t) => a + t.length, 0) / N;

  // ---- Hashed vectors ----
  const vectors = tokenLists.map((toks) => {
    const v = hashedVector(toks, idf, VECTOR_DIM);
    const flat = [];
    for (const [k, x] of [...v.entries()].sort((a, b) => a[0] - b[0])) if (Math.abs(x) >= 0.001) flat.push(k, Number(x.toFixed(4)));
    return flat;
  });

  const ontology = JSON.parse(readFileSync(join(ROOT, "kb", "ontology.json"), "utf8"));
  hash.update(JSON.stringify(ontology));
  delete ontology._comment;
  for (const k of ["acronyms", "synonyms", "domain_terms"]) if (!ontology[k]) throw new Error(`kb/ontology.json: missing ${k}`);

  const version = hash.digest("hex").slice(0, 12);
  const stats = {
    docs: docs.length, chunks: N, lines: chunks.reduce((a, c) => a + c.lines.length, 0), terms: Object.keys(idf).length,
    byEvidence: countBy(docs, (d) => d.evidence), byType: countBy(docs, (d) => d.docType), byAccess: countBy(docs, (d) => d.access),
    byProduct: countBy(docs.flatMap((d) => d.products.map((p) => ({ p }))), (x) => x.p),
    sectionEvidence: countBy(chunks, (c) => c.evidence), oldestVerified: docs.map((d) => d.lastVerified).sort()[0],
  };
  stats.minEvidence = minEvidence;
  stats.excluded = excluded.length;
  return { excluded, version, builtAt: now.toISOString(), vectorDim: VECTOR_DIM, docs, chunks, postings, idf, avgdl: Number(avgdl.toFixed(3)), vectors, ontology, stats, warnings };
}

function countBy(arr, fn) {
  const o = {};
  for (const x of arr) { const k = fn(x); o[k] = (o[k] || 0) + 1; }
  return o;
}

function main() {
  const kb = buildIndex();
  if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
  const { warnings, excluded, ...index } = kb;
  writeIfChanged(join(OUT, "kb-index.js"), `// GENERATED by scripts/build-kb.mjs — do not edit, not committed.\nexport const KB = ${JSON.stringify(index)};\n`);
  // Only a real commit SHA is accepted: a deploy triggered from the dashboard can put the branch name
  // in WORKERS_CI_COMMIT_SHA, and the smoke test matches /api/health/live against the pushed SHA.
  const isSha = (v) => /^[0-9a-f]{7,40}$/i.test(String(v || ""));
  let commit = [env.WORKERS_CI_COMMIT_SHA, env.GITHUB_SHA, env.CF_PAGES_COMMIT_SHA].find(isSha);
  if (!commit) { try { commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* no git */ } }
  commit = isSha(commit) ? commit.toLowerCase().slice(0, 40) : "local";
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  writeIfChanged(join(OUT, "build.js"), `// GENERATED by scripts/build-kb.mjs\nexport const BUILD = ${JSON.stringify({ version: pkg.version, commit, builtAt: kb.builtAt, kbVersion: kb.version })};\n`);
  // The URL paths the static site really has (every file under public/, plus "/"). The Worker answers any
  // other non-API path with a 404 itself, without touching the assets binding or D1, so vulnerability
  // scanners probing /.env, /.git/HEAD, /wp-login.php … get a plain 404 instead of the home page with 200.
  const PUBLIC = join(ROOT, "public");
  const listFiles = (dir, base = "") => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(join(dir, e.name), `${base}/${e.name}`) : [`${base}/${e.name}`]);
  const assetPaths = ["/", ...listFiles(PUBLIC).sort()];
  writeIfChanged(join(OUT, "assets.js"), `// GENERATED by scripts/build-kb.mjs from public/ — do not edit, not committed.\nexport const ASSET_PATHS = new Set(${JSON.stringify(assetPaths)});\n`);
  if (!existsSync(join(OUT, "eval.js"))) writeFileSync(join(OUT, "eval.js"), `// GENERATED placeholder; run npm run eval\nexport const EVAL = null;\n`);
  for (const w of warnings) console.warn(`! ${w}`);
  if (excluded.length) console.log(`· below the "${MIN_EVIDENCE}" citation floor, not indexed: ${excluded.join(", ")}`);
  console.log(`✓ knowledge base ${kb.version}: ${kb.stats.docs} documents, ${kb.stats.chunks} chunks, ${kb.stats.terms} terms (${INCLUDE_RESTRICTED ? "with" : "without"} restricted docs)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (e) { console.error(`✗ knowledge base build failed\n${e.message}`); process.exit(1); }
}
