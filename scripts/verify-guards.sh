#!/bin/sh
# Print every `items.map` call site in server.js with a guarded/UNGUARDED verdict.
#
# Why: on a restaurant created before a field existed, or on a legacy JSON store, an
# order/settings object can arrive without its items array. `items.map(...)` on
# undefined throws a TypeError, which inside a request handler is a 500 for that
# diner or kitchen screen. Every site must therefore default to [] first.
#
# Usage: sh scripts/verify-guards.sh [file]      (default: server.js, run from the repo root)
# Exit:  0 = every site looks guarded, 1 = at least one does not, 2 = no server.js.
#
# This is a triage aid, not proof: it looks for an array fallback on the map line or
# in the six lines above it (where the array is normally declared). Read each hit.
set -eu

FILE="${1:-server.js}"
[ -f "$FILE" ] || { echo "verify-guards: $FILE not found (run from the repo root)" >&2; exit 2; }

LINES="$(mktemp)"
trap 'rm -f "$LINES"' EXIT

grep -n 'items\.map' "$FILE" | cut -d: -f1 > "$LINES" || true
TOTAL="$(wc -l < "$LINES" | tr -d ' ')"

if [ "$TOTAL" -eq 0 ]; then
  echo "verify-guards: no items.map call sites in $FILE"
  exit 0
fi

echo "verify-guards: $TOTAL items.map call site(s) in $FILE"
echo
printf '%-18s %-10s %s\n' "file:line" "verdict" "code"
printf '%-18s %-10s %s\n' "---------" "-------" "----"

FAIL=0
while read -r N; do
  [ -n "$N" ] || continue
  START=$(( N > 6 ? N - 6 : 1 ))
  CODE="$(sed -n "${N}p" "$FILE" | sed 's/^[[:space:]]*//' | cut -c1-100)"
  # Guard forms accepted: `x || []`, `Array.isArray(...) ? ... : []`, `x ?? []`,
  # and `items` being initialised to [] in the lines just above.
  if sed -n "${START},${N}p" "$FILE" | grep -Eq '(\|\|[[:space:]]*\[\]|\?\?[[:space:]]*\[\]|Array\.isArray|=[[:space:]]*\[\][[:space:]]*;)'; then
    V="guarded"
  else
    V="UNGUARDED"; FAIL=1
  fi
  printf '%-18s %-10s %s\n' "$FILE:$N" "$V" "$CODE"
done < "$LINES"

# Nested maps (`items.map(...).map(...)` or items.map inside another items.map) are
# legitimate; a second hit on the same line is not a second site.
echo
if [ "$FAIL" -eq 0 ]; then
  echo "verify-guards: PASS (every site has an array fallback — still eyeball the code column)"
else
  echo "verify-guards: FAIL — see UNGUARDED rows above; the fix is the smallest one at each site:" >&2
  echo '  const items = Array.isArray(o.items) ? o.items : [];  then  items.map(...)' >&2
  exit 1
fi
