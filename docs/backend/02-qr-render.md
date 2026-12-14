# 02 — QR image fails to render on some tables

**Card:** QR render failing on some tables — failure checklist, smallest fix, per-table verification
**Author:** Femi (backend) · **Date:** 2026-12-12 · **Status:** diagnosis + patch sketches only — nothing applied, nothing observed live.

## 0. Inputs, and what is still a guess

- On disk now: `docs/backend/00-evidence-plan.md` (rows M1–O2) and `scripts/probe-backend.sh`. The QR row is `Q1..Qn`; its cases are `qr-<tag>`, `qr-failing-<tag>`, `page-<tag>` and summary block `Q`. Those names are canonical — extend, do not rename.
- **No production access, no repo, shell gated on this box.** The live site was not touched. Every "current behaviour" line below is a hypothesis; §1 says what to *look for*, not what the site does.
- **The probe cannot reproduce cause 1 as written.** Its guard requires `TABLE_KEYS` to match `[A-Za-z0-9_.-]+`, so a slug or table label containing `&`, `?`, a space or non-ASCII never leaves the script. For that cause the evidence is the diner page (`page-<tag>` → `qr_refs=`), not the probe's own QR case.
- `R_QR` (`/api/r/%s/qr/%s.png`) is a guess. If the real route differs, every `qr-*` case 404s and that is a probe fault, not a QR bug — read `page-<tag>`'s `qr_refs=` first; it shows the URL the app actually uses.

## 1. Triage order and signatures

Cheapest and most discriminating first. Each signature names a file under `evidence/<UTC>/NN-<case>/`.

| # | Cause | One-line signature | How it is told apart |
|---|---|---|---|
| **3** | route answers with an error page or wrong Content-Type | `meta.txt`: `http=200` but `ctype=text/html` (or `application/json`) and `magic=` not `89504e47…` (HTML starts `3c21444f`), `bytes` > 0 | `body.bin` is HTML/JSON; `keys=` shows an `error` field |
| **1** | payload unencodable → URL truncated → 404 | `page-<tag>/meta.txt` `qr_refs=` `src=` stops at `&` or mid-`%XX`; that table's `qr-failing-<tag>` is 404 while sibling `qr-*` are 200 | the page's `src` ≠ the url in `qr-*/req.txt` |
| **2** | table row missing or soft-deleted | `qr-<tag>` **and** its `page-<tag>` both 404 with a **JSON** body (`keys=` shows `error,…`), small `bytes`, only that key | same status on both paths, and JSON not HTML |
| **4** | payload built from the request Host | `decoded=` is a host that is not the canonical one (`localhost:3000`, a `*.vercel.app`/staging host, `http://`) while `decode=match` | match **and** wrong host: the probe compares against its own `BASE_URL`, so it cannot flag this itself |
| **5** | no cache headers + a write per request → timeout | `curl_exit=28`, `http=000`, `bytes=0`; `headers.txt` has no `cache-control`/`etag`; a repeat fetch is no faster | only the big tenants' keys fail — and §5.1: timing is not saved today |

Two rules. **`INCONCLUSIVE` is not a pass**: it covers "no decoder installed" *and* "the body had no QR in it", which is exactly what causes 1 and 3 produce. And **`decode=match` alone is not a pass**: cause 4 passes it.

## 2. Smallest fix per cause

### Cause 3 — one way out of the route
```ts
function png(buf: Buffer): Response {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47)
    return new Response('qr_encode_failed', { status: 500, headers: { 'content-type': 'text/plain' } });
  return new Response(buf, { status: 200, headers: {
    'content-type': 'image/png', 'content-length': String(buf.length),
    'cache-control': 'public, max-age=31536000, immutable' } });   // immutable per key
}
```
Every branch returns through `png()`, or as `new Response('table_unknown', { status: 404, headers: { 'content-type': 'text/plain' } })`. Never `json()`, never 200 with an error body, never an HTML error page from a middleware fallback landing on this route. Check: `curl -sD- -o/dev/null <qr-url>` shows `image/png` and a real `content-length`, or a 4xx `text/plain`.

