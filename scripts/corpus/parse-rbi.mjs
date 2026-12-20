// Parses an RBI direction / notification page into verbatim, paragraph-numbered sections.
// Text is kept word for word (footnote markers and markup removed, whitespace normalised), so the
// checker's verbatim rule still holds for every cited line. Headings come from the page itself.
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", bull: "•", rupee: "₹" };
export const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const clean = (html) => decode(html
  .replace(/<sup[\s\S]*?<\/sup>/gi, "")           // footnote markers
  .replace(/<br\s*\/?>/gi, " ")
  .replace(/<[^>]+>/g, " "))
  .replace(/\s+/g, " ").replace(/\s+([,.;:)])/g, "$1").replace(/\(\s+/g, "(").trim();

// Whole <script>/<style> elements, end tags written the way browsers accept them ("</script >",
// "</SCRIPT foo>"; CodeQL js/bad-tag-filter). Applied until nothing changes, so a split tag such as
// "<scr<script></script>ipt>" cannot reassemble (js/incomplete-multi-character-sanitization).
const SCRIPT_OR_STYLE = /<script\b[\s\S]*?<\/script\b[^>]*>|<style\b[\s\S]*?<\/style\b[^>]*>/gi;
// An element left open runs to the end of the document, as it would in a browser.
const UNCLOSED_SCRIPT_OR_STYLE = /<(?:script|style)\b[\s\S]*$/i;
export function stripScriptsAndStyles(html) {
  let out = String(html);
  for (let prev = null; out !== prev;) { prev = out; out = out.replace(SCRIPT_OR_STYLE, ""); }
  return out.replace(UNCLOSED_SCRIPT_OR_STYLE, "");
}

/** Split a paragraph into sentences without breaking "i.", "para 5.1", "Rs. 10", "No." etc. */
export function sentences(text) {
  const out = [];
  let buf = "";
  const parts = text.split(/(?<=[.;:?])\s+(?=[A-Z(“"‘])/);
  for (const p of parts) {
    buf = buf ? `${buf} ${p}` : p;
    const tail = buf.slice(-12);
    if (/(\b(No|Rs|viz|e\.g|i\.e|etc|Dr|Mr|Ms|Sr|Para|para|Sl|Ref|Cir|vs|Govt|Ltd|Pvt|Co|Art|Sec|cl|Annex)\.|\b[ivxlc]{1,5}\.|\b[a-z]\.|\b\d+(\.\d+)*\.)$/.test(tail)) continue;
    if (buf.length < 25 && out.length === 0) continue;
    out.push(buf.trim());
    buf = "";
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => s.length > 2);
}

export function parseRbiPage(html, { kind = "md" } = {}) {
  const start = html.indexOf('class="tablecontent2"');
  if (start < 0) return null;
  let body = html.slice(start);
  const stop = body.search(/Back to previous page|<div[^>]*class="[^"]*footer/i);
  if (stop > 0) body = body.slice(0, stop);
  body = stripScriptsAndStyles(body);
  const withdrawn = /Withdrawn(\d{2})(\d{2})(\d{4})\.jpg/i.exec(body);
  // Older circulars open with an addressee block ("The Chairman / Managing Director …"): the title is
  // the first heading that is not an addressee or salutation.
  const ADDRESSEE = /^(The (Chairman|Chairperson|Chief|Managing|Principal|Secretary)|All\b|Madam|Dear|Sir\b)/i;
  const heads = [...body.matchAll(/class="head"[^>]*>([\s\S]*?)<\/p>/gi)];
  const head = heads.find((h) => !ADDRESSEE.test(clean(h[1]))) || heads[0];
  const pre = clean(body.slice(0, head ? head.index : 2000));
  const refs = pre.match(/RBI\/\d{4}-\d{2}\/\d+/);
  const deptRef = pre.match(/\b[A-Z][A-Za-z.]*\.[A-Za-z.]*\.?(?:No\.)?\s?[A-Za-z]*\.?\d+\/[\d.]+\/\d{4}-\d{2}/);
  const dateM = pre.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/);
  const title = head ? clean(head[1]) : null;

  // Walk block elements in order: p, td rows, li.
  const blocks = [];
  const re = /<p([^>]*)>([\s\S]*?)<\/p>|<tr[^>]*>([\s\S]*?)<\/tr>|<li[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = re.exec(body))) {
    if (m[2] != null) blocks.push({ head: /class="head"/i.test(m[1]), text: clean(m[2]), id: (/<a[^>]*\b(?:id|name)="?([\w.-]+)"?/i.exec(m[2]) || [])[1] });
    else if (m[3] != null) { if (/<p[\s>]/i.test(m[3])) continue; const t = clean(m[3]); if (t) blocks.push({ head: false, text: t, row: true }); }
    else if (m[4] != null) blocks.push({ head: false, text: clean(m[4]) });
  }
  const sections = [];
  let chapter = null, cur = null;
  for (const b of blocks.slice(1)) {
    if (!b.text) continue;
    if (/^Index$/i.test(b.text)) continue;
    if (b.head) {
      if (/^(Chapter|Part)\s+[IVXLC\d]+/i.test(b.text)) { chapter = b.text; continue; }
      const num = /^(\d+(?:\.\d+)*)\.?\s+(.+)$/.exec(b.text);
      const annex = /^(Annex(?:ure)?[\s–-]*[IVXLC\d]*|Appendix[\s–-]*[IVXLC\d]*|Schedule[\s–-]*[IVXLC\d]*)\b[:\s–-]*(.*)$/i.exec(b.text);
      cur = { para: num ? num[1] : annex ? annex[1].replace(/\s+/g, " ").trim() : null, heading: num ? num[2] : b.text, chapter, lines: [] };
      sections.push(cur);
      continue;
    }
    if (/^(Chapter|Part)\s+[IVXLC\d]+\b/i.test(b.text) && b.text.length < 160) { chapter = b.text; continue; }
    const inlineTitle = /^(\d{1,3})\.\s+([A-Z][^.;:]{2,100})$/.exec(b.text);
    if (inlineTitle && !b.row) { cur = { para: inlineTitle[1], heading: inlineTitle[2].trim(), chapter, lines: [] }; sections.push(cur); continue; }
    if (!cur) { cur = { para: null, heading: title || "Introduction", chapter, lines: [] }; sections.push(cur); }
    if (b.row && /^\d+\.\s+\S/.test(b.text) && b.text.length < 140 && cur.lines.length === 0 && sections.length < 3) continue; // index table rows
    const sub = /^((?:\(?[ivxlc]{1,6}\)|[ivxlc]{1,6}\.|\(?[a-z]\)|[a-z]\.|\d+(?:\.\d+)+))\s+/i.exec(b.text);
    for (const s of sentences(b.text)) cur.lines.push({ text: s, sub: sub ? sub[1].replace(/[().]/g, "") : null });
  }
  return {
    kind, title, ref: refs ? refs[0] : null, deptRef: deptRef ? deptRef[0] : null,
    issued: dateM ? new Date(`${dateM[0]} UTC`).toISOString().slice(0, 10) : null,
    withdrawn: withdrawn ? `${withdrawn[3]}-${withdrawn[2]}-${withdrawn[1]}` : null,
    sections: sections.filter((s) => s.lines.length),
  };
}

/** Compact display title: "<entity abbreviation> – <subject>" from the title's bracket. */
const ENTITY_ABBR = { "Commercial Banks": "Banks", "Small Finance Banks": "SFBs", "Payments Banks": "Payments Banks", "Regional Rural Banks": "RRBs", "Local Area Banks": "LABs", "Urban Co-operative Banks": "UCBs", "Rural Co-operative Banks": "Rural co-op banks", "Non-Banking Financial Companies": "NBFCs", "All India Financial Institutions": "AIFIs", "Asset Reconstruction Companies": "ARCs", "Credit Information Companies": "CICs" };
export function shortTitle(t) {
  const m = /\[([^\]]{4,})\]\s*(?:Supervisory\s+)?(?:Directions|Guidelines)/i.exec(t) || /\(([^)]{4,})\)\s*(?:Supervisory\s+)?(?:Directions|Guidelines)/i.exec(t);
  if (m) {
    const parts = m[1].split(/\s+[–—-]\s+/);
    if (parts.length > 1) { const ent = parts.shift().trim(); return `${ENTITY_ABBR[ent] || ent} – ${parts.join(" – ")}`.slice(0, 90); }
    return m[1].trim().slice(0, 90);
  }
  return t.replace(/^Master Directions?\s*(on|–|-)?\s*/i, "").replace(/^Reserve Bank of India\s*/i, "").slice(0, 90).trim();
}
