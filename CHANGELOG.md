# Changelog

All notable changes to Lending Atlas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Detailed per-release notes, including rollback, are in [docs/engineering/VERSION-HISTORY.md](docs/engineering/VERSION-HISTORY.md).

## [Unreleased]

## [2.2.0] - 2027-01-02

A security review and seven test personas, from a first-time phone user to a security researcher, and the fixes for what they found. No data migration, secret or paid service.

### Added
- **Everyday wording:** short forms, lakh and thousand amounts ("3L", "35k"), one-letter slips and common Hindi words in English letters are put into the rulebook's words before the search (`src/lib/plain.js`, lists in `kb/ontology.json`). The page shows how the question was read.
- Questions about two amounts ("₹2 lakh and ₹7 lakh") get an answer for each.
- A "Short forms" line under an answer, "Go back to your last answer", and "Skip to the question box".
- "Is it still in force?" for withdrawn documents.
- Config `FREE_REFUSALS_PER_WINDOW`.
- 55 exact-answer questions, 8 unit tests and 11 browser tests. [PERSONAS.md](docs/engineering/PERSONAS.md).

### Changed
- **A question the sources don't cover no longer uses up the free question** (the first 3 in a period). Off-topic questions still count.
- A withdrawn rule is no longer mixed with current ones unless it answers as directly.
- "Strong match" is shown only when a point states everything that was asked.
- Nothing is offered as "closest" to a question about something else.
- The share of helpful ratings is shown from 10 ratings. Dashboard figures are always fresh, and printing shows every row.

