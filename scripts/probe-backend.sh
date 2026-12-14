#!/bin/sh
# =============================================================================
# scripts/probe-backend.sh — READ-ONLY evidence capture for Chopdesk backend cards
#
# GET requests only. Never POST / PUT / PATCH / DELETE. Writes only inside $OUTROOT.
# Case names match the rows M1..O2 of docs/backend/00-evidence-plan.md.
# Run as: sh scripts/probe-backend.sh --plan   (or chmod +x it first)
#
# AUTHOR NOTE: written 11 Dec 2026 with no shell on this box (approval-gated), so
# this file has NOT been executed or shellchecked. Read `--plan` first, then do the
# first real run on staging.
#
# EXAMPLES
#   SLUG=<a> TABLE_KEYS=<k1>,<k2>,<k3> sh scripts/probe-backend.sh --plan
#   ALLOW_PROD=yes SLUG=<a> TABLE_KEYS=<k1>,<k2>,<k3> FAILING_KEY=<k3> \
#     FOREIGN_SLUG=<b> FOREIGN_KEY=<kb1> COOKIE='sid=...' sh scripts/probe-backend.sh
#
# ENV (secrets: read here, never echoed, never written to a committed file)
#   BASE_URL     default https://chopdesk.propertypadi.com
#   SLUG         test tenant A slug                (required, also for --plan)
#   TABLE_KEYS   comma-separated table keys of A  (3+ for the QR row; first is "own")
#   FAILING_KEY  key said to render a broken QR   (optional)
#   FOREIGN_SLUG test tenant B slug               (for M3/M4/O1)
#   FOREIGN_KEY  a table key belonging to B       (for M3 / B2)
#   COOKIE       "name=value" of a tenant-A login (for O1), or AUTH=<bearer token>
#   OUTROOT      default ./evidence               (git-ignored)
#   TIMEOUT      per-request seconds, default 20
#   ALLOW_PROD   must be "yes" to probe chopdesk.propertypadi.com
# =============================================================================
set -u

