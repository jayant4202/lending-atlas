# PRD: Ask and structured answers

**Problem.** Lending and payments teams lose hours searching RBI directions and internal wikis, and generic chatbots answer confidently without sources. A wrong TAT or LTV in a PRD becomes a compliance issue.

**Users.** PMs, engineers, BAs, data analysts, ops managers in Indian banks, NBFCs and fintechs.

## Requirements

| # | Requirement | Priority |
|---|---|---|
| R1 | Ask in plain English (typed, or voice), up to 400 characters | Must |
| R2 | Answer as structured points, one section per sub-question (up to 3) | Must |
| R3 | Every point cites a source; no uncited text | Must |
| R4 | If the KB can't answer, say so clearly with the reason and the closest sources | Must |
| R5 | Decline advice ("which card should I take") and prompt injection | Must |
| R6 | Show confidence and overall evidence label | Must |
| R7 | Mask personal data before processing or storing, and tell the user | Must |
| R8 | Show how the answer was made (agent steps) | Should |
| R9 | Example questions to start | Should |
| R10 | Feedback 👍/👎 with reason | Must |

## Acceptance criteria

- Golden-set pass rate ≥ 90% with faithfulness 1.0 and no leaks (build gate).
- Off-topic, advice and injection questions return `no_answer` with the right message (e2e `no-answer`, `advice`; unit no-guess tests).
- A two-part question shows two sections (e2e `multi-part`).
- A question containing a phone or PAN shows the masking notice and stores only masked text (unit tests).

## Metrics

Answer rate, not-in-KB rate, helpful rating, p95 latency (see [../METRICS.md](../METRICS.md)).

## Risks

Over-refusal frustrates users (tune thresholds with the eval); users may treat answers as legal advice (disclaimer on every answer).
