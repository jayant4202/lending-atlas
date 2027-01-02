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
| `npm run test:e2e` | Playwright in 6 browser profiles against a real local Worker on port 8798 |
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

> **Runtime secrets, not build variables.** Workers Builds → *Build variables* are visible only while `npm run build` runs; the deployed Worker never sees them. `VISITOR_HASH_KEY` and `PII_KEYRING` must be **runtime secrets** on the Worker. Setting them as build variables is what broke the 1.1.0 production smoke (ISSUES, 1.2.0): `/api/health` then reports *Usage limits: VISITOR_HASH_KEY is not set*.

### Step by step: `VISITOR_HASH_KEY` and `PII_KEYRING` (owner)

You set these yourself; nobody else (and no assistant) should see the values. Have your password manager open before you start.

1. **Generate the two values on your own machine**, one at a time, and save each in your password manager straight away (entry names: "Lending Atlas VISITOR_HASH_KEY", "Lending Atlas PII_KEYRING"):
   - Visitor key, 32 random bytes:
     ```bash
     openssl rand -base64 32
     ```
   - PII keyring, a JSON object holding one 32-byte key:
     ```bash
     printf '{"current":"k1","keys":{"k1":"%s"}}\n' "$(openssl rand -base64 32)"
     ```
   Keep the keyring safe: if it is lost, encrypted copies of past questions can't be read again (masked copies stay readable). Clear your terminal afterwards.
2. **Add them as secrets on the Worker.** Either way works; choose one.
   - *Dashboard:* Cloudflare → **Workers & Pages** → **lending-atlas** → **Settings** → **Variables and Secrets** → **+ Add** → Type **Secret** → Variable name `VISITOR_HASH_KEY` → paste the value → **Deploy**. Repeat for `PII_KEYRING`. Each save creates a new version of the live Worker with the secret; no code redeploy is needed.
   - *Command line, from this repository's folder* (it prompts for the value, so it stays out of shell history):
     ```bash
     npx wrangler secret put VISITOR_HASH_KEY
     ```
     ```bash
     npx wrangler secret put PII_KEYRING
     ```
3. **Delete the build-variable copies.** Cloudflare → Workers & Pages → lending-atlas → **Settings** → **Build** → **Build variables** → remove `VISITOR_HASH_KEY` and `PII_KEYRING` → Save. They do nothing there and are one more place a secret could leak (for example in build logs).
4. **Check it took effect** (read-only, safe to run any time):
   ```bash
   curl -s https://lending-atlas.apps.jayantgoswami.com/api/health | grep -o '"id":"quota"[^}]*'
   ```
   Expect `"status":"operational"` and "… questions per visitor every 7 days". Status on the site shows *Usage limits* as operational, and asking a question on Home returns an answer instead of "questions are paused".
5. **Re-run the production smoke test:** GitHub → jayant4202/lending-atlas → **Actions** → **Production smoke test** → **Run workflow** (branch `lending-atlas-main`). It must be green.

Things to know:
- Secrets stay in place across deploys; you don't set them again for each release.
- **Don't change `VISITOR_HASH_KEY` casually.** Every visitor's question allowance is keyed on it, so a new value resets all weekly counts.
- **Rotating `PII_KEYRING`:** add a new key and point `current` at it, keeping the old one, e.g. `{"current":"k2","keys":{"k1":"<old>","k2":"<new>"}}`. New questions use `k2`; old ones stay readable. Remove `k1` only after retention (`LOG_RETENTION_DAYS`, 30 days) has purged everything encrypted with it.
- Without `VISITOR_HASH_KEY`, production pauses questions (fails closed). Without `PII_KEYRING`, only the masked question is stored.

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
| `FREE_REFUSALS_PER_WINDOW` | 3 | 0–20 | 3 | Questions the sources don't cover that aren't counted, per visitor per window. Off-topic questions always count. 0 counts every question |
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
| `ANSWER_KEEP` | 0.8 | 0.5–1 | How close a point must be to the best one to be shown with it. Higher shows fewer points |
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
| `STRICT_ASSET_PATHS` | true | bool | `true`: only paths that exist in `public/` (listed at build time in `src/generated/assets.js`) reach the assets binding; any other path gets a small 404 from the Worker, so scanner probes (`/.env`, `/.git/HEAD`, `/wp-login.php`) never see the home page. `false`: unknown paths go to the assets binding, which also 404s (`not_found_handling: none`) |
| `WEB_ANALYTICS` | false | bool | `false`: HTML is sent with `Cache-Control: no-transform`, so the Cloudflare edge doesn't inject the Web Analytics beacon (the Privacy page promises no tracking). `true`: allows the beacon's hosts in the CSP and lets the edge inject it; you'd also need the inline snippet's hash in `script-src` and a Privacy page update |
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
| `EVAL_MIN_EXACT` | 0.95 | Build fails if fewer of the exact-answer questions get exactly the right points |
| `EVAL_MIN_PRECISION` | 0.95 | Build fails if fewer of the points shown answer the question. Answering an uncovered question always fails |
| `WORKERS_CI_COMMIT_SHA` / `GITHUB_SHA` / `CF_PAGES_COMMIT_SHA` | set by CI | Build commit reported by `/api/health`. Accepted only if it is a 7–40 character hex SHA; otherwise the build uses `git rev-parse HEAD`, then `local` |

### Source corpus and chats (1.2.0)

