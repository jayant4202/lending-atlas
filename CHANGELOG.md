# Changelog

All notable changes to Lending Atlas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Detailed per-release notes, including rollback, are in [docs/engineering/VERSION-HISTORY.md](docs/engineering/VERSION-HISTORY.md).

## [1.1.0] - 2026-12-16

Redesign and owner feedback on 1.0. Live generation stays off.

### Added
- **Home** shows the assistant plus a dashboard glance (4 KPIs, 2 charts). **Ask** shows only the assistant.
- **How it works:** the seven-stage answer workflow, selectable, with a "Play the flow" walkthrough.
- **How to use** is now a five-step interactive guide; "Try this question" fills the box without spending the visitor's question.
- **Theme menu** (Dark, Light, System), as on the portfolio, and an **animated payments, lending and AI background** on every page (paused for reduced motion and hidden tabs).
- **Footer pages**, each in the same tab: About, Disclaimer, Privacy, Licence, Version history.
- `CITE_MIN_EVIDENCE` (checker) and `KB_MIN_EVIDENCE` (build): only verified text from public documents can be cited.

### Changed
- **New brand and layout:** teal and indigo on navy, leaner header; clicking "Lending Atlas" goes Home.
- **Status** is a matrix: services (grouped Platform, Answering, Visitor features) on the left, status and key metrics on the right, with summary cards.
- **Dashboard charts** are multi-coloured (validated colourblind-safe palette, light and dark), with plain-language captions, value labels and area fills; "not in KB" reads "Not in verified sources".
- **Sources** cards open the publication on rbi.org.in; the counts line and evidence legend are gone.
- **One free question per visitor per week** (`QUESTIONS_PER_SESSION` default 1, was 10).
- Tagline: "AI assistant for teams building lending and payments products". "Information only, not advice…" lines replaced by the Disclaimer page; no portfolio link in any footer; version/commit/KB line removed (Version history page instead).
- **Knowledge base:** 12 documents, 63 chunks (was 22 / 114). Ten unverified documents are excluded until verified (ISSUES #9). Golden cases g15 and g16 now expect "not covered".
- **Docs:** split into `docs/product/` (roadmap, knowledge base, decisions, PRDs…) and `docs/engineering/` (architecture, setup, testing, rollback, issues, data dictionary…). All links updated.

### Removed
- The About tab (now footer pages) and evidence badges on answers (everything cited is verified).

### Fixed
- Mic didn't stop when clicked again.
- A click on Ask before the script loaded did a native form submit (page reload; question could reach the URL).
- With one question, "questions used" showed 0; How to use showed default limits before config loaded.
- Build commit accepted only as a hex SHA.
- Accessibility: light-mode status contrast, source-card names, focusable status matrix.

[1.1.0]: https://github.com/jayant4202/lending-atlas/releases/tag/v1.1.0

## [1.0.1] - 2026-12-15

### Fixed
- First deploy failed because `wrangler.jsonc` had a placeholder D1 `database_id` (ISSUES.md → Incidents).

[1.0.1]: https://github.com/jayant4202/lending-atlas/releases/tag/v1.0.1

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
