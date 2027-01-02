# Security

Lending Atlas is a public, account-free demo. It still follows the controls a production RAG service in a regulated domain needs, because its purpose is to show them. This page covers the threat model, the controls (each with where it lives in the code and how it is tested), spend controls, and how to report a problem. Privacy for visitors is in [PRIVACY.md](PRIVACY.md). The layer-by-layer engineering view is in [docs/engineering/SECURITY-LAYERS.md](docs/engineering/SECURITY-LAYERS.md).

## Supported versions

| Version | Supported |
|---|---|
| 1.0.x (latest on `lending-atlas-main`) | ✅ |
| Anything older | ❌ (there is nothing older) |

## Reporting a vulnerability

Please **don't open a public issue**. Use GitHub's private vulnerability reporting (repository → Security → *Report a vulnerability*), or the contact details on https://jayantgoswami.com. You'll get an acknowledgement within 3 working days and a fix or mitigation plan within 14. Please don't run load tests or automated scanners against production: the weekly pass and rate limits will block you, and they protect a shared demo.

## Threat model (summary)

| Threat | Impact | Main controls |
|---|---|---|
| Prompt injection in the question ("ignore previous instructions…") | Off-policy output, leaked internals | Injection attempts with no lending or payments terms are refused by the planner (`unsafe_input`); others are answered only from retrieved sources. Extractive mode has no model to inject into. Generative mode puts the question in the user turn only, behind a frozen system prompt, with structured output and the checker verifying every claim against the sources |
| Hallucinated or unsupported answer | Wrong regulatory guidance | No-guess gate (coverage and confidence thresholds). Extractive maker uses verbatim sentences only. Checker verifies verbatim match (extractive) or claim support plus number grounding (generative). Evidence labels enforced in code. Golden-set eval fails the build |
| Restricted content leak (RBAC) | Internal SOP shown to the public | Pre-filter by role in retrieval, re-check in the checker, `/api/kb` lists public documents only, eval counts leaks (must be 0), unit tests |
| Visitor PII in questions | PII stored or logged | Masking before any processing (PAN, Aadhaar, 13–19 digit card numbers, labelled account numbers, UPI id, email, phone, IPv4 and IPv6). The original is stored only as AES-256-GCM ciphertext. Logs carry no question text |
| Quota bypass or abuse | Demo exhausted, cost | Weekly pass on HMAC cookie *and* IP pseudonyms, site-wide daily ceiling, per-visitor per-minute rate limit, optional Turnstile on the first question, idempotent retries not double-charged, **fails closed** (no key or no database means no questions) |
| Cross-site request forgery | Quota burned from another site | Same-origin check on POST, JSON content type required, SameSite=Lax cookie |
| XSS or clickjacking | Session or UI hijack | CSP `default-src 'self'` with no inline script, all DOM built with `textContent`, `frame-ancestors 'none'`, `X-Frame-Options: DENY` |
| Runaway model spend (when generation is enabled) | Bill shock | See *Spend controls* below |
| Secret exposure | Account compromise | Secrets only in Cloudflare's secret store. `/api/config` exposes presence flags, never values. gitleaks in pre-commit and CI over full history. `.dev.vars*` and `.env*` are git-ignored and blocked by the hook |
| Supply chain | Malicious dependency | One runtime dependency (`@anthropic-ai/sdk`, pinned, only loaded when generation is on). No front-end dependencies or CDNs. `npm audit` gate, Dependabot weekly, Semgrep SAST |
| Downtime of a dependency | Confusing failures | Every service call has a timeout and a named error. The UI shows a clear message with a reference id. Generation falls back to extractive. The status page shows which service is down |

## Controls and evidence

