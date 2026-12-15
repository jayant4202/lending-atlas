# Security layers

Defence in depth, from the visitor's browser to the stored row. The threat model and reporting policy are in [SECURITY.md](../../SECURITY.md).

| # | Layer | Controls | Code |
|---|---|---|---|
| 1 | **Edge (Cloudflare)** | TLS, HSTS preload, DDoS protection; owner-set Bot Fight Mode and WAF rate rule | Dashboard |
| 2 | **Browser** | CSP `default-src 'self'` with no inline script, `frame-ancestors 'none'`, COOP and CORP same-origin, Permissions-Policy (microphone only for self), no third-party code, DOM built with `textContent` only (no `innerHTML` for data) | `src/lib/http.js`, `public/app.js` |
| 3 | **Gateway (application)** | Same-origin check on POST, JSON content type, body and query caps, method allow-list, per-visitor rate limit, weekly pass and global ceilings (fail closed), Turnstile option, Idempotency-Key | `src/index.js`, `src/lib/identity.js`, `src/services/quota.js` |
| 4 | **Identity and privacy** | Signed HttpOnly SameSite=Lax cookie; HMAC pseudonyms for cookie and IP; daily-rotating log pseudonym; no raw IP stored or logged | `src/lib/identity.js` |
| 5 | **Input safety** | PII masking before processing; injection and advice detection; masked text only reaches retrieval, logs and (if on) the model | `src/lib/pii.js`, `src/services/query.js` |
| 6 | **Authorisation (RBAC)** | Role decided on the server (public unless a 32+ character token matches in constant time); retrieval pre-filter; checker re-check; public-only KB listing | `src/services/policy.js`, `retrieval.js`, `verifier.js` |
| 7 | **Answer integrity** | No-guess gate; verbatim extraction; checker grounding and number checks; evidence labels enforced at build; structured output and refusal handling for the LLM maker | `orchestrator.js`, `verifier.js`, `generator.js`, `scripts/build-kb.mjs` |
| 8 | **Data** | Parameterised SQL only; AES-256-GCM with per-purpose AAD and versioned keys for stored questions; retention purge; additive migrations | `src/db/repo.js`, `src/lib/pii.js`, `migrations/` |
| 9 | **Secrets** | Cloudflare secret store only; presence flags (never values) in config; gitleaks pre-commit and CI | `src/config.js`, `.githooks/pre-commit`, CI |
| 10 | **Supply chain and CI** | One pinned runtime dependency; npm audit, Semgrep, Dependabot; generated files never committed | `.github/` |
| 11 | **Observability** | Trace id on every response; PII-redacted structured logs; 30-day stored logs | `src/lib/trace.js` |

## Cookie

`la_vid=<32 hex id>.<HMAC>`; `Path=/; Max-Age=604800; HttpOnly; SameSite=Lax; Secure` (in production). Set on the prototype's own host only (no `Domain`). A forged or tampered cookie is replaced, and the IP subject still applies.

## Encryption format

`pii.v1.<kid>.<iv base64url>.<ciphertext base64url>`: AES-256-GCM, 96-bit random IV, AAD `lending-atlas|pii.v1|<kid>|<purpose>`. Keys come from `PII_KEYRING` (`current` plus `keys`), so rotation adds a key without re-encrypting old rows.