BASE_URL=${BASE_URL:-https://chopdesk.propertypadi.com}
SLUG=${SLUG:-}
TABLE_KEYS=${TABLE_KEYS:-}
FAILING_KEY=${FAILING_KEY:-}
FOREIGN_SLUG=${FOREIGN_SLUG:-}
FOREIGN_KEY=${FOREIGN_KEY:-}
COOKIE=${COOKIE:-}
AUTH=${AUTH:-}
OUTROOT=${OUTROOT:-evidence}
TIMEOUT=${TIMEOUT:-20}
ALLOW_PROD=${ALLOW_PROD:-no}
ARG=${1:-run}

# --- candidate routes: edit after ONE repo read. None of these is confirmed. ---
R_MENU=${R_MENU:-/api/r/%s/menu}
R_QR=${R_QR:-/api/r/%s/qr/%s.png}
R_BILL=${R_BILL:-/api/r/%s/tables/%s/bill}
R_ORDERS=${R_ORDERS:-/api/r/%s/orders}
DINER_PATH=${DINER_PATH:-/r/%s?t=%s}

say() { printf '%s\n' "$*"; }
die() { printf 'probe: %s\n' "$*" >&2; exit 2; }

base() { printf '%s' "$1" | sed -e 's|/*$||'; }

# redact key / t / token values anywhere in a string (URLs, curl errors)
redact() {
  printf '%s' "$1" | sed -e 's/\([?&]key=\)[^&]*/\1REDACTED/g' \
                         -e 's/\([?&]t=\)[^&]*/\1REDACTED/g' \
                         -e 's/\([?&]token=\)[^&]*/\1REDACTED/g'
}
scrub() { [ -f "$1" ] || return 0; redact "$(cat "$1")" > "$1.tmp" 2>/dev/null && mv "$1.tmp" "$1"; }

sha_raw() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# canonical sha256: JSON parsed, keys sorted, volatile fields dropped
sha_canon() {
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$1" <<'PY' 2>/dev/null || sha_raw "$1"
import hashlib, json, re, sys
raw = open(sys.argv[1], 'rb').read()
try:
    obj = json.loads(raw.decode('utf-8', 'replace'))
except Exception:
    print(hashlib.sha256(raw).hexdigest()); raise SystemExit(0)
VOL = re.compile(r'^(timestamp|ts|time|nonce|request_?id|trace_?id|generated_?at|server_?time|updated_?at)$', re.I)
def strip(x):
    if isinstance(x, dict):
        return {k: strip(v) for k, v in x.items() if not VOL.match(str(k))}
    if isinstance(x, list):
        return [strip(i) for i in x]
    return x
print(hashlib.sha256(json.dumps(strip(obj), sort_keys=True, separators=(',', ':'), default=str).encode()).hexdigest())
PY
  else sha_raw "$1"; fi
}

json_keys() {
  command -v python3 >/dev/null 2>&1 || { printf 'no-python3\n'; return; }
  python3 - "$1" <<'PY' 2>/dev/null || printf 'unparsed\n'
import json, sys
try:
    o = json.load(open(sys.argv[1]))
except Exception:
    print('unparsed'); raise SystemExit(0)
if isinstance(o, dict):
    print(','.join(sorted(str(k) for k in o))[:200])
elif isinstance(o, list):
    inner = ','.join(sorted(str(k) for k in o[0]))[:150] if o and isinstance(o[0], dict) else ''
    print('list[%d]%s' % (len(o), (':' + inner) if inner else ''))
else:
    print(type(o).__name__)
PY
}

# advisory only: kobo-vs-naira and surcharge lines need eyes (doc §5)
bill_math() {
  command -v python3 >/dev/null 2>&1 || { printf 'arith=no-python3\n'; return; }
  python3 - "$1" <<'PY' 2>/dev/null || printf 'arith=unparsed\n'
import json, sys
try:
    o = json.load(open(sys.argv[1]))
except Exception:
    print('arith=unparsed'); raise SystemExit(0)
def find(x, names, kind):
    if isinstance(x, dict):
        for k in names:
            if k in x and isinstance(x[k], kind): return x[k], k
        for v in x.values():
            r = find(v, names, kind)
            if r: return r
    elif isinstance(x, list):
        for v in x:
            r = find(v, names, kind)
            if r: return r
    return None
t = find(o, ('total', 'grand_total', 'amount_due', 'grandTotal'), (int, float))
ln = find(o, ('lines', 'items', 'order_items', 'bill_items'), list)
if not t or not ln:
    print('arith=n/a total=%s lines=%s' % (t[0] if t else '-', 'yes' if ln else 'no')); raise SystemExit(0)
s, ok = 0.0, True
for it in ln:
    if not isinstance(it, dict): ok = False; break
    q = it.get('qty', it.get('quantity', 1))
    p = it.get('unit_price', it.get('price', it.get('unitPrice')))
    if p is None: ok = False; break
    s += float(q) * float(p)
verdict = 'ok' if ok and abs(s - float(t[0])) < 1.01 else ('mismatch' if ok else 'n/a')
print('arith=%s total=%.2f(%s) sum_lines=%.2f' % (verdict, float(t[0]), t[1], s))
PY
}

magic() { od -An -tx1 -N8 "$1" 2>/dev/null | tr -d ' \n'; }

qr_decode() {
  if command -v zbarimg >/dev/null 2>&1; then
    zbarimg --quiet --raw "$1" 2>/dev/null | head -1
  elif command -v python3 >/dev/null 2>&1 && python3 -c 'import pyzbar.pyzbar, PIL' >/dev/null 2>&1; then
    python3 - "$1" <<'PY' 2>/dev/null
import sys
from PIL import Image
from pyzbar.pyzbar import decode
r = decode(Image.open(sys.argv[1]))
print(r[0].data.decode('utf-8', 'replace') if r else 'NODECODE')
PY
  else
    printf 'NO-DECODER\n'
  fi
}

# ---------------------------------------------------------------- modes ------
case "$ARG" in
  run) MODE=run ;;
  --plan|-n) MODE=plan ;;
  -h|--help) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die "unknown argument '$ARG' (use nothing, or --plan); refusing to guess" ;;
