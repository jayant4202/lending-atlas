# Error handling

The rule: **every failure gives the visitor a clear, short message, a reference id and the right next step, and never a guess.** Failures that cost money or bypass limits fail closed; read-only features degrade gracefully.

## Error envelope

Every API error has the same JSON shape and headers:

```json
{ "error": { "code": "service_unavailable", "message": "The retrieval service didn't respond. Please try again.", "retryable": true, "reference": "4bf92f3577b34da6a3ce929d0e0e4736", "retryAt": null } }
```

Headers: `x-trace-id` (equals `reference`), `traceparent`, `cache-control: no-store`, and `retry-after` on 429.

## Codes

| Code | HTTP | When | Visitor sees | Retry button |
|---|---|---|---|---|
| `empty_query` | 400 | Blank question | "Type or say a question first." | n/a |
| `query_too_long` | 400 | Over `MAX_QUERY_CHARS` | "Please keep questions under 400 characters." | n/a |
| `bad_json` | 400 | Malformed body | "Couldn't answer that" | No |
| `bad_idempotency_key` | 400 | Key not 8–64 letters, digits, - or _ | Same | No |
| `bad_feedback` | 400 | Invalid rating or reason | Feedback widget error | No |
| `forbidden_origin` | 403 | Cross-site POST | n/a (blocked) | No |
| `turnstile_failed` | 403 | Bot check failed | "Please complete the human check, then ask again." | Yes |
| `not_found` | 404 | Unknown route | 404 envelope | No |
| `unknown_answer` | 404 | Feedback for an unknown answer | Feedback error | No |
| `method_not_allowed` | 405 | Wrong method | n/a | No |
| `too_large` | 413 | Body over `MAX_BODY_BYTES` | n/a | No |
| `unsupported_media_type` | 415 | Not JSON | n/a | No |
| `rate_limited` | 429 | Over the per-minute API limit | "You're sending requests too quickly. Please wait a minute and try again." (`retry-after: 60`) | Yes |
| `weekly_limit` | 429 | Weekly pass used | "Weekly limit reached", with the date and time it reopens | **No** |
| `daily_capacity` | 503 | Site-wide daily ceiling | "Demo capacity reached for today" | **No** |
| `quota_unavailable` | 503 | D1 down, or `VISITOR_HASH_KEY` missing in production | "Usage limits can't be checked right now, so questions are paused" | Yes |
| `service_unavailable` | 503 | A service threw or timed out (`ServiceError`) | "The <service> service didn't respond. Please try again." | Yes |
| `storage_unavailable` | 503 | D1 failed on a read API (metrics, feedback) | Panel-level message; answers still work | Yes |
| `assets_unavailable` | 503 | Static asset binding missing | Plain error page | n/a |
| `internal` | 500 | Anything unexpected | "Something went wrong" with the reference | Yes |

Client-side (`public/ui.js`, `public/ask.js`). The typed question always goes back into the box:

| Condition | Message |
|---|---|
| `navigator.onLine` false or fetch failed | "Connection problem", with Try again. While offline, the note under the question box says so |
| No response within `CLIENT_TIMEOUT_MS` (15 s) | "This is taking too long." with retry |

## Fallbacks

| Dependency fails | Fallback |
|---|---|
| Generator (timeout, refusal, overload, bad JSON) | Extractive answer from the composer, plus a notice |
| Edge cache | Answer computed normally |
| D1 on question path | Fail closed (`quota_unavailable`): limits protect cost |
| D1 on logging | Answer still returned; log failure logged as a warning |
| D1 on metrics or feedback | Dashboard and feedback show a clear message; Ask, Sources and How it works keep working |
| Rate-limit counter | Fails open for reads (the question quota still fails closed) |
| Health endpoint unreachable | Status tab shows an outage banner |

## Timeouts

| Call | Timeout |
|---|---|
| Any service on the bus | 5 s |
| Generator | `LLM_TIMEOUT_MS` (20 s) + 2 s |
| Browser to API | `CLIENT_TIMEOUT_MS` (15 s) |

## Retries and idempotency

The browser sends an `Idempotency-Key` (24 hex characters) with each question and reuses it when the visitor presses *Try again*. The gateway stores the response keyed by `sha256(subject | key)` for 24 hours and replays it with `idempotent-replay: true`, without consuming another question. If an answer fails after the question was counted, the quota is refunded.
