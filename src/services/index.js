// Service registry: builds the per-request service bus. Stateless services (and their caches) are
// created once per isolate and reused; request-scoped services (generator, which needs env secrets)
// are created per request. To move a service to its own Worker, register its service-binding RPC
// stub here under the same name (docs/engineering/SERVICES.md).

import { ServiceBus } from "./bus.js";
import { makeQueryService } from "./query.js";
import { makePolicyService } from "./policy.js";
import { makeRetrievalService } from "./retrieval.js";
import { makeRerankService } from "./rerank.js";
import { makeComposerService } from "./composer.js";
import { makeVerifierService } from "./verifier.js";
import { makeGeneratorService } from "./generator.js";

let shared = null;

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

export function buildBus({ kb, env = {}, cfg, trace, generatorOptions, allowGeneration = true } = {}) {
  const s = sharedServices(kb);
  const bus = new ServiceBus(trace, { timeoutMs: 5000 });
  for (const name of ["query", "policy", "retrieval", "rerank", "composer", "verifier"]) {
    bus.register(name, env[`${name.toUpperCase()}_SERVICE`] || s[name]);
  }
  // Live generation joins the bus only when enabled AND the gateway reserved a slot under the daily cap.
  if (cfg.generationEnabled && allowGeneration) bus.register("generator", makeGeneratorService(kb, env, cfg, generatorOptions));
  return bus;
}
