# PRD: Knowledge pipeline (ingestion, retrieval, eval gate)

**Problem.** Answers must come only from verified material, be findable with the user's own words, and quality must never silently regress.

## Requirements

| # | Requirement |
|---|---|
| R1 | Curated Markdown sources with validated metadata (owner, access, evidence, dates, references) |
| R2 | Section-bounded, contextual chunks; statements kept verbatim |
| R3 | Hybrid retrieval (BM25 + vectors, RRF) with ontology query expansion and a reranker |
| R4 | RBAC pre-filter before scoring |
| R5 | Golden-set eval on every build, failing the build on quality loss or any leak |
| R6 | KB version on every answer, log row and cache key |
| R7 | Stale-content warnings |
| R8 | Retrieval and answer metrics reported separately |

## Acceptance criteria

recall@4 ≥ 0.95 and MRR ≥ 0.9 on the golden set; faithfulness 1.0; leaks 0; build fails on invalid metadata (`ingest.test.mjs`).

## Later

Embeddings in Vectorize past about 2,000 chunks; cross-encoder reranker; automated change detection on cited RBI pages (alerts, not auto-ingestion).
