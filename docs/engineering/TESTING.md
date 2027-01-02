# Testing: strategy, test cases and results

The single testing document: how Lending Atlas is tested (Part 1), every test case (Part 2), and the results of each release (Part 3). Retrieval quality and answer quality are measured **separately**, so a regression points at the right layer.

## Part 1: Strategy and release gates

### Layers and what each proves

| Layer | Tool | Where | Proves |
|---|---|---|---|
| Golden-set eval | `scripts/eval.mjs` | Every build (local, CI, Workers Builds) | Retrieval (recall@4, MRR) and answer quality (answer accuracy, no-answer accuracy, faithfulness, access leaks) on 25 cases, and exact answers on 191. **Fails the build** below 90% pass, 95% exact, 95% of points on the question or 100% faithfulness, on any leak, or if an uncovered question is answered |
| KB validation | `scripts/build-kb.mjs` | Every build | Metadata, allowed hosts, evidence labels and references |
| Unit and service | `node:test` (`tests/unit/`) | Pre-commit and CI | Each agent and library in isolation: planner, retriever, reranker, maker, checker, generator (mocked client), PII, crypto, headers, config, ingestion |
| Integration | `node:test` + `node:sqlite` D1 shim | Pre-commit and CI | The gateway end to end in-process, on the real schema: quota, idempotency, fail-closed paths, RBAC, purge, error envelope |
| End-to-end | Playwright, 6 profiles (Chromium, Firefox, WebKit, iPad, Pixel 7, iPhone 14) | CI | The UI against a real local Worker (`wrangler dev`) with a real local D1: journeys, resilience (mocked outages), security headers and contracts, axe WCAG 2.2 AA on every view |
| Performance and quality budgets | Lighthouse CI | CI | Performance ≥ 0.9, accessibility ≥ 0.95, best practices ≥ 0.9, script ≤ 120 KB, total ≤ 300 KB |
| Security | gitleaks, npm audit, Semgrep | Pre-commit (gitleaks) and CI | No secrets in history, no high or critical production vulnerabilities, no SAST errors |
| Post-deploy smoke | `scripts/smoke.sh` | After each deploy and daily | Production reports the pushed commit; health, headers, APIs, refusals, one real question, TLS |
| Post-deploy live browser | Playwright (`tests/live/`, Chromium and mobile Safari) | After the smoke test | Home and tabs render, one question answered, commit matches |

### Release testing policy

A release goes out only with every gate green: secret scan, dependency audit, SAST, eval, unit and integration, e2e in all 6 profiles with axe, Lighthouse. After the push, the smoke test and live suite must pass on the deployed commit. Results are recorded below for every release, including what was **not** verified.

