# Architecture

Lending Atlas is one Cloudflare Worker that serves a static UI and a JSON API. Inside the Worker the work is split into **services with JSON contracts** on a service bus, orchestrated as an **agentic maker–checker workflow**. The knowledge index is compiled at build time, so a question needs no database read to be answered. D1 holds only usage, logs and feedback. The design keeps three promises: **no guessing**, **every point cited**, and **clear failure**.

## Components

```
                         ┌──────────────────────── Cloudflare edge ────────────────────────┐
 Browser                 │  Worker "lending-atlas"                                         │
 public/ (HTML, CSS, JS) │                                                                 │
   Ask · Sources ·    ───┼─► Gateway (src/index.js)                                        │
   How it works ·        │     routing · security headers · trace context · rate limit     │
   Dashboard · Status    │     weekly pass · idempotency · answer cache · request logging  │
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
| Answer test | `src/services/focus.js` | Decides whether a sentence answers the question: case, amount, subject. Used by maker and checker |
| Composer (maker) | `src/services/composer.js` | Extractive draft: verbatim source sentences, numbered citations |
| Generator (maker) | `src/services/generator.js` | Optional LLM draft with structured output (off) |
| Verifier (checker) | `src/services/verifier.js` | Citation retrieved, RBAC, grounding, evidence label, relevance; verdict approve, revise or reject |
| Quota | `src/services/quota.js` | Weekly pass, global ceiling, fail closed |
| Metrics | `src/services/metrics.js` | Dashboard datasets from D1, the eval and the KB |
| Health | `src/services/health.js` | Per-service status, including a canary question through the full workflow |
| Ingestion | `scripts/build-kb.mjs` | Validate metadata, chunk by section, BM25 postings, vectors, ontology |
| Eval gate | `scripts/eval.mjs` | Golden set: retrieval and answer quality; fails the build |

Each service is documented in [engineering/SERVICES.md](SERVICES.md). The workflow and its maker–checker rules are in [engineering/AGENTIC-WORKFLOWS.md](AGENTIC-WORKFLOWS.md).

### Front end (2.0.0)

Plain JavaScript modules, no framework or build step. The browser loads the first five; the rest load when their screen opens.

| File | Responsibility |
|---|---|
| `theme.js` | Theme before first paint, and the picker |
| `app.js` | Start-up, screens, history, old links |
| `ui.js` | Shared helpers: DOM building with text only, API calls with a timeout, dates, icons, error cards |
| `ask.js` | Question box, chats, follow-ups, limit, voice |
| `answer.js` | Answers, citations, sources, ratings |
| `sources.js`, `dashboard.js` with `charts.js`, `status.js` | One screen each |

Browser storage: `la-chats`, `la-theme`, `la-dashboard` (all unchanged since 1.2) and `la-draft` for the session.

### Corpus agent (1.2.0)

`src/services/corpus.js` is a service on the bus like the others. For each sub-question it plans FTS5 queries from strictest to loosest and stops once one finds `CORPUS_MIN_HITS` passages: every concept (AND), then the same with the most common concept dropped, one at a time (up to four), then any of the rare words. Commonness comes from `corpus_term`. An OR of common words is never run, because ranking it scores every passage that contains any of them (25,068 for one broad question, against 18 for the strict query), and D1 counts those rows read. Each passage is stored once (`corpus_text`); after one catalogue read for all documents the passages appear in, the agent picks each passage's place: in force (drafts only when the question says "draft"), for the institution type the question names, newest first. It returns passages with their document metadata. The orchestrator merges them into a **request-local view** of the index (`overlayKb` in `src/services/index.js`: curated chunks plus these passages, vectors computed on the fly) and re-binds retrieval, rerank, composer, verifier and generator to it (`bus.rebind`). Retrieval then fuses three rankings with RRF: BM25 and hashed vectors over the whole view, plus the FTS5 order of the corpus passages. Nothing else changes: the no-guess gate, the extractive maker and the checker see one index. If D1 fails or the deadline passes, the corpus step is skipped and the answer uses the curated index; Status reports *degraded*.

```
 crawl.mjs ─► .corpus-cache/ ─► build.mjs (parse-rbi, tags) ─► corpus-build/ ─► load.mjs ─► D1 corpus_* (+FTS5)
                                                                                         │
 POST /api/ask ─► planner ─► policy ─► corpus agent ─► overlay view ─► retrieval (3 legs, RRF) ─► … ─► checker
```

### Chat context (1.2.0)

The browser keeps chats; the server is stateless. A request may carry `context` (earlier questions, validated and PII-masked). If the new question is a follow-up, the planner analyses the combined text for **retrieval only**; the new question's own terms are marked as focus terms for rerank and the composer, and a newly named institution type replaces the earlier one. The response returns `resolvedQuery` (shown) and `contextQuery` (stored by the browser for the next turn). Context never reaches the composer as text, so it can't become a claim.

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
| D1 unavailable | "Usage limits can't be checked right now, so questions are paused" (503, reference id) | Fails closed. Status shows Database and Usage limits down. Sources and How it works still work |
| A service throws or times out | "The <service> service didn't respond. Please try again." (503, reference id, retry button) | `ServiceError` names the service. Logged with the trace id |
| Generator unavailable or refuses (when on) | Normal answer with a notice that it was assembled from sources | Extractive fallback |
| Question not answerable | "Not in the knowledge base" with the closest sources | No-guess gate. Logged as `no_answer` with a reason |
| Network drop or client timeout | "Can't reach Lending Atlas" or "taking too long", with retry | Retry reuses the same Idempotency-Key, so it is not charged twice |
| Weekly limit reached | When the next session opens, without a retry button | 429 with `retryAt` |

Details and messages: [engineering/ERROR-HANDLING.md](ERROR-HANDLING.md).

## Scaling

- **Stateless compute.** Answering is CPU-only over an in-memory index (about 2 ms p95 in-process). Workers scale horizontally with no warm-up beyond the isolate's first load.
- **Index size.** The index is about 440 KB for 114 chunks. The Worker limit allows roughly 50–100× more before the index should move to R2 or Vectorize (roadmap, *Later*). Retrieval is a linear scan of allowed chunks today. Postings-based BM25 keeps it sub-linear in practice.
- **D1 writes per question:** about 3 (pass, counter, idempotency) plus 1 log row, written after the response via `waitUntil` where possible. D1 handles this comfortably at demo scale. The documented next step is Durable Objects for counters if writes contend.
- **Service split.** Any service can move to its own Worker via a service binding with the same name (`env.RETRIEVAL_SERVICE`), with no caller changes.
- **Edge cache** absorbs repeated questions.

## Decisions

Why it is built this way (extractive first, build-time index, hashed vectors instead of an embedding API, fail-closed quota, and so on): [DECISIONS.md](../product/DECISIONS.md).
