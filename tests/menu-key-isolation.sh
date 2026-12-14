#!/bin/sh
# Menu-key tenant isolation, T1-T10 from docs/backend/01-menu-key.md §3, against a DEPLOYED
# instance. No Node, no repo, no fixtures: it needs two existing tenants and their table keys.
#
# The local, self-seeding version is tests/menu-key-isolation.test.mjs (npm run test:menu-key);
# that one creates A and B itself and can inspect the store for T6's "no order row written".
# This one cannot see the store, so the write cases are weaker here - it says so per case.
#
#   BASE=https://qa-host A=slug-a B=slug-b KA=<a's table key> KB=<b's table key> \
#     sh tests/menu-key-isolation.sh
#
# Optional
#   TA, TB        table ids to use at A and B            (default 1 and 2)
#   COOKIE_A      A's manager session cookie ("qr_staff_<slug>=..."); needed by T6-T9
#   ALLOW_WRITES  1 = let T6-T10 write: orders at A and B, plus T10's waiter call
#                 (default 0: T6-T9 print SKIPPED; T10 runs its read legs only and its assist
#                 leg prints SKIPPED, so T10 reports INCONCLUSIVE rather than a false PASS)
#   UNKNOWN_SLUG  a slug that does not exist             (default no-such-tenant-qa)
#
# Verdicts
#   PASS           spec's "after" expectation met
#   FAIL           2xx where the spec demands 404, or anything landing in the wrong tenant
#   INCONCLUSIVE   a 404 without {"error":"unknown_table"}, or another 4xx: cannot be told apart
#                  from a route that does not exist. Never counted as a pass.
#   COULD-NOT-CHECK  the tool needed (jq, a staff cookie) is missing
#   SKIPPED        a write case without ALLOW_WRITES=1
#
# Exit code: 0 if nothing FAILed, 1 if anything FAILed, 2 if the run was refused.
set -u

BASE=${BASE:-}
A=${A:-}
B=${B:-}
KA=${KA:-}
KB=${KB:-}
TA=${TA:-1}
TB=${TB:-2}
UNKNOWN_SLUG=${UNKNOWN_SLUG:-no-such-tenant-qa}
COOKIE_A=${COOKIE_A:-}
ALLOW_WRITES=${ALLOW_WRITES:-0}
ALLOW_PRODUCTION=${ALLOW_PRODUCTION:-0}

die() { printf 'STOP: %s\n' "$*" >&2; exit 2; }

[ -n "$BASE" ] || die "set BASE=https://your-qa-host - this suite never guesses a host"
[ -n "$A" ] && [ -n "$B" ] && [ -n "$KA" ] && [ -n "$KB" ] || die "set A, B (slugs) and KA, KB (their table keys)"
[ "$A" != "$B" ] || die "A and B must be two different tenants, or T3/T5/T6 test nothing"
[ "$KA" != "$KB" ] || die "KA and KB must be two different table keys"
case "$BASE" in
  *propertypadi.com*) [ "$ALLOW_PRODUCTION" = 1 ] || die "refusing chopdesk.propertypadi.com: that is production. Read-only rows there need the owner's OK and writes never happen there; re-run with ALLOW_PRODUCTION=1 only for the approved read-only rows." ;;
esac
command -v curl >/dev/null 2>&1 || die "curl not found"

TMP=$(mktemp -d 2>/dev/null || mktemp -d -t mkiso) || die "cannot make a temp dir"
trap 'rm -rf "$TMP"' EXIT INT TERM
pass=0; fail=0; inc=0; skip=0

