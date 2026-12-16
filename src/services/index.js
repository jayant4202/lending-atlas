// Service registry: builds the per-request service bus. Stateless services (and their caches) are
// created once per isolate and reused; request-scoped services (generator, which needs env secrets,
// and corpus, which needs the D1 binding) are created per request. To move a service to its own
// Worker, register its service-binding RPC stub here under the same name (docs/engineering/SERVICES.md).

import { ServiceBus } from "./bus.js";
import { makeQueryService } from "./query.js";
import { makePolicyService } from "./policy.js";
import { makeRetrievalService } from "./retrieval.js";
import { makeRerankService } from "./rerank.js";
import { makeComposerService } from "./composer.js";
import { makeVerifierService } from "./verifier.js";
import { makeGeneratorService } from "./generator.js";
import { makeCorpusService } from "./corpus.js";
import { tokenize, hashedVector } from "../lib/text.js";

let shared = null;
const VIEW_SERVICES = ["retrieval", "rerank", "composer", "verifier"];

export function sharedServices(kb) {
  if (!shared || shared.version !== kb.version) {
    const policy = makePolicyService();
    shared = {
      version: kb.version,
      query: makeQueryService(kb),
      policy,
      retrieval: makeRetrievalService(kb),
      rerank: makeRerankService(kb),
      composer: makeComposerService(kb),
      verifier: makeVerifierService(kb, policy),
    };
  }
  return shared;
}

/**
 * A request-local view of the knowledge index: the curated index plus corpus passages found for
 * this question, appended after the curated chunks (so curated indexes stay valid). Corpus chunks
 * get the same derived fields the build gives curated ones (token length, hashed vector).
 */
export function overlayKb(kb, extra) {
  const known = new Set(kb.docs.map((d) => d.id));
  const docs = [...kb.docs, ...extra.docs.filter((d) => !known.has(d.id))];
  const docById = new Map(docs.map((d) => [d.id, d]));
  const vectors = [...kb.vectors];
  const chunks = [...kb.chunks];
  const idxById = new Map();
  for (const c of extra.chunks) {
    const d = docById.get(c.docId);
    const toks = tokenize(`${c.lines.join(" ")} ${c.heading} ${c.heading} ${d.title} ${d.short} ${c.topics.join(" ").replace(/-/g, " ")} ${c.products.join(" ").replace(/-/g, " ")}`);
    const v = hashedVector(toks, kb.idf, kb.vectorDim);
    const flat = [];
    for (const [k, x] of [...v.entries()].sort((a, b) => a[0] - b[0])) if (Math.abs(x) >= 0.001) flat.push(k, x);
    idxById.set(c.id, chunks.length);
    chunks.push({ ...c, len: toks.length });
    vectors.push(flat);
  }
  return { ...kb, version: `${kb.version}+corpus`, docs, chunks, vectors, corpusIdx: idxById };
}

export function buildBus({ kb, env = {}, cfg, trace, generatorOptions, allowGeneration = true, corpus = true } = {}) {
  const s = sharedServices(kb);
  const bus = new ServiceBus(trace, { timeoutMs: 5000 });
  for (const name of ["query", "policy", ...VIEW_SERVICES]) {
    bus.register(name, env[`${name.toUpperCase()}_SERVICE`] || s[name]);
  }
  if (corpus && cfg?.corpusEnabled && env.DB) bus.register("corpus", env.CORPUS_SERVICE || makeCorpusService(env.DB, cfg));
  // Live generation joins the bus only when enabled AND the gateway reserved a slot under the daily cap.
  const withGenerator = cfg?.generationEnabled && allowGeneration;
  if (withGenerator) bus.register("generator", makeGeneratorService(kb, env, cfg, generatorOptions));
  /** Re-points the index-reading services at a request-local view (same bus, same trace). */
  bus.rebind = (view) => {
    for (const name of VIEW_SERVICES) if (!env[`${name.toUpperCase()}_SERVICE`]) {
      bus.register(name, name === "retrieval" ? makeRetrievalService(view) : name === "rerank" ? makeRerankService(view) : name === "composer" ? makeComposerService(view) : makeVerifierService(view, s.policy));
    }
    if (withGenerator) bus.register("generator", makeGeneratorService(view, env, cfg, generatorOptions));
  };
  return bus;
}
