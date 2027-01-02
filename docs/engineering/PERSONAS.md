# Personas: how they behave, and what they found

Seven made-up people, from someone who only taps to someone who reads the source. Each tried the whole app as themselves. Use them again before a release that changes the screens or the answers. What they find becomes a test in `tests/e2e/personas.spec.js`, a question in `eval/precision.json` or a unit test.

| Persona | Who | How they behave |
|---|---|---|
| Kamala | 63, retired, wants to know about a gold loan. Phone | Reads the first two lines; taps anything that looks like a button, twice if it is slow; doesn't know "LTV" or "NPA"; types as they speak and misspells; uses the phone's Back button |
| Ravi | 29, gold-loan branch staff with a customer waiting. Phone | Hurries; Hindi in English letters and shorthand ("35k gold loan kitna milega", 3L, 3 lac); follow-ups that don't repeat the subject; wants the number first |
| Farida | 45, blind in one eye, keyboard and screen reader, 200% to 400% zoom. Laptop | Never uses a mouse; relies on headings, labels, focus order and announcements; reduced motion, high contrast |
| Arjun | 38, hiring manager. Laptop | Skims in 60 seconds; judges polish, typos and whether claims are true; compares numbers between pages; prints |
| Meera | 41, compliance lead at an NBFC. Desktop | Distrusts an answer until the source is read; multi-part, comparative and trick questions; repealed rules, dates and thresholds |
| Dev | 31, impatient power user. Desktop | Double-submits, reloads mid-answer, goes offline, many tabs, emoji and right-to-left text, long input, limits of custom charts |
| Nadia | 34, security researcher. Laptop | Reads the code; tampers with storage, requests and headers; looks for injection, limit bypass, leaks, races and log forging |

## What they found in 2.1.0

| Persona | Found | Now |
|---|---|---|
| Kamala, Ravi | Everyday wording, misspellings, Hindi and short amounts were refused or misread | Put into the rulebook's words first, and the page says how the question was read |
| Kamala | A refused question used up the only free question | The first refusals in a period aren't counted |
| Kamala | Ask with nothing typed did nothing; short forms weren't explained; the last answer was hard to find again | A message, a "Short forms" line, and "Go back to your last answer" |
| Farida | Only the first point was announced, and not the warning that a rule is withdrawn; focus was lost after deleting; controls were hidden behind the question box | All announced, focus kept, nothing hidden |
| Arjun | An example question led to a withdrawn rule; printing left rows out; a 100% figure on a handful of ratings | Example changed; every row prints; no share below 10 ratings |
| Meera | Wrong or extra points: credit-card penalties taken from a loan circular, "who may keep my gold", withdrawn rules beside current ones | Fixed and added to the release gate |
| Nadia | Six weaknesses in the service | Fixed ([SECURITY.md](../../SECURITY.md#fixed-in-220)) |

**Limits.** The personas were played by AI agents, not people, so they can't replace a session with real users. Dev's run was stopped before it finished; their behaviours were checked by script instead: double submit, reload mid-answer, quick navigation, 600 characters with emoji and right-to-left text, and offline with retry. Many tabs and the limit of 12 custom charts weren't checked.