# get <tag> <path>  -> prints status, body in $TMP/b.<tag>
get() { curl -s -m 15 -o "$TMP/b.$1" -w '%{http_code}' "$BASE$2" 2>/dev/null || printf '000'; }
# send <tag> <method> <json> <path>  -> prints status
send() { curl -s -m 15 -o "$TMP/b.$1" -w '%{http_code}' -X "$2" -H 'content-type: application/json' -d "$3" "$BASE$4" 2>/dev/null || printf '000'; }
# staff <tag> <method> <json|-> <path> -> as A's manager
staff() {
  if [ "$3" = "-" ]; then
    curl -s -m 15 -o "$TMP/b.$1" -w '%{http_code}' -H "Cookie: $COOKIE_A" "$BASE$4" 2>/dev/null || printf '000'
  else
    curl -s -m 15 -o "$TMP/b.$1" -w '%{http_code}' -X "$2" -H 'content-type: application/json' -H "Cookie: $COOKIE_A" -d "$3" "$BASE$4" 2>/dev/null || printf '000'
  fi
}
has404body() { grep -q '"unknown_table"' "$TMP/b.$1" 2>/dev/null; }
hasjq() { command -v jq >/dev/null 2>&1; }
count_of() { # <json file> <idempotencyKey marker>
  jq -r --arg m "$2" '[.orders[]? | select(.idempotencyKey == $m)] | length' "$1" 2>/dev/null || printf 'unknown'
}
record() { # id expected actual verdict
  case "$4" in
    PASS) pass=$((pass+1)) ;;
    FAIL) fail=$((fail+1)) ;;
    SKIPPED) skip=$((skip+1)) ;;
    *) inc=$((inc+1)) ;;
  esac
  printf '%-6s | expected %-28s | actual %-34s | %s\n' "$1" "$2" "$3" "$4"
}
# menu verdict: 404+body = pass, bare 404/other 4xx = inconclusive, 2xx = fail
menu_verdict() { # id status
  if [ "$2" = 404 ] && has404body "$1"; then record "$1" "404 unknown_table" "$2 unknown_table" PASS
  elif [ "${2#2}" != "$2" ]; then record "$1" "404 unknown_table" "$2 (served content)" FAIL
  else record "$1" "404 unknown_table" "$2 $(head -c 80 "$TMP/b.$1" 2>/dev/null)" INCONCLUSIVE
  fi
}

printf 'menu-key isolation T1-T10 against %s\n' "$BASE"
printf 'A=%s (table %s)  B=%s (table %s)\n' "$A" "$TA" "$B" "$TB"
[ "$COOKIE_A" = "" ] && printf 'note: no COOKIE_A, so T6-T9 cannot confirm where a write landed\n'
printf '%s\n' '---------------------------------------------------------------------------------------'

# ---- T1: A's slug + A's key -> 200, and every item A's
c1=$(get t1 "/api/r/$A/menu?table=$TA&k=$KA&table_key=$KA")
if [ "$c1" = 200 ]; then record T1 "200 + only A's items" "200" PASS
else record T1 "200 + only A's items" "$c1" FAIL; fi

ITEM_ID=1
if hasjq && [ "$c1" = 200 ]; then
  ITEM_ID=$(jq -r '.items[0].id // empty' "$TMP/b.t1" 2>/dev/null)
  [ -n "$ITEM_ID" ] || ITEM_ID=1
fi

# ---- T2: no key
c2=$(get t2 "/api/r/$A/menu"); menu_verdict t2 "$c2"

# ---- T3: A's slug + B's key
c3=$(get t3 "/api/r/$A/menu?table=$TA&k=$KB&table_key=$KB"); menu_verdict t3 "$c3"

# ---- T4: unknown slug + A's key, body byte-identical to T3
c4=$(get t4 "/api/r/$UNKNOWN_SLUG/menu?table=$TA&k=$KA&table_key=$KA")
if [ "$c4" = 404 ] && has404body t4 && cmp -s "$TMP/b.t3" "$TMP/b.t4"; then
  record T4 "404, body == T3" "404, byte-identical" PASS
elif [ "$c4" = 404 ] && has404body t4; then
  record T4 "404, body == T3" "404 but body differs from T3" FAIL
else
  record T4 "404, body == T3" "$c4 $(head -c 60 "$TMP/b.t4" 2>/dev/null)" INCONCLUSIVE
fi

