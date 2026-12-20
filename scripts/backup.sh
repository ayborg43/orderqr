#!/usr/bin/env bash
# ChopCue nightly Postgres backup.
# Usage: scripts/backup.sh          (on the host, inside the compose project dir)
#        BACKUP_DIR=/var/backups/chopcue scripts/backup.sh
set -euo pipefail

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
  pg_dump -Fc -d "$DATABASE_URL" > "$FILE"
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
