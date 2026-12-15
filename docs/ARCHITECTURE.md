# Architecture

Lending Atlas is one Cloudflare Worker that serves a static UI and a JSON API. Inside the Worker the work is split into **services with JSON contracts** on a service bus, orchestrated as an **agentic maker–checker workflow**. The knowledge index is compiled at build time, so a question needs no database read to be answered. D1 holds only usage, logs and feedback. The design keeps three promises: **no guessing**, **every point cited**, and **clear failure**.

## Components

```
                         ┌──────────────────────── Cloudflare edge ────────────────────────┐
 Browser                 │  Worker "lending-atlas"                                         │
 public/ (HTML, CSS, JS) │                                                                 │
   Ask · Dashboard ·  ───┼─► Gateway (src/index.js)                                        │
   Sources · Status ·    │     routing · security headers · trace context · rate limit     │
   How to use · About    │     weekly pass · idempotency · answer cache · request logging  │
                         │        │                                                        │
                         │        ▼ ServiceBus (src/services/bus.js): spans, timeouts, errors
                         │   Orchestrator (orchestrator.js)                                │
                         │     planner ─► policy ─► retriever ─► reranker ─► no-guess gate │
                         │       (query)   (RBAC)   (BM25+vec,    (heuristic)              │
                         │                           RRF)                                  │
                         │     ─► maker: composer (extractive) │ generator* (LLM)          │
                         │     ─► checker: verifier ─► (revise ≤1) ─► presenter            │
                         │                                                                 │
                         │   Knowledge index (src/generated/kb-index.js, built from kb/)   │
                         │   Services: quota · metrics · health                            │
                         │        │                                                        │
                         │        ▼                                                        │
                         │   D1 "lending-atlas": request_log, query_log, feedback,         │
                         │                       usage_pass, idempotency, counter          │
                         │   Cron 03:23 UTC: retention purge                               │
                         └─────────────────────────────────────────────────────────────────┘
                                         * off by default; Anthropic API when enabled
```

| Component | File | Responsibility |
|---|---|---|
| Gateway | `src/index.js` | HTTP edge: routes, headers, validation, quota, idempotency, cache, logging, error envelope |
| Service bus | `src/services/bus.js` | Registry and calls with child spans, timeouts, `ServiceError` naming the failed service |
| Service registry | `src/services/index.js` | Builds the bus per request; stateless services shared per isolate; `env.<NAME>_SERVICE` overrides for splitting a service into its own Worker |
| Orchestrator | `src/services/orchestrator.js` | The agentic workflow and its trace (`steps`) |
| Planner | `src/services/query.js` | Normalise, classify (in scope, advice, injection), split multi-part questions, ontology expansion (synonyms, acronyms) |
| Policy | `src/services/policy.js` | Role → readable access levels; server-side only |
| Retriever | `src/services/retrieval.js` | BM25 and hashed-vector search over allowed chunks, reciprocal rank fusion |
| Reranker | `src/services/rerank.js` | Concept coverage, fused retrieval score, heading match, exact phrase match, product match |
| Composer (maker) | `src/services/composer.js` | Extractive draft: verbatim source sentences, numbered citations |
| Generator (maker) | `src/services/generator.js` | Optional LLM draft with structured output (off) |
| Verifier (checker) | `src/services/verifier.js` | Citation retrieved, RBAC, grounding, evidence label, relevance; verdict approve, revise or reject |
| Quota | `src/services/quota.js` | Weekly pass, global ceiling, fail closed |
| Metrics | `src/services/metrics.js` | Dashboard datasets from D1, the eval and the KB |
| Health | `src/services/health.js` | Per-service status, including a canary question through the full workflow |
| Ingestion | `scripts/build-kb.mjs` | Validate metadata, chunk by section, BM25 postings, vectors, ontology |
| Eval gate | `scripts/eval.mjs` | Golden set: retrieval and answer quality; fails the build |

Each service is documented in [engineering/SERVICES.md](engineering/SERVICES.md). The workflow and its maker–checker rules are in [engineering/AGENTIC-WORKFLOWS.md](engineering/AGENTIC-WORKFLOWS.md).

## Request flow: `POST /api/ask`

1. **Gateway checks:** same origin, JSON, body ≤ 4 KB, question 1–400 characters. Production without `VISITOR_HASH_KEY` returns 503.
2. **Identity:** signed `la_vid` cookie (set if missing) and an HMAC IP pseudonym. Neither raw value is stored.
3. **Idempotency:** if `Idempotency-Key` was seen for this visitor, replay the stored answer (`idempotent-replay: true`) without charging quota.
4. **Bot check** (when enabled): Turnstile on the first question of a session.
5. **Quota:** reserve the site-wide daily ceiling, then consume one question from the visitor's weekly pass (cookie *and* IP subjects). 429 `weekly_limit` with the reopening time, or 503 `daily_capacity`.
6. **Masking:** PII is replaced with placeholders. Only the masked text goes further.
7. **Cache:** public, extractive answers are cached at the edge by KB version and the masked, normalised question.
8. **Workflow:** planner → policy → retriever → reranker → gate → maker → checker (→ revise) → presenter.
9. **Store:** the idempotent response, and the `query_log` row (masked text, encrypted original, hash, status, citations, latency, mode).
10. **Respond:** answer JSON with `traceId`, `steps`, quota and notices. Every response carries `traceparent` and `x-trace-id`.

## Failure modes

| Failure | What the visitor sees | What happens |
|---|---|---|
| D1 unavailable | "Usage limits can't be checked right now, so questions are paused" (503, reference id) | Fails closed. Status shows Database and Usage limits down. Sources and How to use still work |
| A service throws or times out | "The <service> service didn't respond. Please try again." (503, reference id, retry button) | `ServiceError` names the service. Logged with the trace id |
| Generator unavailable or refuses (when on) | Normal answer with a notice that it was assembled from sources | Extractive fallback |
| Question not answerable | "Not in the knowledge base" with the closest sources | No-guess gate. Logged as `no_answer` with a reason |
| Network drop or client timeout | "Can't reach Lending Atlas" or "taking too long", with retry | Retry reuses the same Idempotency-Key, so it is not charged twice |
| Weekly limit reached | When the next session opens, without a retry button | 429 with `retryAt` |

Details and messages: [engineering/ERROR-HANDLING.md](engineering/ERROR-HANDLING.md).

## Scaling

- **Stateless compute.** Answering is CPU-only over an in-memory index (about 2 ms p95 in-process). Workers scale horizontally with no warm-up beyond the isolate's first load.
- **Index size.** The index is about 440 KB for 114 chunks. The Worker limit allows roughly 50–100× more before the index should move to R2 or Vectorize (roadmap, *Later*). Retrieval is a linear scan of allowed chunks today. Postings-based BM25 keeps it sub-linear in practice.
- **D1 writes per question:** about 3 (pass, counter, idempotency) plus 1 log row, written after the response via `waitUntil` where possible. D1 handles this comfortably at demo scale. The documented next step is Durable Objects for counters if writes contend.
- **Service split.** Any service can move to its own Worker via a service binding with the same name (`env.RETRIEVAL_SERVICE`), with no caller changes.
- **Edge cache** absorbs repeated questions.

## Decisions

Why it is built this way (extractive first, build-time index, hashed vectors instead of an embedding API, fail-closed quota, and so on): [DECISIONS.md](DECISIONS.md).