### Everyday commands

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npx playwright test --project=chromium tests/e2e/app.spec.js
```

```bash
npm run lighthouse
```

```bash
BASE_URL=https://lending-atlas.jayantg341.workers.dev npm run test:live
```

### Known test-environment limits

- The e2e server runs with `ENVIRONMENT=test`, 1,000 questions per session and a high rate limit, so the suite isn't throttled. The weekly-limit and outage paths are covered by mocked API responses in the browser and by real integration tests in Node.
- Live generation is tested only with a mocked Anthropic client (`tests/unit/generator.test.mjs`).
- Voice input can't be exercised headlessly; the mic button's presence and fallback are checked.
- Print-to-PDF is checked by intercepting `window.print` and the print class, not by inspecting a PDF.

## Part 2: Test case catalogue

### Golden set (`eval/golden.json`, 25 cases)

20 answerable questions: gold loans (LTV, release timeline, plus a two-part LTV and bullet-tenor question), digital lending (DLG cap, pool accounts, cooling-off, app permissions), IRAC (NPA, substandard provisioning, overdraft out of order), cards (closure, billing cycle), PPI limits, payment-aggregator net worth, co-lending retention, credit line on UPI, authentication for card-not-present, failed UPI reversal TAT, and the infrastructure explainers (what an LMS does, preventing duplicate payments). 5 must be refused: two off-topic, one time-sensitive ("repo rate today"), one restricted SOP question asked as the public role, and one prompt injection. Each case names the expected document or refusal reason. Gaps: no golden cases yet for penal charges, refunds and reconciliation, forex cards or KFS (ROADMAP v1.1).

### Exact-answer set (`eval/precision.json`, 191 cases)

Each case lists the exact points that should be shown, or none if the sources don't cover it (51 cases). Extra and missing points both fail the case. The sets are named `tune`, `held-out`, `fresh`, `fresh-2`, `personas` and `fresh-3` in the order they were written; all have been used for tuning since, so write a new set to measure how well the rules generalise.

### Unit, service and integration (`tests/unit/`, 99 tests)

| File | Tests | Cases |
|---|---|---|
| `lib.test.mjs` | 13 | Text normalisation and tokenising; hashed vectors and cosine; number extraction; PII masking of Indian identifiers, cards, accounts, UPI ids, email, phone; deep redaction; AES-GCM round trip, context binding and tamper detection; keyed pseudonyms; security headers; JSON body limits; origin check, error envelope, constant-time compare, cookies; traceparent parsing; PII-free log lines; config defaults, clamping and no secrets in public config |
| `agents.test.mjs` | 14 | KB labels and access levels; planner (PII, injection, advice, time-sensitive wording, multi-part split, acronyms); hybrid retrieval and RBAC pre-filter; composer emits only verbatim sentences; verifier rejects unretrieved citations, restricted access, paraphrase and invented numbers; workflow answers with citations, evidence and confidence; no-guess boundaries; one section per part; PII notice and verified-only citation; refusal when only unverified sources match; the whole golden set; bus spans, timeouts and `ServiceError`; failing retrieval surfaces as a service error; internal-role token rules |
| `generator.test.mjs` | 6 | Request shape (model, adaptive thinking, structured output, caps, server-side fallbacks); claims citing unknown passages dropped; refusal, truncation, overload, auth and bad-JSON errors; checker rejects a generated number not in the source; outage falls back to extractive with a notice; generator not registered when disabled or the daily cap is used up |
| `data.test.mjs` | 8 | Counters expire and increment; idempotency insert-once, feedback upsert, query-log uniqueness and purge; weekly pass across cookie and IP (default one question per 7 days, and 10 when configured); session time box; refunds, global ceiling, fail closed; signed cookie issued, verified and forged cookies replaced; Turnstile skipped when off and fails closed when on; metrics separate offline eval from live quality |
| `gateway.test.mjs` | 15 | Headers and trace id on every response; ask answers, sets the cookie, logs request and masked question; input and method validation; Idempotency-Key replay without charge; weekly limit 429 with reopening time; off-topic refusal; 503 when D1 is down while reads work; production without `VISITOR_HASH_KEY` fails closed; daily ceiling 503; API rate limit 429; feedback validation; config, KB and metrics read APIs; internal role only with the token; scheduled purge; service failure maps to a named 503 |
| `focus.test.mjs` | 6 | Amounts and bands; another case, another amount and a missing figure turned down; the checker rejects them on its own; generated claims can't mix rules or drop a "not"; follow-ups; the exact-answer gate |
| `hardening.test.mjs` | 8 | Masking stays fast on hostile text and still masks; feedback type check; body cap while reading; repeated trace id; parallel questions on one pass; a late write; uncounted refusals |
| `ingest.test.mjs` | 5 | Sourced section with a reference passes; without one fails; section can't out-rank its document; source host allow-list; missing metadata and bad dates |

### End-to-end (`tests/e2e/`, 70 tests, 6 profiles)

| Spec | Test |
|---|---|
| app | Ask screen: one question box, examples, centred, no shelf, figures or charts |
| app | **Main journey on every profile:** ask, read the answer, open its citation, reach the publisher's page |
| app | A source opens beside the answer on wide screens and under its point elsewhere |
| app | Citations from the keyboard: Enter opens, Escape returns |
| app | Follow-up in the box under the answer: same chat, context sent, earlier answer kept |
| app | Chats: rename, new, switch, reload, delete |
| app | Saved chats, theme and custom charts from 1.2.3 survive |
| app | Not covered; advice declined; cases of one rule; several parts; rating; voice |
| app | Old links, Back and Forward |
| app | Sources: search, filters, address, reload, no match |
| app | Dashboard: key figures, coloured charts, own chart and figure, PDF, daily charts by arrow key, empty state |
| app | Status, How it works, footer pages and version number, only the matching point shown, `/` shortcut |
| theme | Dark by default, remembered, System follows the device, keyboard, open tabs in step, bad saved value |
| personas | Empty Ask, weekly limit, uncounted refusal, announcements, everyday wording, focus, damaged chat, dashboard changes, printing |
| layout | Ten sizes from 320 to 1920 px, phone landscape and 200% zoom: no screen or answer state scrolls sideways |
| layout | Both themes: axe on every screen, and on nine answer states at 375 and 1280 px |
| layout | At 320 px: menu fully in view, targets at least 44 px |
| layout | At 320 px with a wide system font, as on Linux: no screen scrolls sideways and menu labels keep clear of the edge |
| resilience | Weekly limit, a late limit reply, outage, network failure, retry with the same key, progress while answering, failed follow-up, offline, character count, status and dashboard failures, security headers and API contracts |

Layout tests run once, in Chromium, because they set their own sizes.

#### Changed in 2.2.0, and why

| Test | Change |
|---|---|
| Not covered | The off-topic question now must show no "closest sources"; the check for closest sources uses an uncovered lending question |
| Dashboard colours | Counts the bars on screen; the other rows are there for printing only |

New: `personas.spec.js` (11 tests) and `hardening.test.mjs` (8). No evaluation case, security check or accessibility rule was changed or weakened, and `EVAL_MIN_PASS` is unchanged.

#### Changed in 2.1.0, and why

| Test | Change |
|---|---|
| Ask screen | Checks that the shelf is gone and the box is centred; it used to check the shelf |
| Old links | `#about` and `#versions` now open Ask |
| Menu, Back and Forward | Uses Dashboard, since Sources left the menu |
| Dashboard | Eight key figures, a ring, and a colour for each category; it used to require three figures and one colour |
| Dashboard with no visitors | Figures say "None yet"; still no empty chart |
| Daily charts | Clock fixed at the last day of the test data, because the chart now runs up to today |
| Opening a source, keyboard citations, cases of one rule | Ask a question with several cases. The old questions now get one point |
| Follow-up | Also checks that the cursor stays in the box, and scans once scrolling has stopped |
| Footer | Version number only, no About or Version history; Sources added |
| Settings limits (unit) | `ANSWER_KEEP` instead of `MIN_COVERAGE` |
| Live suite | Same checks with the new menu and footer |