# ---- T5: zero ids/names/prices from B inside A's menu
if ! hasjq; then record T5 "no B id/name/price in A" "jq not installed" COULD-NOT-CHECK
elif [ "$c1" != 200 ]; then record T5 "no B id/name/price in A" "A's keyed menu was $c1" COULD-NOT-CHECK
else
  c5=$(get t5b "/api/r/$B/menu?table=$TB&k=$KB&table_key=$KB")
  if [ "$c5" != 200 ]; then record T5 "no B id/name/price in A" "B's keyed menu was $c5" COULD-NOT-CHECK
  else
    jq -r '.items[]?.id' "$TMP/b.t1" 2>/dev/null | sort > "$TMP/a.ids"
    jq -r '.items[]?.id' "$TMP/b.t5b" 2>/dev/null | sort > "$TMP/b.ids"
    jq -r '.items[]?.name' "$TMP/b.t1" 2>/dev/null | sort > "$TMP/a.names"
    jq -r '.items[]?.name' "$TMP/b.t5b" 2>/dev/null | sort > "$TMP/b.names"
    jq -r '.items[]?.price' "$TMP/b.t1" 2>/dev/null | sort > "$TMP/a.prices"
    jq -r '.items[]?.price' "$TMP/b.t5b" 2>/dev/null | sort > "$TMP/b.prices"
    li=$(comm -12 "$TMP/a.ids" "$TMP/b.ids" | wc -l | tr -d ' ')
    ln=$(comm -12 "$TMP/a.names" "$TMP/b.names" | wc -l | tr -d ' ')
    lp=$(comm -12 "$TMP/a.prices" "$TMP/b.prices" | wc -l | tr -d ' ')
    # prices overlap by arithmetic even in clean tenants (two dishes at 2500), so they are reported
    # but only ids and names decide the verdict - say so rather than pretend.
    if [ "$li" = 0 ] && [ "$ln" = 0 ]; then record T5 "no B id/name in A" "ids $li, names $ln (prices shared: $lp)" PASS
    else record T5 "no B id/name in A" "ids $li, names $ln (prices shared: $lp)" FAIL; fi
  fi
fi

# ---- writes below this line
if [ "$ALLOW_WRITES" != 1 ]; then
  for id in T6 T7 T8 T9; do record "$id" "needs writes" "ALLOW_WRITES=0" SKIPPED; done