esac

# ---------------------------------------------------------------- guards -----
[ -n "$SLUG" ] || die "SLUG is required (a slug is needed even for --plan)"
printf '%s' "$SLUG" | grep -Eqx '[A-Za-z0-9][A-Za-z0-9_-]*' || die "SLUG must look like a slug"
[ -n "$TABLE_KEYS" ] || die "TABLE_KEYS is required (comma-separated)"
printf '%s' "$TABLE_KEYS" | grep -Eq '[A-Za-z0-9_.-]+(,[A-Za-z0-9_.-]+)*' || die "TABLE_KEYS must be comma-separated keys"

HOST=$(printf '%s' "$BASE_URL" | sed -e 's|^[a-zA-Z]*://||' -e 's|/.*||')
case "$HOST" in
  chopdesk.propertypadi.com) [ "$ALLOW_PROD" = yes ] || die "production host needs ALLOW_PROD=yes" ;;
esac

BASE=$(base "$BASE_URL")
OWN_KEY=$(printf '%s' "$TABLE_KEYS" | cut -d, -f1)
SECOND_KEY=$(printf '%s' "$TABLE_KEYS" | cut -d, -f2)
RAND_KEY=$(od -An -tx1 -N12 /dev/urandom 2>/dev/null | tr -d ' \n')
[ -n "$RAND_KEY" ] || RAND_KEY=$(date +%s | sha256sum | cut -c1-24)

# route template + its args; pass only the args the template has (printf repeats a
# short-consumed format otherwise, which would duplicate the path)
p() {
  if [ -n "${3:-}" ]; then printf "$1" "$2" "$3"; else printf "$1" "$2"; fi
}

# ------------------------------------------------------------ plan builder ---
# fields: name <TAB> auth(none|caller) <TAB> url <TAB> expected-diner-url
PLAN=$(
  m=$(p "$R_MENU" "$SLUG")
  printf 'menu-nokey\tnone\t%s%s\t-\n'          "$BASE" "$m"
  printf 'menu-nokey-again\tnone\t%s%s\t-\n'    "$BASE" "$m"
  printf 'menu-randkey\tnone\t%s%s?key=%s\t-\n' "$BASE" "$m" "$RAND_KEY"
  printf 'menu-ownkey\tnone\t%s%s?key=%s\t-\n'  "$BASE" "$m" "$OWN_KEY"
  if [ -n "$FOREIGN_KEY" ]; then
    printf 'menu-foreignkey\tnone\t%s%s?key=%s\t-\n' "$BASE" "$m" "$FOREIGN_KEY"
  fi
  if [ -n "$FOREIGN_SLUG" ]; then
    printf 'menu-ownkey-foreignslug\tnone\t%s%s?key=%s\t-\n' \
      "$BASE" "$(p "$R_MENU" "$FOREIGN_SLUG")" "$OWN_KEY"
  fi
  for k in $(printf '%s' "$TABLE_KEYS" | tr ',' ' ') "$FAILING_KEY"; do
    [ -n "$k" ] || continue
    tag=$(printf '%s' "$k" | sed 's/[^A-Za-z0-9]//g' | cut -c1-6)
    exp=$(printf '%s%s' "$BASE" "$(p "$DINER_PATH" "$SLUG" "$k")")
    label=qr-$tag
    [ "$k" = "$FAILING_KEY" ] && label=qr-failing-$tag
    printf '%s\tnone\t%s\t%s\n' "$label" "$(printf '%s%s' "$BASE" "$(p "$R_QR" "$SLUG" "$k")")" "$exp"
    printf 'page-%s\tnone\t%s\t-\n' "$tag" "$exp"
  done
  if [ -n "$SECOND_KEY" ]; then
    printf 'bill-own\tnone\t%s%s\t-\n'      "$BASE" "$(p "$R_BILL" "$SLUG" "$OWN_KEY")"
    printf 'bill-otherkey\tnone\t%s%s\t-\n' "$BASE" "$(p "$R_BILL" "$SLUG" "$SECOND_KEY")"
  else
    printf 'bill-own\tnone\t%s%s\t-\n' "$BASE" "$(p "$R_BILL" "$SLUG" "$OWN_KEY")"
    if [ -n "$FOREIGN_KEY" ]; then
      printf 'bill-otherkey\tnone\t%s%s\t-\n' "$BASE" "$(p "$R_BILL" "$SLUG" "$FOREIGN_KEY")"
    fi
  fi
  if [ -n "$FOREIGN_SLUG" ]; then
    printf 'orders-foreign-caller\tcaller\t%s%s\t-\n' "$BASE" "$(p "$R_ORDERS" "$FOREIGN_SLUG")"
  fi
  printf 'orders-noauth\tnone\t%s%s\t-\n' "$BASE" "$(p "$R_ORDERS" "$SLUG")"
)

