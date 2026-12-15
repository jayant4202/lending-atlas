# Data dictionary

Lending Atlas stores operational data only: usage, logs and feedback. The knowledge itself lives in `kb/` and the build-time index, not in the database. Database: Cloudflare D1 (SQLite), name `lending-atlas`, binding `DB`. Schema: `migrations/0001_init.sql`.

## Conventions

| Rule | Why |
|---|---|
| snake_case names. Tables are singular nouns (`query_log`, `feedback`) | Consistency |
| Times are `INTEGER` epoch milliseconds in columns ending `_at` | Sortable, timezone-free, cheap to compare |
| Booleans are `INTEGER` 0/1 | SQLite has no boolean type |
| Enumerations use `CHECK` constraints | Bad values fail at write time |
| No raw personal data. Visitors are HMAC pseudonyms; questions are stored masked; the original only as an AES-GCM token | Privacy by design (CLAUDE.md rule 8) |
| Every table has a retention rule enforced by the daily cron | Data minimisation |
| Schema changes are **additive** migrations (`0002_*.sql`, …). Columns are never renamed or repurposed; new meaning means a new column | Older code keeps working on a newer schema, so rollbacks are safe |
| Every query is parameterised (`prepare(...).bind(...)` in `src/db/repo.js`) | No SQL injection |
| Indexes on `created_at` (purge, dashboards) and the main filter columns | Purge and dashboards stay fast as tables grow |

## Tables

### `request_log`: one row per API request (not static assets). Retention: `LOG_RETENTION_DAYS` (30)

| Column | Type | Null | Description |
|---|---|---|---|
| id | INTEGER PK | no | Row id |
| created_at | INTEGER | no | Request start (epoch ms) |
| trace_id | TEXT | no | W3C trace id (32 hex); shown to visitors as the reference |
| method | TEXT | no | HTTP method |
| path | TEXT | no | URL path, no query string |
| route | TEXT | no | Route name (`ask`, `health`, `metrics`, …) |
| status | INTEGER | no | HTTP status |
| duration_ms | INTEGER | no | Gateway time |
| visitor_hash | TEXT | yes | Daily-rotating HMAC pseudonym (not linkable across days) |
| error_code | TEXT | yes | Error envelope code (`weekly_limit`, `service_unavailable`, …) |
| client | TEXT | yes | Client class: `browser`, `bot`, `other` or `unknown`. Never the full user agent |
| colo | TEXT | yes | Cloudflare data centre |
| country | TEXT | yes | Country code from Cloudflare |

### `query_log`: one row per question. Retention: 30 days

| Column | Type | Null | Description |
|---|---|---|---|
| id | INTEGER PK | no | |
| created_at | INTEGER | no | |
| trace_id | TEXT UNIQUE | no | Joins to `request_log` and `feedback` |
| visitor_hash | TEXT | yes | Daily pseudonym |
| query_masked | TEXT | no | Question with PII replaced by placeholders (`[pan]`, `[email]`, …) |
| query_enc | TEXT | yes | **Encrypted** original: `pii.v1.<kid>.<iv>.<ciphertext>` (AES-256-GCM, AAD `lending-atlas:query`). Null if no keyring or `QUERY_STORE_ENCRYPTED=false` |
| query_hash | TEXT | no | SHA-256 of the normalised masked question; groups repeats without reading text |
| status | TEXT | no | `answered`, `partial`, `no_answer`, `error` |
| reason | TEXT | yes | For no-answer: `not_in_kb`, `out_of_scope`, `low_confidence`, `advice`, `injection`, … |
| confidence | REAL | yes | Top reranker score, 0–1 |
| sub_questions | INTEGER | no | Parts after splitting |
| bullets | INTEGER | no | Points in the answer |
| citations | INTEGER | no | Distinct citations |
| cited_docs | TEXT | yes | Comma list of document ids |
| evidence | TEXT | yes | Overall evidence label of the answer |
| checker_dropped | INTEGER | no | Bullets the checker rejected |
| mode | TEXT | no | `extractive` or `generative` |
| cache_hit | INTEGER | no | 1 if served from the edge cache |
| latency_ms | INTEGER | no | Workflow time |
| input_tokens / output_tokens | INTEGER | no | Model tokens (0 in extractive mode) |
| kb_version | TEXT | no | KB hash the answer came from |

### `feedback`: one row per answer per visitor. Retention: 30 days

| Column | Type | Null | Description |
|---|---|---|---|
| id | INTEGER PK | no | |
| created_at | INTEGER | no | |
| trace_id | TEXT | no | The answer rated |
| visitor_hash | TEXT | no | Daily pseudonym; `UNIQUE (trace_id, visitor_hash)` keeps one vote each (a change replaces it) |
| rating | TEXT | no | `up` or `down` |
| reason | TEXT | yes | `wrong`, `incomplete`, `outdated`, `irrelevant`, `unclear`, `other` |

### `usage_pass`: weekly pass per subject. Retention: until `window_ends_at`

| Column | Type | Null | Description |
|---|---|---|---|
| subject | TEXT PK | no | `c:<HMAC of cookie id>` or `i:<HMAC of IP>`; both are checked, so clearing cookies doesn't reset the pass |
| started_at | INTEGER | no | Session start |
| session_ends_at | INTEGER | no | `started_at + SESSION_MINUTES` |
| window_ends_at | INTEGER | no | `started_at + QUOTA_WINDOW_DAYS`; when the next session may start |
| sessions_used | INTEGER | no | In this window |
| questions_used | INTEGER | no | In this session |
| updated_at | INTEGER | no | |

### `idempotency`: stored responses for retried POSTs. Retention: 24 hours

| Column | Type | Null | Description |
|---|---|---|---|
| key | TEXT PK | no | SHA-256 of `subject|Idempotency-Key` (keys can't collide across visitors) |
| subject | TEXT | no | Visitor pseudonym |
| status | INTEGER | no | HTTP status stored |
| body | TEXT | no | Response JSON (masked question only) |
| created_at | INTEGER | no | |

### `counter`: short-lived counters. Retention: until `expires_at`

| Column | Type | Null | Description |
|---|---|---|---|
| key | TEXT PK | no | `api:min:<minute>:v:<visitor>` (rate limit, 2 minutes), `q:day:<date>` (global questions), `gen:day:<date>` (generated answers) |
| value | INTEGER | no | Count |
| expires_at | INTEGER | no | |

## Data outside D1

| Data | Where | Retention |
|---|---|---|
| Knowledge index | `src/generated/kb-index.js`, built from `kb/` (git-ignored, rebuilt each deploy) | Per deploy |
| Answer cache | Cloudflare edge cache, key = KB version + hash of the masked question | `ANSWER_CACHE_SECONDS` (1 hour) |
| `la_vid` cookie | Visitor's browser | 7 days |
| Custom dashboard items | Visitor's `localStorage` (`la-dashboard`), plus theme (`la-theme`) | Until cleared |
| Platform logs and traces | Cloudflare Workers Observability | Per account plan |

## Changing the schema

1. Add `migrations/000N_<what>.sql` with additive statements only (`CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`).
2. Update `src/db/repo.js`, this file, and the purge in `src/index.js` → `scheduled` if the new table holds data.
3. `npm test` runs the migrations on a fresh in-memory database (`tests/helpers/d1.mjs`).
4. Workers Builds applies migrations before deploying (`npm run deploy:ci`).