### Fixed
- **Security:** five fixes to input handling, limits and logging, and one to how limits are counted ([SECURITY.md](SECURITY.md#fixed-in-220)).
- Screen readers heard only the first point, and not that a rule is withdrawn.
- Keyboard focus was lost after deleting a chat or a chart and on Back, and controls could hide behind the question box.
- Ask with nothing typed, or at the limit, gave no reason.
- A damaged saved chat could stop the page.
- An off-topic question in a chat was treated as part of the earlier topic.
- An example question led to a withdrawn rule.
- The "100 ms" label on the answer-time chart was cut off.

## [2.1.0] - 2026-12-27

Shows only the points that answer the question, and rebuilds the navigation, layout and dashboard. No data migration, secret or paid service.

### Added
- **Answer test** (`src/services/focus.js`): every sentence is checked against the question for the case, the amount and what is being asked. The maker uses it to choose, and the checker runs it again before anything is shown.
- **Exact-answer release gate:** 136 new test questions (`eval/precision.json`). The build fails below 95% exactly right, below 95% of points on the question, or if any uncovered question is answered.
- **Dashboard:** eight key figures and up to twelve charts (stacked days, rings, columns, bars and lines), each category in its own colour with its name and value beside it. Release-test and library figures show even before there are visitors, and are labelled as such.
- Config `ANSWER_KEEP`, and build settings `EVAL_MIN_EXACT` and `EVAL_MIN_PRECISION`.

### Changed
- **Dashboard is in the main menu; Sources moved to the footer.**
- **The footer shows the version number only.**
- The Ask screen is centred at every size, and the footer is one compact row.
- Generated claims (still off) must be supported by one source sentence, not a mix of several, and may not add or drop a "not".
- The answer index is built while the Worker starts, not during the first question.
- Cached answers are also keyed by release, so a new release never shows an answer made by the old one.

### Fixed
- Answers listed neighbouring cases and other amount bands beside the right one. On the same 136 questions, 2.0.0 was exactly right on 24 and this release on 134.
- Uncovered questions that shared a word with a source were answered: 28 of 38 in 2.0.0, none now (ISSUES #20).
- After pressing Enter on a wide screen, the cursor jumped from the question box to the source panel.

### Removed
- The bookshelf on the Ask screen, the About page and the Version history page. Their old links open Ask.
- Config `MIN_COVERAGE`, replaced by the answer test.

## [2.0.0] - 2026-12-26

A redesign built around asking a question and checking the answer, plus three accuracy fixes. One additive migration (`0003_traffic.sql`). Retrieval, the maker and checker, the knowledge base, the evaluation cases and the usage limits are unchanged.

### Added
- **Follow-ups in the same chat:** the question box stays under the latest answer, so a follow-up needs no extra step.
- **Every point opens its exact source on the page**, by tap, mouse or keyboard: beside the answer on wide screens, under the point on phones and tablets. The cited sentence is highlighted and shown first, with the status, dates and a link to the publisher.
- **Traffic label:** `request_log.traffic` and `query_log.traffic` (`visitor` or `test`). Our smoke and live tests send `x-traffic: test`. It is only a label: limits, rate limits and logging don't read it.
- Sources: search and filters are kept in the address, so a view can be shared or reloaded.
- Tests: a tablet profile, ten screen sizes, both themes on every screen and answer state, the theme picker, old links with Back and Forward, and saved data from 1.2.3.
- `npm run check:docs`, also in CI: links, indexes, record order and rollback plans, the same check in every project.

### Changed
- **Ask is the home screen**, and Home and Ask share one question box. The menu is Ask, Sources and How it works. "How to use" is part of How it works; Dashboard and Status moved to the footer. Every old link still works.
- "Not covered" is a plain result with the closest sources, not a warning.
- The free-question limit is stated once, and the character count appears only near the limit.
- Dashboard: three figures, charts in an even grid, one colour per chart, no empty tiles, custom charts under "Add your own charts and figures".
- Status: a list in plain words, with technical detail behind a tap.
- A still drawing of the source library replaces the animated background.

### Fixed
- **The dashboard counted our own tests as visitors' questions** (32 of 33 in 30 days). It now counts visitors only and says how many it left out. Older rows can't be told apart, so they are left out too and expire after 30 days.
- **The site described a larger library than the one that is live.** Counts now come from the live source list, the internal document is no longer counted (ISSUES #3), and the 1.2.0 history entry says the larger library isn't available until it is loaded. Both update by themselves.
- **"Usually in well under a second"** is now "usually within a few seconds"; the live average was about 2.6 seconds.
- A slow "questions left" reply could turn Ask back on after the limit was used.
- On a 320 px screen with a wide system font, as on many Linux and some Android devices, the header pushed the theme button off the edge.
- The new dashboard could hang in Firefox on Linux when a table was opened. Found in CI before release.
- Operations guide: Cloudflare preview builds stay off. The old advice could have run branch code against the production database.
- Back and Forward work between screens. A typed question survives errors, reloads and moving between screens.
- The daily live test failed when an earlier browser had already used the week's question. It now accepts the switched-off Ask button, which is correct behaviour.

### Removed
- The animated background and its generator (`npm run gen:background`), the Home dashboard summary, the playable workflow and step-by-step guide, sparklines and per-category chart colours.

## [1.2.3] - 2026-12-21

Closes the six Cloudflare Workers "Potential vulnerability scan" issues. Nothing was exposed; the site answered scanner probes with its home page and HTTP 200, which looked like a hit. No data migration.

### Security
- **Unknown paths returned the home page with 200** (`not_found_handling: single-page-application`), so probes for `/.env`, `/.env.local`, `/.git/HEAD`, `/.git/config`, `/actuator/env`, `/actuator/heapdump`, `/phpinfo.php`, `/wp-login.php` … (about 525 requests from 16 to 20 Dec) looked successful and each made an assets fetch. Navigation is hash-based, so there is no need for a fallback: only files that exist in `public/` (listed at build time in `src/generated/assets.js`) reach the assets binding; any other path is a 315-byte `404` page from the Worker with `x-robots-tag: noindex` and the usual security headers. `not_found_handling` is now `none` as a second line of defence.
- **Unknown `/api/…` routes (e.g. `/api/.env`) read and wrote D1** (rate-limit counter, request log) before answering 404. They now 404 before any visitor hashing or D1 call and are not written to the D1 request log; Workers Logs still records every request with its trace id.

### Added
- Config `STRICT_ASSET_PATHS` (default `true`): `false` hands unknown paths to the assets binding again (kill switch).
- Smoke test: `/.env`, `/.git/HEAD`, `/wp-login.php`, `/actuator/env`, `/api/.env` must return 404 in production.

## [1.2.2] - 2026-12-21

Security fixes for the four GitHub code-scanning (CodeQL) alerts raised on 1.2.1. No behaviour, data or config change.

### Security
- **Email redaction could take quadratic time** on a long run of characters such as `%` with no `@` (CodeQL alert 1, `js/polynomial-redos`, high, `src/lib/pii.js`). Every log line passes through `redactPII`, so a crafted request could burn Worker CPU. Emails are now found by a linear scan from each `@`; the matches are unchanged (differential test: 200,000 random inputs, 0 differences) and 200,000-character attack strings finish in milliseconds.
- **Tab loaders were looked up on a plain object by a name from the URL** (alert 2, `js/unvalidated-dynamic-method-call`, `public/app.js`). `route()` already replaced unknown names with Home, so it was not reachable, but the lookup is now a fixed `Map` with a function check.
- **RBI page parser removed `<script>`/`<style>` with a pattern that missed `</script >` and could reassemble split tags** (alerts 3 and 4, `js/bad-tag-filter` and `js/incomplete-multi-character-sanitization`, `scripts/corpus/parse-rbi.mjs`, build time only). Replaced by `stripScriptsAndStyles()`: end tags as browsers accept them, applied until nothing changes, unclosed elements dropped to the end. All 2,162 cached RBI pages parse byte-identically, so the corpus does not change.

## [1.2.1] - 2026-12-16

Fixes the failed 1.2.0 post-deploy checks and replaces the background. No data or config migration.

### Fixed
- **1.2.0 live browser suite failed** (2 tests × Chromium and iPhone): it looked for the old headline "Ask about lending", and `getByLabel("Your question")` now matches both the Home and the Ask-tab boxes. The suite now uses ids and roles, not marketing copy, also visits the Ask tab and the footer pages, and accepts the weekly-limit notice by its error code (`data-code` on error cards) instead of by wording.
- **Cloudflare injected its Web Analytics beacon into every page**, which the CSP blocked (two console errors per page view) and which contradicted the Privacy page's "no tracking". With `WEB_ANALYTICS=false` (the default), HTML now goes out with `Cache-Control: …, no-transform`, Cloudflare's documented opt-out; caching is unchanged.
- The live suite now also runs **before release** against the local Worker (Playwright project `live-suite` in the e2e gate), so a UI change that would break the production check fails in CI first.

### Changed
- **Background redesigned:** four quiet payment rails along the top and bottom edges with bank, card, circular, ledger, ₹, UPI and shield nodes; nothing in the centre where the content sits, and no "AI" core. It reacts to use: the rails speed up while an answer is being worked out (`body.busy`), nodes pulse in turn, everything stops for reduced motion and in background tabs, and nodes hide below 720 px. Generated by `npm run gen:background` (`scripts/gen-background.mjs`).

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