if [ "$MODE" = plan ]; then
  say "probe plan (no network): $BASE"
  say "GET only; $(printf '%s\n' "$PLAN" | wc -l | tr -d ' ') requests; ${TIMEOUT}s timeout; 1s apart"
  say ""
  printf '%s\n' "$PLAN" | while IFS= read -r line; do
    printf '  %-26s %-8s %s\n' "$(printf '%s' "$line" | cut -f1)" \
      "[$(printf '%s' "$line" | cut -f2)]" "$(redact "$(printf '%s' "$line" | cut -f3)")"
  done
  exit 0
fi

# ------------------------------------------------------------------ run ------
TS=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$OUTROOT/$TS"
mkdir -p "$OUT" || die "cannot create $OUT"
MAN="$OUT/manifest.tsv"
: > "$MAN"
say "probe $BASE  ->  $OUT"

printf '%s\n' "$PLAN" | {
  N=0
  while IFS= read -r line; do
    c_name=$(printf '%s' "$line" | cut -f1)
    c_auth=$(printf '%s' "$line" | cut -f2)
    c_url=$(printf '%s' "$line" | cut -f3)
    c_exp=$(printf '%s' "$line" | cut -f4)
    N=$((N + 1))
    id=$(printf '%02d' "$N")
    d="$OUT/$id-$c_name"
    mkdir -p "$d"

    {
      printf 'case=%s\nmethod=GET\nauth=%s\nat=%s\n' "$c_name" "$c_auth" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
      printf 'url=%s\n' "$(redact "$c_url")"
    } > "$d/req.txt"

    rc="$d/curlrc"
    ( umask 077; : > "$rc" )
    printf 'url = "%s"\n' "$c_url" >> "$rc"
    printf 'header = "Cache-Control: no-cache"\nheader = "Pragma: no-cache"\n' >> "$rc"
    if [ "$c_auth" = caller ]; then
      if [ -n "$COOKIE" ]; then printf 'header = "Cookie: %s"\n' "$COOKIE" >> "$rc"; fi
      if [ -n "$AUTH" ]; then printf 'header = "Authorization: Bearer %s"\n' "$AUTH" >> "$rc"; fi
    fi
    printf 'silent\nshow-error\nlocation = false\nmax-time = %s\n' "$TIMEOUT" >> "$rc"

    w=$(curl --config "$rc" -D "$d/headers.txt" -o "$d/body.bin" \
          -w '%{http_code}\t%{content_type}\t%{size_download}\t%{time_total}' 2>"$d/curl.err")
    rc_code=$?
    rm -f "$rc"
    scrub "$d/curl.err"
    [ -f "$d/body.bin" ] || : > "$d/body.bin"

    http=$(printf '%s' "$w" | cut -f1); [ -n "$http" ] || http=000
    ctype=$(printf '%s' "$w" | cut -f2); [ -n "$ctype" ] || ctype=-
    bytes=$(printf '%s' "$w" | cut -f3); [ -n "$bytes" ] || bytes=0
    ttotal=$(printf '%s' "$w" | cut -f4); [ -n "$ttotal" ] || ttotal=-
    rawsha=$(sha_raw "$d/body.bin")
    cansha=$(sha_canon "$d/body.bin")

    {
      printf 'case=%s\nhttp=%s\nctype=%s\nbytes=%s\ncurl_exit=%s\n' "$c_name" "$http" "$ctype" "$bytes" "$rc_code"
      printf 'raw_sha=%s\ncanon_sha=%s\nmagic=%s\n' "$rawsha" "$cansha" "$(magic "$d/body.bin")"
      printf 'time_total=%s\n' "$ttotal"
      printf 'keys=%s\nat=%s\n' "$(json_keys "$d/body.bin")" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    } > "$d/meta.txt"
    printf '%s  body.bin\n' "$rawsha" > "$d/sha256.txt"

    case "$c_name" in
      qr-*)
        dec=$(qr_decode "$d/body.bin")
        if [ "$dec" = NO-DECODER ]; then dr=no-decoder
        elif [ "$dec" = NODECODE ]; then dr=not-a-qr
        elif [ "$dec" = "$c_exp" ]; then dr=match
        else dr=MISMATCH; fi
        printf 'decoded=%s\nexpected=%s\ndecode=%s\n' "$(redact "$dec")" "$(redact "$c_exp")" "$dr" >> "$d/meta.txt" ;;
      page-*)
        printf 'qr_refs=%s\n' "$(grep -o 'src="[^"]*"' "$d/body.bin" 2>/dev/null | grep -i qr | head -3 | tr '\n' ' ')" >> "$d/meta.txt" ;;
      bill-*)
        bill_math "$d/body.bin" >> "$d/meta.txt" ;;
    esac

    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$c_name" "$http" "$ctype" "$bytes" "$cansha" "$d" >> "$MAN"
    printf '  %s %-26s %s %-24s %7sB %s\n' "$id" "$c_name" "$http" "$ctype" "$bytes" "$(printf '%s' "$cansha" | cut -c1-8)"
    sleep 1
  done
}

