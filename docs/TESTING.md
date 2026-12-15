# Testing: strategy, test cases and results

The single testing document: how Lending Atlas is tested (Part 1), every test case (Part 2), and the results of each release (Part 3). Retrieval quality and answer quality are measured **separately**, so a regression points at the right layer.

## Part 1: Strategy and release gates

### Layers and what each proves

| Layer | Tool | Where | Proves |
|---|---|---|---|
| Golden-set eval | `scripts/eval.mjs` | Every build (local, CI, Workers Builds) | Retrieval (recall@4, MRR) and answer quality (answer accuracy, no-answer accuracy, faithfulness, access leaks) on 25 cases. **Fails the build** below 90% pass, below 100% faithfulness or on any leak |
| KB validation | `scripts/build-kb.mjs` | Every build | Metadata, allowed hosts, evidence labels and references |
| Unit and service | `node:test` (`tests/unit/`) | Pre-commit and CI | Each agent and library in isolation: planner, retriever, reranker, maker, checker, generator (mocked client), PII, crypto, headers, config, ingestion |
| Integration | `node:test` + `node:sqlite` D1 shim | Pre-commit and CI | The gateway end to end in-process, on the real schema: quota, idempotency, fail-closed paths, RBAC, purge, error envelope |
| End-to-end | Playwright, 5 profiles (Chromium, Firefox, WebKit, Pixel 7, iPhone 14) | CI | The UI against a real local Worker (`wrangler dev`) with a real local D1: journeys, resilience (mocked outages), security headers and contracts, axe WCAG 2.2 AA on every view |
| Performance and quality budgets | Lighthouse CI | CI | Performance ≥ 0.9, accessibility ≥ 0.95, best practices ≥ 0.9, script ≤ 120 KB, total ≤ 300 KB |
| Security | gitleaks, npm audit, Semgrep | Pre-commit (gitleaks) and CI | No secrets in history, no high or critical production vulnerabilities, no SAST errors |
| Post-deploy smoke | `scripts/smoke.sh` | After each deploy and daily | Production reports the pushed commit; health, headers, APIs, refusals, one real question, TLS |
| Post-deploy live browser | Playwright (`tests/live/`, Chromium and mobile Safari) | After the smoke test | Home and tabs render, one question answered, commit matches |

### Release testing policy

A release goes out only with every gate green: secret scan, dependency audit, SAST, eval, unit and integration, e2e in all 5 profiles with axe, Lighthouse. After the push, the smoke test and live suite must pass on the deployed commit. Results are recorded below for every release, including what was **not** verified.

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

### Unit, service and integration (`tests/unit/`, 61 tests)

| File | Tests | Cases |
|---|---|---|
| `lib.test.mjs` | 13 | Text normalisation and tokenising; hashed vectors and cosine; number extraction; PII masking of Indian identifiers, cards, accounts, UPI ids, email, phone; deep redaction; AES-GCM round trip, context binding and tamper detection; keyed pseudonyms; security headers; JSON body limits; origin check, error envelope, constant-time compare, cookies; traceparent parsing; PII-free log lines; config defaults, clamping and no secrets in public config |
| `agents.test.mjs` | 14 | KB labels and access levels; planner (PII, injection, advice, time-sensitive wording, multi-part split, acronyms); hybrid retrieval and RBAC pre-filter; composer emits only verbatim sentences; verifier rejects unretrieved citations, restricted access, paraphrase and invented numbers; workflow answers with citations, evidence and confidence; no-guess boundaries; one section per part; PII and uncertain notices; the whole golden set; bus spans, timeouts and `ServiceError`; failing retrieval surfaces as a service error; internal-role token rules |
| `generator.test.mjs` | 6 | Request shape (model, adaptive thinking, structured output, caps, server-side fallbacks); claims citing unknown passages dropped; refusal, truncation, overload, auth and bad-JSON errors; checker rejects a generated number not in the source; outage falls back to extractive with a notice; generator not registered when disabled or the daily cap is used up |
| `data.test.mjs` | 8 | Counters expire and increment; idempotency insert-once, feedback upsert, query-log uniqueness and purge; weekly pass of 10 questions per 7 days across cookie and IP; session time box; refunds, global ceiling, fail closed; signed cookie issued, verified and forged cookies replaced; Turnstile skipped when off and fails closed when on; metrics separate offline eval from live quality |
| `gateway.test.mjs` | 15 | Headers and trace id on every response; ask answers, sets the cookie, logs request and masked question; input and method validation; Idempotency-Key replay without charge; weekly limit 429 with reopening time; off-topic refusal; 503 when D1 is down while reads work; production without `VISITOR_HASH_KEY` fails closed; daily ceiling 503; API rate limit 429; feedback validation; config, KB and metrics read APIs; internal role only with the token; scheduled purge; service failure maps to a named 503 |
| `ingest.test.mjs` | 5 | Sourced section with a reference passes; without one fails; section can't out-rank its document; source host allow-list; missing metadata and bad dates |

### End-to-end (`tests/e2e/`, 18 tests × 5 profiles)

| Spec | Test |
|---|---|
| app | Ask journey: example question → cited, checked answer → citation popover → feedback (with axe) |
| app | No-answer: an off-topic question says so instead of guessing |
| app | Advice requests are declined with a pointer to the rules |
| app | Multi-part question renders a section per part and the workflow trace |
| app | Dashboard: KPIs and charts render; custom chart and KPI persist; Export PDF uses print (with axe) |
| app | Chart tooltip appears on hover and focus; table view available |
| app | Sources lists public documents with evidence labels and filters; restricted document absent |
| app | Status: every service reports; canary answer check passes (with axe) |
| app | How to use and About state usage limits, privacy and licence (with axe) |
| app | Tabs: keyboard navigation with arrow keys and deep links (desktop only) |
| app | Theme toggle cycles and persists |
| resilience | Weekly limit: clear message with the reopening time and no retry button |
| resilience | Service outage: names the problem, shows a reference and offers retry |
| resilience | Network failure and timeout show connection messages |
| resilience | Retry reuses the same Idempotency-Key |
| resilience | Status page shows an outage when health is unreachable |
| resilience | Dashboard survives a metrics failure with a clear message |
| resilience | Security headers and API contracts on the real Worker (cross-site POST refused, generation off) |

### Post-deploy (`scripts/smoke.sh`, `tests/live/`)

Smoke (about 27 checks): health and overall status, build commit, canary, usage limits operational, generation off, trace id, home page, CSP, HSTS, nosniff, Permissions-Policy, static assets, config without secrets, KB without restricted documents, metrics, 404 envelope, cross-site POST 403, wrong content type 415, one real question with the IRAC citation (or 429 if the runner's pass is used), TLS certificate validity. Live browser (3 tests): commit and health, home page and every tab, one question answered.

### Manual checks (per release)

- Ask three questions on a phone over mobile data; check the citation popover by tapping.
- Voice input in Chrome desktop and Safari iOS.
- Export PDF from the dashboard in Chrome and Safari, and check the layout.
- Try from a VPN or cloud machine (Bot Fight Mode check).
- Spot-check 5 sourced statements against rbi.org.in ([VERIFICATION.md](VERIFICATION.md#spot-check-per-release)).

## Part 3: Test results by release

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