| Control | Where | Tested by |
|---|---|---|
| Security headers (CSP, HSTS 2y preload, nosniff, Referrer-Policy, Permissions-Policy `microphone=(self)`, COOP, CORP, frame denial) | `src/lib/http.js` | `tests/unit/gateway.test.mjs`, `tests/e2e/resilience.spec.js`, `scripts/smoke.sh` |
| No edge script injection: HTML sent with `Cache-Control: no-transform` while `WEB_ANALYTICS=false` (since 1.2.1) | `src/index.js` | `tests/e2e/resilience.spec.js`, `tests/live/live.spec.js` |
| Unknown paths answered with a 404 (no SPA fallback): only files in `public/` reach the assets binding; unknown `/api` routes 404 before any D1 call (since 1.2.3) | `src/index.js`, `scripts/build-kb.mjs`, `wrangler.jsonc` | `tests/unit/gateway.test.mjs`, `scripts/smoke.sh` |
| Linear-time PII redaction (no polynomial regex on request or log text; CodeQL `js/polynomial-redos`) (since 1.2.2) | `src/lib/pii.js` → `redactEmails()` | `tests/unit/lib.test.mjs` |
| Code scanning: GitHub CodeQL default setup on every push, alongside Semgrep in CI; alerts triaged each release | GitHub → Security → Code scanning | 1.2.2 fixed alerts 1–4 |
| Same-origin POST, JSON only, body-size cap, query-length cap | `src/index.js` → `ask()` | gateway unit tests, e2e, smoke |
| Weekly pass, global ceiling, fails closed | `src/services/quota.js` | `tests/unit/gateway.test.mjs` (quota, outage), e2e weekly-limit test |
| Per-visitor API rate limit (fails open for reads if the counter store errors; the question quota still fails closed) | `src/lib/identity.js`, `src/index.js` | gateway unit tests |
| Idempotency-Key replay | `src/index.js`, `idempotency` table | gateway unit test, e2e retry test |
| PII masking | `src/lib/pii.js` | `tests/unit/lib.test.mjs` |
| AES-256-GCM encryption with a versioned keyring (`pii.v1.<kid>.<iv>.<ct>`, AAD bound to purpose) | `src/lib/pii.js` | `tests/unit/lib.test.mjs` (round trip, wrong AAD, rotation) |
| HMAC pseudonyms for visitors and IPs; daily-rotating analytics pseudonym | `src/lib/identity.js` | `tests/unit/lib.test.mjs` |
| RBAC: pre-filter and checker | `src/services/policy.js`, `retrieval.js`, `verifier.js` | `tests/unit/agents.test.mjs`, eval leak count |
| Grounding checks and evidence labels | `src/services/verifier.js`, `scripts/build-kb.mjs` (metadata validation) | agents and generator unit tests, golden-set eval |
| Chat context validation: array ≤ 20, each `q` a string ≤ 2 × `MAX_QUERY_CHARS`, control characters stripped, PII masked, injection attempts dropped; context is used for retrieval only | `src/index.js` → `ask()`, `src/services/orchestrator.js` | `tests/unit/corpus.test.mjs`, break-test script |
| FTS query injection guard: only quoted letter/digit terms (2–40 chars, ≤ 24) reach `MATCH`; all SQL is parameterised | `src/services/corpus.js` | corpus and sources unit tests (SQL-injection string returns nothing and changes nothing) |
| Sources API: read-only, query length ≤ 100, facet values matched against known values, page clamped | `src/services/sources.js` | sources unit test, e2e |
| Corpus loader refuses production without `--yes`; writes only through wrangler with the owner's login; never runs in CI | `scripts/corpus/load.mjs` | Manual |
| Secret scan | `.githooks/pre-commit`, CI `gate` job | CI |
| SAST | CI `sast` job (Semgrep: javascript, secrets, security-audit) | CI |
| Dependency audit | CI `gate` job (`npm audit --omit=dev --audit-level=high`), Dependabot | CI |

## Secrets

| Secret | Purpose | Required |
|---|---|---|
| `VISITOR_HASH_KEY` | HMAC key for visitor and IP pseudonyms and the signed cookie | **Yes in production.** Without it questions are paused (503) and Status shows Usage limits as down |
| `PII_KEYRING` | JSON keyring for encrypting stored questions, e.g. `{"current":"k1","keys":{"k1":"<base64 32 bytes>"}}` | Recommended. Without it only the masked question is stored |
| `TURNSTILE_SECRET` | Cloudflare Turnstile server-side verification | Only if `REQUIRE_TURNSTILE=true` |
| `INTERNAL_ROLE_TOKEN` | Grants the `internal` role (restricted documents) to callers sending `x-role-token`; compared in constant time, minimum 32 characters | No. Leave unset in production |
| `ANTHROPIC_API_KEY` | Live generation | Only if `GENERATION_ENABLED=true` (off) |