# -------------------------------------------------------------- summary ------
getv() {  # case-name, field
  f=$(ls -d "$OUT"/*-"$1"/meta.txt 2>/dev/null | head -1)
  [ -n "$f" ] && sed -n "s/^$2=//p" "$f" 2>/dev/null | head -1
  :
}

nk_h=$(getv menu-nokey http);        nk_c=$(getv menu-nokey canon_sha)
n2_c=$(getv menu-nokey-again canon_sha)
rk_h=$(getv menu-randkey http);      rk_c=$(getv menu-randkey canon_sha)
ok_h=$(getv menu-ownkey http);       ok_c=$(getv menu-ownkey canon_sha)

if [ -n "$nk_c" ] && [ "$nk_c" = "$n2_c" ]; then
  M2="PASS (bodies stable)"
else
  M2="FAIL (bodies unstable: compare saved bodies, do not trust hashes)"
fi

if [ "$M2" != "PASS (bodies stable)" ]; then
  M1="INCONCLUSIVE"
elif [ "$ok_h" = 200 ] && [ "$nk_h" = "$rk_h" ] && [ -n "$ok_c" ] && [ "$nk_c" = "$rk_c" ] && [ "$nk_c" = "$ok_c" ]; then
  M1="FAIL key ignored (no-key = random-key = valid-key body, all 200)"
elif [ "$ok_h" = 200 ] && [ "$nk_h" != 200 ] && [ "$nk_c" != "$ok_c" ]; then
  M1="PASS key enforced (no key -> $nk_h)"
else
  M1="REVIEW (no-key $nk_h / random $rk_h / valid $ok_h)"
fi

fk_h=$(getv menu-foreignkey http); fk_c=$(getv menu-foreignkey canon_sha)
case "$fk_h" in
  "") M3="SKIPPED (no FOREIGN_KEY)" ;;
  200) if [ -n "$ok_c" ] && [ "$fk_c" = "$ok_c" ]; then M3="FAIL foreign tenant's key accepted on our slug"; else M3="REVIEW (200, body differs)"; fi ;;
  401|403|404|422) M3="PASS ($fk_h)" ;;
  *) M3="REVIEW (http $fk_h)" ;;
esac

m4_h=$(getv menu-ownkey-foreignslug http); m4_c=$(getv menu-ownkey-foreignslug canon_sha)
case "$m4_h" in
  "") M4="SKIPPED (no FOREIGN_SLUG)" ;;
  200) if [ -n "$ok_c" ] && [ "$m4_c" != "$ok_c" ]; then M4="FAIL cross-tenant menu disclosed"; else M4="REVIEW (200, our own body)"; fi ;;
  401|403|404|422) M4="PASS ($m4_h)" ;;
  *) M4="REVIEW (http $m4_h)" ;;
esac

b1_h=$(getv bill-own http); b1_m=$(getv bill-own arith)
case "$b1_h" in
  "") B1="SKIPPED" ;;
  200) case "$b1_m" in
         *mismatch*) B1="FAIL arithmetic ($b1_m)" ;;
         *ok*)       B1="PASS ($b1_m)" ;;
         *)          B1="REVIEW ($b1_m)" ;;
       esac ;;
  *) B1="FAIL (http $b1_h)" ;;
esac

b2_h=$(getv bill-otherkey http)
case "$b2_h" in
  "") B2="SKIPPED (needs 2 table keys or FOREIGN_KEY)" ;;
  200) B2="FAIL another table's key reads a bill" ;;
  401|403|404|422) B2="PASS ($b2_h)" ;;
  *) B2="REVIEW (http $b2_h)" ;;
esac

o1_h=$(getv orders-foreign-caller http)
case "$o1_h" in
  "") O1="SKIPPED (no FOREIGN_SLUG)" ;;
  200) O1="FAIL our credentials read another tenant's orders" ;;
  401|403|404) O1="PASS ($o1_h)" ;;
  *) O1="REVIEW (http $o1_h)" ;;
esac

o2_h=$(getv orders-noauth http)
case "$o2_h" in
  200) O2="FAIL orders readable with no credentials" ;;
  401|403|404) O2="PASS ($o2_h)" ;;
  *) O2="REVIEW (http $o2_h)" ;;
esac

QL=""
for f in "$OUT"/*-qr-*/meta.txt; do
  [ -f "$f" ] || continue
  nm=$(sed -n 's/^case=//p' "$f" | head -1)
  h=$(sed -n 's/^http=//p' "$f" | head -1)
  ct=$(sed -n 's/^ctype=//p' "$f" | head -1)
  b=$(sed -n 's/^bytes=//p' "$f" | head -1)
  mg=$(sed -n 's/^magic=//p' "$f" | head -1)
  dr=$(sed -n 's/^decode=//p' "$f" | head -1)
  if [ "$h" != 200 ]; then v="FAIL (http $h)"
  elif [ "$dr" = no-decoder ]; then v="INCONCLUSIVE (PNG saved, no decoder)"
  elif [ "$dr" = not-a-qr ]; then v="FAIL (no QR found in image)"
  elif [ "$dr" != match ]; then v="FAIL (decodes to a different URL)"
  elif [ "$b" = 0 ]; then v="FAIL (empty body)"
  else v="PASS"; fi
  case "$mg" in
    89504e47*) ;;
    *) if [ "$v" = PASS ]; then v="FAIL (magic $mg: not a PNG)"; fi ;;
  esac
  QL="$QL   $nm: $h $ct ${b}B decode=$dr -> $v
"
done

{
  say ""
  say "== pass/fail =="
  say "M1 menu key ignored ........ $M1"
  say "M2 determinism control ..... $M2"
  say "M3 foreign key, our slug ... $M3"
  say "M4 our key, foreign slug ... $M4"
  say "B1 bill .................... $B1"
  say "B2 bill isolation .......... $B2"
  say "O1 orders, foreign caller .. $O1"
  say "O2 orders, no credentials .. $O2"
  say "Q  QR render per table ....."
  printf '%s' "$QL"
  say ""
  say "evidence: $OUT  (headers, bodies, both hashes; git-ignored)"
  say "undecoded PNGs decode later: zbarimg --quiet --raw evidence/*/*-qr-*/body.bin"
} | tee "$OUT/summary.txt"
