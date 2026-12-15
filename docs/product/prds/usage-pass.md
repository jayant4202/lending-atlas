# PRD: Weekly usage pass and abuse limits

**Problem.** The brief: "Any unique user should be able to use the prototype not more than once in a week." The demo must also stay up and bounded in cost.

## Requirements

| # | Requirement | Default |
|---|---|---|
| R1 | One session per visitor per window | 1 per 7 days |
| R2 | A session is time-boxed and question-capped | 30 minutes, 1 question by default since 1.1.0 (10 in 1.0) |
| R3 | "Visitor" survives cookie clearing: enforce on a signed cookie and an IP pseudonym | Both |
| R4 | Site-wide daily ceiling | 5,000 questions |
| R5 | Per-visitor API rate limit | 60 per minute |
| R6 | Fail closed when limits can't be checked | Always |
| R7 | Clear messages: remaining questions, time left, when the next session opens | Always |
| R8 | Retries not charged twice; failed answers refunded | Always |
| R9 | Optional bot check on the first question | Turnstile, off until keys are set |
| R10 | All values configurable without code changes | `wrangler.jsonc` vars |

## Acceptance criteria

Unit and integration: the configured questions (1 by default, 10 in a dedicated test) then 429 with `retryAt`; session time box; shared across cookie and IP; refunds; global ceiling 503; fail closed when D1 is down or the key is missing. e2e: weekly-limit message without a retry button; quota pill updates.

## Risks

Shared IPs (offices) share a pass (ISSUES #2). Mitigation planned in v1.1.