| Variable | Default | Range | Production | Notes |
|---|---|---|---|---|
| `CORPUS_ENABLED` | true | boolean | same | Kill switch for the corpus agent, corpus Sources entries and the Status line. Off = curated index only |
| `CORPUS_TOP_K` | 8 | 1–40 | same | Passages the corpus agent hands to retrieval per sub-question. 8 keeps a two-part question at about 6 ms CPU (measured p95; Workers free plan allows 10 ms). Raise only on Workers Paid |
| `CORPUS_MIN_HITS` | 6 | 1–40 | same | The corpus agent stops relaxing its query once a query finds this many passages |
| `CORPUS_TIMEOUT_MS` | 1500 | 200–10000 | same | Corpus search deadline; on timeout the answer uses the curated index |
| `CHAT_CONTEXT_TURNS` | 3 | 0–10 | same | Earlier questions the browser sends with a follow-up; 0 disables follow-ups |
| `CHAT_MAX_CHATS` | 20 | 1–100 | same | Chats kept per browser (oldest dropped) |
| `CHAT_MAX_TURNS` | 30 | 2–200 | same | Questions kept per chat |
| `SOURCES_PAGE_SIZE` | 25 | 5–100 | same | Sources page size |
| `SOURCES_CACHE_SECONDS` | 600 | 0–86400 | same | Per-isolate cache of the merged catalogue (curated + corpus) |

Corpus tooling (run on your machine, not in the Worker):

| Variable | Default | Notes |
|---|---|---|
| `CORPUS_CACHE_DIR` | `.corpus-cache` | Downloaded pages (git-ignored) |
| `CORPUS_OUT_DIR` | `corpus-build` | Build output: `docs.json`, `chunks.ndjson`, `terms.json`, `report.json`, `load.sql`, `load-ledger.json` (git-ignored) |
| `CORPUS_DELAY_MS` | 1200 (min 500) | Pause between requests to the publisher (politeness) |
| `CORPUS_UA` | `Mozilla/5.0 (compatible; LendingAtlasKB/1.2; +site URL)` | User agent sent to publishers; keep it identifying |
| `CORPUS_MAX_LINES` | 8 (2–40) | Lines per passage |
| `CORPUS_INDEX_WITHDRAWN` | false | Index the text of withdrawn documents too. Off: they're listed (title, link, status) but their text isn't stored, since search never cites them (saves 8,384 passages) |
| `CORPUS_MIN_SENTENCE_WORDS` | 5 (0–20) | A passage is kept only if one line has this many words; drops table fragments (month grids, district lists) that outranked real rules. 0 keeps everything |
| `CORPUS_COMMON_SHARE` | 0.02 | Words in more than this share of passages (and more than 50) go into `corpus_term` |
| `CORPUS_D1_DAILY_ROWS` | 100000 | D1 rows written a day on your plan (free plan: 100,000 per account) |
| `CORPUS_APP_RESERVE_ROWS` | 15000 | Rows a remote load always leaves for the live app (question log, quota, feedback). Today's app traffic writes about 600 a day |
| `CORPUS_REMOTE_MAX_ROWS` | 85000 | Upper bound for one remote load |
| `CORPUS_ROWS_PER_TEXT` | 9 (1–50) | Estimated rows written per new passage, until a production run measures it (stored in the ledger) |
| `CORPUS_NODE` | `node` | Node binary the loader uses to run wrangler |

## Source corpus: build and load

```bash
npm run corpus:crawl
```

```bash
npm run corpus:build
```

```bash
npm run corpus:load:local
```

For production, after the 1.2.0 deploy has applied migration `0002_corpus.sql`, run this yourself once a day until it says "fully loaded" (it writes to the production D1, so it needs your Cloudflare login, and it refuses without `--yes`):

```bash
npm run corpus:load:remote
```

**Free plan only, by design.** Nothing here needs a paid plan, and a run never goes over D1's free daily write allowance:

- Before writing, the loader asks D1 how many rows were written in the last 24 hours (`wrangler d1 info`, read-only). It uses only what is left after `CORPUS_APP_RESERVE_ROWS` (15,000) for the live app, at most `CORPUS_REMOTE_MAX_ROWS` (85,000). If D1 can't be asked, it falls back to its own ledger and a 50,000 cap.
- D1's figure is a rolling 24 hours, so run each load **at least 24 hours after the previous one**. A run sooner simply loads less.
- Whole documents only, newest first. A document's row is written after all its passages, so a part-loaded corpus never shows a document with missing text. Unloaded documents just aren't in answers yet, and the curated index answers as before.
- After its first production run the loader measures real rows per passage from D1 and uses that next time.

Plan for the 2026-12-16 build (estimate at 9 rows per passage): 21,115 passages to load (withdrawn-only text and table fragments skipped), about 195,000 rows, so **3 daily runs** (day 1: the newest 740 documents). Local measurement says 8.65 rows per passage. Storage: about 70 MB, inside the free plan's 500 MB per database. Reads: a question reads at most a few hundred index entries (strict query first), inside the free 5 million a day. Later refreshes write only what changed (a repeat load of the same build writes 0 rows).

If a limit is ever hit anyway: D1 rejects further writes until 00:00 UTC. Questions still answer (reads continue); the question log and quota may fail to record, and quota fails closed. Stop loading for the day; nothing needs a paid plan.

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
