# PRD: Voice input

**Problem.** Ops staff and people on phones want to ask hands-free.

## Requirements

| # | Requirement | Priority |
|---|---|---|
| R1 | Mic button where the browser supports speech recognition; hidden elsewhere | Must |
| R2 | Language `VOICE_LANG` (en-IN default); interim text shown in the box | Must |
| R3 | No audio reaches Lending Atlas; the transcript is treated like typed text | Must |
| R4 | Clear states: listening, stopped, error (permission denied) | Must |
| R5 | Operator can turn it off (`VOICE_INPUT=false`) | Must |
| R6 | Privacy note that the browser vendor may process audio | Must |

## Acceptance criteria

`Permissions-Policy: microphone=(self)` checked in e2e and smoke; mic button and fallback checked manually on Chrome desktop, Safari iOS and Firefox (no button) each release. Automated speech tests are not possible headlessly.

## Risks

Accents and domain terms ("NBFC", "FLDG") may transcribe poorly; the ontology expansion helps, and the user can edit before sending.
