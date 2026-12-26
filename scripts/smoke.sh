#!/usr/bin/env bash
# Live checks against a deployed Lending Atlas. Usage: bash scripts/smoke.sh <base-url>
# Read-only except for requests the server must refuse (cross-site POST, wrong content type) and one
# question (free: answers are extractive, no model call). Safe to run against production at any time.
# Every request says `x-traffic: test`, so the dashboard doesn't count it as a visitor's.
# SITE_HOST (optional) adds TLS certificate checks for the custom domain.
set -uo pipefail

BASE="${1:?usage: smoke.sh <base-url>}"
BASE="${BASE%/}"
SITE_HOST="${SITE_HOST:-}"
pass=0
fail=0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ok() { pass=$((pass + 1)); echo "  ✓ $1"; }
bad() { fail=$((fail + 1)); echo "  ✗ $1"; [[ -n "${GITHUB_ACTIONS:-}" ]] && echo "::error title=Smoke test::$1"; }
fetch() { local name=$1; shift; curl -sS --max-time 20 -H 'x-traffic: test' -D "$tmp/$name.h" -o "$tmp/$name.b" -w '%{http_code}' "$@" 2>/dev/null || echo 000; }
header() { grep -i "^$2:" "$tmp/$1.h" | head -1 | cut -d' ' -f2- | tr -d '\r'; }
expect_status() { [[ "$2" == "$3" ]] && ok "$1 → $3" || bad "$1: expected $3, got $2"; }
expect_header() { local v; v=$(header "$1" "$2"); [[ "$v" == *"$3"* ]] && ok "$1 $2 contains '$3'" || bad "$1 $2: expected '$3', got '${v:-missing}'"; }

echo "Smoke test: $BASE"

echo "Health"
s=$(fetch health "$BASE/api/health")
expect_status "GET /api/health" "$s" 200
grep -qE '"status":"(operational|degraded)"' "$tmp/health.b" && ok "overall status: $(grep -oE '"status":"[a-z]+"' "$tmp/health.b" | head -1)" || bad "health status not operational: $(head -c 200 "$tmp/health.b")"
grep -qE '"commit":"[0-9a-f]{7,40}"' "$tmp/health.b" && ok "build commit $(grep -oE '"commit":"[0-9a-f]+"' "$tmp/health.b" | cut -d'"' -f4 | cut -c1-7)" || bad "health has no build commit (built outside Workers Builds?)"
grep -q '"id":"agents","name":"[^"]*","status":"operational"' "$tmp/health.b" && ok "maker–checker canary answered" || bad "answer agents canary failed"
grep -q '"id":"quota","name":"[^"]*","status":"operational"' "$tmp/health.b" && ok "usage limits operational (VISITOR_HASH_KEY set)" || bad "usage limits not operational: set VISITOR_HASH_KEY"
grep -q '"id":"generation","name":"[^"]*","status":"disabled"' "$tmp/health.b" && ok "live generation is off" || echo "  ! live generation is ON: confirm spend controls (SECURITY.md)"
[[ "$(header health x-trace-id)" =~ ^[0-9a-f]{32}$ ]] && ok "x-trace-id present" || bad "x-trace-id missing or malformed"

echo "Pages and headers"
s=$(fetch home "$BASE/")
expect_status "GET /" "$s" 200
grep -q "Lending Atlas" "$tmp/home.b" && ok "home page renders" || bad "home page missing title"
expect_header home content-security-policy "default-src 'self'"
expect_header home content-security-policy "frame-ancestors 'none'"
expect_header home strict-transport-security "max-age=63072000"
expect_header home x-content-type-options "nosniff"
expect_header home permissions-policy "microphone=(self)"
for asset in app.js ui.js ask.js answer.js sources.js dashboard.js charts.js status.js theme.js styles.css favicon.svg; do s=$(fetch a "$BASE/$asset"); expect_status "GET /$asset" "$s" 200; done

echo "APIs"
s=$(fetch cfg "$BASE/api/config"); expect_status "GET /api/config" "$s" 200
grep -qiE 'sk-ant|secret|"token"' "$tmp/cfg.b" && bad "config exposes something secret-looking" || ok "config exposes no secrets"
s=$(fetch kb "$BASE/api/kb"); expect_status "GET /api/kb" "$s" 200
grep -q "internal-collections-sop" "$tmp/kb.b" && bad "restricted document listed publicly" || ok "restricted documents hidden"
s=$(fetch metrics "$BASE/api/metrics?days=7"); expect_status "GET /api/metrics" "$s" 200
s=$(fetch nf "$BASE/api/nope"); expect_status "GET /api/nope" "$s" 404

echo "Scanner probes (plain 404, never the home page)"
for probe in /.env /.git/HEAD /wp-login.php /actuator/env /api/.env; do
  s=$(fetch probe "$BASE$probe"); expect_status "GET $probe" "$s" 404
done

echo "Refusals"
s=$(fetch xsite -X POST -H 'content-type: application/json' -H 'origin: https://evil.example' --data '{"q":"npa"}' "$BASE/api/ask"); expect_status "cross-site POST /api/ask" "$s" 403
s=$(fetch ctype -X POST -H 'content-type: text/plain' --data 'q=npa' "$BASE/api/ask"); expect_status "wrong content type" "$s" 415

echo "One question (free, extractive)"
s=$(fetch ask -X POST -H 'content-type: application/json' --data '{"q":"When does a term loan become an NPA?"}' "$BASE/api/ask")
if [[ "$s" == 200 ]]; then
  grep -q '"status":"answered"' "$tmp/ask.b" && grep -q 'rbi-irac-commercial-banks-2025' "$tmp/ask.b" && ok "answered with the IRAC citation" || bad "unexpected answer: $(head -c 200 "$tmp/ask.b")"
elif [[ "$s" == 429 ]]; then ok "weekly limit already used by this runner (429 is the expected refusal)"
else bad "POST /api/ask returned $s: $(head -c 200 "$tmp/ask.b")"; fi

if [[ -n "$SITE_HOST" ]]; then
  echo "TLS ($SITE_HOST)"
  exp=$(echo | openssl s_client -servername "$SITE_HOST" -connect "$SITE_HOST:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  if [[ -n "$exp" ]]; then
    days=$(( ($(date -d "$exp" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "$exp" +%s) - $(date +%s)) / 86400 ))
    [[ "$days" -gt 14 ]] && ok "certificate valid for $days more days" || bad "certificate expires in $days days"
  else bad "couldn't read the TLS certificate for $SITE_HOST"; fi
fi

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
