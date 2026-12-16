# Changelog

All notable changes to Lending Atlas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Detailed per-release notes, including rollback, are in [docs/engineering/VERSION-HISTORY.md](docs/engineering/VERSION-HISTORY.md).

## [1.2.0] - 2026-12-16

Full-text RBI corpus, chats with follow-ups, better Sources search, and fixes for the failed 1.1.0 post-deploy checks. Live generation stays off.

### Added
- **Source corpus (full text):** RBI Master Directions, Master Circulars, amendment directions and notifications are crawled, parsed into verbatim, paragraph-numbered passages and stored in D1 with an FTS5 index (`migrations/0002_corpus.sql`, `scripts/corpus/`). A **corpus agent** joins retrieval as a third leg (BM25 + hashed vectors + FTS5, fused with RRF); the maker–checker pipeline is unchanged, so answers still quote only source text. Current build: 1,780 documents (466 master directions, 448 amendments, 771 notifications, 95 master circulars); 1,394 in force are searchable, 386 withdrawn are listed only. Each distinct passage is stored once: 21,115 searchable passages.
- **Chats on the Ask tab:** several chats per browser; rename, delete, start new, return to older ones with their context. Follow-ups ("what about NBFCs?") are resolved against the earlier question for retrieval only; the answer is still extractive and checked, and shows a *follow-up* badge. Chats stay in `localStorage` (`la-chats`), masked by the server. Home keeps its single-question assistant.
- **Sources search:** server-side `GET /api/sources` with text search and facets (organisation, institution type, credit product, document type, status, year), counts per facet, paging; withdrawn documents are marked.
- **Question meter** under both question boxes: "Questions asked X · Y left this week".
- **Mic animation** while listening (rings and level bars, faster while speech is heard; still for reduced motion).
- **Charts:** eight validated hues plus a hatch texture for categories 9–16, colours fixed per category (not rank); 7-day moving average on daily lines; one-line trend insight; KPI deltas and sparklines.
- Config: `CORPUS_ENABLED`, `CORPUS_TOP_K`, `CORPUS_TIMEOUT_MS`, `CHAT_CONTEXT_TURNS`, `CHAT_MAX_CHATS`, `CHAT_MAX_TURNS`, `SOURCES_PAGE_SIZE`, `SOURCES_CACHE_SECONDS`; corpus tooling `CORPUS_CACHE_DIR`, `CORPUS_OUT_DIR`, `CORPUS_MAX_LINES`, `CORPUS_DELAY_MS`, `CORPUS_NODE`, `CORPUS_MIN_HITS`, `CORPUS_INDEX_WITHDRAWN`, `CORPUS_MIN_SENTENCE_WORDS`, `CORPUS_COMMON_SHARE`, `CORPUS_D1_DAILY_ROWS`, `CORPUS_APP_RESERVE_ROWS`, `CORPUS_REMOTE_MAX_ROWS`, `CORPUS_ROWS_PER_TEXT`. npm scripts `corpus:crawl`, `corpus:build`, `corpus:load:local`, `corpus:load:remote`.

### Changed
- **Built for the free plan.** Corpus storage and search were redesigned before release so that loading and running it never needs a paid Cloudflare plan:
  - each distinct passage stored once with every place it appears (`corpus_text`), no secondary indexes, 32,000-byte FTS pages, withdrawn text not stored, and table fragments and letter sign-offs dropped at build. A full load is about 195,000 rows written (the old layout: about 800,000 for the same crawl), so **3 daily runs**;
  - the loader asks D1 for its own 24-hour write count, keeps 15,000 rows for the live app, writes whole documents newest first, and measures real cost after the first run;
  - the corpus agent runs strict queries first (every concept, then the most common dropped), so a broad question reads hundreds of index entries instead of 25,000; `CORPUS_TOP_K` 8 keeps Worker CPU at 5.9 ms p95 (free limit 10 ms).
- **Licence:** proprietary. No copying, modification, hosting or use without the creator's explicit written, paid permission (LICENSE, README, Licence page, `package.json`).
- **Disclaimer and copy** no longer single out one organisation; the knowledge base is described as regulatory and industry documentation.
- The site's Version history page no longer links detailed release notes.
- Digital Lending Directions 2025 (curated) marked **withdrawn** on 2025-12-04 (consolidated into the entity-wise Credit Facilities directions, confirmed on the RBI page); still retrievable with a notice, ranked below in-force text.
- Home shows two charts: questions per day and corpus documents per institution type (falls back to documents per product until the corpus is loaded).

### Fixed
- **1.1.0 production smoke failed:** `VISITOR_HASH_KEY` and `PII_KEYRING` were set as Workers Builds *build* variables, which the running Worker can't read, so production failed closed (503). They must be runtime secrets (SETUP → Secrets).
- **1.1.0 CI failed:** gitleaks flagged the fixed test key, and the unit job ran the tests before the git-ignored generated index (`src/generated/`) existed. The old fixture value is allowlisted (`.gitleaks.toml`) and replaced, and `npm run test:unit` now builds the index and runs the eval first.
- Grey bars after the seventh category on Home and Dashboard.
- Break-test findings (details in ISSUES): follow-ups lost the earlier topic; an unrelated passage that only named the institution type outranked the answer; a follow-up naming a new institution type kept the old one; prompt injection in chat context wasn't screened; "Deleted vide …" placeholder lines could be quoted; duplicate notification copies of Master Directions; empty notification pages counted as failures; Sources search didn't rank title matches first; Dashboard heading order (axe); CSP blocked an inline style on the meter.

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
