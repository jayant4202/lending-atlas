# Version history

Detailed notes per release: what shipped, why, how it was verified, what was optimised and how to roll it back. The short form is in [CHANGELOG.md](../../CHANGELOG.md).

## Release index

| Version | Date | Theme | Portfolio version that links it |
|---|---|---|---|
| [2.2.0](#220--tested-by-seven-people) | 2027-01-02 | Security fixes; everyday wording understood; refusals not counted; better for keyboards and screen readers | 3.0.0 |
| [2.1.0](#210--only-the-answer) | 2026-12-27 | Only the points that answer the question; dashboard with key figures and charts; simpler footer; centred layout | 1.10.1 (preview image and screenshots still show the older design) |
| [2.0.0](#200--ask-and-check) | 2026-12-26 | Redesign around asking and checking an answer; follow-ups in the same chat; dashboard counts visitors only | 1.10.1 (new preview image and screenshots needed) |
| [1.2.3](#123--scanner-probes-get-a-real-404) | 2026-12-21 | Close the six Cloudflare "potential vulnerability scan" issues: unknown paths 404 without assets or D1 | 1.10.1 (no change needed) |
| [1.2.2](#122--code-scanning-fixes) | 2026-12-21 | Fix the four CodeQL alerts (ReDoS in PII redaction, dynamic method call, two HTML-filter regexes) | 1.10.1 (no change needed) |
| [1.2.1](#121--post-deploy-fixes-and-a-lean-background) | 2026-12-16 | Fix the failed 1.2.0 live suite; stop beacon injection; edge-only animated background | 1.10.1 (no change needed) |
| [1.2.0](#120--full-text-corpus-and-chats) | 2026-12-16 | Full-text RBI corpus; chats with follow-ups; Sources facets; fixes for 1.1.0 smoke and CI | 1.10.1 (no change needed) |
| [1.1.0](#110--redesign-and-verified-only-citations) | 2026-12-16 | Redesign; verified-only citations; one question a week | 1.10.1 |
| 1.0.1 | 2026-12-15 | Deploy fix: real D1 `database_id` (see CHANGELOG) | 1.10.0 |
| [1.0.0](#100--first-release) | 2026-12-15 | First release: cited answers, no guessing | 1.10.0 |

## 2.2.0 — Tested by seven people

**Goal.** No known weakness in the service, and no everyday use that breaks it or confuses someone.

**Why.** The owner asked for a security test and for the app to be tried end to end by personas at every level of skill ([PERSONAS.md](PERSONAS.md)).

### What shipped

| Area | Change |
|---|---|
| Security | Six fixes, listed in [SECURITY.md](../../SECURITY.md#fixed-in-220) |
| Understanding | Everyday wording, misspellings, Hindi in English letters and short amounts are read |
| Answers | Two amounts answered separately; withdrawn rules kept apart from current ones; "Strong match" is stricter |
| Limit | Refusals aren't counted, up to `FREE_REFUSALS_PER_WINDOW` |
| Access | Everything that changes is announced, and the keyboard keeps its place |
| Dashboard | No share on fewer than 10 ratings; fresh figures; complete printouts |

### Accuracy, on the same questions

| Set | 2.1.0 | 2.2.0 |
|---|---|---|
| All 191: exactly the right points | 151 (79%) | 187 (98%) |
| All 191: points that answer the question | 77.6% | 97.8% |
| 36 persona questions | 5 | 36 |
| The 136 questions from 2.1.0 | 134 | 134 |
| Uncovered questions refused | 92% of 51 | 51 of 51 |

**How far to trust this.** The new questions were used for tuning. On 19 questions written afterwards, the first attempt was right on 12 (63%), the same as 2.1.0. So expect the app to handle the kinds of wording people tried, not every wording. Two of those 19 gave a misleading answer, now fixed. Known misses: ISSUES #24 and #25.

### Operator changes

- New optional variable `FREE_REFUSALS_PER_WINDOW` (default 3). No secret, database change or paid service.
- The reference on an answer can now differ from the request's trace id; the `answer` log event has both ([OBSERVABILITY.md](OBSERVABILITY.md)).

### Verification

Full results: [TESTING.md → v2.2.0](TESTING.md#v220-2027-01-02-pre-release-local). Unit **99/99**, end-to-end **324 passed, 99 skipped, 0 failed**. **Not verified:** production, CI on GitHub, real phones, real screen readers, and voice with a real microphone.

### Optimised

| What | Before (2.1.0) | After (2.2.0) |
|---|---|---|
| Masking 20,000 characters of hostile text | stopped by hand, it didn't finish | a few milliseconds |
| JavaScript, all files | 73,760 B | 78030 B (announcements, focus and plain messages) |
| CSS / HTML | 26,298 / 14,284 B | 26719 / 14463 B |
| Lighthouse | 100 in all four | 100 in all four categories on Ask and Dashboard, phone and desktop |

### Rollback

Return to **2.1.0** (commit `b14a1f9`): Cloudflare → Workers & Pages → lending-atlas → Deployments → 2.1.0 → **Rollback**, then revert the 2.2.0 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** the six security weaknesses and the wrong answers return. Prefer fixing forward unless the site is down.
- **Lighter option:** `FREE_REFUSALS_PER_WINDOW=0` counts every question again, without a rollback.
- **Database:** nothing to undo.
- **Visitors' browsers:** saved chats, theme and custom charts work in both versions.
- **Linked system:** the portfolio needs no change.

## 2.1.0 — Only the answer

**Goal.** Show the correct answer and nothing else, refuse the rest, and put the dashboard back where people look for it.

**Why.** The owner's review of 2.0.0: broken layout, core dashboard hidden in the footer and too thin, a Version history and an About page nobody wanted, a decorative bookshelf, and answers that carried extra points.

### What shipped

| Area | Change |
|---|---|
| Answers | New answer test (`src/services/focus.js`), used by the maker and rerun by the checker. Its vocabulary is data, in `kb/ontology.json` |
| Refusals | A question is refused when no sentence answers it, even if a source shares its words |
| Release gate | `eval/precision.json`, 136 questions with the exact points expected. The 25 golden questions are unchanged |
| Navigation | Menu: Ask, Dashboard, How it works. Footer: Sources, Status, Disclaimer, Privacy, Licence and the version number |
| Dashboard | Key figures for answer quality and visitors, then charts in several forms and colours, each with a table |
| Layout | Ask is centred at every size; the shelf is gone |

### Accuracy, on the same 136 questions

| Measure | 2.0.0 | 2.1.0 |
|---|---|---|
| Exactly the right points | 24 (18%) | 134 (99%) |
| Points shown that answer the question | 25% | 98% |
| Uncovered questions refused | 10 of 38 | 38 of 38 |

**How far to trust the 99%.** All 136 questions were used for tuning in the end. The fairer figures are the first attempts on questions not yet tuned for: 38 of 43, 15 of 26 and 19 of 24, or 72 of 93 (77%). Expect a new question to do about that well, with errors leaning towards refusing or adding a point. Known misses: ISSUES #24.

### Operator changes

- No new secrets, database change or paid service.
- `MIN_COVERAGE` is no longer read. It was never set in production; if you set it in the dashboard, delete it.

### Verification

Full results: [TESTING.md → v2.1.0](TESTING.md#v210-2026-12-27-pre-release-local). Unit **91/91**, end-to-end **258 passed, 96 skipped, 0 failed**. **Not verified:** production, CI on GitHub, real phones, screen readers, and voice with a real microphone.

### Optimised

| What | Before (2.0.0) | After (2.1.0) |
|---|---|---|
| JavaScript, all files | 69,295 B | 73,760 B (more chart types) |
| CSS | 24,367 B | 26,298 B |
| HTML | 18,768 B | 14,284 B |
| Transferred, first screen | 47.0 KB | 41.9 KB |
| Lighthouse, Ask and Dashboard, phone and desktop | 100 in all four | 100 in all four |
| Answer time in-process, median / p95 | 0.32 / 0.7 ms | 0.34 / 0.8 ms |

### Rollback

Return to **2.0.0** (commit `c4281c4`): Cloudflare → Workers & Pages → lending-atlas → Deployments → 2.0.0 → **Rollback**, then revert the 2.1.0 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** extra points and wrong answers to uncovered questions return, along with the old menu, About and Version history.
- **Database:** nothing to undo.
- **Visitors' browsers:** saved chats, theme and custom charts work in both versions. A custom chart saved as a ring or columns is drawn in the older plain style in 2.0.0 (read from its code, not tested).
- **Linked system:** the portfolio needs no change.

## 2.0.0 — Ask and check

**Goal.** A product manager, engineer or analyst should see within seconds what Lending Atlas does, ask a question, and check the answer against its source. The number is 2.0.0 because the navigation and every screen changed. No API was removed.

**Why.** An audit of 1.2.3 at eight widths found that phones hid three of seven menu items, Back left the site, tapping a citation left for the RBI website, and there were two question boxes that lost each other's text. Three claims on the site were also wrong. Three directions were designed and scored by an independent reviewer. The owner chose the second ("Shelf", 83 out of 100) with the first one's in-place sources on phones and tablets, plus a follow-up box in the chat.

### What shipped

| Area | Change |
|---|---|
| Ask | One question box on the home screen. After an answer it sits under it, ready for a follow-up in the same chat |
| Answer | The direct answer first, then supporting points. Each has a button that opens the exact source text and a link to the publisher |
| Not covered | A plain result with the closest sources |
| Navigation | Ask, Sources, How it works. On phones these sit at the bottom, always visible. Dashboard, Status and the information pages are in the footer |
| Sources | Search first, filters behind a button, both kept in the address |
| Dashboard | Visitors' questions only, three figures, one colour per chart |
| Look | Portfolio type, spacing, buttons and theme menu; a still bookshelf drawn from the live source list, where the withdrawn document leans |
| Front end | One 62 KB script split into seven modules. Sources, Dashboard and Status load only when opened |

### Accuracy fixes

| Claim | Finding | Fix |
|---|---|---|
| Dashboard usage | 32 of 33 questions in 30 days cited the smoke test's document | Tests label themselves; the dashboard counts rows labelled `visitor` |
| Size of the library | Text described the larger library, which isn't loaded | Text and counts follow `/api/sources` and `/api/health` |
| Answer time | "Well under a second"; the live average was 2.58 s over 7 days | "Usually within a few seconds" |

**Past data.** Nothing is deleted. Rows from before this release have no label, are left out of usage figures and expire after 30 days. The dashboard starts near zero and says when counting started. Anyone could send the label, but all it does is leave their own question out of the figures.

### Operator changes

- Migration `0003_traffic.sql` runs automatically during the deploy. It adds two nullable columns and one index.
- No new secrets or variables.
- `QUESTIONS_PER_SESSION` is still 1 in production, so a visitor can't use the follow-up box until it is raised (ISSUES #19).

### Verification

Full results: [TESTING.md → v2.0.0](TESTING.md#v200-2026-12-26-pre-release-local). Unit **85/85**, evaluation unchanged, end-to-end **255 passed, 96 skipped, 0 failed**. **Not verified:** production, real phones, screen readers, and voice input with a real microphone.

### Optimised

| What | Before (1.2.3) | After (2.0.0) |
|---|---|---|
| JavaScript, all files | 75,822 B | 69,295 B |
| CSS | 39,974 B | 24,367 B |
| HTML | 27,774 B | 18,768 B |
| Transferred, first screen | 55.4 KB | 47.0 KB |
| Lighthouse, phone (performance / accessibility / best practices / SEO) | 97 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| Lighthouse, desktop | 100 in all four | 100 in all four |
| Layout shift, first screen (phone / desktop) | 0.100 / 0.043 | 0 / 0 |
| Taps from arriving to seeing a cited source, starting from an example | 3, and the last one leaves the site | 2 on a wide screen, 3 on a phone, without leaving |
| End-to-end tests | 24 | 58 |

### Known issues

ISSUES #19 (one question a week makes follow-ups unusable), #20 (off-topic questions that share a word with a source can get a weak answer) and #21 (SARFAESI questions are called out of scope).

### Rollback

Return to **1.2.3** (commit `4ed55ae`, live today): Cloudflare → Workers & Pages → lending-atlas → Deployments → 1.2.3 → **Rollback**, then revert the 2.0.0 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** the old interface returns, along with the three wrong claims, and the dashboard counts tests again. Links shared from 2.0.0 with filters in the address open Home.
- **Database:** leave the new columns. 1.2.3 ignores them and writes rows with no label, so questions asked during a rollback are left out of the figures when 2.0.0 returns.
- **Visitors' browsers:** saved chats, theme and custom charts work in both versions.
- **Linked system:** roll back Lending Atlas first. The portfolio only needs to go back if its preview image was already replaced.

## 1.2.3 — Scanner probes get a real 404

Cloudflare Workers → lending-atlas → Issues listed six *PotentialVulnerabilityScan* issues (handled, not crashes), all from automated scanners (Netherlands, "Chrome 126 on Windows" / "Mozilla/5.0"), first seen 16 Dec, last 20 Dec 17:46 UTC, on version `82b4aa9e`:

| Issue | Family | Risk shown | Hits | Sample paths | What the evidence showed |
|---|---|---|---|---|---|
| 099ee958… | secret-files | high | 416 | `/.env`, `/system/.env`, `/.env.local` | home page returned with 200 after an assets fetch ("outbound fetch matched") |
| 2e6f0d21… | known-scanner-path | high | 43 | `/phpinfo.php`, `/php_info.php` | same |
| 839e1496… | source-control | high | 30 | `/.git/HEAD`, `/.git/config`, `/.gitlab-ci.yml` | same |
| 30f71a5d… | debug-endpoints | high | 19 | `/actuator/env`, `/actuator/configprops`, `/actuator/heapdump` | same |
| 6014f3a8… | secret-files | low | 12 | `/api/.env`, `/api/v1/.env` | 404 JSON, but only after a D1 read and write (`d1_first`, `d1_run`, 345 ms) |
| 439dcafc… | wordpress | high | 5 | `/wp-login.php`, `/wp-admin/phpinfo.php` | home page with 200 |

**Exposure:** none. No dotfiles, source or debug endpoints are deployed (`public/` holds 8 files); every probe received the public home page. **Cost:** about 525 Worker requests, 27.5 KB each, and D1 rows for the `/api` probes, all inside the free plan.

### What shipped

- `scripts/build-kb.mjs` writes `src/generated/assets.js` (`ASSET_PATHS`, the files in `public/` plus `/`). `src/index.js` answers any other non-API path with `notFoundPage()` (404, `text/html`, `noindex`, cached 5 minutes) before the assets binding. Switch: `STRICT_ASSET_PATHS`.
- `API_ROUTES` lists the served API routes; anything else under `/api/` is a 404 before `visitorHash`, the rate-limit counter and the D1 request log (`NO_D1_LOG`).
- `wrangler.jsonc`: `not_found_handling` `single-page-application` → `none`.
- `scripts/smoke.sh`: five probe paths must return 404.

### Verification

Full results: [TESTING.md → v1.2.3](TESTING.md#v123-2026-12-21-pre-release-local). Unit **82/82** (new: 13 probe paths and 4 `/api` probes return 404 with zero assets fetches and zero D1 calls; real pages still served; switch off restores the old behaviour); e2e **121 passed**, 2 skipped; local Worker: `/`, `/app.js`, `/robots.txt` 200, probes 404 (315 B). The new smoke checks run against today's production (1.2.2) **fail as expected** (4 × 200), which proves they detect the issue. **Not verified:** the 1.2.3 deploy, the post-deploy smoke, and that Cloudflare stops opening these issues (it may still list probes, now answered 404; they can be marked resolved).

### Optimised

| What | Before (1.2.2) | After (1.2.3) |
|---|---|---|
| Response to a probe path | 27,530 B home page, 200, assets fetch | 315 B, 404, no assets fetch |
| D1 calls per unknown `/api` route | 2 (rate limit read/write) + 1 log row | 0 |
| Unit tests | 81 | 82 |

### Rollback

Fastest: set `STRICT_ASSET_PATHS=false` (unknown paths go to the assets binding, which with `not_found_handling: none` still 404s). Full: return to **1.2.2** (commit `871a91c`) via Cloudflare → Deployments → **Rollback**, then revert the 1.2.3 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** probes get the home page with 200 again and `/api` probes touch D1 again; the five new smoke checks fail. No data, secrets or corpus change.
- **Linked system:** none.

## 1.2.2 — Code-scanning fixes

GitHub code scanning (CodeQL default setup, first run on the 1.2.1 push `85cc7bf`) raised four high-severity alerts. All four are fixed; behaviour is unchanged.

| Alert | Rule | Where | Real risk | Fix |
|---|---|---|---|---|
| 1 | `js/polynomial-redos` (CWE-1333, CWE-400) | `src/lib/pii.js` `EMAIL` | Low to medium: `redactPII` runs on every log line, including error messages; the unbounded local part was retried from every start position, quadratic on a long `%`/letter run with no `@`. V8 locally handled 40,000 characters in about 1 ms, but the Workers runtime is not guaranteed to | `redactEmails()`: linear scan from each `@`, anchored domain check bounded to 255 characters |
| 2 | `js/unvalidated-dynamic-method-call` (CWE-754) | `public/app.js` `route()` | None reachable: `route()` maps unknown names to Home first | `TAB_LOADERS` `Map` + `typeof` check |
| 3 | `js/bad-tag-filter` (CWE-80/116/184/185/186) | `scripts/corpus/parse-rbi.mjs` | Build time only, input is rbi.org.in; output is text rendered with `textContent` | `stripScriptsAndStyles()`: `</script\b[^>]*>` end tags |
| 4 | `js/incomplete-multi-character-sanitization` (CWE-20/80/116) | same line | as above | applied until stable; unclosed element removed to the end |

### Verification

Full results: [TESTING.md → v1.2.2](TESTING.md#v122-2026-12-21-pre-release-local). Summary: unit **81/81** (2 new: linear-time and same-match email redaction; script/style stripping incl. `</script >`, split tags and unclosed elements); eval unchanged (MRR 0.972, faithfulness 1.0, leaks 0); e2e **121 passed**, 2 skipped; differential email test 200,000 inputs, 0 differences; parser output identical on all 2,162 cached RBI pages. **Not verified:** that CodeQL closes the alerts (it re-scans after the push), CI on GitHub, the 1.2.2 deploy and post-deploy smoke.

### Optimised

| What | Before (1.2.1) | After (1.2.2) |
|---|---|---|
| Email redaction, 200,000 `%` characters | Quadratic in the worst case (engine dependent) | 4 ms, linear |
| Tab loader lookup | Object literal rebuilt on every first visit | One `Map`, built once |
| Unit tests | 79 | 81 |

### Rollback

Return to **1.2.1** (commit `85cc7bf`): Cloudflare → Workers & Pages → lending-atlas → Deployments → 1.2.1 → **Rollback**, then revert the 1.2.2 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** the four code-scanning alerts reopen and the ReDoS exposure in log redaction returns. No data, secrets, corpus or config change in either direction.
- **Linked system:** none.

## 1.2.1 — Post-deploy fixes and a lean background

**Goal.** The 1.2.0 production smoke run ([49779686979](https://github.com/jayant4202/lending-atlas/actions/runs/49779686979)) passed its shell checks and deployed commit `bd40b91` correctly, but the live browser suite failed. Fix every cause, make sure this class of failure is caught before release, and replace the background, which pulled the eye to an "AI" hexagon in the centre.

### What failed and why

| Failure | Cause | Fix |
|---|---|---|
| *home page loads…* (Chromium, iPhone) | Test asserted the old headline "Ask about lending"; 1.1.0 changed it to "Know the rule before you build it." | Assert structure (Home's h1, `#q`, each tab's panel and h1) by id and role, not copy |
| *one real question…* (Chromium, iPhone) | `getByLabel("Your question")` matches two boxes since the Ask tab became a chat | Scope to `#panel-home #q` and `#ask-btn` |
| Hidden behind the first failure | Cloudflare Web Analytics auto-injected its beacon (inline script + `static.cloudflareinsights.com`); the CSP blocked both, so every page view logged two console errors | `no-transform` on HTML when `WEB_ANALYTICS=false` (Cloudflare's documented opt-out). Verified by running the fixed suite read-only against production: the console check caught exactly these two errors |
| Process gap | The live suite only ran after deploy, against production | Playwright project `live-suite` runs `tests/live` against the local Worker in the CI e2e gate |

### What shipped

- `tests/live/live.spec.js` rewritten (stable selectors, all 7 tabs and 5 footer pages, `pageerror` captured, limit notice by `data-code`, `no-transform` asserted). Error cards carry `data-code`.
- `src/index.js`: HTML responses get `no-transform` unless `WEB_ANALYTICS=true`.
- Background: `scripts/gen-background.mjs` generates the SVG (four rails on smooth, edge-to-edge curves; seven nodes placed exactly on the rails; six packets). CSS: slower ambient flow (6–8 s), node pulses staggered over 12 s, `body.busy` speeds flows to 1.6–2.2 s while `/api/ask` is in flight (one counter in the `api()` helper covers Home and Ask), nodes and packets hidden below 720 px. Removed: centre hexagon, "AI" text, pulse rings, radial glow and their tokens.

### Verification

Full results: [TESTING.md → v1.2.1](TESTING.md#v121-2026-12-16-pre-release-local). Summary: unit 79/79; eval unchanged (MRR 0.972, faithfulness 1.0); e2e **121 passed**, 2 skipped (118 + 3 live-suite tests); new checks for the clear centre, the busy state and `no-transform`; Lighthouse 1.0 on performance, accessibility, best practices and SEO for Home, Dashboard and How to use; browser check in dark and light at 1440 × 900. Read-only live run against production (1.2.0) with the fixed suite: health passes; the home test fails only on the beacon errors, which this release removes. **Not verified:** CI on GitHub, the 1.2.1 deploy, the post-deploy smoke and live suite.

### Optimised (measured)

| What | Before (1.2.0) | After (1.2.1) |
|---|---|---|
| Background markup | 4,400 bytes, 7 rails, 9 packets, core with 2 rings | 3,375 bytes (−23%), 4 rails, 6 packets, no core |
| Animated elements | 7 flows + 9 packets + 2 rings, always the same speed | 4 flows + 6 packets; faster only while answering |
| Script / total page weight (Lighthouse transfer) | — | 27.9 kB / 55.2 kB (budgets 120 / 300 kB) |
| Console errors per production page view | 2 (blocked beacon) | 0 expected after deploy |
| Dead code removed | — | core, ring and glow styles and the `--bg-glow` token |

### Rollback

Return to **1.2.0** (commit `bd40b91`): Cloudflare → Workers & Pages → lending-atlas → Deployments → 1.2.0 → **Rollback**, then revert the 1.2.1 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Side effects:** the beacon is injected again (2 console errors per page view) and the 1.2.0 live suite fails again; neither affects answers. No data, secrets or config change in either direction.
- **Linked system:** none.

## 1.2.0 — Full-text corpus and chats

**Goal.** Act on the owner's 14-point review of 1.1: fix the failed post-deploy checks, go from 12 curated documents to the full body of RBI directions and notifications, make Ask a real chat with follow-ups that keep context without guessing, and make Sources and the charts easier to use.

### What shipped

- **Corpus agent (new service).** `scripts/corpus/crawl.mjs` fetches RBI Master Directions (index + every page) and notifications (by id range) politely (`CORPUS_DELAY_MS`, identifying user agent, cache in `.corpus-cache/`). `build.mjs` parses each page into verbatim lines with paragraph numbers, chapters and annex labels, detects the RBI *Withdrawn* watermark, tags institution type, product and topic from rule tables (`tags.mjs`), drops table-of-contents and "Deleted vide …" placeholder lines and duplicate notification copies, and writes `corpus-build/`. `load.mjs` writes only changed documents to D1 (content hash), within a daily write budget. Build 2026-12-16: **1,066 documents, 66,382 passages (31,211 unique), 92 withdrawn, 0 parse failures.**
- **Retrieval.** At request time the corpus agent plans FTS5 queries from strict (every concept) to loose (the most common concept dropped first, using `corpus_term`; then any rare word), so a question reads hundreds of index entries, not tens of thousands. Ranking is BM25 with heading weight 2. It picks each distinct passage's place: in force, for the institution type the question names (default Commercial Banks, a 30% boost, not a blanket win), newest first. Passages join a request-local view of the index, so the same reranker, maker and checker apply.
- **Trust labels.** Corpus passages are `evidence: sourced`, `verification: automated-verbatim`; every answer that uses them carries a notice saying so, and every citation opens the RBI page with the paragraph reference. Withdrawn documents are never searched in the corpus; curated withdrawn documents are ranked down (× 0.7) with a "withdrawn, reference only" notice.
- **Chats.** The browser sends up to `CHAT_CONTEXT_TURNS` earlier questions (masked server-side, validated: array ≤ 20, each ≤ 2 × `MAX_QUERY_CHARS`; 400 `bad_context` otherwise). A follow-up (short, pronoun- or "what about"-led, or no domain words) is combined with the previous resolved question for retrieval only; its own words are marked as the focus so the new detail must be covered; a newly named institution type replaces the earlier one. The response carries `resolvedQuery` and `contextQuery` (what the browser stores for the next turn). Context is never quoted and never reaches the composer, so it can't add claims. Injection attempts in context are dropped.
- **UI.** Ask: chat list, new / rename / delete, persistent threads, sticky composer, Enter to send. Sources: search + six facets + paging. Question meter on both composers. Mic animation. Charts: 8 hues + texture, moving average, trend line, KPI deltas and sparklines.
- **Licence and copy.** Proprietary licence everywhere; organisation-neutral disclaimer; no release-notes link on the site.

### Trade-offs the owner should know

- **Corpus answers are automated-verbatim, not human-verified.** The quoted text is the publisher's own (spot-check: 12 of 12 random passages matched the live RBI page line for line, VERIFICATION.md), but the choice of passage is the retriever's. The notice says so on every such answer. Curated documents remain the human-verified layer.
- **NPCI is not in this release.** npci.org.in refuses automated requests (HTTP 403) and its circulars are PDFs. Planned for 1.3 with a PDF text pipeline and the owner's go-ahead on the approach (ROADMAP → Next).
- **Loading production needs the owner** (`npm run corpus:load:remote`, SETUP → Source corpus). Free plan only: the loader asks D1 for its own 24-hour write count, keeps 15,000 rows for the app and loads up to 85,000 rows a run, so the full corpus takes **3 daily runs** (each at least 24 hours after the last). Until then, newer documents answer first and older ones aren't in answers yet.
- **Storage redesigned before release (no migration churn).** `0002_corpus.sql` was unreleased, so it was rewritten rather than followed by a 0003: distinct passages (`corpus_text`) replace per-document rows, withdrawn text isn't stored, FTS pages are 32,000 bytes, and secondary indexes are gone. Measured on the same 1,780-document crawl: 21,115 passages to store instead of 114,070, about 195,000 rows written instead of about 800,000.

### Verification

Full results: [TESTING.md → v1.2.0](TESTING.md#v120-2026-12-16-pre-release-local). Summary: eval 25/25 (MRR 0.972, faithfulness 1.0, leaks 0); unit 79/79; e2e 118 passed, 2 skipped by design (24 tests × 5 profiles), axe clean; Lighthouse performance 0.97–1.0, accessibility 1.0; corpus question set 9/9 and follow-up set 10/10 on target; adversarial API set 15/15 handled. **Not verified:** CI on GitHub, production deploy, production corpus load, smoke and live suite.

### Optimised (measured)

| What | Before (1.1.0) | After (1.2.0) |
|---|---|---|
| Sources that can be cited | 12 documents, 63 chunks | 12 curated + 1,394 searchable corpus documents (1,780 listed), 21,115 distinct passages |
| Passages to load | 96,851 (first corpus build) | 21,115 distinct (stored once; duplicate notification copies, placeholder and amendment-note lines, table fragments and withdrawn-only text removed) |
| D1 rows written for a full load | about 680,000 (7 per passage, per-document rows) | about 195,000 estimated (9 per distinct passage; 8.65 measured locally): 3 free daily runs. The old layout would write about 800,000 for the same crawl (−76%) |
| Index entries read by a broad question | up to 25,068 (OR of every word) | at most a few hundred (strict query first, relaxed by commonness) |
| Corpus question latency in-process (p95) | 126 ms | 13 ms |
| Worker CPU per question excluding D1 I/O (p95) | 5.6 ms at top-k 12 | 5.9 ms at top-k 8; p50 3.1 ms |
| Corpus answer latency (in-process, node stand-in) | — | 8–40 ms per question |
| Client JS + CSS + HTML, gzip | 32.5 KB | 41.2 KB (+chat, facets, meter, trend charts; still no third-party requests) |
| Lighthouse performance / accessibility | 1.0 / 0.98 (Dashboard) | 1.0 / 1.0 (Dashboard), 0.97–1.0 / 1.0 (Home, Ask) |
| Dead code removed | — | client-side source filtering (`kbDocs`), the shared Home/Ask assistant move, single-colour series fallback |

### Rollback

Return to **1.1.0** (commit `4cded32`): Cloudflare → Workers & Pages → lending-atlas → Deployments → 1.1.0 → **Rollback**, then revert the 1.2.0 commit in GitHub Desktop ([ROLLBACK.md](ROLLBACK.md) §2).

- **Lighter option first:** `CORPUS_ENABLED=false` turns the corpus agent off without a code change; answers use the curated index only.
- **Not undone:** migration `0002_corpus.sql` is additive; 1.1.0 ignores the corpus tables. Drop them only if you want the space back (`DROP TABLE corpus_fts; DROP TABLE corpus_text; DROP TABLE corpus_term; DROP TABLE corpus_doc;`). Visitors' saved chats stay in their browsers; 1.1.0 ignores `la-chats`. Secrets are unchanged (and must stay runtime secrets).
- **Linked system:** none. The portfolio 1.10.1 copy is still accurate for 1.2.0.

## 1.1.0 — Redesign and verified-only citations

**Goal.** Act on the owner's 18-point review of 1.0: a leaner, branded UI that leads with the assistant; an easier way to learn the product; a status page and charts people can read at a glance; and a stricter trust rule — only verified sources may be cited.

### What shipped

- **Layout:** Home = assistant + dashboard glance (questions, answer rate, p95 latency, documents; questions per day, documents by product). Ask = assistant only (the same assistant moves between the two, so a question in progress is kept). Tabs: Home, Ask, Dashboard, Sources, Status, How it works, How to use. Brand link goes Home.
- **Look:** teal/indigo on navy brand, animated SVG background (rails, packets, bank / card / UPI / ₹ / ledger / shield nodes, an AI core) that pauses for reduced motion and hidden tabs; Dark / Light / System theme menu with keyboard support.
- **How it works:** seven stages (plan, policy, retrieve, rerank, gate, make, check) you can select, or play in sequence.
- **How to use:** a five-step interactive guide with the live limits.
- **Status matrix:** every service with status, latency and key metrics, grouped; summary cards on top; focusable, scrollable region.
- **Charts:** a seven-slot categorical palette validated for colourblind separation in both modes (`validate_palette.js`), captions under every chart, value labels and table views; status colours stay reserved.
- **Sources:** each card links to the publication on rbi.org.in, opening in a new tab.
- **Footer:** About, Disclaimer, Privacy, Licence and Version history pages, same tab; no portfolio link; no build line.
- **Verified-only citations:** `KB_MIN_EVIDENCE=sourced` at build and `CITE_MIN_EVIDENCE=sourced` in the checker (rule 4: `below_evidence_floor`). Public sections below the floor are dropped and documents left empty excluded; internal role-gated content is exempt. KB `15727a3435a6`: 12 documents, 63 chunks.
- **Usage:** one free question per visitor per 7 days (`QUESTIONS_PER_SESSION=1`, in `wrangler.jsonc`); copy adapts to the number.
- **Docs:** `docs/product/` and `docs/engineering/`, with a `docs/README.md` index.

### Trade-off the owner should know

Ten documents are no longer cited: five RBI overviews (KFS 2024, EMI reset 2023, forex cards/LRS, Integrated Ombudsman 2021, the 2025 consolidation summary) and five editorial explainers (LOS/LMS/ledger, refunds and reversals, fraud monitoring, integrations/SDKs, credit-products playbook). Questions on those topics now get a clear "not covered by verified sources". Verifying them against primary text is the top item in ROADMAP → Next (ISSUES #9).

### Verification

Full results: [TESTING.md → v1.1.0](TESTING.md#v110-2026-12-16-pre-release-local). Summary: eval 25/25 (recall@4 1.0, MRR 1.0, faithfulness 1.0, leaks 0); unit 63/63; e2e 113 passed, 2 skipped by design (23 tests × 5 profiles; a double run passed 226/226), axe clean in dark and light; Lighthouse performance 1.0 on Home, Dashboard and How to use. **Not verified:** CI security gates on GitHub, production deploy, smoke and live suite.

### Optimised (measured)

| What | Before (1.0.1) | After (1.1.0) |
|---|---|---|
| Lighthouse performance, Dashboard | 0.94 | 1.0 (CLS 0) |
| Lighthouse performance, Home / How to use | 1.0 (Ask) / 1.0 | 1.0 / 1.0 (CLS 0.031 / 0.014) |
| Client JS + CSS + HTML, gzip | 22.9 KB | 32.5 KB (+9.6 KB for the background, How it works, guide, theme menu and matrix; still no third-party requests) |
| Knowledge index | 114 chunks | 63 chunks (unverified text no longer shipped to the Worker) |
| Golden-set MRR | 0.925 | 1.0 |
| Answer race | Native submit possible before JS | Impossible: Ask enabled only once the handler is attached |
| Dead code removed | — | About tab, evidence legend and badges, banner, portfolio link and build line; `kb_sections_by_evidence` chart dropped from the defaults |

### Rollback

Return to **1.0.1** (commit `3fab651`): Cloudflare → Workers & Pages → lending-atlas → Deployments → the 1.0.1 version → **Rollback**, then revert the 1.1.0 commit in GitHub Desktop so the next build doesn't redeploy it ([ROLLBACK.md](ROLLBACK.md) §2).

- **What comes back:** the 1.0 UI, 10 questions per session, and all 22 documents including the uncertain ones (the build floor is in code, so the old build restores them).
- **Lighter options first:** to restore 10 questions only, set `QUESTIONS_PER_SESSION=10` (config, no code rollback). To restore unverified documents only, set `KB_MIN_EVIDENCE=uncertain` in the build environment (the checker floor still blocks citing them, so this alone is not enough — it is a full rollback decision).
- **Not undone:** D1 data (passes, logs, feedback) — no migration in this release, so nothing to reverse. Secrets and dashboard settings are unchanged.
- **Linked system:** the portfolio 1.10.1 copy says "one free question" and links `docs/product/` and `docs/engineering/` paths. If Lending Atlas goes back to 1.0.1, roll the portfolio back to **1.10.0** too, or its copy and doc links will be wrong.

## 1.0.0 — First release

**Goal.** Give PMs, engineers, BAs, data analysts and ops managers in Indian lending and payments a way to get a cited, unambiguous answer about RBI rules and lending infrastructure in seconds, with a clear "not in the knowledge base" instead of a guess.

### What shipped

- **Ask** (typed or voice), with structured answers per sub-question: numbered citations, hover/focus previews, evidence labels, confidence, sources, related reading and the workflow trace.
- **Agentic maker–checker workflow:** planner → policy → hybrid retriever → reranker → no-guess gate → maker (extractive; generator built but off) → checker → presenter, on a traced service bus.
- **Knowledge base:** 22 documents (11 RBI directions and circulars verified against RBI's text, 5 overviews, 5 explainers, 1 restricted demo), 114 chunks, KB version `f38f940995e5`.
- **Dashboard** with KPIs and charts, a custom chart and KPI builder, and PDF export. **Sources**, **Status**, **How to use** and **About** (privacy, licence, disclaimer).
- **Weekly pass** (one 30-minute, 10-question session per visitor per week), fail-closed limits, idempotent retries, PII masking and encryption, RBAC, strict security headers, tracing and 30-day logs.
- **Release pipeline:** pre-commit hook, CI gates on every branch, Workers Builds deploy, post-deploy smoke and live suite, daily smoke.

### Verification

Full results: [TESTING.md → v1.0.0](TESTING.md#v100-2026-12-15-pre-release-local). Summary: eval 25/25 (recall@4 1.0, faithfulness 1.0, leaks 0); unit and integration 61/61; e2e 88 passed and 2 skipped by design across 5 browser profiles with axe; Lighthouse 0.94–1.0. **Not yet verified:** CI security gates (gitleaks, npm audit, Semgrep) on GitHub, production deploy, smoke and live suite, and live generation (mocked only).

### Optimised (measured)

| What | Before | After |
|---|---|---|
| Local Worker under the e2e suite | Rebuild loop; most requests > 20 s, 90 tests mostly timing out | One build; POST /api/ask in about 40 ms; full suite in about 20 s |
| Answer cost | n/a (new) | 0 model tokens per answer (extractive); edge cache for repeats |
| Page weight | n/a | About 35 KB transferred, no third-party requests |
| Evidence integrity | Labels checked for presence only | References and evidence ceilings enforced at build; 3 sections fixed |

### Rollback

First release, so there's no earlier version to return to. If 1.0.0 misbehaves in production: set `QUESTIONS_PER_DAY_GLOBAL=0` (pauses questions; Sources, Status and How to use keep working), or remove the custom domain to take it offline. On the portfolio side, roll back to portfolio **1.9.0** (Cloudflare Pages → Deployments) to remove the Lending Atlas cards and case study; the two sites roll back independently. Side effects: D1 data (passes, logs, feedback) stays until purged. See [ROLLBACK.md](ROLLBACK.md).
