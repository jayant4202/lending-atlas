# PRD: Sources, Status, How to use and About

**Problem.** Reviewers and users need to know what the assistant knows, whether it is healthy, how to use it, and what happens to their data.

## Requirements

| Tab | Requirement |
|---|---|
| Sources | Every public document with title, issuer, reference, issue and verification dates, evidence label, status (only when superseded), link; text filter; restricted documents never listed |
| Status | Every service (gateway, knowledge index, retrieval, answer agents, database, usage limits, feedback, live generation, voice) with status, latency and detail; a canary question through the full workflow; overall banner; outage message if health is unreachable |
| How to use | What it covers and doesn't; how to ask; reading citations and evidence; the weekly limit; voice; dashboard; keyboard shortcuts |
| About | Purpose, privacy (cookie, pseudonyms, masking, encryption, retention, voice), licence (MIT), RBI disclaimer, links to repo and portfolio |

## Acceptance criteria

e2e tests for Sources (filter, no restricted doc), Status (all services, canary), Status outage, How to use and About content (limits, privacy, licence), each with axe.
