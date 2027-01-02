# Observability

Every request is traceable from the browser to the stored record. Logging is structured, PII-free and kept for 30 days.

## Tracing (W3C Trace Context)

- The gateway accepts an incoming `traceparent` or starts a new trace (`src/lib/trace.js`). Every response returns `traceparent` and `x-trace-id`.
- Each service call on the bus is a child span. The orchestrator returns the spans as `steps` (agent, step, ms, ok), shown under the answer as *How this answer was made* and recorded in Workers traces.
- Each answer has its own reference (`answer_ref` in the log, `query_log.trace_id` in the database). It equals the trace id unless the caller sent a `traceparent`; then it is new, so a repeated header can't hide a question.
- The reference id shown with any error is the trace id, so a visitor's report leads straight to the log line.

## Platform logs and traces

`wrangler.jsonc` → `observability`: logs and traces enabled, **head sampling 100%**, `persist: true`. View them in Cloudflare → Workers & Pages → lending-atlas → Observability, filtered by `trace_id`.

## Structured log events

One JSON line per event: `{ts, level, event, ...fields}`. Fields pass through `redactDeep` (PII masking) before writing. Question text is never logged.

| Event | Level | Fields |
|---|---|---|
| `answer` | info | trace_id, answer_ref, status, reason, citations, cache_hit, latency_ms, mode |
| `feedback` | info | trace_id, answer_trace, rating, reason |
| `request_log_failed`, `query_log_failed` | warn | message |
| `unhandled` | error | trace_id, code, message (PII-masked), first 400 characters of the stack |
| `purge_done` / `purge_failed` | info / error | per-table row counts or error |

## Stored logs (D1)

| Table | One row per | Kept |
|---|---|---|
| `request_log` | API request to a served route (not static assets, not 404s for unknown paths or `/api` routes: those are in Workers Logs only, so scanner probes cost no D1 rows; since 1.2.3) | 30 days |
| `query_log` | Question answered or refused | 30 days |
| `feedback` | 👍/👎 per answer per visitor | 30 days |

Columns: [DATA-DICTIONARY.md](DATA-DICTIONARY.md). Useful queries:

```bash
npx wrangler d1 execute lending-atlas --remote --command "SELECT status, reason, COUNT(*) n FROM query_log WHERE created_at > (strftime('%s','now')-86400)*1000 GROUP BY 1,2 ORDER BY n DESC"
```

```bash
npx wrangler d1 execute lending-atlas --remote --command "SELECT q.query_masked, f.reason FROM feedback f JOIN query_log q USING (trace_id) WHERE f.rating='down' ORDER BY f.created_at DESC LIMIT 20"
```

```bash
npx wrangler d1 execute lending-atlas --remote --command "SELECT route, status, COUNT(*) n, CAST(AVG(duration_ms) AS INT) avg_ms FROM request_log WHERE created_at > (strftime('%s','now')-3600)*1000 GROUP BY 1,2"
```

## Quality signals (retrieval and answer tracked separately)

| Signal | Source | Watch for |
|---|---|---|
| Retrieval recall@4, MRR | Golden-set eval, every build (`/api/metrics` → eval) | Any drop; build fails below gate |
| Answer accuracy, no-answer accuracy, faithfulness, leaks | Golden-set eval | Faithfulness < 1 or leaks > 0 fails the build |
| Live answer rate and "not in KB" rate | `query_log.status` (Dashboard) | Rising not-in-KB: content gaps; list them with the second query above |
| 👎 rate and reasons | `feedback` | *wrong* or *outdated* need a KB fix within a week |
| Checker drops | `query_log.checker_dropped` | Rising: retrieval surfacing weak passages |
| Latency p50/p95 | `query_log.latency_ms`, `request_log.duration_ms` | Average above 4 s. Live average was about 2.6 s in December 2026; the 2 ms figure is the workflow alone, in process |
| Cache hit rate | `query_log.cache_hit` | |
| Tokens per question (generation on) | `query_log.input_tokens`, `output_tokens` | Above the SECURITY.md estimate |

## Visitors and our own tests

Since 2.0.0 every row in `request_log` and `query_log` has a `traffic` label: `visitor`, `test` (the request sent `x-traffic: test`) or empty (written before 2.0.0). The dashboard's usage figures count `visitor` only. The Status page's 24-hour figures count everything, because they describe the service. The label never affects limits or logging. Anything new that tests production must send the header.

```bash
npx wrangler d1 execute lending-atlas --remote --command "SELECT COALESCE(traffic,'unlabelled') traffic, COUNT(*) questions FROM query_log GROUP BY 1"
```

## Health and smoke

- `GET /api/health/live`: liveness, version, commit, KB version (no dependencies).
- `GET /api/health`: every service, with a canary question through the full maker–checker workflow and a D1 read. The Status page renders it.
- `.github/workflows/smoke.yml`: after each push, waits until production reports the pushed commit, then runs `scripts/smoke.sh` (about 27 checks) and the live browser suite. Also daily at 09:11 IST.

## Alerts to set up (owner, in Cloudflare)

- Workers → lending-atlas → Observability → alert on error rate > 2% over 10 minutes.
- Notifications → *Workers* → failed deployments.
- GitHub → notifications for failed `Production smoke test` runs (on by default for the repo owner).
