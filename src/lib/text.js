// Text processing shared by the build-time ingestion pipeline (scripts/build-kb.mjs) and the runtime
// retrieval services, so documents and queries are always normalised and tokenised the same way.

const STOP = new Set(
  ("a an the and or but if then else of to in on at by for from with without into onto over under is are was were be been being " +
    "do does did can could should would may might must shall will what which who whom whose when where why how that this these those " +
    "it its as i me my we our you your they their them he she his her there here about also any all each per such than too very " +
    "not no nor only own same so some just more most other tell explain please give list show want need know like get got after before during while").split(" "),
);

/** Lower-case, Unicode-normalise and unify symbols so "₹2.5 lakh", "Rs 2.5 lakh" and "rs.2.5 lakh" match. */
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/₹|\brs\.?(?=\s*\d)|\binr\b/g, " rs ")
    .replace(/[‐-―]/g, "-")
    .replace(/[“”‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Very light suffix stemmer: enough to match plurals and simple verb forms without a dictionary. */
export function stem(word) {
  let w = word;
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("es") && /(?:ch|sh|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) w = w.slice(0, -1);
  // Drop a final "e" so "release" and "released" share one stem.
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

/** Raw word tokens (normalised, numbers kept, hyphens split), before stop-word removal. */
export function words(text) {
  return normalize(text)
    .split(/[^a-z0-9.%]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 0 && t.length <= 40);
}

/** Content tokens: stop words dropped, stemmed. */
export function tokenize(text) {
  const out = [];
  for (const w of words(text)) {
    if (STOP.has(w)) continue;
    if (w.length === 1 && !/\d/.test(w)) continue;
    out.push(stem(w));
  }
  return out;
}

export function isStopWord(w) {
  return STOP.has(w);
}

/** Bigrams of adjacent content tokens, used for phrase matching and the hashed vector. */
export function bigrams(tokens) {
  const out = [];
  for (let i = 0; i + 1 < tokens.length; i++) out.push(tokens[i] + "_" + tokens[i + 1]);
  return out;
}

/** FNV-1a 32-bit hash: deterministic and fast, used for feature hashing. */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Hashed n-gram embedding: unigrams, bigrams and character 4-grams of each token, weighted by idf,
 * hashed into `dim` buckets and L2-normalised. Returned as a sparse Map<bucket, weight>. This is the
 * "semantic" leg of hybrid search in v1 (no model call); character n-grams give fuzzy matching on
 * morphology and typos that exact BM25 misses. A model embedding can replace it (src/services/retrieval.js).
 */
export function hashedVector(tokens, idf, dim) {
  const v = new Map();
  const add = (feat, w) => {
    const b = fnv1a(feat) % dim;
    v.set(b, (v.get(b) || 0) + w);
  };
  for (const t of tokens) {
    const w = idf[t] ?? 1;
    add("u:" + t, w);
    if (t.length >= 5) {
      const p = `#${t}#`;
      for (let i = 0; i + 4 <= p.length; i++) add("c:" + p.slice(i, i + 4), w * 0.25);
    }
  }
  for (const bg of bigrams(tokens)) add("b:" + bg, 1.5);
  let norm = 0;
  for (const x of v.values()) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  for (const [k, x] of v) v.set(k, x / norm);
  return v;
}

export function cosineSparse(a, bPairs) {
  // a: Map<bucket, weight>; bPairs: flat array [bucket, weight, bucket, weight, ...]
  let s = 0;
  for (let i = 0; i < bPairs.length; i += 2) {
    const x = a.get(bPairs[i]);
    if (x) s += x * bPairs[i + 1];
  }
  return s;
}

/** Strips markdown emphasis, links and stray whitespace so stored text is clean prose. */
export function cleanLine(line) {
  return String(line)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, "$1")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalised form for duplicate detection and verbatim checks. */
export function canonical(text) {
  return normalize(text).replace(/[^a-z0-9%]+/g, " ").trim();
}

/** Numbers mentioned in a text (e.g. "90", "2.5", "15"). Used by the checker for numeric grounding. */
export function numbersIn(text) {
  return (normalize(text).match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/,/g, ""));
}