### Cause 1 — build the payload, never concatenate it
```ts
const url = new URL(`/r/${encodeURIComponent(slug)}`, config.publicBaseUrl);
url.searchParams.set('t', tableKey);        // sets and percent-encodes t exactly once
const payload = url.toString();
```
Keep the restaurant **name** out of the payload (display only, and a long name is what overflows); cap the slug at print time (`^[a-z0-9-]{1,64}$`) rather than truncating later; encode the label only where the label is used as a filename, not twice. Check: a key containing `&` or a space decodes to a URL whose diner page answers 200.

### Cause 2 — missing or soft-deleted row
404 with a reason, and **no write on the read path**:
```ts
const t = await resolveTable(slug, req.nextUrl.searchParams.get('t'));   // 01-menu-key.md §2
if (!t) return new Response('table_unknown', { status: 404, headers: { 'content-type': 'text/plain' } });
```
Auto-creating the row from a GET is what turns cause 2 into cause 5. List the affected tables instead of repairing silently: `SELECT id, name FROM tables WHERE deleted_at IS NOT NULL OR table_key IS NULL` — repairing keys is a data change (§3).

### Cause 4 — wrong host in the payload
Origin from config only, asserted at boot:
```ts
export const publicBaseUrl = new URL(process.env.PUBLIC_BASE_URL ?? 'https://chopdesk.propertypadi.com');
if (process.env.NODE_ENV === 'production' && publicBaseUrl.host !== 'chopdesk.propertypadi.com')
  throw new Error('PUBLIC_BASE_URL must be the public host');
```
Never `req.headers.host`, the request's origin, or `location.origin`. Check: the decoded value for a table printed from staging contains `chopdesk.propertypadi.com`. Tables already printed from a preview host need a reprint or a redirect — owner call (§3).

### Cause 5 — no cache, write per request
Generate once, serve the stored bytes (immutable per key):
```ts
// resolveTable must also return tables.id — extend it (01-menu-key.md §2)
await db.query(`INSERT INTO table_qr (table_id, payload, png, updated_at)
                VALUES ($1,$2,$3,now())
                ON CONFLICT (table_id) DO UPDATE SET payload=$2, png=$3, updated_at=now()
                WHERE table_qr.payload IS DISTINCT FROM $2`, [t.tableId, payload, buf]);
```
plus the `cache-control: public, max-age=31536000, immutable` from cause 3. Storing `png` is a **new table → schema change, owner flag**. Without it, the minimum is cache headers and no write at all on the GET.

## 3. Regeneration — additive only, OWNER DECISION

A "regenerate QR" path means: **one** table, one new code, the old code still resolves during a grace period (accept both `table_key` and `table_key_prev`, log who/when), and the table joins a "reprint required" list. Not a bulk rotation, not a migration.

**Warning — reprinting changes the URL a printed code points to.** Any sticker scanned after a hard rotation returns 404 and that restaurant loses the order. So: never rotate keys in bulk; rotate per table only after the owner approves and a reprint run is booked; `UPDATE tables SET table_key=…` is a **data change** and new stickers are a **physical cost** — neither happens in this card. Old stickers stay valid only if `table_key_prev` is still accepted, which is a schema change — flag, do not run. The demo tenant's public links hit the same decision.

## 4. Verification

### 4a. From saved evidence (no network)
```sh
OUT=evidence/<UTC>                      # the folder the probe printed
for d in "$OUT"/*-qr-*/; do
  g(){ sed -n "s/^$1=//p" "$d/meta.txt" | head -1; }
  http=$(g http); ct=$(g ctype); b=$(g bytes); mg=$(g magic); dec=$(g decode)
  ok=1
  [ "$http" = 200 ] || ok=0
  case "$ct" in image/png*) ;; *) ok=0 ;; esac
  case "$mg" in 89504e47*) ;; *) ok=0 ;; esac      # PNG magic bytes, not size
  [ "${b:-0}" -gt 0 ] || ok=0
  [ "$dec" = match ] || ok=0
  printf '%s %s decoded=%s\n' "$(basename "$d")" \
    "$([ "$ok" = 1 ] && echo PASS || echo FAIL)" "$(g decoded)"
done
```
Plus the two checks no script can do: (a) the host inside `decoded=` is the canonical one — cause 4, and `expected=` is built from `BASE_URL` so the script can never catch it; (b) two tables' `decoded=` differ in `t=` — one QR served for every key is the classic "fails on some tables" case. This loop is deliberately stricter than the script's own `Q` verdict (§5.2).

