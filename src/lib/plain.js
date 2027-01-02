// Puts everyday wording into the words the rulebook uses before a question is searched or judged: short forms
// ("max", "3L", "35k", "lac") and common Hindi words in English letters ("kitna", "kab", "wapas"). The lists are data:
// `plain` in kb/ontology.json. Slips of the keyboard ("penalti") are corrected only towards a short list of lending words. Hindi words are read only when the question has one that English doesn't use, so an
// English question is never changed by them. It rewords the question only; answers still come word for word from sources.

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...list].sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu");
const UNITS = [[/(\d)\s?l(?![\p{L}\p{N}])/giu, "$1 lakh"], [/(\d)\s?cr(?![\p{L}\p{N}])/giu, "$1 crore"], [/(\d)\s?k(?![\p{L}\p{N}])/giu, "$1 thousand"]];
const made = new WeakMap();

export function makePlain(ontology) {
  if (!made.has(ontology)) made.set(ontology, build(ontology.plain || {}));
  return made.get(ontology);
}

/** One slip apart: a letter missing, extra, swapped or, in words of five letters or more, wrong. */
function oneSlip(a, b) {
  if (a[0] !== b[0] || a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) || (a.length > 4 && a.slice(i + 1) === b.slice(i + 1));
}

function build({ spelling = [], short = {}, hindi = {}, hindi_only: markers = [], hindi_drop: drop = [] }) {
  const swap = (text, map, re) => text.replace(re, (m) => map[m.toLowerCase().replace(/\s+/g, " ")] ?? m);
  const shortRe = pattern(Object.keys(short)), hindiRe = pattern(Object.keys(hindi)), markRe = markers.length ? pattern(markers) : null, dropRe = drop.length ? pattern(drop) : null;
  /** @returns {{ text: string, hindi: boolean, fixed: boolean }} `known` says whether the library already uses a word. */
  return (asWritten, known = () => true) => {
    let text = String(asWritten), isHindi = false;
    if (markRe && text.search(markRe) >= 0) { isHindi = true; text = swap(text, hindi, hindiRe).replace(dropRe, " "); }
    for (const [re, to] of UNITS) text = text.replace(re, to);
    text = swap(text, short, shortRe).replace(/\s+/g, " ").trim();
    let fixed = false;
    text = text.replace(/(?<![\p{L}\p{N}[-])[a-z]{4,20}(?![\p{L}\p{N}\]-])/giu, (w) => {
      const low = w.toLowerCase();
      if (known(low)) return w;
      const near = spelling.filter((x) => oneSlip(low, x));
      if (near.length !== 1) return w;
      fixed = true;
      return near[0];
    });
    return { text: text || asWritten, hindi: isHindi, fixed };
  };
}