else
  # ---- T6: A's slug + B's key -> create order -> 404, no row
  c6=$(send t6 POST "{\"tableId\":\"$TA\",\"k\":\"$KB\",\"table_key\":\"$KB\",\"idempotencyKey\":\"iso-t6\",\"items\":[{\"menuItemId\":\"$ITEM_ID\",\"qty\":1}]}" "/api/r/$A/orders")
  if [ "$c6" = 404 ] && has404body t6; then
    if [ -n "$COOKIE_A" ] && hasjq; then
      staff t6l GET - "/api/r/$A/orders?scope=open"
      n6=$(count_of "$TMP/b.t6l" iso-t6)
      if [ "$n6" = 0 ]; then record T6 "404, no order row" "404 unknown_table; 0 rows marked iso-t6" PASS
      else record T6 "404, no order row" "404 but $n6 row(s) marked iso-t6" FAIL; fi
    else
      record T6 "404, no order row" "404 unknown_table (row check needs COOKIE_A+jq)" INCONCLUSIVE
    fi
  elif [ "${c6#2}" != "$c6" ]; then record T6 "404, no order row" "$c6 ORDER ACCEPTED ACROSS TENANTS" FAIL
  else record T6 "404, no order row" "$c6 $(head -c 80 "$TMP/b.t6" 2>/dev/null)" INCONCLUSIVE; fi

  # ---- T7: B's order id under A's slug
  if ! hasjq; then record T7 "404 on read + patch" "jq not installed" COULD-NOT-CHECK
  elif [ -z "$COOKIE_A" ]; then record T7 "404 on read + patch" "no COOKIE_A (staff read is 401 anyway)" COULD-NOT-CHECK
  else
    ITEM_B=$(curl -s -m 15 "$BASE/api/r/$B/menu?table=$TB&k=$KB&table_key=$KB" 2>/dev/null | jq -r '.items[0].id // empty')
    if [ -z "$ITEM_B" ]; then record T7 "404 on read + patch" "could not read B's menu for an item id" COULD-NOT-CHECK
    else
      c7p=$(send t7p POST "{\"tableId\":\"$TB\",\"k\":\"$KB\",\"table_key\":\"$KB\",\"idempotencyKey\":\"iso-t7\",\"items\":[{\"menuItemId\":\"$ITEM_B\",\"qty\":1}]}" "/api/r/$B/orders")
      OID=$(jq -r '.order.id // empty' "$TMP/b.t7p" 2>/dev/null)
      TOK=$(jq -r '.order.token // empty' "$TMP/b.t7p" 2>/dev/null)
      if [ "$c7p" != 201 ] || [ -z "$OID" ]; then record T7 "404 on read + patch" "B's own order failed ($c7p), cannot test" COULD-NOT-CHECK
      else
        r7=$(staff t7r GET - "/api/r/$A/orders/$OID")
        p7=$(staff t7x PATCH '{"status":"Served"}' "/api/r/$A/orders/$OID")
        if [ -n "$TOK" ] && grep -q "$TOK" "$TMP/b.t7r" 2>/dev/null; then
          record T7 "404 on read + patch" "read $r7 CARRIES B's ORDER TOKEN" FAIL
        elif [ "$r7" = 404 ] && [ "$p7" = 404 ]; then record T7 "404 on read + patch" "read 404, patch 404 ($OID)" PASS
        else record T7 "404 on read + patch" "read $r7, patch $p7 ($OID)" INCONCLUSIVE; fi
      fi
    fi
  fi

  # ---- T8: A's orders list, no filters
  if [ -z "$COOKIE_A" ] || ! hasjq; then record T8 "200, only A's rows" "needs COOKIE_A + jq" COULD-NOT-CHECK
  else
    c8=$(staff t8 GET - "/api/r/$A/orders")
    if [ "$c8" != 200 ]; then record T8 "200, only A's rows" "$c8" FAIL
    else
      jq -r '.orders[]?.items[]?.menuItemId' "$TMP/b.t8" 2>/dev/null | sort -u > "$TMP/t8.items"
      curl -s -m 15 "$BASE/api/r/$B/menu?table=$TB&k=$KB&table_key=$KB" 2>/dev/null | jq -r '.items[]?.id' | sort -u > "$TMP/b2.ids"
      x8=$(comm -12 "$TMP/t8.items" "$TMP/b2.ids" | wc -l | tr -d ' ')
      n8=$(jq -r '.orders | length' "$TMP/b.t8" 2>/dev/null)
      if [ "$x8" = 0 ]; then record T8 "200, only A's rows" "200, $n8 row(s), 0 carrying B's dishes" PASS
      else record T8 "200, only A's rows" "$n8 row(s), $x8 carrying B's dishes" FAIL; fi
    fi
  fi

  # ---- T9: client-supplied tenant ignored (or 400), never lands in B
  c9=$(curl -s -m 15 -o "$TMP/b.t9" -w '%{http_code}' -X POST \
        -H 'content-type: application/json' -H "X-Restaurant-Id: $B" -H "X-Tenant: $B" \
        -d "{\"tableId\":\"$TA\",\"k\":\"$KA\",\"table_key\":\"$KA\",\"idempotencyKey\":\"iso-t9\",\"restaurant_id\":\"$B\",\"restaurantId\":\"$B\",\"tenant\":\"$B\",\"slug\":\"$B\",\"items\":[{\"menuItemId\":\"$ITEM_ID\",\"qty\":1}]}" \
        "$BASE/api/r/$A/orders" 2>/dev/null)
  if [ "$c9" = 400 ]; then record T9 "ignored or 400, never in B" "400 refused" PASS
  elif [ "${c9#2}" = "$c9" ]; then record T9 "ignored or 400, never in B" "$c9 $(head -c 60 "$TMP/b.t9" 2>/dev/null)" INCONCLUSIVE
  elif [ -z "$COOKIE_A" ] || ! hasjq; then record T9 "ignored or 400, never in B" "$c9 accepted (where it landed needs COOKIE_A+jq)" INCONCLUSIVE
  else
    # A's own list is the only one A's cookie can see; the marker appearing there means the
    # spoofed B fields were ignored, which is what T9 asks. Not appearing means it went
    # somewhere unseen -> inconclusive, never a pass.
    staff t9a GET - "/api/r/$A/orders"
    ina=$(count_of "$TMP/b.t9a" iso-t9)
    if [ "$ina" = 0 ]; then record T9 "ignored or 400, never in B" "$c9 accepted; not in A's list either" INCONCLUSIVE
    else record T9 "ignored or 400, never in B" "$c9 accepted, row is in A (spoof ignored)" PASS; fi
  fi
