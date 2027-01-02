# Issues

Known issues, limitations and incidents. Severity: **S1** (outage or wrong regulatory answer), **S2** (feature broken, workaround exists), **S3** (minor), **L** (known limitation by design).

## Open

| # | Severity | Issue | Impact | Workaround / plan |
|---|---|---|---|---|
| 2 | L | Visitors sharing an IP (office, carrier NAT) share one weekly pass | A colleague may find the pass already used | Documented in DECISIONS D6; consider raising the IP subject's limit (v1.1) |
| 4 | L | Live generation has only been tested with a mocked model client | Launch risk if enabled without a live run | Run the enablement checklist in SETUP.md and record results in TESTING.md |
| 5 | L | Voice input depends on the browser's speech recognition (not in Firefox; Chrome sends audio to Google) | No mic button in Firefox | Stated on the Status page and in PRIVACY |
| 6 | S3 | No `package-lock.json` in the first release (prepared on a machine without npm) | CI uses `npm install`, so dependency versions can drift within ranges | Commit the lockfile from the first CI run's `package-lock` artifact or a local `npm install` (v1.0.1) |
| 7 | L | The KB is a point-in-time snapshot (verified 2026-12-15) | New RBI directions aren't reflected until added | Monthly review in OPERATIONS; stale warnings after 120 days |
| 9 | S3 | Since 1.1.0 only verified (`sourced`) text is cited. Ten documents are excluded: 5 RBI overviews (consolidation 2025, floating-rate EMI reset 2023, forex cards and LRS, Integrated Ombudsman 2021, KFS 2024) and 5 infrastructure and editorial explainers (LOS/LMS/ledger, refunds and reversals, fraud monitoring, integrations and SDKs, credit-products playbook) | Questions on those topics, LOS/LMS or duplicate payments now get "not covered by verified sources" | Verify each against the primary source and add paragraph references (ROADMAP v1.2). The owner asked for this trade-off: only verified sources may be cited |
| 11 | L | Corpus answers are quoted word for word by an automated pipeline; the passage choice is the retriever's, not a reviewer's | A verbatim but less relevant passage can be shown | Notice on every corpus answer, paragraph link, checker; corpus golden set (ROADMAP Next) |
| 12 | S3 | Two **simultaneous** POSTs with the same `Idempotency-Key` both run (the stored response is written after the first finishes) | Both count against the visitor's questions. The UI can't send two at once (it blocks while a question is in flight) | Atomic reservation row before running (ROADMAP Next) |
| 13 | L | NPCI circulars are not in the corpus: npci.org.in returns 403 to automated requests and publishes PDFs | Payments-network questions rely on the RBI layer | ROADMAP Next, approach to agree with the owner |
| 14 | L | In local dev without `VISITOR_HASH_KEY`, each Worker reload makes a new ephemeral key, so the question meter resets | Dev only; production refuses to run without the key | Set a dev key in `.dev.vars` to keep counts across reloads |
| 15 | L | "What are the KYC requirements for V-CIP?" cites the Rural co-operative banks direction: the strict query finds 6 passages and the commercial-bank wording differs slightly, so it isn't among them. The quoted text is correct for that entity | Answer names the right rule under another entity's direction | Plan: when no entity is named and the top hit isn't for the default entity, run one extra strict query restricted to its documents (v1.3) |
| 16 | L | "Can they get new loans?" (after wilful defaulters) cites the right paragraph but quotes its opening lines: "new loans" and "additional credit facility" share no words, so the extractive composer can't pick the line | Visitor must open the paragraph | Plan: credit-facility synonyms in the planner (v1.3) |
| 17 | L | Rows written per passage on production D1 are estimated (9, measured locally at 8.65); D1's own counter is read after the first production run and used from then on | A first run could under- or over-shoot its 85,000 target by roughly 10% (still under 100,000 with the 15,000 reserve) | Loader measures and stores the real figure; check the line "measured: … per passage" after day 1 |
| 18 | L | Health and Status read the corpus catalogue's passage count (about 1,800 rows read per health call) and show per-document passages (29,855), not distinct (21,115) | Cosmetic; 1,800 rows per call is far inside 5 million a day | Cache the figure per isolate (v1.3) |
| 10 | L | Firefox's Playwright browser crashes ("Page crashed") in an axe scan if a locator was polling an element while the page replaced it, or after `getByLabel` on the question box. The same steps in Playwright's Firefox outside the test runner never crashed (36 runs) | Test-only | Tests use `#q`, and `answered()` in `tests/e2e/helpers.js` waits inside the page. Re-check when Playwright's Firefox is updated |
| 19 | S3 | Production allows one question per visitor per week, so nobody can send a follow-up | The main addition in 2.0.0 is visible but unusable | Owner decision: set `QUESTIONS_PER_SESSION` to 3 in `wrangler.jsonc` (ROADMAP Now) |
| 24 | L | Four of the 191 exact-answer questions show a point too many or too few: a jeweller pledging gold bars, the form of guarantee from a lending service provider, card closure time in Hindi (adds the penalty for delay), and "what is NPA in simple words" (adds the upgrade rule) | One point beside the question | Kept as failing cases in `eval/precision.json` |
| 25 | S3 | On new wordings the first attempt is right about 63% to 77% of the time (12 of 19 in 2.2.0, 72 of 93 in 2.1.0) | A new wording can be refused or get an extra point | Write a fresh question set each release, and add wordings from real "not covered" questions |
| 26 | S3 | Not handled yet: days beyond a limit ("91 days overdue"), ranges ("between X and Y"), weight to amount ("20 gram gold"), medium against small enterprises (gives only small), "two-factor rule for online cards" (gives only the exceptions), and whether a current rule is in force | Refused, or part of the answer | ROADMAP Next |

