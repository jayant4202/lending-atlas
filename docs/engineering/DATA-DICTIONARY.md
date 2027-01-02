# Data dictionary

Lending Atlas stores operational data only: usage, logs and feedback. The knowledge itself lives in `kb/` and the build-time index, not in the database. Database: Cloudflare D1 (SQLite), name `lending-atlas`, binding `DB`. Schema: `migrations/0001_init.sql`, `0002_corpus.sql`, `0003_traffic.sql`.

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
| traffic | TEXT | yes | `visitor` or `test` (the request sent `x-traffic: test`). Null for rows written before 2.0.0 or by an older version. A label for reporting only; never used for limits |

### `query_log`: one row per question. Retention: 30 days

| Column | Type | Null | Description |
|---|---|---|---|
| id | INTEGER PK | no | |
| created_at | INTEGER | no | |
| trace_id | TEXT UNIQUE | no | The answer's reference. Joins to `feedback`, and to `request_log` unless the caller sent its own `traceparent` (since 2.2.0 the `answer` log event has both) |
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
| traffic | TEXT | yes | `visitor` or `test` (the request sent `x-traffic: test`). Null for rows written before 2.0.0 or by an older version. A label for reporting only; never used for limits |

Index `idx_query_log_traffic_created` on `(traffic, created_at)` keeps the dashboard's visitor-only queries fast.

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

### `corpus_doc`: one row per source document in the full-text corpus (1.2.0). Retention: until the next corpus load removes it

| Column | Type | Null | Description |
|---|---|---|---|
| id | TEXT PK | no | `<source>-<publisher id>`, e.g. `rbi-md-13156`, `rbi-notif-13724` |
| source | TEXT | no | Crawl source (`rbi-md`, `rbi-notif`); new publishers add values, not columns |
| issuer | TEXT | no | Publishing organisation, e.g. Reserve Bank of India |
| doc_type | TEXT | no | `master-direction`, `master-circular`, `amendment`, `notification`, `draft` |
| title, short | TEXT | no | Full title; compact title for citations |
| ref, dept_ref, department | TEXT | yes | Publisher reference (RBI/YYYY-YY/N), department reference and name |
| issued_on, updated_on | TEXT | yes | ISO dates |
| status | TEXT | no | CHECK `in-force`, `withdrawn`, `superseded`, `draft` |
| withdrawn_on | TEXT | yes | From the publisher's withdrawal watermark |
| url | TEXT | no | Publisher page (https only) |
| entities, products, topics | TEXT (JSON array) | no | Tags from `scripts/corpus/tags.mjs` rule tables |
| evidence | TEXT | no | CHECK `uncertain`, `sourced`, `tested`; corpus rows are `sourced` |
| verification | TEXT | no | Default `automated-verbatim` |
| indexed | INTEGER | no | 1 = searchable |
| chunk_count | INTEGER | no | Passages |
| content_hash | TEXT | no | Change detection for incremental loads |
| fetched_at, verified_on | TEXT | yes | When fetched; when last spot-checked |
| schema_version | INTEGER | no | Row format version (default 1) |

No secondary indexes: the catalogue (about 1,800 rows) is read whole for Sources and cached per isolate, and every index would add a write per document per load. `indexed = 0` marks a catalogue-only document (withdrawn documents by default, `CORPUS_INDEX_WITHDRAWN`): listed with title, link and status, its text not stored.

### `corpus_text`: one row per DISTINCT passage. Retention: until no indexed document contains it (the loader deletes it)

Entity-wise directions repeat most paragraphs word for word (21,115 distinct searchable passages behind 29,855 per-document passages in the 2026-12-16 build), so text is stored once and `refs` lists every place it appears. Write-optimised for D1's free plan: no secondary indexes, one FTS entry per passage.

| Column | Type | Null | Description |
|---|---|---|---|
| rowid | INTEGER PK | no | First 52 bits of sha256 of the hash: stable across loads, so no unique index is needed; the loader fails on a collision |
| hash | TEXT | no | Hash of heading + lines (build `text_hash`) |
| heading | TEXT | no | Section heading |
| body | TEXT | no | Verbatim sentences, one per line (`\n`). Searched by FTS, quoted by the composer, matched by the checker; never paraphrased |
| refs | TEXT (JSON array) | no | `[[doc_id, seq, para, chapter], …]`, sorted by document then position. `para` is the citation, e.g. `para 10(i, ii)`, `Annex 2`. At query time the reference chosen is in force, for the institution type the question names (default Commercial Banks), newest first |
| rev | TEXT | no | Hash of heading, body and refs: a changed `refs` is a one-row update without re-indexing |

### `corpus_fts`: FTS5 external-content index over `corpus_text(heading, body)`

Tokeniser `porter unicode61`, `columnsize=0` (no per-row size table: one write less per passage), index page size `pgsz = 32000` (about a quarter fewer index rows written than the 4,050-byte default). **Do not set `pgsz` to 65536**: FTS5 fails its integrity check at full corpus size; a unit test guards the value. Kept in step by insert, delete and update-of-text triggers on `corpus_text`. Queries are built only from letters and digits (2–40 characters, quoted), so FTS syntax in a question can't reach it.

### `corpus_term`: document frequency of common words (WITHOUT ROWID). Retention: replaced on each load

| Column | Type | Null | Description |
|---|---|---|---|
| term | TEXT PK | no | Lower-case word as the planner emits it |
| df | INTEGER | no | Passages containing the word's stem, rounded to 2 significant digits (fewer rewrites on refresh) |

Only words in more than max(2% of passages, 50) are listed (1,763 in the 2026-12-16 build); a missing word is rare. The corpus agent uses it to drop the most common concept first when relaxing a query (see ARCHITECTURE → Corpus agent).

## Data outside D1

| Data | Where | Retention |
|---|---|---|
| Knowledge index | `src/generated/kb-index.js`, built from `kb/` (git-ignored, rebuilt each deploy) | Per deploy |
| Answer cache | Cloudflare edge cache, key = KB version + hash of the masked question | `ANSWER_CACHE_SECONDS` (1 hour) |
| `la_vid` cookie | Visitor's browser | 7 days |
| Custom dashboard items | Visitor's `localStorage` (`la-dashboard`), plus theme (`la-theme`) | Until cleared |
| Chats (1.2.0) | Visitor's `localStorage` (`la-chats`): `{v:1, active, chats:[{id, title, named, created, updated, turns:[{q, cq, a, at}]}]}`. `q` and `cq` are the server-masked question and resolved question; nothing unmasked is stored. Capped by `CHAT_MAX_CHATS`, `CHAT_MAX_TURNS` and 1.5 MB | Until the visitor deletes the chat or clears storage |
| Corpus build | `.corpus-cache/`, `corpus-build/` on the operator's machine (git-ignored) | Until deleted |
| Platform logs and traces | Cloudflare Workers Observability | Per account plan |

## Changing the schema

1. Add `migrations/000N_<what>.sql` with additive statements only (`CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`).
2. Update `src/db/repo.js`, this file, and the purge in `src/index.js` → `scheduled` if the new table holds data.
3. `npm test` runs the migrations on a fresh in-memory database (`tests/helpers/d1.mjs`).
4. Workers Builds applies migrations before deploying (`npm run deploy:ci`).
