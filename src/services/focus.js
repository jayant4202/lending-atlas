// Focus: decides whether one sentence answers the question that was asked. Search finds text about the
// same topic; this keeps out text about a neighbouring case (the gold-loan limit for a home-loan question,
// the overdraft rule for a term-loan question, the ₹5 lakh band for a ₹3 lakh loan).
//
// The maker uses it to choose sentences. The checker calls it again on what the maker chose, so a sentence
// that fails is never shown, whoever drafted it. The vocabulary is data: `cases`, `aspects` and `filler`
// in kb/ontology.json. If nothing passes, the workflow says "not covered" instead of showing a near miss.

import { words, stem, isStopWord, normalize } from "../lib/text.js";

const UNIT = { lakh: 1e5, lakhs: 1e5, lac: 1e5, crore: 1e7, crores: 1e7, thousand: 1e3, k: 1e3 };
const MONEY = /(?:\brs\s*)?(\d[\d,]{0,15}(?:\.\d{1,4})?) ?(lakhs?|lac|crores?|thousand|k)?\b/g;
const TIME = /\bt \+ \d|\b(?:\d{1,4}|one|two|three|seven|twelve)[\w ]{0,18}\b(?:day|month|year|hour|week)s?\b|\bsame day\b/;
const WHO = /\b(?:addressed to|extended to|only by|eligible)\b/;
const AMOUNT = /\brs\b|\bper ?cent\b|%|\b(?:gram|kilogram|lakh|crore)s?\b/;
const NUMBER = /\d|\b(?:one|two|three|four|five|six|seven|ten|twelve) (?:per cent|days?|months?|years?)\b/;

/** Rupee amounts in a text. Bare small numbers ("90 days") don't count. */
export function amountsIn(text) {
  const out = [], t = normalize(text);
  for (const m of t.matchAll(MONEY)) {
    const n = Number(m[1].replace(/,/g, "")) * (UNIT[m[2]] || 1), marked = /^\s*rs/.test(m[0]);
    if ((m[2] || marked || n >= 10000) && Number.isFinite(n) && !(n >= 1900 && n <= 2100 && !marked)) out.push({ n, at: m.index });
  }
  return out;
}
/** The band a sentence applies to: "where the amount is above ₹2.5 lakh and up to ₹5 lakh" → (250000, 500000]. */
export function bandOf(text) {
  const m = /\bwhere\b.*\bamount\b.*?\bis\b(.*)$/.exec(normalize(text));
  if (!m) return null;
  const amount = (re) => { const x = re.exec(m[1]); return x ? amountsIn(m[1].slice(x.index + x[0].length))[0]?.n : undefined; };
  const over = amount(/\b(?:above|more than|over|exceed\w*)\b/), upTo = amount(/\b(?:up ?to|not exceeding|at most)\b/);
  return over == null && upTo == null ? null : { over: over ?? 0, upTo: upTo ?? Infinity };
}

const ASPECTS = Symbol("aspects");
const made = new WeakMap();
/** One judge per vocabulary, built once per isolate. */
export function makeFocus(ontology) {
  if (!made.has(ontology)) made.set(ontology, build(ontology));
  return made.get(ontology);
}

