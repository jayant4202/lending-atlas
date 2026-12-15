# User journeys

## Personas

| Persona | Context | Typical question |
|---|---|---|
| **Priya, PM at a fintech** | Scoping a credit-line-on-UPI launch with a partner bank | "Who can issue a credit line on UPI, and what can it be used for?" |
| **Arjun, backend engineer at an NBFC** | Building repayment collection through a partner app | "Can an LSP collect repayments in its own pool account?" |
| **Meera, BA at a bank** | Writing acceptance criteria for gold-loan release | "How fast must gold be returned after loan closure, and what's the compensation?" |
| **Rahul, data analyst** | Building an NPA and SMA dashboard | "When does a term loan become an NPA? What are the SMA buckets?" |
| **Fatima, payments ops manager** | Handling failed UPI complaints | "UPI transfer failed but money was debited. When must it be reversed?" |

## Journey 1: get a cited answer (core)

| Step | User does | System does | Success signal |
|---|---|---|---|
| 1 | Opens the site from the portfolio | Shows Ask with examples and the weekly-pass status | Understands what to ask within 5 seconds |
| 2 | Types or speaks a question | Validates, masks PII, checks the weekly pass | No friction for the first question |
| 3 | Waits | Runs planner → retriever → reranker → gate → maker → checker | Answer in under 1 second |
| 4 | Reads the answer | Bulleted points with numbered citations to verified sources and a match label | Each point is a rule they can quote |
| 5 | Hovers or taps a citation | Popover: document, section, paragraph, issue date, last verified, snippet, link | Trusts the source without leaving the page |
| 6 | Opens the source | rbi.org.in in a new tab | Can verify the paragraph |
| 7 | Rates the answer | 👍, or 👎 with a reason | Feedback captured for the weekly review |

## Journey 2: the answer isn't there

User asks something the KB doesn't cover ("What is the repo rate today?"). The system says it won't guess, explains why (time-sensitive, not in KB, low confidence or out of scope), and lists the closest sources. The question is logged as `no_answer` with a reason, and it shows up in the weekly gap review. **Success:** the user isn't misled and knows where to look.

## Journey 3: multi-part question

"What is the LTV for gold loans and how long can a bullet loan run?" is split into two sub-questions; each gets its own answer section with its own citations and confidence. **Success:** no blended answer that mixes sources.

## Journey 4: explore the dashboard

User opens Dashboard, picks a range, reads KPIs (questions, answer rate, not-in-KB rate, helpful rating, p95 latency, offline eval pass rate, recall and faithfulness, access leaks), adds a custom chart (dataset, type, title) or KPI, and exports to PDF. Custom items persist in the browser. **Success:** a PM can take a one-page quality report into a review.

## Journey 5: browse sources and check status

Sources lists every public document with its evidence label, issue and verification dates, filterable by text. Status shows each service, including a live canary through the full workflow. **Success:** a reviewer can audit what the assistant knows and whether it is healthy.

## Failure journeys

| Situation | What the user sees | What they can do |
|---|---|---|
| Weekly pass used | "Weekly limit reached" with the reopening date and time | Come back then; read Sources and How to use meanwhile |
| Site-wide daily capacity reached | "Demo capacity reached for today" | Come back tomorrow |
| A service is down | Which part is down, a reference id, Try again | Retry (not charged twice); report the reference |
| Offline or slow network | Connection message, offline banner | Retry when back online |
| Voice not supported | No mic button; the guide explains | Type instead |