## Resolved in v2.2.0

| Issue | Cause | Fix |
|---|---|---|
| #1: "What happens if I pay my EMI late?" refused | Wording missing | Added, with a test question |
| #21: SARFAESI question called outside lending | Recovery law missing from the scope words | Now "not covered" |
| Six security weaknesses | See [SECURITY.md](../../SECURITY.md#fixed-in-220) | Fixed, with tests |
| A refused question used up the weekly question | Counted before the outcome was known | Given back, up to `FREE_REFUSALS_PER_WINDOW` |
| "Can a bank give me a card without asking" listed six unrelated card rules; "wallet limit without full KYC" gave the full-KYC limit | "Without" wasn't read | Both read as the case they name |
| Credit-card penalty questions answered from a loan circular | The document's exclusion wasn't used | `not_products` in the document's header |
| Focus, announcements and silent buttons | Not designed for | Fixed, with browser tests |

## Resolved in v2.1.0

| Issue | Cause | Fix |
|---|---|---|
| #20: an off-topic question sharing a word with a source got an answer | The gate measured shared words, not whether a sentence answers | The answer test in `src/services/focus.js` |
| #22: all cases of a rule were listed, whatever the amount asked about | Sentences were chosen by shared words | Amounts and cases are compared; only the matching ones are shown |
| Cursor jumped from the question box to the source panel after Enter | Opening the first source automatically looked like a key press | Only real key presses move the cursor |
| Dashboard hidden in the footer, with three figures and few charts | The 2.0.0 brief, followed without question | In the menu, with key figures and charts |
| Version history and About in the footer | Kept from 1.x, against how the owner's other sites work | Version number only |

## Resolved in v2.0.0

| Issue | Cause | Fix |
|---|---|---|
| Dashboard counted our tests as visitors | Rows had no origin | `traffic` column; tests send `x-traffic: test`; dashboard counts `visitor` only |
| Site described a library that isn't live | Fixed text | Counts from `/api/sources`; note driven by `/api/health` |
| #23: the dashboard hung for about 28 seconds, or crashed, in Firefox on Linux when a table was opened | The cards used CSS `columns`. Same Linux runner, same data, 27 Dec 2026: columns hung 2 of 2, a grid passed 2 of 2. Why Firefox hangs there isn't known; it never happened on a Mac | `.cards` is a grid. Don't bring `columns` back |
| "Well under a second" | Based on in-process time, not live time | "Usually within a few seconds" |
| #3: dashboard counted the internal document | Counts taken before the role filter | `publicStats()` in `src/services/metrics.js` |
| Phones hid three of seven menu items | Tabs in a sideways scroller | Three items in a fixed bottom bar |
| Back left the site | Tab changes replaced the history entry | Each screen is a history entry |
| A typed question was lost between Home and Ask, or after an error | Two boxes with separate state | One box; its text is kept for the browser session |
| Citations left the site, and the source text showed only on hover | Citation was a link with a popover | A button that opens the source on the page |
| The preview could miss the cited sentence | It showed the first two lines of the passage | The cited sentence is shown first and highlighted |
| Small targets, text under 12 px, light-theme contrast of 4.09 | Fixed sizes and colours | 44 px targets, one type scale, axe on every screen in both themes |

## Resolved in v1.2.3

| Issue | Cause | Fix |
|---|---|---|
| Six Cloudflare "Potential vulnerability scan" issues (secret files, source control, debug endpoints, PHP, WordPress; about 525 probes) | SPA fallback answered every unknown path with the home page and 200; unknown `/api` routes touched D1 before their 404 | Build-time asset allowlist, Worker 404 page, `not_found_handling: none`, unknown API routes 404 before D1 |

## Resolved in v1.2.2

| Issue | Cause | Fix |
|---|---|---|
| CodeQL alert 1: polynomial ReDoS in email redaction (`src/lib/pii.js`) | Unbounded local-part class retried from every position | Linear `redactEmails()` scan |
| CodeQL alert 2: unvalidated dynamic method call (`public/app.js`) | Loader looked up on an object literal by tab name | Fixed `Map` and function check |
| CodeQL alerts 3 and 4: bad HTML filter / incomplete multi-character sanitization (`scripts/corpus/parse-rbi.mjs`) | One-pass regex missing `</script >` | `stripScriptsAndStyles()`, repeated until stable |

## Resolved in v1.2.1

| Issue | Cause | Fix |
|---|---|---|
| 1.2.0 live browser suite failed (home page test, question test; Chromium and iPhone) | Test used the 1.0 headline and an ambiguous label after the Ask chat added a second question box | Stable ids and roles; limit notice matched by `data-code` |
| Two console errors on every production page view | Cloudflare Web Analytics auto-injection, blocked by the CSP | `Cache-Control: no-transform` on HTML while `WEB_ANALYTICS=false` |
| Live-suite breakage only visible after deploy | Suite ran only against production | `live-suite` Playwright project in the pre-release e2e gate |

## Resolved during v1.0.0 development

| Issue | Cause | Fix |
|---|---|---|
| Local Worker hung under the e2e suite (every request > 20 s) | The build rewrote `src/generated/*` with fresh timestamps on every run, so `wrangler dev` saw a change, rebuilt, and looped | Generated files are written only when their content (ignoring timestamps and timings) changes; `build.watch_dir` limited to `kb`, `eval`, `scripts` |
| Cached answers showed no workflow steps | Cache hits returned the stored answer without steps | A `cache.hit` step is added to cached answers |
| Restricted demo document linked to the wrong path | URL derived from `kb/docs/` for all files | URL derived from the file's real path |
| Three KB sections labelled `sourced` without a paragraph reference | No build check | The build now enforces references and evidence ceilings; sections fixed (VERIFICATION.md) |
| Charts misaligned, fractional y-axis ticks | `<figure>` default margins; tick maths | CSS reset and integer ticks for counts |
| Sources tab counted restricted chunks and flagged in-force documents | Counting before the role filter | Public-only counts; status shown only when superseded |

## Resolved during v1.1.0 development

| Issue | Cause | Fix |
|---|---|---|
| Mic kept listening when clicked again | The stop path only called `stop()` and waited for the browser's `end` event, which some browsers send late or not at all | `micReset()` detaches the handlers, calls `abort()` and resets the button at once; it also runs on submit. e2e test fakes both prefixed and unprefixed speech APIs |
| Intermittent e2e failure: typed question cleared, no answer | A click on Ask before `app.js` attached its submit handler did a native form submit, reloading the page (and could have put the question in the URL) | The form posts (`method="post"`), Ask is disabled until the handler is attached, and the page sets `data-ready` that tests wait for |
| With one question per visit, "questions used" showed 0 after the question | The quota view zeroed the count when no session was open | Shows the used count when the window has no further session |
| "How to use" showed the default limits | Computed before `/api/config` loaded | Refreshed after config loads |
| Light-mode "good" status text contrast 4.41:1 | Token too light | `--good` is #166534 in light mode |
| Source cards: accessible name didn't match visible text; status matrix scroll region not focusable | `aria-label` override; missing `tabindex` | Removed the override; the matrix wrapper is a focusable, labelled region |
| Lighthouse performance 0.76–0.85 on Home and Dashboard | Layout shift from the test banner and late-loading data | Test note is a fixed corner chip; reserved heights for KPI, chart and list areas. Now 1.0 |
| Build commit could be any CI string | Environment value not validated | Accepted only as a hex SHA, with a git fallback |

## Resolved during v1.2.0 development

| Issue | Cause | Fix |
|---|---|---|
| A full corpus load needed about 800,000 D1 rows written (8 days of the free plan) | One row, two indexes and an FTS entry per per-document passage, though most passages repeat across entity-wise directions; withdrawn and table text loaded too | Distinct passages stored once (`corpus_text` with refs), no secondary indexes, 32,000-byte FTS pages, withdrawn text not stored, table fragments dropped: about 195,000 rows, 3 daily runs |
| A broad question would read up to 25,068 FTS matches (free plan: 5 million rows read a day) and took 126 ms | The corpus query ORed every word, and BM25 ranking scores every match | Strict-first query plan with `corpus_term` document frequencies: at most a few hundred matches, 13 ms p95 in-process |
| FTS5 index corrupted at full corpus size during tuning | `pgsz 65536` (64 KB index pages) fails FTS5's integrity check | 32,000; unit test guards it. Never reached any database outside local tests |
| "What are the priority sector lending targets?" returned no answer | Table fragments ("October / November / December") and letter sign-offs under matching headings outranked the rule text | Build drops passages without a 5-word line (`CORPUS_MIN_SENTENCE_WORDS`) and sign-off lines; now answered from the PSL direction |
| Editorial notes ("Inserted with effect from … vide …") quoted as rules | Not covered by the placeholder filter | Dropped at build with the placeholders |
| Worker CPU for a two-part question was 9 ms (free limit 10 ms) | 12 corpus passages per sub-question indexed per request | `CORPUS_TOP_K` 8: p95 5.9 ms, same answers on every test set |
| 1.1.0 production smoke failed (questions 503 `quota_unavailable`) | `VISITOR_HASH_KEY` and `PII_KEYRING` were set as Workers Builds build variables, which the running Worker never sees; production fails closed without the visitor key | Owner sets them as runtime secrets (`npx wrangler secret put …` or Settings → Variables and Secrets → Secret) and deletes the build variables. SETUP → Secrets now says so explicitly |
| 1.1.0 CI failed | gitleaks matched the fixed test key in `tests/helpers/gateway.mjs`; the unit job imported `src/generated/` (git-ignored, so absent on a fresh checkout) | New fixture value, old one allowlisted in `.gitleaks.toml` (exact value only); `test:unit` runs `build-kb` and `eval` before the tests |
| "What about NBFCs?" quoted an unrelated NBFC paragraph | The planner split the combined question at "?", keeping only the follow-up; stop words reached the FTS query; the entity preference was a hard sort | Separators removed before planning; stop words dropped; entity preference is a bounded 30% boost; follow-up words are focus terms in rerank and composer |
| A follow-up naming another institution type kept the earlier one | Both entity words stayed in the combined query | A newly named entity replaces the earlier one; "banks" maps to Commercial Banks |
| Chained follow-ups lost the topic | The browser sent the raw follow-up as context | Server returns `contextQuery`; the browser stores it per turn and sends it next time |
| Prompt injection in chat context wasn't screened | The injection guard ran on the question only | Context entries matching the guard are dropped |
| "Deleted vide …" placeholder lines quoted as answers | Kept by the parser | Filtered at build |
| 350 duplicate documents | The notification viewer also serves Master Directions under the same id | Notification copy skipped when the Master Direction exists |
| Empty notification ids counted as parse failures | Ids with no published notice render an empty template | Counted as skipped |
| Sources search listed non-matching titles first | Sort ignored the query | Title matches first, then curated-first / newest |
| Home showed one chart on a fresh database | The corpus chart had no rows before the corpus load | Falls back to documents per product |
| Dashboard Lighthouse accessibility 0.98 | `h1` followed by chart `h3`s | Visually hidden section `h2`s |
| Question meter fill didn't render | CSP (correctly) blocks inline `style` attributes | Width set through CSSOM |
| Two `$` signs collapsed to one in `app.js` during development | A patch script used `String.replace` with a `$$` replacement string | Patches use `split/join`; caught by the browser check before release |
| Sticky chat composer was see-through | Transparent background | Opaque surface colour |

## Incidents

| Date | What happened | Cause | Fix | Prevention |
|---|---|---|---|---|
| 2026-12-15 | First Workers Builds deploy failed at `wrangler d1 migrations apply` (`code: 7404`, database not found). Nothing went live; no data affected | `wrangler.jsonc` still had the placeholder `database_id` (open issue 8) | Set `database_id` to the production database `lending-atlas` (`b44c6f15-…`), which already existed and was empty | Go-live steps in OPERATIONS.md list the database id before the first push; issue 8 closed |

| 2026-12-16 | After the 1.1.0 push, the production smoke and CI workflows failed (runs 49642658163, 49642658130). The site loaded, but questions returned 503 | Runtime secrets missing (set as build variables), and two CI test issues | See "Resolved during v1.2.0" | SETUP states which secrets are runtime secrets; the smoke test's message names the missing secret |
