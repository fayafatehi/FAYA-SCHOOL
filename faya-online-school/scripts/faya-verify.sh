#!/bin/sh
# FAYA-Online-School — one-command release gate (scripts/faya-verify.sh).
# Re-runs the RC acceptance battery against the current working tree:
#   type check -> unit tests -> live gate battery (permission matrix,
#   Playwright e2e) -> backup drill. Starts its own dev server on :3100 and
#   stops it afterwards, so it is safe to run on any machine with the repo.
#
# Usage:  sh scripts/faya-verify.sh          # full battery (~5-8 min)
#         sh scripts/faya-verify.sh --fast   # skip Playwright (unit + live API only)
set -eu
cd "$(dirname "$0")/.."

PORT=3100
FAILURES=0

step() { printf '\n=== %s ===\n' "$1"; }
note() { printf '%s\n' "$1"; }

cleanup() {
  if [ -n "${SERVER_PID:-}" ]; then kill "$SERVER_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT INT TERM

step "type check"
npx tsc --noEmit || FAILURES=1

step "unit tests (Jest)"
npx jest || FAILURES=1

# Reuse an already-running healthy server when present (BASE env overrides the
# URL); otherwise boot a dedicated dev server on :3100. `next dev` refuses to
# start a second instance while one is running, hence the reuse-first design.
BASE="${BASE:-http://localhost:3000}"
OWN_SERVER=""
if curl -sf "$BASE/api/health?deep=1" > /dev/null 2>&1; then
  note "using running server at $BASE"
else
  note "starting dedicated dev server on :$PORT..."
  DATABASE_URL="${DATABASE_URL:-file:../db/custom.db}" npx next dev -p "$PORT" > /tmp/faya-verify-server.log 2>&1 &
  SERVER_PID=$!
  BASE="http://localhost:$PORT"
  OWN_SERVER=1
  i=0
  while [ $i -lt 60 ]; do
    if curl -sf "$BASE/api/health?deep=1" > /dev/null 2>&1; then break; fi
    i=$((i + 1)); sleep 2
  done
  if ! curl -sf "$BASE/api/health?deep=1" > /dev/null 2>&1; then
    note "FAIL: server did not become healthy — see /tmp/faya-verify-server.log"
    exit 1
  fi
fi
note "server healthy: $BASE"

step "permission matrix (12 roles x 14 endpoints)"
node scripts/faya-perm-matrix.js || FAILURES=1

if [ "${1:-}" != "--fast" ]; then
  step "end-to-end journeys (Playwright, chromium)"
  E2E_BASE_URL="$BASE" E2E_NO_WEBSERVER=1 npx playwright test --project=chromium || FAILURES=1
fi

step "backup + restore drill"
BACKUP_DIR="${TMPDIR:-/tmp}/faya-verify-backup"
rm -rf "$BACKUP_DIR"
DATABASE_URL="${DATABASE_URL:-file:../db/custom.db}" BACKUP_DIR="$BACKUP_DIR" sh scripts/faya-backup.sh || FAILURES=1

step "result"
if [ "$FAILURES" -eq 0 ]; then
  note "VERIFY PASS — all gates green"
else
  note "VERIFY FAIL — see the step outputs above"
fi
exit "$FAILURES"
