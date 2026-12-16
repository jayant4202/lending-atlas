// Sources catalogue: one searchable list of every document the assistant can cite (the curated
// index plus the D1 source corpus), with facets for the Sources page: organisation, institution
// type, credit product, document type, status and year.
//
// The corpus catalogue is a few thousand small rows. It is read from D1 once per isolate and kept
// for SOURCES_CACHE_SECONDS, then filtered in memory, so browsing the Sources page costs one D1 read
// per isolate per interval rather than one per keystroke.

const FACETS = ["issuer", "entity", "product", "type", "status", "year"];
const parse = (s) => { try { return JSON.parse(s); } catch { return []; } };
const ENTITY_LABEL = { "commercial-banks": "Commercial Banks", nbfc: "Non-Banking Financial Companies", "cooperative-banks": "Urban Co-operative Banks", aifi: "All India Financial Institutions", "payment-system-operators": "Payment System Operators", "small-finance-banks": "Small Finance Banks", "payments-banks": "Payments Banks" };

let memo = { at: 0, key: "", docs: null };

function fromCurated(d) {
  return {
    id: d.id, title: d.title, short: d.short, issuer: d.issuer, docType: d.docType, ref: d.ref, issued: d.issued, updated: d.updated,
    status: d.status, withdrawnOn: d.withdrawnOn || null, url: d.url, products: d.products, topics: d.topics,
    entities: (d.appliesTo || []).map((e) => ENTITY_LABEL[e] || e), evidence: d.evidence, lastVerified: d.lastVerified,
    sections: Array.isArray(d.sections) ? d.sections.length : d.sections, chunks: Array.isArray(d.chunks) ? d.chunks.length : d.chunks,
    collection: "curated",
  };
}

async function corpusDocs(db) {
  const { results = [] } = await db.prepare(
    "SELECT id, title, short, issuer, doc_type, ref, dept_ref, department, issued_on, updated_on, status, withdrawn_on, url, entities, products, topics, evidence, verification, verified_on, chunk_count FROM corpus_doc",
  ).all();
  return results.map((d) => ({
    id: d.id, title: d.title, short: d.short || d.title, issuer: d.issuer, docType: d.doc_type, ref: d.ref || d.dept_ref || "", issued: d.issued_on || "",
    updated: d.updated_on || "", status: d.status, withdrawnOn: d.withdrawn_on, url: d.url, products: parse(d.products), topics: parse(d.topics),
    entities: parse(d.entities), department: d.department, evidence: d.evidence, verification: d.verification, lastVerified: d.verified_on, chunks: d.chunk_count,
    collection: "corpus",
  }));
}

export async function loadCatalogue({ kb, env, cfg, now = Date.now() }) {
  const key = kb.version;
  if (memo.docs && memo.key === key && now - memo.at < cfg.sourcesCacheSeconds * 1000) return memo.docs;
  const curated = kb.docs.filter((d) => d.access === "public").map(fromCurated);
  let corpus = [];
  let corpusOk = true;
  if (cfg.corpusEnabled && env.DB) {
    try { corpus = await corpusDocs(env.DB); } catch { corpusOk = false; }
  }
  const docs = [...curated, ...corpus.filter((d) => !curated.some((c) => c.url === d.url))];
  // Don't pin a failed read: try again on the next request.
  if (corpusOk) memo = { at: now, key, docs };
  return docs;
}

const facetValues = (d, f) => f === "issuer" ? [d.issuer] : f === "entity" ? d.entities : f === "product" ? d.products : f === "type" ? [d.docType] : f === "status" ? [d.status] : [String(d.issued || "").slice(0, 4)].filter(Boolean);

/**
 * @param {{ docs: object[], params: URLSearchParams, pageSize: number }} p
 * @returns {{ total, page, pages, docs, facets }}
 */
export function querySources({ docs, params, pageSize }) {
  const q = (params.get("q") || "").trim().toLowerCase().slice(0, 100);
  const terms = q.split(/\s+/).filter(Boolean);
  const want = Object.fromEntries(FACETS.map((f) => [f, (params.get(f) || "").slice(0, 120)]).filter(([, v]) => v));
  const textOk = (d) => !terms.length || terms.every((t) => `${d.title} ${d.short} ${d.ref} ${d.issuer} ${d.department || ""} ${d.products.join(" ")} ${d.topics.join(" ")} ${d.entities.join(" ")}`.toLowerCase().includes(t));
  const facetOk = (d, skip) => Object.entries(want).every(([f, v]) => f === skip || facetValues(d, f).includes(v));
  const matched = docs.filter((d) => textOk(d) && facetOk(d));
  // Facet counts ignore their own filter, so a reader can switch values without clearing first.
  const facets = {};
  for (const f of FACETS) {
    const counts = new Map();
    for (const d of docs) if (textOk(d) && facetOk(d, f)) for (const v of new Set(facetValues(d, f))) counts.set(v, (counts.get(v) || 0) + 1);
    facets[f] = [...counts.entries()].sort((a, b) => (f === "year" ? b[0].localeCompare(a[0]) : b[1] - a[1] || a[0].localeCompare(b[0]))).slice(0, 60).map(([value, count]) => ({ value, count }));
  }
  const order = params.get("sort") === "title" ? (a, b) => a.short.localeCompare(b.short) : (a, b) => (a.collection === b.collection ? 0 : a.collection === "curated" ? -1 : 1) || String(b.issued).localeCompare(String(a.issued));
  // With a search, documents whose title names every term come first; the chosen order applies within each group.
  const inTitle = (d) => terms.length > 0 && terms.every((t) => `${d.title} ${d.short}`.toLowerCase().includes(t));
  matched.sort((a, b) => (inTitle(b) - inTitle(a)) || order(a, b));
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1));
  return { total: matched.length, page, pages, pageSize, docs: matched.slice((page - 1) * pageSize, page * pageSize), facets, filters: want, q };
}
