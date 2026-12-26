# Operations runbook

## Routine

| When | Task |
|---|---|
| Daily (automatic) | `smoke.yml` checks production; the cron purges rows older than `LOG_RETENTION_DAYS` |
| Weekly | Read 👎 feedback and "not in KB" questions (queries in [OBSERVABILITY.md](OBSERVABILITY.md#stored-logs-d1)); triage into KB fixes or golden-set cases. Merge Dependabot PRs that pass CI |
| Monthly | Check RBI's site for new or amended directions affecting KB documents; re-verify any document older than `KB_STALE_DAYS` (120). Status and the build warn when one is stale |
| Daily during the first corpus load (3 runs) | `npm run corpus:load:remote`, at least 24 hours after the previous run, until it prints "✓ corpus fully loaded". After day 1, note the "measured: … per passage" line. Then check `/api/health` (Source corpus line) and ask one corpus question on the live site |
| Monthly (corpus) | `npm run corpus:crawl` (add `--refresh` to re-fetch), `npm run corpus:build`, check `corpus-build/report.json` for failures and new withdrawals, then `npm run corpus:load:remote` (only changed documents are written). Record the run in TESTING |
| Each release | The release checklist below; spot-check 12 corpus passages against the live pages (VERIFICATION) |

## Releases

**You commit in GitHub Desktop straight to `lending-atlas-main`; Cloudflare Workers Builds deploys it; GitHub Actions gates and then verifies production.**

| Stage | Where | What happens |
|---|---|---|
| Commit | GitHub Desktop | `.githooks/pre-commit` blocks `.dev.vars`/`.env` files, staged secrets (gitleaks) and failing unit tests |
| Push (any branch) | GitHub Actions `ci.yml` | Build plus eval gate, gitleaks (full history), `npm audit`, bundle check, generated files not committed · Semgrep · unit · Playwright (5 browsers, axe, resilience, security) · Lighthouse budgets |
| Deploy | Cloudflare Workers Builds | On `lending-atlas-main`: `npm run build`, then `npm run deploy:ci` (additive D1 migrations, then `wrangler deploy`). Other branches aren't built here: preview builds are off, and `ci.yml` checks the bundle with `wrangler deploy --dry-run` |
| Verify | GitHub Actions `smoke.yml` | Waits until `/api/health/live` reports the pushed commit, runs `scripts/smoke.sh` and the live browser suite. Also daily |

### Release checklist

1. Update `package.json` version, CHANGELOG, [VERSION-HISTORY.md](VERSION-HISTORY.md) (with its *Rollback* section), [ROADMAP.md](../product/ROADMAP.md), [TESTING.md](TESTING.md) results, [ISSUES.md](ISSUES.md), and SECURITY or PRIVACY if anything changed.
2. Run `npm test` and `npm run test:e2e` locally.
3. Commit in GitHub Desktop and push. Watch CI and the smoke workflow.
4. Tag the release on GitHub: **Releases → Draft a new release → tag `vX.Y.Z` on `lending-atlas-main`**, with the CHANGELOG section as notes.
5. Confirm production: `curl -s https://lending-atlas.jayantg341.workers.dev/api/health/live` shows the new version and commit.

### One-time setup

1. **Hook:** `git config core.hooksPath .githooks`, and install `node` and `gitleaks` (Homebrew).
2. **D1:** done. Production database `lending-atlas` (`b44c6f15-b6a3-4bac-9c5c-2c2b512d634d`) is set in `wrangler.jsonc`. To recreate it: `npx wrangler d1 create lending-atlas`, then replace the id. A placeholder id makes the deploy fail with `code: 7404` (ISSUES.md → Incidents).
3. **Secrets:** `VISITOR_HASH_KEY` (required) and `PII_KEYRING` (recommended); commands in [SETUP.md → Secrets](SETUP.md#secrets).
4. **Workers Builds** (Cloudflare → Workers & Pages → lending-atlas → Settings → Build → Connect): repository `jayant4202/lending-atlas`, production branch `lending-atlas-main`, build command `npm run build`, deploy command `npm run deploy:ci`, root `/`. Under **Branch control**, keep **Enable Preview Builds** off: the default `npx wrangler preview` fails without a `previews` block, and `npx wrangler versions upload` can publish a public URL that runs branch code against the production database. Turn it on only with a separate preview database. If migrations fail with an authentication error, add **Account · D1 · Edit** to the build token.
5. **Custom domain:** declared in `wrangler.jsonc`; confirm it under Settings → Domains & Routes after the first deploy.
6. **Repository ruleset** on `lending-atlas-main`: *Restrict deletions* and *Block force pushes*. Don't require signed commits (GitHub Desktop commits aren't signed). Optionally require the `ci.yml` checks.
7. **Bot protection:** see [SECURITY.md → Hardening](../../SECURITY.md#hardening-the-owner-should-do-in-cloudflare).

### Smoke test and bot protection

The `jayantgoswami.com` zone's bot protection challenges GitHub's runner IPs, so HTTP checks use the workers.dev address (`SMOKE_BASE_URL`, default `https://lending-atlas.jayantg341.workers.dev`); TLS checks use the custom domain (`SITE_HOST`). The smoke test asks one free question; if the runner's weekly pass is used up, a 429 counts as a pass.

## Common tasks

| Task | How |
|---|---|
| Pause questions now | Set `QUESTIONS_PER_DAY_GLOBAL=0` (dashboard → Settings → Variables) or roll back. Visitors see "daily capacity reached" |
| Turn off generation (if ever on) | `GENERATION_ENABLED=false` or `GENERATIONS_PER_DAY_GLOBAL=0` |
| Reset one visitor's pass (support) | `npx wrangler d1 execute lending-atlas --remote --command "DELETE FROM usage_pass WHERE subject = '<subject>'"` (subject from their reference id's `query_log.visitor_hash`) |
| Delete a question on request | `DELETE FROM query_log WHERE trace_id = '<reference>'` and the matching `feedback` rows |
| Add or update a KB document | [KNOWLEDGE-BASE.md](../product/KNOWLEDGE-BASE.md) |
| Decrypt a stored question (investigations only) | Not exposed by the API. Use a one-off script with the keyring locally; record why in the incident log |

## Rotating secrets

- **`VISITOR_HASH_KEY`:** `npx wrangler secret put VISITOR_HASH_KEY` with a new value. Effect: every visitor gets a fresh weekly pass (pseudonyms change) and old cookies are ignored. Do it only for a suspected leak.
- **`PII_KEYRING`:** add a new key id and make it `current`, keeping the old key: `{"current":"k2","keys":{"k1":"…","k2":"…"}}`. New rows use k2; old rows still decrypt. Remove k1 after `LOG_RETENTION_DAYS`, when no row uses it.
- **`TURNSTILE_SECRET`, `ANTHROPIC_API_KEY`:** rotate at the provider, then `wrangler secret put`.

## Rollback

Full plan: [ROLLBACK.md](ROLLBACK.md). Fastest: Cloudflare → Workers & Pages → lending-atlas → Deployments → last good version → **Rollback**, then revert the commit in GitHub Desktop and push.

## Incidents

1. **Detect:** failed smoke run, Status page, Cloudflare alert or a visitor's reference id.
2. **Contain:** kill switch (table above) or rollback.
3. **Diagnose:** Observability → filter by trace id. Check D1 status at cloudflarestatus.com.
4. **Fix and verify:** release the fix, confirm smoke is green.
5. **Record:** add an entry to [ISSUES.md](ISSUES.md) (impact, timeline, cause, fix, follow-ups).