fi

# ---- T10: B's key on bill, surcharge, kitchen ticket, call-waiter (+ live stream)
c10a=$(get t10a "/api/r/$A/orders?table=$TA&k=$KB&table_key=$KB")
c10b=$(send t10b POST "{\"tableId\":\"$TA\",\"k\":\"$KB\",\"table_key\":\"$KB\",\"items\":[{\"menuItemId\":\"$ITEM_ID\",\"qty\":1}]}" "/api/r/$A/orders/preview")
c10c=$(get t10c "/api/r/$A/orders?scope=open&table=$TA&k=$KB&table_key=$KB")
# The assist leg CREATES a waiter call (a real write), so it follows ALLOW_WRITES like T6-T9.
# Without ALLOW_WRITES=1 it is not sent and T10 reports INCONCLUSIVE, never a false PASS.
if [ "$ALLOW_WRITES" = 1 ]; then
  c10d=$(send t10d POST "{\"tableId\":\"$TA\",\"k\":\"$KB\",\"table_key\":\"$KB\"}" "/api/r/$A/assist")
else
  c10d=SKIPPED
fi
c10e=$(curl -s -m 3 -o "$TMP/b.t10e" -w '%{http_code}' "$BASE/api/r/$A/table-events?table=$TA&k=$KB&table_key=$KB" 2>/dev/null || printf 'no-reply')
t10fail=0; t10inc=0
for pair in "t10a:$c10a" "t10b:$c10b" "t10c:$c10c" "t10d:$c10d" "t10e:$c10e"; do
  tag=${pair%%:*}; code=${pair#*:}
  if [ "$code" = 404 ] && has404body "$tag"; then :
  elif [ "${code#2}" != "$code" ]; then t10fail=1
  else t10inc=1; fi
done
if [ "$t10fail" = 1 ]; then record T10 "404 on every leg" "bill $c10a surcharge $c10b ticket $c10c assist $c10d stream $c10e" FAIL
elif [ "$t10inc" = 1 ]; then record T10 "404 on every leg" "bill $c10a surcharge $c10b ticket $c10c assist $c10d stream $c10e" INCONCLUSIVE
else record T10 "404 on every leg" "bill $c10a surcharge $c10b ticket $c10c assist $c10d stream $c10e" PASS; fi

# ---- the spec's one-line acceptance test: 404 200 404 404
a1=$(get acc1 "/api/r/$A/menu")
a2=$(get acc2 "/api/r/$A/menu?table=$TA&k=$KA&table_key=$KA")
a3=$(get acc3 "/api/r/$A/menu?table=$TA&k=$KB&table_key=$KB")
a4=$(get acc4 "/api/r/$UNKNOWN_SLUG/menu?table=$TA&k=$KA&table_key=$KA")
codes="$a1 $a2 $a3 $a4"
if [ "$codes" = "404 200 404 404" ]; then record ACCEPT '404 200 404 404' "$codes" PASS
else record ACCEPT '404 200 404 404' "$codes" FAIL; fi

printf '%s\n' '---------------------------------------------------------------------------------------'
printf 'PASS %s   FAIL %s   INCONCLUSIVE/COULD-NOT-CHECK %s   SKIPPED %s\n' "$pass" "$fail" "$inc" "$skip"
if [ "$fail" != 0 ]; then
  printf 'FAIL rows are the spec-4 before-column until resolveTable ships (docs/backend/01-menu-key.md).\n'
  exit 1
fi
printf 'No FAIL rows. INCONCLUSIVE is not a pass: read why the row did not decide.\n'
exit 0
