#!/usr/bin/env bash
#!/usr/bin/env bash
# Proves the newest backup actually restores: restores it into a scratch
# database, compares row counts with live, then drops the scratch database.
#
# Two ways to reach the database, tried in this order:
#   1. DATABASE_URL set        -> plain pg_restore/psql (CI, a managed database)
#   2. docker compose project  -> docker compose exec into the db service (the host)
#
# Usage: scripts/restore-test.sh
#        DATABASE_URL=postgres://... scripts/restore-test.sh
# Exit 0 = the newest dump restored with matching counts; 1 = it did not.
set -uo pipefail

BACKUP_DIR="${BACKUP_DIR:-$(pwd)/backups}"
PG_SERVICE="${PG_SERVICE:-db}"
PG_USER="${POSTGRES_USER:-orderqr}"
PG_DB="${POSTGRES_DB:-orderqr}"
SCRATCH="${SCRATCH_DB:-chopcue_restore_test}"
TABLES="${RESTORE_TABLES:-restaurants orders}"

LATEST="$(ls -1t "$BACKUP_DIR"/chopcue-*.dump "$BACKUP_DIR"/chopdesk-*.dump 2>/dev/null | head -1 || true)"
if [ -z "${LATEST:-}" ]; then
  echo "restore-test: FAIL — no dump found in $BACKUP_DIR (run scripts/backup.sh first)" >&2
  exit 1
fi
echo "restore-test: using $LATEST"

# --- pick a transport -------------------------------------------------------
if [ -n "${DATABASE_URL:-}" ]; then
  command -v psql >/dev/null || { echo "restore-test: FAIL — DATABASE_URL set but psql is not installed" >&2; exit 1; }
  command -v pg_restore >/dev/null || { echo "restore-test: FAIL — pg_restore is not installed" >&2; exit 1; }
  BASE="${DATABASE_URL%%\?*}"            # drop ?sslmode=... if present
  MAINT="${BASE%/*}/postgres"            # a maintenance database, to create/drop the scratch one
  SCRATCH_URL="${BASE%/*}/$SCRATCH"
  LIVE_URL="$DATABASE_URL"
  q() { psql "$1" -tAc "$2"; }
  restore_into() { pg_restore -d "$SCRATCH_URL" --no-owner --no-privileges < "$LATEST"; }
  MODE="direct"
else
  MAINT="$PG_DB"
  SCRATCH_URL="$SCRATCH"
  LIVE_URL="$PG_DB"
  q() { docker compose exec -T "$PG_SERVICE" psql -U "$PG_USER" -d "$1" -tAc "$2"; }
  restore_into() { docker compose exec -T "$PG_SERVICE" pg_restore -U "$PG_USER" -d "$SCRATCH" --no-owner --no-privileges < "$LATEST"; }
  MODE="docker compose ($PG_SERVICE)"
fi
echo "restore-test: transport $MODE"

# --- restore into a throwaway database --------------------------------------
q "$MAINT" "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null || { echo "restore-test: FAIL — cannot reach the server to drop $SCRATCH" >&2; exit 1; }
q "$MAINT" "CREATE DATABASE $SCRATCH" >/dev/null || { echo "restore-test: FAIL — cannot create $SCRATCH" >&2; exit 1; }

if ! restore_into >/tmp/restore-test.err 2>&1; then
  echo "restore-test: pg_restore reported errors (see /tmp/restore-test.err); counts are still compared below" >&2
fi

# --- compare ----------------------------------------------------------------
FAIL=0
for TABLE in $TABLES; do
  LIVE="$(q "$LIVE_URL" "SELECT count(*) FROM $TABLE" 2>/dev/null || echo "missing")"
  RESTORED="$(q "$SCRATCH_URL" "SELECT count(*) FROM $TABLE" 2>/dev/null || echo "missing")"
  if [ "$LIVE" = "missing" ] && [ "$RESTORED" = "missing" ]; then
    echo "restore-test: $TABLE SKIP (not in either database)"
  elif [ "$LIVE" = "$RESTORED" ]; then
    echo "restore-test: $TABLE OK ($LIVE rows)"
  else
    echo "restore-test: $TABLE MISMATCH live=$LIVE restored=$RESTORED" >&2
    FAIL=1
  fi
done

LIVE_T="$(q "$LIVE_URL" "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1" | tr -d " ")"
SCR_T="$(q "$SCRATCH_URL" "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1" | tr -d " ")"
if [ "$LIVE_T" = "$SCR_T" ]; then
  echo "restore-test: schema OK ($(printf %s "$LIVE_T" | grep -c .) tables)"
else
  echo "restore-test: SCHEMA MISMATCH" >&2; printf %s "$LIVE_T" > /tmp/live.tables; printf %s "$SCR_T" > /tmp/scratch.tables; diff /tmp/live.tables /tmp/scratch.tables >&2 || true; FAIL=1
fi

q "$MAINT" "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null 2>&1 || true

if [ "$FAIL" -eq 0 ]; then echo "restore-test: PASS"; else echo "restore-test: FAIL"; exit 1; fi
