#!/usr/bin/env node
// Corpus crawler: fetches public source pages into a local cache (.corpus-cache/, git-ignored).
// Polite by design: one request at a time, a fixed delay, a descriptive User-Agent, conditional
// re-fetch (cached pages are reused unless --refresh), and it stops on repeated 403/429.
//
//   node scripts/corpus/crawl.mjs rbi-md            # every RBI Master Direction in the index
//   node scripts/corpus/crawl.mjs rbi-notif 12000 13800   # RBI notifications by id range
//
// Configuration (env): CORPUS_CACHE_DIR, CORPUS_DELAY_MS (default 1200, min 500), CORPUS_UA.
import fs from "node:fs";
import path from "node:path";

const CACHE = process.env.CORPUS_CACHE_DIR || ".corpus-cache";
const DELAY = Math.max(500, Number(process.env.CORPUS_DELAY_MS) || 1200);
const UA = process.env.CORPUS_UA || "Mozilla/5.0 (compatible; LendingAtlasKB/1.2; +https://lending-atlas.apps.jayantgoswami.com)";
const REFRESH = process.argv.includes("--refresh");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let blocked = 0;

async function get(url, file) {
  const out = path.join(CACHE, file);
  if (!REFRESH && fs.existsSync(out) && fs.statSync(out).size > 2000) return { cached: true, file: out };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
      if (res.status === 403 || res.status === 429) { blocked++; if (blocked >= 5) throw new Error(`stopping: ${res.status} x${blocked} (the site is refusing automated requests)`); await sleep(DELAY * 10); continue; }
      blocked = 0;
      if (!res.ok) return { status: res.status };
      const text = await res.text();
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text);
      return { status: res.status, file: out };
    } catch (e) {
      if (String(e.message).startsWith("stopping")) throw e;
      await sleep(DELAY * attempt * 2);
    } finally { await sleep(DELAY); }
  }
  return { status: "failed" };
}

const [mode, a, b] = process.argv.slice(2);
const base = "https://www.rbi.org.in/Scripts/";
if (mode === "rbi-md") {
  const idx = await get(`${base}BS_ViewMasterDirections.aspx`, "rbi/md-index.html");
  const html = fs.readFileSync(idx.file, "utf8");
  const ids = [...new Set([...html.matchAll(/BS_ViewMasDirections\.aspx\?id=(\d+)/g)].map((m) => m[1]))];
  let n = 0;
  for (const id of ids) {
    const r = await get(`${base}BS_ViewMasDirections.aspx?id=${id}`, `rbi/md/${id}.html`);
    if (++n % 25 === 0) console.log(`master directions ${n}/${ids.length}`);
    if (r.status && r.status !== 200 && !r.cached) console.log(`  ${id}: ${r.status}`);
  }
  console.log(`done: ${ids.length} master directions`);
} else if (mode === "rbi-notif") {
  const from = Number(a), to = Number(b);
  let n = 0, ok = 0;
  for (let id = to; id >= from; id--) {
    const r = await get(`${base}NotificationUser.aspx?Id=${id}&Mode=0`, `rbi/notif/${id}.html`);
    if (r.file) ok++;
    if (++n % 50 === 0) console.log(`notifications ${n}/${to - from + 1} (${ok} pages)`);
  }
  console.log(`done: ${ok} notification pages`);
} else {
  console.error("usage: crawl.mjs rbi-md | rbi-notif <fromId> <toId> [--refresh]");
  process.exit(2);
}
