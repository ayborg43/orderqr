#!/usr/bin/env bash
# ChopCue nightly Postgres backup.
# Usage: scripts/backup.sh          (on the host, inside the compose project dir)
#        BACKUP_DIR=/var/backups/chopcue scripts/backup.sh
set -euo pipefail
umask 077   # dumps hold password hashes and customer data: readable by the owner only

BACKUP_DIR="${BACKUP_DIR:-$(pwd)/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
PG_SERVICE="${PG_SERVICE:-db}"
PG_USER="${POSTGRES_USER:-orderqr}"
PG_DB="${POSTGRES_DB:-orderqr}"
STAMP="$(date +%F-%H%M)"
FILE="$BACKUP_DIR/chopcue-$STAMP.dump"

mkdir -p "$BACKUP_DIR"

if docker compose ps --services --filter status=running 2>/dev/null | grep -qx "$PG_SERVICE"; then
  docker compose exec -T "$PG_SERVICE" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$FILE"
elif [ -n "${DATABASE_URL:-}" ]; then
  # The address holds the password, so it must not be an argument of pg_dump (`ps` shows arguments to every user on the machine).
  # Split it into the PG* settings pg_dump reads from its environment instead.
  pct() { local s=${1//\\/\\\\}; printf '%b' "${s//%/\\x}"; }   # %40 -> @
  if [[ "$DATABASE_URL" =~ ^postgres(ql)?://(([^:@/]*)(:([^@]*))?@)?([^:/?]+)(:([0-9]+))?/([^?]*)(\?(.*))?$ ]]; then
    export PGHOST="${BASH_REMATCH[6]}" PGDATABASE="$(pct "${BASH_REMATCH[9]}")"
    [ -n "${BASH_REMATCH[3]}" ] && export PGUSER="$(pct "${BASH_REMATCH[3]}")"
    [ -n "${BASH_REMATCH[5]}" ] && export PGPASSWORD="$(pct "${BASH_REMATCH[5]}")"
    [ -n "${BASH_REMATCH[8]}" ] && export PGPORT="${BASH_REMATCH[8]}"
    [[ "${BASH_REMATCH[11]}" =~ (^|&)sslmode=([a-z-]+) ]] && export PGSSLMODE="${BASH_REMATCH[2]}"
    pg_dump -Fc > "$FILE"
  else
    echo "backup: DATABASE_URL is not postgres://user:password@host:port/dbname; using it as given (it shows in ps)" >&2
    pg_dump -Fc -d "$DATABASE_URL" > "$FILE"
  fi
else
  echo "backup: no database reachable — run inside the compose project or set DATABASE_URL" >&2
  exit 1
fi

if [ ! -s "$FILE" ]; then
  echo "backup: $FILE is empty or missing" >&2
  rm -f "$FILE"
  exit 1
fi

find "$BACKUP_DIR" \( -name 'chopcue-*.dump' -o -name 'chopdesk-*.dump' \) -type f -mtime +"$KEEP_DAYS" -delete

echo "backup: ok  $FILE  ($(du -h "$FILE" | cut -f1))  kept ${KEEP_DAYS}d"
