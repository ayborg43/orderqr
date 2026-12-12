#!/bin/sh
# Read-only: find the code behind /api/r/<slug>/menu (and the other /api/r/ routes)
# in server.js, with line numbers, so a patch can be written against real code.
# Writes nothing, runs no npm, makes no network calls.
#
#   sh scripts/locate-menu-handler.sh [server.js]
#   sh scripts/locate-menu-handler.sh server.js 120   # extra context lines (default 60)
#
# Why this exists: agent sessions on this project can only read the first
# ~256 KiB of server.js and can only write whole files, so nobody can safely
# edit a ~300 KB server.js from inside a session. This script is the smallest
# thing that turns "handler unreadable" into "handler on screen with line numbers".

set -eu
f=${1:-server.js}
pad=${2:-60}

[ -f "$f" ] || { echo "no such file: $f" >&2; exit 2; }

echo "== $f: $(wc -l < "$f" | tr -d ' ') lines, $(wc -c < "$f" | tr -d ' ') bytes"
echo
echo "== every /api/r/ string, with line numbers"
grep -n "api/r/" "$f" || echo "  (none — routes are built some other way)"
echo
echo "== menu mentions"
grep -n "menu" "$f" | grep -iv "menuItemId" | head -60 || true
echo
first=$(grep -n "api/r/" "$f" | head -1 | cut -d: -f1 || true)
if [ -n "${first:-}" ]; then
  from=$((first - pad)); [ "$from" -lt 1 ] && from=1
  to=$((first + pad * 3))
  echo "== route dispatch region, lines $from-$to"
  sed -n "${from},${to}p" "$f" | nl -ba -v "$from"
fi
echo
echo "== the tables/menu data shape (confirm key field name before patching)"
grep -n "tableKey\|table_key\|tables\s*[:=]\|\.tables" "$f" | head -40 || true
echo
echo "== does /table already resolve slug+key? (Ada's D1)"
grep -n "unknown_table\|unknown_restaurant" "$f" || true
echo
echo "Done. Paste this output back into the card; nothing was modified."