### 4b. After the patch — per table, owner-run
```sh
BASE=https://chopdesk.propertypadi.com; S=<slug>; T=<key_1>,<key_2>,<key_3>
for k in $(printf '%s' "$T" | tr ',' ' '); do
  printf '%s ' "$k"
  curl -s -o /tmp/q.png -w '%{http_code} %{content_type} %{size_download}B ' "$BASE/api/r/$S/qr/$k.png"
  od -An -tx1 -N8 /tmp/q.png | tr -d ' \n'; echo
  zbarimg --quiet --raw /tmp/q.png 2>/dev/null || echo '  NO-DECODER/NODECODE'
  curl -s -o /dev/null -w '  diner page: %{http_code}\n' "$BASE/r/$S?t=$k"
done
```
One PASS line = `200 image/png <n>B 89504e47…`, then a decoded `https://chopdesk.propertypadi.com/r/<slug>?t=<that key>`, then diner page 200.

**One-line acceptance to run after applying:**
```sh
BASE=https://chopdesk.propertypadi.com; S=<slug>; for k in <key_1> <key_2> <key_3>; do curl -s -o /tmp/q.png -w "$k %{http_code} %{content_type} %{size_download} " "$BASE/api/r/$S/qr/$k.png"; od -An -tx1 -N8 /tmp/q.png|tr -d ' \n'; echo; done
# PASS = every line "200 image/png <bytes>B 89504e47". Any 404/500/HTML/000 = FAIL, on that key only.
```
Decoding needs `zbarimg` or `python3-pyzbar`; installing a decoder is a change to this box — owner's call, not mine.

## 5. Three fixes to the probe script itself (found reading it; applied 14 Dec 2026)

1. `-w` prints four fields but only the first three are saved, so `time_total` is dropped — cause 5 has no timing evidence. Add `tt=$(printf '%s' "$w" | cut -f4)` and `printf 'time_total=%s\n' "$tt"` into `meta.txt`.
2. The last line of the QR verdict block (`[ "$h" = 200 ] && [ "$dr" = match ] && v=PASS`) overwrites `FAIL (not a PNG)`, so a non-PNG that happens to decode is reported PASS. Delete that line; make the magic check part of the PASS condition.
3. `qr_decode` maps both `NO-DECODER` and `NODECODE` to `decode=undecoded`, so "no decoder installed" and "the body was an HTML error page" look identical — the two things §1 must separate. Keep them distinct: `decode=no-decoder` vs `decode=not-a-qr`.

**Status (14 Dec 2026): all three applied in `scripts/probe-backend.sh`.** `time_total` is now saved in `meta.txt`; the QR verdict separates `decode=no-decoder` (INCONCLUSIVE, PNG saved) from `decode=not-a-qr` (FAIL, body is not an image with a QR); the PNG magic check downgrades PASS. Verified with stubbed `curl`/`zbarimg` (sh -n clean): 200 PNG no decoder -> INCONCLUSIVE; 200 HTML + decoder that emits nothing -> FAIL (no QR found in image); 200 HTML that "decodes" to the expected URL -> FAIL (magic ...: not a PNG). NOT yet run against a real host — that still needs the owner approval in §6.

## 6. Needs the owner

1. **Approval to run the probe** (shell and the live host are both gated for me today), or run §4a/§4b yourself and hand back `evidence/`.
2. **Repo read**: the QR route, the payload builder and the config module. Without them §2 is a sketch — the real defect is one of these five and I cannot say which.
3. **The canonical host and diner URL shape** the QR must encode (`/r/<slug>?t=<key>` vs a short link). "Decodes correctly" is undecidable until that is stated.
4. **A decoder on this box** (`zbarimg`/`pyzbar`) if the saved PNGs are to be decoded here rather than by you.
5. **Decision, not a task:** any reprint or key rotation (§3). Nothing here changes a printed sticker or a table key.
6. **Schema flags before anything runs:** a QR cache table (cause 5) and `table_key_prev` for grace rotation (§3) — both schema changes, both your call.
