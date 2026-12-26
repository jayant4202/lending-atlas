# Rollback plan

How to undo a bad Lending Atlas release quickly, what a rollback does **not** undo, and how to prove it worked. Each release in [VERSION-HISTORY.md](VERSION-HISTORY.md) has its own *Rollback* section naming the version to return to.

## 1. When to roll back

Roll back first and investigate after, when any of these hold after a deploy:

- `smoke.yml` fails on the new commit, or `/api/health` shows a core service down (gateway, knowledge, retrieval, agents).
- Answers are wrong in a way the eval didn't catch (wrong citation, restricted content shown, a number not in the source).
- Error rate above 2% for 10 minutes, or average answer time above 6 s (it is normally about 2.6 s).
- A security regression: missing headers, a secret exposed, PII in logs.

Prefer a **kill switch** (section 3) when only one feature is at fault.

## 2. Code rollback (Worker)

1. Cloudflare dashboard → Workers & Pages → **lending-atlas → Deployments** → the last good version → **Rollback**. This takes effect in seconds. Or from a terminal:

```bash
npx wrangler deployments list
```

```bash
npx wrangler rollback <version-id>
```

2. In GitHub Desktop: **History → right-click the bad commit → Revert changes in commit**, then push. Otherwise the next build redeploys it.
3. The build commit in `/api/health/live` will show the reverted commit once Workers Builds finishes.

## 3. Kill switches (no code change)

Set in the dashboard (Settings → Variables and Secrets) or in `wrangler.jsonc`. Each takes effect on the next request.

| Switch | Effect |
|---|---|
| `QUESTIONS_PER_DAY_GLOBAL=0` | Pauses all questions ("daily capacity reached"). Sources, Status and How it works keep working |
| `GENERATION_ENABLED=false` / `GENERATIONS_PER_DAY_GLOBAL=0` | Stops model calls; extractive answers continue |
| `ANSWER_CACHE_SECONDS=0` | Stops serving cached answers (for example after a bad KB build) |
| `QUERY_LOG_ENABLED=false` / `REQUEST_LOG_ENABLED=false` | Stops writing logs (privacy incident) |
| `VOICE_INPUT=false` | Hides the microphone button |
| `REQUIRE_TURNSTILE=true` | Adds bot protection during abuse (needs the site key and secret) |
| `STRICT_ASSET_PATHS=false` | Unknown paths go to the assets binding instead of the Worker's 404 page (1.2.3); use if a real file is ever missing from the build-time list |

### Corpus kill switch (1.2.0)

| Switch | Effect |
|---|---|
| `CORPUS_ENABLED=false` | Corpus agent off; answers, Sources and Status use the curated index only. No data is deleted |
| `CORPUS_TOP_K=1` / `CORPUS_TIMEOUT_MS=200` | Shrinks the corpus leg without turning it off |
| `CHAT_CONTEXT_TURNS=0` | Follow-ups are answered as standalone questions |

## 4. What a rollback does not undo

| Not undone | Why | What to do |
|---|---|---|
| D1 data (usage passes, logs, feedback) | Code rollback doesn't touch the database | Fine in normal cases. To restore a point in time: `npx wrangler d1 time-travel restore lending-atlas --timestamp <ISO time>` (loses everything written since) |
| D1 schema | Migrations are additive and never repurpose columns, so older code runs on a newer schema | Never roll back a migration by hand |
| Secrets | Stored separately from versions | Rotate if the incident involved them ([OPERATIONS.md](OPERATIONS.md#rotating-secrets)) |
| Dashboard settings (variables changed in the UI, custom domain, WAF, bot settings) | Not versioned with code | Re-check them after a rollback; a `wrangler deploy` resets `vars` to `wrangler.jsonc` |
| Edge-cached answers | Cache key includes the KB version, so a rolled-back KB uses its own keys | Set `ANSWER_CACHE_SECONDS=0` if in doubt |
| Visitors' weekly passes | Used questions stay used | Reset individually if a bad release burned them ([OPERATIONS.md](OPERATIONS.md#common-tasks)) |

- **Corpus tables (1.2.0):** migration `0002_corpus.sql` only adds tables; older versions ignore them. Removing them is a separate, deliberate step (`DROP TABLE corpus_fts; DROP TABLE corpus_text; DROP TABLE corpus_term; DROP TABLE corpus_doc; DELETE FROM d1_migrations WHERE name = '0002_corpus.sql';`), not part of a rollback.
- **Traffic label (2.0.0):** `0003_traffic.sql` adds two nullable columns and an index. Older versions ignore them, and rows they write have no label, so those questions stay out of the dashboard's figures.
- **Saved chats (1.2.0):** live in visitors' browsers (`la-chats`); a rollback leaves them in place and older versions ignore them.

## 5. Verify the rollback

```bash
curl -s https://lending-atlas.jayantg341.workers.dev/api/health/live
```

```bash
bash scripts/smoke.sh https://lending-atlas.jayantg341.workers.dev
```

Check that the version and commit are the expected ones, the smoke test is green, and Status is operational. Ask one golden-set question in the UI.

## 6. Linked systems

Lending Atlas and the portfolio (jayantgoswami.com) release independently. The portfolio only links to Lending Atlas.

- **Lending Atlas is broken:** roll back Lending Atlas only. The portfolio's live suite will flag the card until it recovers.
- **A portfolio release broke the card or case study:** roll back the portfolio only (Cloudflare Pages → Deployments → previous). Lending Atlas is unaffected.

## 7. Record it

Add an entry to [ISSUES.md](ISSUES.md) with the time, version rolled back from and to, the trigger, the kill switches used, data effects and follow-ups. Note it in the next release's VERSION-HISTORY entry.
