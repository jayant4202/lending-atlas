# Changelog

All notable changes to Lending Atlas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Detailed per-release notes, including rollback, are in [docs/VERSION-HISTORY.md](docs/VERSION-HISTORY.md).

## [1.0.0] - 2026-12-15

First release.

### Added
- **Ask:** typed or spoken questions (browser speech recognition, `en-IN`) answered from a curated knowledge base, with numbered citations, hover/focus citation popovers, evidence labels (sourced / uncertain), confidence labels, a sources list, related reading and a "how this answer was made" trace.
- **No-guess boundaries:** clear refusals for out-of-scope, low-confidence, advice-seeking and prompt-injection questions, with the nearest sources.
- **Agentic answer workflow:** planner → policy → hybrid retriever (BM25 + hashed n-gram vectors, reciprocal rank fusion) → reranker → no-guess gate → maker → checker → presenter, over a service bus with spans, timeouts and per-service errors.
- **Maker–checker:** an extractive maker that emits only verbatim source sentences, and a checker that verifies citation, RBAC, verbatim grounding (or claim support plus numeric grounding for generated text), evidence label and relevance. Up to one revision loop.
- **Live generation (off):** an optional Claude Opus 5.5 maker with structured output, server-side refusal fallbacks, a daily site-wide cap and automatic fallback to the extractive answer.
- **Knowledge base:** 21 public documents (11 RBI directions and circulars verified against RBI's text with paragraph references, 5 RBI overviews marked uncertain, 5 lending-infrastructure explainers and playbooks) plus 1 restricted demo document for access-control tests. 114 chunks.
- **Dashboard:** KPI tiles, built-in charts, a custom chart and KPI builder saved in the browser, Export PDF.
- **Sources, Status, How to use, About (privacy and licence)** tabs.
- **Weekly usage pass:** one 30-minute, 10-question session per visitor per 7 days, using signed-cookie and IP pseudonyms. Site-wide daily ceiling. Fails closed.
- **Security:** strict CSP (self only), HSTS, frame denial, same-origin POSTs, per-visitor rate limit, Idempotency-Key replay, PII masking (PAN, Aadhaar, card, account, UPI id, email, phone, IP), AES-256-GCM encryption of stored questions, RBAC with pre-filter and checker enforcement.
- **Observability:** W3C trace context on every response, structured PII-free logs, request and query logs in D1, Workers Logs and traces at 100% sampling with persistence, daily retention purge.
- **Evidence enforcement at build:** `sourced` sections must cite paragraphs or annex rows, and no section may claim stronger evidence than its document.
- **Quality gates:** golden-set eval on every build (fails below 90% pass, below 100% faithfulness or on any leak), 61 unit/integration/service tests, 88 end-to-end tests across 5 browser profiles with axe, Lighthouse budgets, secret scan, dependency audit, Semgrep.
- **Docs:** architecture, setup, operations, observability, rollback, testing, issues, roadmap, data dictionary, decisions, knowledge-base governance and verification, plus PM and engineering sections.

### Fixed
- First deploy failed because `wrangler.jsonc` had a placeholder D1 `database_id`; it now names the production database (ISSUES.md → Incidents).

[1.0.0]: https://github.com/jayant4202/lending-atlas/releases/tag/v1.0.0
