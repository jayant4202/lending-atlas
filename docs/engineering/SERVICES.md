# Services

All services are plain objects with JSON-in, JSON-out methods and no shared mutable state. They are registered on the **ServiceBus** (`src/services/bus.js`) per request and called by name: `bus.call("retrieval", "search", {...})`. The bus gives every call a child span (agent, step, duration, ok), a timeout (5 s default; the generator gets `LLM_TIMEOUT_MS` + 2 s) and wraps failures in a `ServiceError` that names the service and method. The gateway maps `ServiceError` to a 503 naming the service.

## Interaction

```
gateway ──► quota (weekly pass, ceiling)            [D1]
   │
   └──► orchestrator
          ├─► query.analyze       (planner)
          ├─► policy.allowedAccess (RBAC)
          ├─► retrieval.search    (BM25 + vectors, RRF)   [KB index]
          ├─► rerank.rerank
          ├─► generator.generate  (optional maker)        [Anthropic API]
          ├─► composer.compose    (extractive maker)
          └─► verifier.check      (checker)  ──► policy.canRead
   buildMetrics() ◄── /api/metrics   [D1, eval, KB]   (module function, not on the bus)
   runHealth()    ◄── /api/health    (runs the canary through the orchestrator)
```

## Catalogue

| Service | Methods | Input → output | Failure behaviour |
|---|---|---|---|
| `query` (planner) | `analyze` | `{q, maxChars, maxSubQuestions}` → `{ok, masked, piiFound, injection, advice, domainHits, subQueries:[…]}` or `{ok:false, code, message}` for invalid input | Pure function; never throws on input |
| `policy` | `allowedAccess`, `canRead` | `{role}` → access levels; `{role, access}` → bool | Unknown role → `public` |
| `retrieval` | `search` | `{sub, allowedAccess, topK, rrfK}` → `{candidates}` | Restricted chunks are never scored for a role that can't read them |
| `rerank` | `rerank` | `{sub, candidates, topN}` → `{ranked:[{idx, score, coverage, …}]}` | Pure |
| `composer` (maker) | `compose` | `{sub, ranked, maxBullets, exclude?}` → `{bullets:[{text, chunkIdx, lineIdx, evidence}]}` | Pure; returns verbatim lines only |
| `generator` (maker, optional) | `enabled`, `generate` | `{question, ranked}` → `{bullets, usage}` | `GenerationError` (refusal, truncated, overloaded, auth, bad_json); orchestrator falls back to `composer` with a notice. Registered only if enabled, keyed and under the daily cap |
| `verifier` (checker) | `check` | `{sub, bullets, retrievedIdx, role, mode}` → `{verdict, approved, rejected:[{reason}]}` | Pure |
| `quota` (called by the gateway, not the bus) | `reserveGlobal`, `consume`, `refund`, `status` | Subjects → pass state | `QuotaError` (`weekly_limit` 429, `daily_capacity` 503); storage failure → `quota_unavailable` 503 (fail closed) |
| `metrics` (module) | `buildMetrics` | `{repo, kb, evalResult, days}` → KPIs and datasets | D1 failure → 503 with a clear message; the dashboard shows it per panel |
| `health` (module) | `runHealth` | → `{status, services:[{id, name, status, ms, detail}]}` | Never throws; each check reports its own status |

## Shared vs per-request

Stateless services (`query`, `policy`, `retrieval`, `rerank`, `composer`, `verifier`) are built once per isolate per KB version and shared. The bus, trace and generator (which holds request-scoped limits) are per request.

## Splitting a service out

The registry (`src/services/index.js`) registers `env.<NAME>_SERVICE` instead of the in-process implementation when that binding exists. To run retrieval in its own Worker:

1. Create a Worker exposing a `WorkerEntrypoint` with the same methods (`search`).
2. Bind it in `wrangler.jsonc`: `"services": [{ "binding": "RETRIEVAL_SERVICE", "service": "lending-atlas-retrieval", "entrypoint": "Retrieval" }]`.
3. Deploy. The orchestrator and tests are unchanged; spans now include the RPC hop.
