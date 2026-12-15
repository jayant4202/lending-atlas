# Issues

Known issues, limitations and incidents. Severity: **S1** (outage or wrong regulatory answer), **S2** (feature broken, workaround exists), **S3** (minor), **L** (known limitation by design).

## Open

| # | Severity | Issue | Impact | Workaround / plan |
|---|---|---|---|---|
| 1 | S3 | "What happens if I pay my EMI late?" is answered with low confidence from the credit-products playbook instead of the penal-charges circular | Visitor gets a weaker answer than the KB supports | Add "late payment", "EMI delay" synonyms to the ontology and a golden case (v1.1) |
| 2 | L | Visitors sharing an IP (office, carrier NAT) share one weekly pass | A colleague may find the pass already used | Documented in DECISIONS D6; consider raising the IP subject's limit (v1.1) |
| 3 | L | `/api/metrics` KB coverage counts include the restricted demo document (aggregate count only, no content) | Dashboard shows 12 documents while Sources lists 11 | Show public counts only (v1.2) |
| 4 | L | Live generation has only been tested with a mocked model client | Launch risk if enabled without a live run | Run the enablement checklist in SETUP.md and record results in TESTING.md |
| 5 | L | Voice input depends on the browser's speech recognition (not in Firefox; Chrome sends audio to Google) | No mic button in Firefox | Stated in How to use and PRIVACY |
| 6 | S3 | No `package-lock.json` in the first release (prepared on a machine without npm) | CI uses `npm install`, so dependency versions can drift within ranges | Commit the lockfile from the first CI run's `package-lock` artifact or a local `npm install` (v1.0.1) |
| 7 | L | The KB is a point-in-time snapshot (verified 2026-12-15) | New RBI directions aren't reflected until added | Monthly review in OPERATIONS; stale warnings after 120 days |
| 9 | S3 | Since 1.1.0 only verified (`sourced`) text is cited. Ten documents are excluded: 5 RBI overviews (consolidation 2025, floating-rate EMI reset 2023, forex cards and LRS, Integrated Ombudsman 2021, KFS 2024) and 5 infrastructure and editorial explainers (LOS/LMS/ledger, refunds and reversals, fraud monitoring, integrations and SDKs, credit-products playbook) | Questions on those topics, LOS/LMS or duplicate payments now get "not covered by verified sources" | Verify each against the primary source and add paragraph references (ROADMAP v1.2). The owner asked for this trade-off: only verified sources may be cited |
| 10 | L | Firefox's Playwright browser crashes ("Page crashed") when `getByLabel` on the Home question box is followed by an axe scan. Not reproducible in a normal Firefox | Test-only | The Home test uses the `#q` selector; a comment in `tests/e2e/app.spec.js` points here. Re-check when Playwright's Firefox is updated |

## Resolved during v1.0.0 development

| Issue | Cause | Fix |
|---|---|---|
| Local Worker hung under the e2e suite (every request > 20 s) | The build rewrote `src/generated/*` with fresh timestamps on every run, so `wrangler dev` saw a change, rebuilt, and looped | Generated files are written only when their content (ignoring timestamps and timings) changes; `build.watch_dir` limited to `kb`, `eval`, `scripts` |
| Cached answers showed no workflow steps | Cache hits returned the stored answer without steps | A `cache.hit` step is added to cached answers |
| Restricted demo document linked to the wrong path | URL derived from `kb/docs/` for all files | URL derived from the file's real path |
| Three KB sections labelled `sourced` without a paragraph reference | No build check | The build now enforces references and evidence ceilings; sections fixed (VERIFICATION.md) |
| Charts misaligned, fractional y-axis ticks | `<figure>` default margins; tick maths | CSS reset and integer ticks for counts |
| Sources tab counted restricted chunks and flagged in-force documents | Counting before the role filter | Public-only counts; status shown only when superseded |

## Resolved during v1.1.0 development

| Issue | Cause | Fix |
|---|---|---|
| Mic kept listening when clicked again | The stop path only called `stop()` and waited for the browser's `end` event, which some browsers send late or not at all | `micReset()` detaches the handlers, calls `abort()` and resets the button at once; it also runs on submit. e2e test fakes both prefixed and unprefixed speech APIs |
| Intermittent e2e failure: typed question cleared, no answer | A click on Ask before `app.js` attached its submit handler did a native form submit, reloading the page (and could have put the question in the URL) | The form posts (`method="post"`), Ask is disabled until the handler is attached, and the page sets `data-ready` that tests wait for |
| With one question per visit, "questions used" showed 0 after the question | The quota view zeroed the count when no session was open | Shows the used count when the window has no further session |
| "How to use" showed the default limits | Computed before `/api/config` loaded | Refreshed after config loads |
| Light-mode "good" status text contrast 4.41:1 | Token too light | `--good` is #166534 in light mode |
| Source cards: accessible name didn't match visible text; status matrix scroll region not focusable | `aria-label` override; missing `tabindex` | Removed the override; the matrix wrapper is a focusable, labelled region |
| Lighthouse performance 0.76–0.85 on Home and Dashboard | Layout shift from the test banner and late-loading data | Test note is a fixed corner chip; reserved heights for KPI, chart and list areas. Now 1.0 |
| Build commit could be any CI string | Environment value not validated | Accepted only as a hex SHA, with a git fallback |

## Incidents

| Date | What happened | Cause | Fix | Prevention |
|---|---|---|---|---|
| 2026-12-15 | First Workers Builds deploy failed at `wrangler d1 migrations apply` (`code: 7404`, database not found). Nothing went live; no data affected | `wrangler.jsonc` still had the placeholder `database_id` (open issue 8) | Set `database_id` to the production database `lending-atlas` (`b44c6f15-…`), which already existed and was empty | Go-live steps in OPERATIONS.md list the database id before the first push; issue 8 closed |

None (not yet deployed).
