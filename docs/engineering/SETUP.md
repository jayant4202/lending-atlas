# Setup

Everything needed to run Lending Atlas locally, deploy it to Cloudflare and configure it. Every runtime variable is listed in the [configuration reference](#configuration-reference); `src/config.js` is the single place that reads them, with safe defaults and clamped ranges.

## Local development

Requirements: Node.js 22.5 or later (24 recommended; tests use `node:sqlite`), npm, and optionally `gitleaks` for the pre-commit hook.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

Open http://localhost:8787. `wrangler dev` runs the build (`scripts/build-kb.mjs` compiles the knowledge base, `scripts/eval.mjs` runs the golden set) and rebuilds when `kb/`, `eval/` or `scripts/` change. Generated files go to `src/generated/` and are git-ignored.

Enable the pre-commit hook once per clone:

```bash
git config core.hooksPath .githooks
```

| Command | What it does |
|---|---|
| `npm run build` | Compile the KB and run the eval gate |
| `npm test` | Unit, integration and service tests (about 1 s) |
| `npm run test:e2e` | Playwright in 5 browser profiles against a real local Worker on port 8798 |
| `npm run lighthouse` | Lighthouse budgets (starts the e2e server itself) |
| `npm run test:live` | Read-only browser checks against production (`BASE_URL` overrides) |
| `npm run smoke` | `scripts/smoke.sh` against production |

## Deploy to Cloudflare

Run these in your own terminal with your own Cloudflare login. Nothing here needs a credential in the repository.

```bash
npx wrangler login
```

```bash
npx wrangler d1 create lending-atlas
```

Copy the printed `database_id` into `wrangler.jsonc` (replace `00000000-0000-0000-0000-000000000000`). Then apply migrations and set the secrets (next section):

```bash
npm run db:migrate:remote
```

```bash
npm run deploy
```

The custom domain is declared in `wrangler.jsonc` (`routes` → `lending-atlas.apps.jayantgoswami.com`, `custom_domain: true`), so the first deploy creates the DNS record and certificate. Automatic deploys from GitHub are in [OPERATIONS.md → Releases](OPERATIONS.md#releases).

## Secrets

Set each one yourself. The command prompts for the value, so it never appears in shell history or chat.

```bash
npx wrangler secret put VISITOR_HASH_KEY
```

Required in production. Use 32 random bytes, e.g. from `openssl rand -base64 32`. Without it, questions are paused (fail closed) and Status shows *Usage limits* as down.

```bash
npx wrangler secret put PII_KEYRING
```

Recommended. JSON of the form `{"current":"k1","keys":{"k1":"<base64 of 32 random bytes>"}}`. Encrypts the original question at rest. Without it only the masked question is stored.

Only when needed:

```bash
npx wrangler secret put TURNSTILE_SECRET
```

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

`INTERNAL_ROLE_TOKEN` (optional, 32+ characters) lets a caller that sends it in the `x-role-token` header read restricted documents. It is unset in production, so every visitor is `public`; set it only on a private staging Worker to demo access control.

`ANTHROPIC_API_KEY` is only for live generation, which is off. Don't set it until you've approved the spend (see [Enabling live generation](#enabling-live-generation)).

## Configuration reference

Plain variables live in `wrangler.jsonc` → `vars` (production values) or `.dev.vars` (local). Values outside the allowed range are clamped, and invalid values fall back to the default.

### App and links

| Variable | Default | Range or format | Production | Notes |
|---|---|---|---|---|
| `APP_NAME` | Lending Atlas | text | same | Header and page title |
| `APP_TAGLINE` | AI assistant for teams building lending and payments products | text | same | |
| `ENVIRONMENT` | development | `production`, `development`, `test` | **production** | Production requires `VISITOR_HASH_KEY` (fails closed) and adds `upgrade-insecure-requests` to the CSP |
| `PUBLIC_ORIGIN` | (empty) | origin | **https://lending-atlas.apps.jayantgoswami.com** | Allowed `Origin` for POSTs, in addition to the request's own host |
| `CORS_ORIGINS` | (empty) | comma list | empty | Extra allowed origins (none needed) |
| `REPO_URL` | https://github.com/jayant4202/lending-atlas | https URL | same | |
| `PORTFOLIO_URL` | https://jayantgoswami.com/ | https URL | same | Not shown in the UI since 1.1.0 (no portfolio link in any footer); kept for logs and future use |
| `EXAMPLE_QUESTIONS` | 5 built-in examples | comma list, max 8 | same | Example chips under the ask box |

### Usage limits (weekly pass)

| Variable | Default | Range | Production | Notes |
|---|---|---|---|---|
| `QUOTA_ENABLED` | true | bool | true | Turning it off removes the weekly pass (not recommended in production) |
| `SESSIONS_PER_WINDOW` | 1 | 1–50 | 1 | Sessions per visitor per window |
| `QUOTA_WINDOW_DAYS` | 7 | 1–31 | 7 | "Once a week" |
| `QUESTIONS_PER_SESSION` | 1 | 1–1000 | **1** | One free question per visitor per window (was 10 before 1.1.0). The UI copy adapts: "Your free question this week is ready" when 1, "N questions" otherwise |
| `SESSION_MINUTES` | 30 | 5–1440 | 30 | A session ends at this time or when its questions run out |
| `QUESTIONS_PER_DAY_GLOBAL` | 5000 | 0–1,000,000 | 5000 | Site-wide ceiling. 0 pauses questions |
| `API_REQUESTS_PER_VISITOR_PER_MINUTE` | 60 | 5–10000 | 60 | All `/api/*` calls |
| `REQUIRE_TURNSTILE` | false | bool | false | Turnstile on the first question of a session |
| `TURNSTILE_SITE_KEY` | (empty) | text | empty | Public site key; pair with the `TURNSTILE_SECRET` secret |

### Input limits

| Variable | Default | Range | Notes |
|---|---|---|---|
| `MAX_QUERY_CHARS` | 400 | 20–2000 | Longer questions get a 400 with a clear message |
| `MAX_BODY_BYTES` | 4096 | 1024–65536 | Request body cap |
| `MAX_SUB_QUESTIONS` | 3 | 1–5 | A multi-part question is split into at most this many parts |

### Retrieval and answer quality

| Variable | Default | Range | Notes |
|---|---|---|---|
| `RETRIEVAL_TOP_K` | 12 | 3–50 | Candidates from each of BM25 and vector search |
| `RERANK_TOP_N` | 4 | 1–10 | Chunks kept after reranking |
| `RRF_K` | 60 | 1–200 | Reciprocal-rank-fusion constant |
| `MIN_COVERAGE` | 0.5 | 0.1–1 | No-guess gate: share of the question's concepts the best chunk must cover |
| `MIN_CONFIDENCE` | 0.35 | 0–1 | No-guess gate: minimum reranker score |
| `MAX_BULLETS` | 6 | 1–12 | Points per answer section |
| `CHECKER_MAX_REVISIONS` | 1 | 0–3 | Maker–checker revision loops |
| `KB_STALE_DAYS` | 120 | 7–3650 | Documents not re-verified within this many days are flagged (build warning and Status) |
| `ANSWER_CACHE_SECONDS` | 3600 | 0–604800 | Edge cache for public extractive answers (0 turns it off) |
| `CITE_MIN_EVIDENCE` | sourced | `sourced`, `tested` | Checker: the weakest evidence level a **public** passage may have and still be cited. Below it the point is dropped (`below_evidence_floor`). Internal documents are exempt (they are role-gated). Can only be raised, never lowered to `uncertain` |

### Live generation (off)

| Variable | Default | Range | Production | Notes |
|---|---|---|---|---|
| `GENERATION_ENABLED` | false | bool | **false** | Needs `ANTHROPIC_API_KEY` as well |
| `MODEL_MAKER` | claude-opus-5-5 | model id | same | |
| `MAX_OUTPUT_TOKENS` | 800 | 128–4000 | 800 | Per model call |
| `MAX_CONTEXT_CHARS` | 6000 | 1000–40000 | 6000 | Evidence sent to the model |
| `LLM_TIMEOUT_MS` | 20000 | 2000–120000 | 20000 | Then extractive fallback |
| `GENERATIONS_PER_DAY_GLOBAL` | 50 | 0–100000 | 50 | Generated answers per day site-wide; then extractive (free) |
| `MIN_CLAIM_SUPPORT` | 0.6 | 0.2–1 | 0.6 | Checker: how much of a generated claim must be supported by its cited passage |

### Privacy, logging and client

| Variable | Default | Range | Notes |
|---|---|---|---|
| `REQUEST_LOG_ENABLED` | true | bool | D1 `request_log` (no PII) |
| `QUERY_LOG_ENABLED` | true | bool | D1 `query_log` (masked, plus encrypted original) |
| `QUERY_STORE_ENCRYPTED` | true | bool | Store the AES-GCM token when `PII_KEYRING` is set |
| `LOG_RETENTION_DAYS` | 30 | 1–400 | Daily purge (cron `23 3 * * *` UTC) |
| `VOICE_INPUT` | true | bool | Shows the microphone button where the browser supports it |
| `VOICE_LANG` | en-IN | BCP 47 | |
| `WEB_ANALYTICS` | false | bool | Allows Cloudflare Web Analytics in the CSP |
| `CLIENT_TIMEOUT_MS` | 15000 | 3000–60000 | Browser request timeout before "connection" message |

### Build-time variables

| Variable | Default | Notes |
|---|---|---|
| `KB_SOURCE_BASE_URL` | `https://github.com/jayant4202/lending-atlas/blob/lending-atlas-main/` | Link target for editorial documents without their own `url` |
| `KB_INCLUDE_RESTRICTED` | true | Include `kb/restricted/` in the index (role-gated at runtime) |
| `KB_VECTOR_DIM` | 1024 (128–8192) | Hashed n-gram vector dimensions |
| `KB_MAX_LINES_PER_CHUNK` | 8 (2–40) | Chunk size cap in lines; chunks never cross a section heading |
| `KB_STALE_DAYS` | 120 | Build warns for documents not re-verified within this many days |
| `KB_MIN_EVIDENCE` | sourced (`uncertain`, `sourced`, `tested`) | Sections of **public** documents below this level are left out of the index; documents left empty are excluded and listed in the build log. Hashed into the KB version. Set `uncertain` only to restore the 1.0 behaviour |
| `EVAL_VERBOSE` | (unset) | Print every golden-set case |
| `EVAL_MIN_PASS` | 0.9 | Build fails below this golden-set pass rate, below 100% faithfulness, or on any leak |
| `WORKERS_CI_COMMIT_SHA` / `GITHUB_SHA` / `CF_PAGES_COMMIT_SHA` | set by CI | Build commit reported by `/api/health`. Accepted only if it is a 7–40 character hex SHA; otherwise the build uses `git rev-parse HEAD`, then `local` |

## Enabling live generation

Off by design. Turning it on costs money, so it needs the owner's approval first (estimated worst case at defaults about $4 a day; see [SECURITY.md → Spend controls](../../SECURITY.md#spend-controls-live-generation)). Checklist:

1. Set a hard monthly spend limit in the Anthropic Console.
2. Turn on Turnstile (`REQUIRE_TURNSTILE=true`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`).
3. Set `ANTHROPIC_API_KEY` with `npx wrangler secret put ANTHROPIC_API_KEY`.
4. Set `GENERATION_ENABLED=true` in `wrangler.jsonc` and release, or in the dashboard to try it first.
5. Ask 10 golden-set questions on production. Check that answers carry `mode: generative`, the checker keeps claims, and the `query_log` token counts match the estimate. Record the run in [TESTING.md](TESTING.md).
6. Update PRIVACY.md and the Privacy page (`#page-privacy` in `public/index.html`): questions will then be sent to Anthropic.

Kill switch: set `GENERATION_ENABLED=false` or `GENERATIONS_PER_DAY_GLOBAL=0`. Answers fall back to extractive immediately.

## Updating the knowledge base

See [KNOWLEDGE-BASE.md](../product/KNOWLEDGE-BASE.md): add or edit a Markdown file under `kb/docs/` with the required front matter, run `npm run build` (it validates metadata and runs the eval), add golden-set cases for new content, and release.