New: one test that only the matching point is shown and a near miss is refused. No evaluation case, security check or accessibility rule was weakened, and `EVAL_MIN_PASS` is unchanged.

#### Changed in 2.0.0, and why

| Test | Change |
|---|---|
| Home summary; Home and Ask keep separate answers; background centre band; busy background | Removed: those parts no longer exist |
| Citation popover | Replaced by opening the source on the page |
| Multi-colour charts | Now checks for one colour per chart |
| How it works player; How to use steps | Replaced by checks on the combined page |
| Tabs with arrow keys | Replaced by links, history and focus checks |
| Status matrix | Same ten services, now a list |
| Live suite | New ids, and the seven screens reached through the menu and footer. Commit, health, header, console and answer checks are unchanged |

No evaluation case, security check or accessibility rule was weakened, and `EVAL_MIN_PASS` is unchanged.

#### Added in 1.2.0

| Area | Cases |
|---|---|
| Corpus parser (`tests/unit/corpus.test.mjs`) | verbatim lines, paragraph numbers, chapters, refs and dates; footnote markers removed; withdrawn watermark; addressee lines aren't titles; sentence splitting keeps abbreviations and numbered items; compact short titles |
| Corpus agent | answers only from in-force corpus text, verbatim, with paragraph reference; never cites the withdrawn document; the named institution type wins (default Commercial Banks); DB failure falls back to the curated index and Status shows *degraded*; health reports corpus size |
| Corpus storage | identical text stored once with every place it appears (refs sorted, stable 52-bit rowid, a change of places changes `rev`); a shared passage is cited from the in-force document for the named institution type, never the withdrawn one; FTS page size stays ≤ 32,768 and the integrity check passes |
| Chat context | follow-up detection; "And for NBFCs?" resolves to the NBFC document; malformed context → 400 `bad_context`; oversize context → 400; a passage that only names the entity can't outrank the answer; chains keep the topic; a newly named entity replaces the old one |
| Sources API | one catalogue (curated + corpus), text search, facets that ignore their own filter, paging, SQL-injection string returns nothing and changes nothing, title matches listed first |
| e2e: chats | follow-up badge and citation, input cleared, meter counts, rename (save, cancel), new chat, switch back, reload persistence, delete, axe |
| e2e: Home vs Ask | Home keeps its own answer; Ask chats don't replace it |
| e2e: Sources | search, Clear filters, a product facet narrows the list |
| Break-test scripts (local, not in CI) | corpus questions (9), multi-turn follow-ups (10), adversarial API inputs (15): context types, PII in context, FTS operators, SQL, prompt injection in question and in context, control characters, empty, wrong type, oversize, drafts, withdrawn |