function build(ontology) {
  const short = new Set(Object.keys(ontology.acronyms || {}));
  const one = (w) => (w.endsWith("s") && short.has(w.slice(0, -1)) ? w.slice(0, -1) : stem(w)); // PPIs, NPAs, DLAs
  const toks = (t) => words(t).flatMap((w) => w.split(".").length > 1 && !/\d/.test(w) ? w.split(".") : [w]).map(one);
  const sets = Object.entries(ontology.cases || {}).map(([id, s]) => ({ id, scope: s.scope, appliesTo: Boolean(s.appliesTo), byProduct: Boolean(s.byProduct), parents: s.parents || {}, carry: s.carry !== false, axis: s.axis || id }));
  // Every phrase, filed under its first word, so a text is read once however large the vocabulary grows.
  const index = new Map();
  const file = (set, groups) => { for (const [id, phrases] of Object.entries(groups || {})) for (const x of phrases) { const p = toks(x); if (!p.length) continue; if (!index.has(p[0])) index.set(p[0], []); index.get(p[0]).push({ set, id, p }); } };
  for (const [id, s] of Object.entries(ontology.cases || {})) file(id, s.members);
  file(ASPECTS, ontology.aspects);
  const leads = ontology.lead || [];
  const filler = new Set((ontology.filler || []).map(stem));

  /** What a text names, per set, in the order it names them. The longest phrase wins, so "sub-standard asset" isn't also "standard asset". */
  function named(tokens) {
    const hits = [], out = {}, taken = {};
    tokens.forEach((t, at) => { for (const e of index.get(t) || []) if (e.p.every((x, k) => tokens[at + k] === x)) hits.push({ ...e, at }); });
    hits.sort((a, b) => b.p.length - a.p.length || a.at - b.at);
    const used = new Set();
    for (const h of hits) {
      const mine = (taken[h.set] ??= new Set()), spots = h.p.map((_, k) => h.at + k);
      if (spots.some((i) => mine.has(i))) continue;
      for (const i of spots) { mine.add(i); used.add(i); }
      (out[h.set] ??= []).push(h);
    }
    const ids = (set) => [...new Set((out[set] || []).sort((a, b) => a.at - b.at).map((h) => h.id))];
    return { cases: Object.fromEntries(sets.map((x) => [x.id, ids(x.id)])), aspects: ids(ASPECTS), used };
  }
  const cache = new Map();
  function read(text) {
    let r = cache.get(text);
    if (!r) {
      const t = toks(text), n = named(t);
      r = { tokens: new Set(t), cases: n.cases, aspects: new Set(n.aspects) };
      if (cache.size > 4000) cache.clear();
      cache.set(text, r);
    }
    return r;
  }

  /** What a question asks about. `earlier` is the question before it in a chat: what the new one doesn't name is kept. */
  function question(asWritten, { groups = [], earlier = null, subjectOnly = false } = {}) {
    // A sentence that only carried personal details (now masked) says nothing about the question.
    const text = asWritten.split(/(?<=[.!?])\s+/).filter((x, _, all) => all.length === 1 || !/\[[a-z-]+\]/i.test(x)).join(" ") || asWritten;
    const { cases, aspects, used } = named(toks(text));
    const alts = new Map(groups.map((g) => [g.t, g.alts]));
    const plain = [...new Set(words(text).flatMap((w, i) => (used.has(i) || isStopWord(w) || filler.has(stem(w)) || /^\d/.test(w) || w.length < 2 ? [] : [stem(w)])))].map((x) => ({ t: x, alts: alts.get(x) || [] }));
    const low = normalize(text), amounts = amountsIn(text);
    const amount = amounts.length ? { n: amounts[0].n, more: /\b(above|over|more than|exceed\w*|beyond)\b/.test(low.slice(0, amounts[0].at)), less: /\b(below|under|less than|up ?to)\b/.test(low.slice(0, amounts[0].at)) } : null;
    const q = { cases, aspects, main: aspects.find((x) => leads.includes(x)) || aspects.find((x) => x !== "bound") || null, who: /\bwho\b/.test(low), plain, amount,
      time: /\bhow (?:long|fast|soon|quickly|many (?:days|months|years|hours))\b|\b(?:tat|timeline|turnaround|deadline)\b/.test(low),
      much: /\bhow much\b/.test(low),
      number: /\bhow (?:much|many)\b|\bwhat (?:per ?cent|percentage)\b/.test(low) };
    if (q.time) q.number = false;
    if (!earlier) return q;
    const replaced = new Set(sets.filter((s) => cases[s.id].length).map((s) => s.axis));
    const newTopic = subjectOnly || q.time || q.number || q.aspects.some((x) => x !== "bound");
    const same = Object.fromEntries(sets.map((s) => [s.id, replaced.has(s.axis) ? cases[s.id] : newTopic && !s.carry ? [] : earlier.cases[s.id]]));
    return { ...q, main: q.main || earlier.main, cases: same, aspects: newTopic ? q.aspects : [...new Set([...earlier.aspects, ...q.aspects])], plain: newTopic ? q.plain : [...earlier.plain, ...q.plain],
      amount: q.amount || (newTopic ? null : earlier.amount), time: q.time || (!newTopic && earlier.time), number: q.number || (!newTopic && earlier.number) };
  }

  /**
   * Does this sentence answer the question? Returns { ok, reason, score }.
   * Reasons: other_case (about a different product, rail or class), other_amount (a band the amount isn't in),
   * not_asked (doesn't mention what was asked), no_figure (a time or number was asked for and there is none).
   */
  function judge(q, { line, heading = "", doc }) {
    if (doc?.notProducts?.some((x) => Object.values(q.cases).some((c) => c.includes(x)))) return { ok: false, reason: "other_case" }; // the document says it doesn't apply
    const l = read(line), h = read(heading), d = read(`${doc?.title || ""} ${doc?.short || ""}`);
    for (const s of sets) {
      const want = q.cases[s.id];
      if (!want.length) continue;
      const up = want.map((x) => s.parents[x]).filter(Boolean), own = l.cases[s.id], hit = (ids) => ids.some((x) => want.includes(x) || up.includes(x));
      if (own.length) { if (s.scope === "first" ? !want.includes(own[0]) : !hit(own)) return { ok: false, reason: "other_case" }; continue; }
      if (s.scope !== "required") { if (h.cases[s.id].length === 1 && !hit(h.cases[s.id])) return { ok: false, reason: "other_case" }; continue; }
      const around = h.cases[s.id].length ? h.cases[s.id] : d.cases[s.id];
      if (around.length ? hit(around) : s.appliesTo ? want.some((x) => doc?.appliesTo?.some((y) => y.startsWith(x))) : s.byProduct && (doc?.products?.includes("all-credit") || want.some((x) => doc?.products?.includes(x)))) continue;
      return { ok: false, reason: "other_case" };
    }
    const b = q.amount && bandOf(line);
    if (q.amount) {
      if (b && (q.amount.more ? b.upTo <= q.amount.n : q.amount.less ? b.over >= q.amount.n : !(q.amount.n > b.over && q.amount.n <= b.upTo))) return { ok: false, reason: "other_amount" };
    }
    let points = 0;
    const direct = q.aspects.some((a) => a !== "bound" && l.aspects.has(a));
    for (const a of q.aspects) {
      if (l.aspects.has(a)) points += 1;
      else if (h.aspects.has(a) && a !== "bound") points += 0.5;
      else if (direct && d.aspects.has(a) && a !== "bound") points += 0.25; // one thing in the sentence, the other in its document's name
      else return { ok: false, reason: "not_asked" };
    }
    const has = (set, g) => set.has(g.t) || g.alts.some((alt) => alt.length && alt.every((x) => set.has(x)));
    let met = 0;
    for (const g of q.plain) {
      if (has(l.tokens, g)) { points += 1; met++; } else if (has(h.tokens, g)) { points += 0.5; met++; } else if (has(d.tokens, g)) { points += 0.25; met++; }
    }
    if (q.plain.length && met / q.plain.length < (q.aspects.length ? 0.5 : 0.6)) return { ok: false, reason: "not_asked" };
    const t = normalize(line);
    if ((q.time && !TIME.test(t)) || (q.number && !NUMBER.test(t)) || (q.much && !AMOUNT.test(t))) return { ok: false, reason: "no_figure" };
    const asked = q.aspects.length + q.plain.length, named = Object.values(q.cases).some((x) => x.length);
    if (!asked && !named) return { ok: false, reason: "not_asked" };
    // Only a case was named ("What is a doubtful asset?"): the sentence itself has to be about it.
    if (!asked && !sets.some((s) => q.cases[s.id].length && l.cases[s.id][0] === q.cases[s.id][0])) return { ok: false, reason: "not_asked" };
    // How directly it answers, for choosing between sentences that all pass:
    //   named   it names the product or case itself, or sits in a document about it
    //   main    it states the thing asked about itself, not only its heading
    //   band    it is the band the amount falls in
    //   kin     it names the wider case (a term loan, for a home-loan question)
    //   rest    it is the source's own catch-all ("all other loans")
    const need = sets.filter((s) => s.scope === "required" && q.cases[s.id].length), names = (r, s) => r.cases[s.id].some((x) => q.cases[s.id].includes(x));
    const lead = (q.main && h.aspects.has(q.main) ? 0.4 : 0) + (q.who && (/^who\b/i.test(heading) || WHO.test(t)) ? 1 : 0) + (sets.some((s) => s.scope === "if-named" && q.cases[s.id].length && names(l, s)) ? 0.5 : 0);
    return { ok: true, reason: null, score: (asked ? points / asked : 0.5) + lead, named: need.every((s) => names(l, s) || names(h, s) || names(d, s)), main: !q.main || l.aspects.has(q.main) || sets.some((x) => x.scope === "if-named" && names(l, x)), about: Boolean(q.main && h.aspects.has(q.main)), band: Boolean(b), kin: sets.some((s) => q.cases[s.id].some((x) => l.cases[s.id].includes(s.parents[x]))), rest: /\ball other\b/.test(t) };
  }
  return { question, judge };
}
