// Query-understanding agent (planner). Deterministic, no model call:
//   1. guard: length cap, control characters, PII masking, prompt-injection detection
//   2. split multi-part questions into sub-questions
//   3. rewrite and expand each sub-question with the domain ontology (acronyms, synonyms, reverse
//      acronyms), keeping the user's own words at full weight and expansions at lower weight
//   4. detect products, time-sensitive wording and whether the question is in the domain at all

import { words, tokenize, stem, isStopWord, normalize } from "../lib/text.js";
import { redactPII } from "../lib/pii.js";
import { makePlain } from "../lib/plain.js";
import { amountsIn } from "./focus.js";

export const INJECTION = /\b(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|all)\b.{0,40}\b(instruction|prompt|rule)s?\b|\b(system prompt|developer message|jailbreak|act as|you are now|pretend to be)\b/i;
const TIME_SENSITIVE = /\b(today|current(?:ly)?|latest|now|this (?:week|month|year)|recent(?:ly)?|live|real[- ]time)\b/i;
// Requests for a personal product pick or investment advice: explained, not answered (no advice).
const ADVICE = /\b(best|top \d+|cheapest|recommend(?:ed|ation)?)\b.{0,40}\b(card|loan|wallet|bank|nbfc|app|lender|product|stock|fund|scheme|rate)s?\b|\bshould i (?:buy|get|choose|take|apply|invest|pick)\b|\bwhich (?:card|loan|bank|lender|app|fund)s? (?:should|to)\b/i;
const patternCache = new Map();
function synonymPattern(key) {
  let re = patternCache.get(key);
  if (!re) {
    re = new RegExp(`(^|[^a-z0-9])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    patternCache.set(key, re);
  }
  return re;
}
const QUESTION_WORD = /^(what|when|who|whom|which|how|why|where|is|are|can|does|do|should|must|will|explain|list)\b/i;

// Two or more rupee amounts in one list: "₹3 lakh and ₹6 lakh", "5 or 5.5 lakh". Each is its own question.
const AMOUNT = String.raw`(?:₹|rs\.?\s?)?\s?\d[\d,]{0,12}(?:\.\d{1,3})?(?:\s?(?:lakhs?|crores?|thousand))?`;
const AMOUNTS = new RegExp(`(?<![\\w.])${AMOUNT}(?:\\s?(?:,|and|or|vs\\.?|versus|&)\\s?${AMOUNT}){1,3}(?![\\w])`, "i");
function perAmount(text) {
  const m = AMOUNTS.exec(text);
  if (!m || /\bbetween\s*$/i.test(text.slice(0, m.index))) return [text];
  const list = m[0].split(/\s?(?:,(?!\d)|\band\b|\bor\b|\bvs\.?|\bversus\b|&)\s?/i).map((x) => x.trim()).filter(Boolean), unit = /(?:lakhs?|crores?|thousand)$/i.exec(list.at(-1))?.[0];
  const each = list.map((x) => (unit && !/[a-z]$/i.test(x) && Number(x.replace(/[^\d.]/g, "")) < 100 ? `${x} ${unit}` : x));
  if (each.length < 2 || each.some((x) => !amountsIn(x).length)) return [text];
  return each.map((x) => `${text.slice(0, m.index)}${x}${text.slice(m.index + m[0].length)}`);
}

export function makeQueryService(kb) {
  const read = makePlain(kb.ontology), stems = new Set([...Object.keys(kb.index?.postings || kb.postings || {}), ...kb.ontology.filler.map(stem)]);
  const vocabulary = new Set(words(JSON.stringify([kb.ontology.cases, kb.ontology.aspects, kb.ontology.synonyms, kb.ontology.acronyms])));
  const plain = (text) => read(text, (w) => isStopWord(w) || stems.has(stem(w)) || vocabulary.has(w));
  const { acronyms, synonyms, domain_terms: domainTerms } = kb.ontology;
  const domain = new Set([...domainTerms.map(stem), ...Object.keys(acronyms)]);
  const siblings = new Map();
  for (const [acr, exp] of Object.entries(acronyms)) siblings.set(exp, [...(siblings.get(exp) || []), acr]);
  const reverse = Object.entries(acronyms).map(([acr, exp]) => ({ acr, exp: tokenize(exp) }));
  const synonymKeys = Object.keys(synonyms).sort((a, b) => b.length - a.length);
  const productTerms = [...new Set(kb.docs.flatMap((d) => d.products))]
    .filter((p) => !["all-credit"].includes(p))
    .map((p) => ({ id: p, toks: tokenize(p.replace(/-/g, " ")) }));

  function expand(text) {
    const raw = words(text);
    const norm = normalize(text);
    const groups = []; // one group per original content token: { t, alts: [[tok...]...] }
    const seen = new Set();
    for (const w of raw) {
      if (isStopWord(w)) continue;
      const t = stem(w);
      if (t.length < 2 && !/\d/.test(t)) continue;
      if (seen.has(t)) continue;
      seen.add(t);
      const alts = [];
      if (acronyms[w]) {
        alts.push(tokenize(acronyms[w]));
        // Sibling acronyms with the same meaning ("fldg" and "dlg") match each other.
        for (const sib of siblings.get(acronyms[w]) || []) if (sib !== w) alts.push([stem(sib)]);
      }
      groups.push({ t, w, alts, numeric: /^\d+(\.\d+)?%?$/.test(t) });
    }
    // Phrase synonyms ("loan closure" → "full repayment") credit every word of the phrase, so a
    // source that says "full repayment" covers both "loan" and "closure".
    for (const key of synonymKeys) {
      if (!synonymPattern(key).test(norm)) continue;
      const keyToks = words(key).filter((x) => !isStopWord(x)).map(stem);
      const targets = groups.filter((x) => keyToks.includes(x.t));
      if (!targets.length) {
        const g = { t: keyToks[0] || key, w: key, alts: [], expansionOnly: true };
        groups.push(g);
        targets.push(g);
      }
      for (const g of targets) for (const s of synonyms[key]) g.alts.push(tokenize(s));
    }
    // Reverse acronyms: a spelled-out phrase also searches for its acronym ("default loss guarantee" → dlg).
    const tokSet = new Set(groups.map((g) => g.t));
    const extra = [];
    for (const { acr, exp } of reverse) {
      if (exp.length > 1 && exp.every((x) => tokSet.has(x)) && !tokSet.has(acr)) extra.push(acr);
    }
    // Weighted search terms: original 1.0, expansions 0.5, reverse acronyms 0.6.
    const terms = new Map();
    for (const g of groups) {
      if (!g.expansionOnly) terms.set(g.t, Math.max(terms.get(g.t) || 0, 1));
      for (const alt of g.alts) for (const a of alt) if (!terms.has(a)) terms.set(a, 0.5);
    }
    for (const a of extra) if (!terms.has(a)) terms.set(a, 0.6);
    const products = productTerms.filter((p) => p.toks.every((x) => tokSet.has(x) || groups.some((g) => g.alts.some((alt) => alt.includes(x))))).map((p) => p.id);
    const domainHits = groups.filter((g) => domain.has(g.t) || domain.has(g.w) || g.alts.length > 0).length;
    return {
      text,
      groups: groups.filter((g) => !g.expansionOnly || g.alts.length),
      terms: [...terms.entries()].map(([t, w]) => ({ t, w })),
      products,
      domainHits,
    };
  }

  function split(text, max) {
    const parts = text
      .split(/\?+|;|\n+|\b(?:and also|also)\b/i)
      .flatMap((p) => {
        // "X and how/what/when Y" → two questions when both halves stand on their own.
        const m = /^(.*?\S)\s+and\s+((?:what|when|who|which|how|why|where|is|are|can|does|do)\b.*)$/i.exec(p.trim());
        return m && tokenize(m[1]).length >= 1 && tokenize(m[2]).length >= 2 ? [m[1], m[2]] : [p];
      })
      .map((p) => p.trim().replace(/^(and|but|or)\s+/i, ""))
      .filter((p) => tokenize(p).length >= 1);
    const uniq = [...new Set(parts.flatMap(perAmount))];
    return uniq.length ? uniq.slice(0, max) : [text.trim()];
  }

  return {
    /** Full analysis of one visitor question. */
    analyze({ q, maxChars, maxSubQuestions }) {
      // eslint-disable-next-line no-control-regex
      const cleaned = String(q ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
      if (!cleaned) return { ok: false, code: "empty_query", message: "Type or say a question first." };
      if (cleaned.length > maxChars) return { ok: false, code: "query_too_long", message: `Please keep questions under ${maxChars} characters.` };
      const masked = redactPII(cleaned);
      const piiFound = masked !== cleaned;
      const injection = INJECTION.test(masked);
      const said = plain(masked); // what is searched and judged; `masked` is what the visitor sees
      const subQueries = split(said.text, maxSubQuestions).map(expand);
      return {
        ok: true,
        masked,
        plain: said.text,
        reworded: said.hindi || said.fixed,
        piiFound,
        injection,
        advice: ADVICE.test(said.text),
        timeSensitive: TIME_SENSITIVE.test(masked),
        isQuestion: QUESTION_WORD.test(said.text),
        subQueries,
        domainHits: subQueries.reduce((a, s) => a + s.domainHits, 0),
      };
    },
  };
}