Set them yourself with `npx wrangler secret put <NAME>` (commands in [docs/engineering/SETUP.md](docs/engineering/SETUP.md#secrets)). Never paste them into chat, issues, `wrangler.jsonc` or the dashboard's plain-text variables. Rotation: [docs/engineering/OPERATIONS.md](docs/engineering/OPERATIONS.md#rotating-secrets).

## Spend controls (live generation)

Live generation is **off** in v1.0.0, so the service makes no paid calls. Answers are extractive and the only costs are Cloudflare Workers and D1, within the free tier at demo traffic. When it is turned on, these controls apply, and every one fails closed:

| Control | Default | Variable |
|---|---|---|
| Feature flag (needs both the flag and the key) | off | `GENERATION_ENABLED`, `ANTHROPIC_API_KEY` |
| Input cap: question length | 400 chars | `MAX_QUERY_CHARS` |
| Input cap: evidence sent to the model | 6,000 chars | `MAX_CONTEXT_CHARS` |
| Output cap per call | 800 tokens | `MAX_OUTPUT_TOKENS` |
| Model calls per question | at most one per sub-question (≤ 3); revisions use the free extractive maker | `MAX_SUB_QUESTIONS` |
| Per visitor | 1 question per week (since 1.1.0) | `QUESTIONS_PER_SESSION`, `SESSIONS_PER_WINDOW`, `QUOTA_WINDOW_DAYS` |
| Site-wide generated answers per day (beyond it: extractive answers, still free) | 50 | `GENERATIONS_PER_DAY_GLOBAL` |
| Site-wide questions per day | 5,000 | `QUESTIONS_PER_DAY_GLOBAL` |
| Bot protection on the first question | off until a site key is set | `REQUIRE_TURNSTILE`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` |
| Timeout per call | 20 s, then extractive fallback | `LLM_TIMEOUT_MS` |
| Repeat questions | Edge-cached for public extractive answers (no model call) | `ANSWER_CACHE_SECONDS` |

**Estimated cost** (Claude Opus 5.5, $4 per million input tokens and $20 per million output tokens; a model, not a measurement):

| | Input tokens | Output tokens | Cost |
|---|---|---|---|
| One model call (about 2,200 in, 800 out at the cap) | 2,200 | 800 | about $0.025 |
| Worst-case question (3 sub-questions) | 6,600 | 2,400 | about $0.075 |
| **Worst-case day at defaults** (50 generated questions × $0.075) | | | **about $3.75** |
| Plus a refusal fallback re-run on another model (rare, billed) | | | up to about $4 a day |

Before enabling generation: set a **hard monthly spend limit in the Anthropic Console** (for example $25), turn on Turnstile, and measure real cost per run on a staging deployment. Live generation has only been tested with a mocked client; that is a launch risk until a live run is recorded in [docs/engineering/TESTING.md](docs/engineering/TESTING.md).

## Fixed in 2.2.0

Found by reviewing the code and by a tester playing a security researcher. All are fixed, and each has a test in `tests/unit/hardening.test.mjs`. We know of no use against the live site.

| Weakness | Fix |
|---|---|
| A crafted long question could keep the masking step busy | The pattern runs in time proportional to the text |
| A request body without an end was read until the connection closed | Reading stops at `MAX_BODY_BYTES` |
| Feedback with the wrong type of reference caused a server error | Refused as a bad request |
| A late write could lower the count of used questions | A count can only go up, and a newer session is never overwritten |
| Repeating a `traceparent` header kept a question out of the log | Each answer gets its own reference |
| Counting was split over two steps, so parallel questions could in theory pass the limit. We couldn't make it happen | Counted in one step, and given back on failure |

Saved chats can no longer put anything but web addresses into links.

## Hardening the owner should do in Cloudflare

- Bot Fight Mode or Super Bot Fight Mode on the `jayantgoswami.com` zone.
- A WAF rate-limiting rule on `POST /api/ask` (for example 20 per minute per IP) as a second layer above the Worker's own limit.
- Turnstile widget: create one for `lending-atlas.apps.jayantgoswami.com`, then set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` and `REQUIRE_TURNSTILE=true`.
- Restrict who can edit the Worker and D1 database (account members, API tokens scoped to this Worker).

## Licence

Lending Atlas is proprietary software (see [LICENSE](LICENSE)). Security reports are welcome; reporting a vulnerability does not grant a licence to copy or use the code.