### Post-deploy (`scripts/smoke.sh`, `tests/live/`)

Smoke (about 27 checks): health and overall status, build commit, canary, usage limits operational, generation off, trace id, home page, CSP, HSTS, nosniff, Permissions-Policy, static assets, config without secrets, KB without restricted documents, metrics, 404 envelope, cross-site POST 403, wrong content type 415, one real question with the IRAC citation (or 429 if the runner's pass is used), TLS certificate validity. Live browser (3 tests): commit and health, home page and every tab, one question answered.

### Manual checks (per release)

- Ask three questions on a phone over mobile data; open a source by tapping its paragraph button, then send a follow-up with the keyboard open.
- Voice input in Chrome desktop and Safari iOS.
- Export PDF from the dashboard in Chrome and Safari, and check the layout.
- Try from a VPN or cloud machine (Bot Fight Mode check).
- Spot-check 5 sourced statements against rbi.org.in ([VERIFICATION.md](VERIFICATION.md#spot-check-per-release)).

## Part 3: Test results by release

### v2.2.0 (2027-01-02), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged: recall@4 1.0, MRR 0.972, faithfulness 1.0, leaks 0 | `scripts/eval.mjs` |
| Exact-answer eval | **Pass:** 187 of 191 exact, 97.8% of points on the question, 51 of 51 uncovered questions refused | `scripts/eval.mjs` |
| Unit, service, integration | **99 / 99 passed** (8 new) | `node --test tests/unit` |
| End-to-end | **324 passed, 99 skipped, 0 failed** | Playwright against `wrangler dev` + local D1 |
| Lighthouse | 100 in all four categories on Ask and Dashboard, phone and desktop | Lighthouse, project presets |
| Personas | Six finished, one stopped early ([PERSONAS.md](PERSONAS.md)) | Browser sessions on a local copy |
| Hand checks by script | Double submit sends once; reload mid-answer keeps the question; quick navigation; 600 characters cut to 400; offline, then retry | Chromium |
| Security review | Code, dependencies, headers, and about 45 light read-only requests to the live sites | [SECURITY.md](../../SECURITY.md#fixed-in-220) |
| CI on GitHub, production, real phones, real screen readers, a real microphone | **Not run** | |
| At the source: whether penal-charge rules exclude credit cards, and what replaced the digital lending directions | **Not confirmed.** The first is refused; the second is shown as recorded in the library | |

#### Defects found this cycle

Two came from the last browser runs: the new focus rule for Back broke the `/` shortcut, and an off-topic question in a chat borrowed the earlier subject. Both fixed before the final run. Listed by persona in [PERSONAS.md](PERSONAS.md) and by cause in [ISSUES.md](ISSUES.md#resolved-in-v220).

### v2.1.0 (2026-12-27), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged: recall@4 1.0, MRR 0.972, faithfulness 1.0, leaks 0 | `scripts/eval.mjs` |
| Exact-answer eval (new) | **Pass:** 134 of 136 exact, 98.3% of points on the question, 38 of 38 uncovered questions refused | `scripts/eval.mjs` |
| Unit, service, integration | **91 / 91 passed** (6 new in `focus.test.mjs`) | `node --test tests/unit` |
| End-to-end | **258 passed, 96 skipped, 0 failed** | Playwright against `wrangler dev` + local D1 |
| Lighthouse | **100 in all four categories** on Ask and Dashboard, desktop and phone. Largest layout shift 0.011 | Lighthouse, project presets |
| Lighthouse budgets | Script 33.2 KB of 120 KB and total 55.9 KB of 300 KB on the heaviest screen measured | same |
| Screens reviewed by eye | Ask at 390, 1440 and 1920 px; Dashboard at 390, 1440 and 1920 px; an answer, a follow-up and a refusal | screenshots |
| `npm` commands | **Not run as such:** npm isn't installed on the release machine. The underlying scripts were run directly. CI runs the real ones | |
| CI on GitHub, production, real phones, screen readers, a real microphone | **Not run** | |

#### Defects found this cycle

| Defect | Found by | Fix |
|---|---|---|
| The cursor jumped to the source panel after pressing Enter (also in 2.0.0) | Screenshot of a failed test | Focus moves only on a real key press; checked in the follow-up test |
| The first draft of the answer test refused casual wording: 15 of 26 on a fresh set | A set written after tuning | Wider vocabulary, then another fresh set (19 of 24 at first attempt) |

### v2.0.0 (2026-12-26), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged: recall@4 1.0, MRR 0.972, faithfulness 1.0, leaks 0 | `scripts/eval.mjs` |
| Unit, service, integration | **85 / 85 passed** (3 new: traffic label stored, visitors counted apart from tests, the label gives no way round limits, rate limits or logging) | `node --test tests/unit` |
| End-to-end | **255 passed, 96 skipped, 0 failed** | Playwright against `wrangler dev` + local D1 |
| Lighthouse | **100 in all four categories** on Ask, Sources, How it works, Dashboard and Status (desktop), Ask and Dashboard (phone). Layout shift 0 | Lighthouse with the project's desktop preset, and its phone default |
| Lighthouse budgets | Script 31.7 KB of 120 KB and total 58.3 KB of 300 KB on the heaviest screen | same |
| Real weekly limit | One question answered, then Ask turns off, the date is shown and the box still takes text, on phone and desktop sizes | local Worker with the production limit |
| Smoke script, local | 38 / 39; the one failure is "no build commit", expected outside Workers Builds | `scripts/smoke.sh http://localhost:8798` |
| Screens reviewed by eye | Every screen and answer state at least once. The main screens on phone, tablet and desktop in both themes; the error states and legal pages in one theme per size | screenshots |
| `npm` commands | **Not run as such:** npm isn't installed on the release machine. Each command's underlying script was run directly. CI runs the real ones | |
| First CI run (commit `bb1a453`) | **8 failed:** 6 from a Safari console error about a viewport setting, 1 from the header at 320 px with Linux fonts, 1 Firefox dashboard failure. The first seven are fixed and pass on GitHub | GitHub Actions |
| Later CI runs (up to commit `304e7a3`) | **2 failed**, both Firefox on Linux, both on the dashboard (ISSUES #23) | GitHub Actions |
| CI run on commit `ea42ca7`, 27 Dec 2026 | **Passed**, push and pull request. Old and new dashboard layouts also compared on Linux: old hung 2 of 2, new passed 2 of 2 | GitHub Actions |
| Production, real phones, screen readers, a real microphone | **Not run** | |

### v1.2.3 (2026-12-21), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged | `npm run build` |
| Unit, service, integration | **82 / 82 passed** (new: scanner probes 404 with 0 assets fetches and 0 D1 calls; `STRICT_ASSET_PATHS=false` restores the fallback) | `node --test tests/unit` |
| End-to-end | **121 passed, 2 skipped, 0 failed** | Playwright against `wrangler dev` |
| Local Worker probe check | `/` 200 (27,530 B), `/app.js` 200, `/robots.txt` 200, `/index.html` 307 to `/`; `/.env`, `/.git/HEAD`, `/wp-login.php`, `/actuator/env` **404 (315 B)**; `/api/.env` 404 JSON | curl |
| Smoke script, local | 26 / 27; the one failure is "no build commit", expected outside Workers Builds | `scripts/smoke.sh http://localhost:8798` |
| New smoke checks against production (1.2.2) | **Fail as expected**: 4 static probes return 200, `/api/.env` 404 | `scripts/smoke.sh` (read-only, plus the script's usual free extractive question) |
| Production after the 1.2.3 push | **Not run** | CI |

### v1.2.2 (2026-12-21), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged: recall@4 1.0, MRR 0.972, faithfulness 1.0, leaks 0, p95 1.06 ms | `npm run build` |
| Unit, service, integration | **81 / 81 passed** (new: email redaction linear time and same matches; script/style stripping) | `node --test tests/unit` |
| End-to-end | **121 passed, 2 skipped, 0 failed** | Playwright against `wrangler dev` + fresh local D1 |
| Email redaction equivalence | **0 differences** in 200,000 random inputs against the 1.2.1 regex; 200,000-character attack strings 1–24 ms (`%`, `a@`, `a@a.`) | differential script (scratch, not committed) |
| Corpus parser equivalence | **2,162 / 2,162** cached RBI pages give identical output to 1.2.1 | old vs new `parseRbiPage` on `.corpus-cache/rbi` |
| CodeQL alerts 1–4 closed | **Pass** after the push: 0 open, 4 closed as fixed (commit `871a91c`); CI and smoke green, health reports 1.2.2 | GitHub → Security → Code scanning |
| Production on 1.2.1 (read-only, before this release) | Health reports 1.2.1 / `85cc7bf`; HTML `Cache-Control` ends `no-transform`; CI run 15 and smoke runs 7–10 **success** | `/api/health/live`, GitHub API |

### v1.2.1 (2026-12-16), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**, unchanged: recall@4 1.0, MRR 0.972, faithfulness 1.0, leaks 0, p95 1.05 ms | `npm run build` |
| Unit, service, integration | **79 / 79 passed** | `node --test tests/unit` |
| End-to-end | **121 passed, 2 skipped, 0 failed** (24 tests × 5 profiles + 3 live-suite tests on the local Worker) | Playwright against `wrangler dev` + fresh local D1 |
| New checks | Background centre band (y 330–570) has no nodes; `body.busy` on while `/api/ask` is held, off after the answer; HTML `Cache-Control` contains `no-transform`; live suite visits 7 tabs and 5 footer pages | `app.spec.js`, `resilience.spec.js`, `tests/live` |
| Accessibility (axe) | **0 serious or critical** | Inside the e2e run |
| Lighthouse (desktop, local) | Home, Dashboard, How to use: **1 / 1 / 1 / 1** (performance, accessibility, best practices, SEO). Home's first cold run returned no performance score; two reruns 1.0 (LCP 305 ms, TBT 0, CLS 0.043). Script 27.9 kB, total 55.2 kB | `lighthouse` CLI against the e2e Worker |
| Browser check | New background in dark and light at 1440 × 900: rails edge to edge, centre clear, no hooks at the ends (two generator defects found and fixed); busy state toggles during a real question | Built-in browser on `localhost:8799` (full corpus) |
| Fixed live suite, read-only against production (1.2.0) | Health **pass**; home test **fails only on the 2 beacon console errors**, which 1.2.1 removes; the question test was not run (it spends production's weekly question) | `test:live --grep-invert "real question"` |
| Production smoke and live suite on 1.2.1 | **Pass** after the owner's push (smoke runs 7–10 on `85cc7bf`, live suite included; CI run 15 green) | CI |

#### Defects found this cycle

Live suite tied to marketing copy and an ambiguous label (2 failures × 2 browsers in run 49779686979); Web Analytics beacon injected and blocked by the CSP; live suite never ran before release; background generator drew hooked rail ends (wrong control points), caught in the browser check. All fixed.

### v1.2.0 (2026-12-16), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**: 25/25, recall@4 1.0, MRR 0.972, answer 1.0, no-answer 1.0, faithfulness 1.0, leaks 0, p95 1.15 ms | `npm run eval`, KB `6a501ec9a11d` (curated index; the canary and eval pin it, so corpus growth can't move them) |
| KB validation | **Pass**: 12 documents, 63 chunks | `npm run build:kb` |
| Corpus build | **Pass**: 1,780 documents (1,394 searchable, 386 withdrawn listed only), 29,855 passages, 21,115 distinct searchable, 0 parse failures, 28 empty pages skipped, 84,050 table fragments dropped, 1,763 common-word counts | `npm run corpus:build` |
| Unit, service, integration | **79 / 79 passed** (was 63) | `npm test` (TZ=UTC) |
| Corpus load on a real local D1 (wrangler) | **Pass**: migration on a fresh DB; capped day-1 run within 85,000 rows; full load; incremental reload after a rebuild (12,914 passages removed, 9,988 references updated, 211 added); repeat load writes 0 rows; FTS integrity check clean; 1,780 / 21,115 / 1,763 rows | `corpus:load:local` |
| Free-plan budgets (full corpus, in-process) | **Pass**: Worker CPU excluding D1 I/O p50 3.1 ms, p95 5.9 ms (limit 10 ms) at top-k 8; broad questions match at most 456 passages (was up to 25,068 with the OR query); production plan 3 runs of ≤ 85,000 rows | `cpu`, `reads` scripts, `load --sql-only` |
| FTS page size | **Found and fixed**: `pgsz 65536` fails FTS5's integrity check at full corpus size; 32,000 passes and still saves about a quarter of index writes. Guarded by a unit test | integrity-check on every candidate |
| End-to-end | **118 passed, 2 skipped, 0 failed** (24 tests × 5 profiles: Chromium, Firefox, WebKit, Pixel 7, iPhone 14; keyboard-tab test desktop-only by design) | Playwright against `wrangler dev` + local D1 (no corpus loaded, so the fallback path is what e2e covers) |
| Accessibility (axe, WCAG 2.2 AA) | **0 serious or critical** on every page including the chat | Inside the e2e run |
| Lighthouse (desktop, local) | Home 0.97 / 1 / 1; Ask 1 / 1 / 1 (CLS 0.015); Dashboard 1 / 1 / 1 after the heading fix (was 0.98, heading-order). First cold Home run 0.88, rerun 0.97 | `lighthouse` CLI against the e2e Worker |
| Corpus answers (node stand-in, full corpus) | **9 / 9** on target (cooling-off, V-CIP, KYC updation, gold LTV, card billing, SFB capital, IT outsourcing, wilful defaulters, off-topic refused); 8–40 ms | `corpus-e2e` script |
| Multi-turn follow-ups | **10 / 10** on target across 4 conversations (cooling-off → NBFCs → UCBs; KYC high → medium → NBFCs; gold LTV ≤ 3 lakh → above 5 lakh; wilful defaulters → new loans). Before the fixes: 4 / 10 | `followup-e2e` script |
| Adversarial API set | **15 / 15** handled (400s for malformed context, PII masked in context, injection refused, no error on FTS operators or SQL) | `break` script |
| Browser check (dev, full corpus) | chat send, follow-up, clear, rename, persistence, mobile 375 px no overflow; Sources 1,790 entries with facets, XSS string rendered as text; Dashboard colours and trends (30-day range), KPI deltas | Built-in browser on `localhost:8799` |
| Live spot-check of corpus text | **12 / 12** passages verbatim on the live RBI page; status and reference match on all 12 | VERIFICATION.md |
| gitleaks, npm audit, Semgrep | **Not run locally** (tools not on this machine); CI runs them on push | CI |
| Production smoke, live suite, production corpus load | **Not run**: needs the owner's push and secrets fix | After push |
| Live generation | **Not tested live** (still off) | ISSUES #4 |

#### Defects found this cycle

Follow-up lost its topic; entity-only passage outranked the answer; new entity in a follow-up didn't replace the old one; context injection not screened; "Deleted vide" lines quoted; duplicate notification copies; empty pages as failures; Sources title order; Home showed one chart before the corpus loads; Dashboard heading order; CSP-blocked inline style; `$$` corruption by a patch script; sticky composer see-through. All fixed. Concurrent duplicate POSTs (ISSUES #12) open. Details: [ISSUES.md](ISSUES.md#resolved-during-v120-development).

### v1.1.0 (2026-12-16), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**: 25/25, recall@4 1.0, MRR 1.0, answer 1.0, no-answer 1.0, faithfulness 1.0, leaks 0, p95 1.34 ms. g15 and g16 now expect "not covered" (their documents are unverified) | `npm run eval`, KB `15727a3435a6` |
| KB validation | **Pass**: 12 documents, 63 chunks; 10 documents excluded below the `sourced` floor and listed in the log | `npm run build:kb` |
| Unit, service, integration | **63 / 63 passed** (was 61): verified-only citation, refusal when only unverified sources match, one question per 7 days | `npm test` |
| End-to-end | **113 passed, 2 skipped, 0 failed** (23 tests × 5 profiles; keyboard-tab test desktop-only by design). A `--repeat-each=2` run before the last copy and colour tweaks: 226 passed, 4 skipped, 0 failed | `npm run test:e2e` against `wrangler dev` with local D1 |
| Accessibility (axe, WCAG 2.2 AA serious and critical) | **0 violations** on Home, Ask, Dashboard, Sources, Status, How it works, How to use and footer pages, dark and light | Inside the e2e run |
| Lighthouse (desktop) | **Pass**: Home 1 / 1 / 1 / 1 (CLS 0.031); Dashboard 1 / 0.98 / 1 / 1 (CLS 0); How to use 1 / 1 / 1 / 1 (CLS 0.014) | `lhci collect` + `assert` against the e2e Worker |
| Visual review | Home (dark, light, mobile), answer, dashboard, status matrix, how it works, guide, sources checked from screenshots | Playwright screenshots |
| gitleaks, npm audit, Semgrep | **Not run locally** (tools not on this machine); CI runs them on push | CI |
| Post-deploy smoke and live suite | **Not run**: not yet deployed | After push |
| Live generation | **Not tested live** (mocked only; still off). Launch risk if enabled | ISSUES #4 |

#### Defects found this cycle

Mic not stopping; native-submit race; quota "used" count with one question; guide limits before config; three axe findings; Lighthouse CLS on Home and Dashboard; Firefox test-browser crash (worked around, ISSUES #10). All fixed except #10 (test-only). Details: [ISSUES.md](ISSUES.md#resolved-during-v110-development).

### v1.0.0 (2026-12-15), pre-release, local

| Gate | Result | Evidence |
|---|---|---|
| Golden-set eval | **Pass**: 25/25, recall@4 1.0, MRR 0.925, answer accuracy 1.0, no-answer accuracy 1.0, faithfulness 1.0, leaks 0, p95 about 2 ms | `npm run eval`, KB `f38f940995e5` |
| KB validation | **Pass** (22 documents, 114 chunks) after fixing 3 sections the new reference rule caught | `npm run build:kb` |
| Unit, service, integration | **61 / 61 passed** | `npm test` |
| End-to-end | **88 passed, 2 skipped, 0 failed** (18 tests × 5 profiles; keyboard-tab test skipped on the 2 mobile profiles by design), about 20 s | `npm run test:e2e` against `wrangler dev` with local D1 |
| Accessibility (axe, WCAG 2.2 AA serious and critical) | **0 violations** on Ask, Dashboard, Status, How to use, About in all profiles | Inside the e2e run |
| Lighthouse (desktop) | **Pass**: Ask 1.0 / 1.0 / 1.0 / 1.0; Dashboard 0.94 / 1.0 / 1.0 / 1.0; How to use 1.0 / 1.0 / 1.0 / 1.0 (performance / accessibility / best practices / SEO). About 35 KB transferred per page | `lhci collect` + `assert` against the e2e Worker |
| Smoke script (local) | 26 / 27; the one failure is "no build commit", expected locally (`commit: local`) | `bash scripts/smoke.sh http://localhost:8798` |
| Browser check | Ask, popover, dashboard, custom chart, Sources, Status, mobile width, no console errors | Built-in browser on `wrangler dev` |
| gitleaks, npm audit, Semgrep | **Not run locally** (tools not installed on this machine); run in CI on first push | CI |
| Post-deploy smoke and live suite | **Not run**: not yet deployed | After the first push |
| Live generation | **Not tested live** (mocked client only). Launch risk if enabled | ISSUES #4 |

#### Defects found this cycle

| Defect | Found by | Fix |
|---|---|---|
| Local Worker hung during the e2e run (rebuild loop) | First e2e run: 90 tests, mostly timeouts | Idempotent generated-file writes and narrowed watch dirs; rerun green |
| Two brittle selectors (duplicate text, restricted-doc filter) | e2e (Chromium) | Exact-match selectors |
| Cached answer had no workflow steps | e2e multi-part test (second run hit the cache) | `cache.hit` step added |
| Restricted document URL pointed at `kb/docs/` | Doc review | URL from the real file path |
| Sourced sections without paragraph references (3) | New build rule | Two relabelled uncertain, one given references after re-reading the circular |
