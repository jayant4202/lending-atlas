# PRD: Citations and evidence labels

**Problem.** Users won't trust an answer they can't check, and won't leave the page to check every point.

## Requirements

| # | Requirement | Priority |
|---|---|---|
| R1 | Numbered citation chips after each point, deduplicated per answer | Must |
| R2 | Hover or keyboard focus (tap on mobile) shows a preview: document, section, paragraph references, issue date, last verified, evidence, snippet, host | Must |
| R3 | Click opens the source in a new tab (`noopener`) | Must |
| R4 | Only verified (`sourced` or better) public text can be cited, enforced at build and by the checker; no evidence badge needed since 1.1.0 (was: badge per citation, weakest wins) | Must |
| R5 | Uncertain evidence adds a "verify at source" notice | Must |
| R6 | Sources list under the answer and related reading | Should |
| R7 | Lean: chips don't break reading flow; popover never covers the chip | Should |

## Acceptance criteria

- The ask-journey e2e opens a popover by hover and focus, checks title, paragraph and host, in 5 browser profiles.
- axe reports no serious or critical issues with the popover open.
- Evidence labels come from KB metadata, validated at build (`ingest.test.mjs`).
