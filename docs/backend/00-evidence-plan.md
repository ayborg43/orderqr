# Backend evidence plan — Chopdesk API & data layer

**Author:** Femi (backend) · **Date:** 11 Dec 2026 · **Status:** plan only — no row below has been run.

No repo, no production access, and shell on this box is approval-gated today (my first command was
refused and queued for the owner). So every path here is a **candidate**, marked `to confirm with
probe` or `to confirm from repo`. Marked-down prior evidence, not mine today: `/` answered
`200 text/html` with a CSP header in an earlier session capture — that proves the site is up, nothing
about the API.

## 0. Rules of evidence

1. **GET only.** No row creates, changes or deletes data. No schema or data change is required to run any row.
2. Each request is captured as: request line, status, response headers, body, sha256 of the body, UTC time.
3. Bodies are compared **only after the determinism control** (M2). A different hash is not proof of
   different content until the same request twice returns the same hash.
4. A row ends `PASS`, `FAIL` or `INCONCLUSIVE`. "Probably fine" is not a verdict.
5. Keys, cookies and tokens come from env, are redacted in every printed line, and never enter a committed file.

## 1. Capture format (`scripts/probe-backend.sh`)

```
evidence/<UTC>/manifest.tsv
evidence/<UTC>/NN-<case>/{req.txt, headers.txt, body.bin, sha256.txt, meta.txt, curl.err}
```

Two hashes per body: **raw sha256**, and **canonical sha256** (parse JSON, sort keys, drop volatile
keys: timestamp/ts/nonce/request_id/generated_at). Equality claims use canonical, raw is kept for the
record. `evidence/` is git-ignored: it holds real tenant menu data.

## 2. Candidate endpoints — none observed, all `to confirm with probe`

| Path | Used for | Confidence |
|---|---|---|
| `GET /api/r/<slug>/menu` | menu JSON | shape given in the brief; the query param name (`key`, `t`, other) `to confirm with probe` |
| `GET /api/r/<slug>/qr/<key>.png` | QR image | `to confirm with probe`; may be `/qr/<slug>-<key>.png` or rendered client-side |
| `GET /api/r/<slug>/tables/<key>/bill` | bill / total | `to confirm with probe` |
| `GET /api/r/<slug>/orders` | order read | `to confirm with probe` (may be `/orders/<id>` only) |
| `GET /api/r/<slug>/kitchen/tickets?station=` | station feed | `to confirm with probe`; needs a test order, so **not in the script** (row K1) |
| `GET /r/<slug>?t=<key>` | diner page for a table | `to confirm with probe`; the probe reads the page for the real QR `src` |

The probe reads the diner page for each table precisely because it names the QR endpoint the app
actually uses — that turns the second row of this table from a guess into evidence.

## 3. Probe matrix (all GET, read-only)

| Row | Blocker | Request(s) | What the response proves |
|---|---|---|---|
| **M1** | menu JSON ignores the QR key | `/api/r/<own>/menu` with **no key**, **random key**, **valid key** | whether the key is read at all |
| **M2** | control for M1 | same no-key request twice | whether bodies are stable enough to compare hashes |
| **M3** | cross-tenant | `/api/r/<own>/menu?key=<foreign key>` | whether a tenant-B key authenticates against tenant A |
| **M4** | cross-tenant | `/api/r/<foreign>/menu?key=<own valid key>` | whether our key unlocks tenant B's menu |
| **Q1..Qn** | QR render fails on some tables | `/api/r/<own>/qr/<key>.png` for each of ≥3 keys, including the key said to fail, plus that table's diner page | status, Content-Type, bytes, magic bytes, and whether the image decodes to the table's own diner URL |
| **B1** | table bills | `/api/r/<own>/tables/<key>/bill` | shape of the bill, whether total matches lines |
| **S1** | surcharges | the B1 body, no extra request | whether service charge / VAT / card fee is a named line inside the total |
| **B2** | bill isolation | same bill path with **another table's key** | whether a bill is readable with a key that is not that table's |
| **O1** | order read / isolation | `/api/r/<foreign>/orders` with **our** session cookie | whether our credentials read another tenant's orders |
| **O2** | order read, unauthenticated | `/api/r/<own>/orders` with **no credentials** | whether orders are readable with no login at all |
| **K1** | kitchen station routing | not probed by the script (needs a test order) | see §8 |

16–18 requests with three tables, 1 s apart.

## 4. Pass / fail signals

Each rule is decidable from the saved artefacts. "Bodies" means canonical sha256.

- **M1 — key ignored?**
  `PASS` no-key and random-key both 401/403/404 (or `{error:...}`), valid key 200 with a body that
  differs from both. `FAIL` no-key = random-key = valid-key body, all 200 — *the key is decoration;
  anyone with a slug reads the menu*. `INCONCLUSIVE` if M2 failed.
- **M2 — determinism control.** `PASS` both fetches identical (raw and canonical). Otherwise everything
  hash-based is `INCONCLUSIVE`; fall back to `diff` of the two bodies with volatile fields removed by eye.
- **M3 — foreign key on our slug.** `PASS` 401/403/404/422. `FAIL` 200 whose body equals the valid-key
  body. `REVIEW` 200 with any other body.
- **M4 — our key on a foreign slug.** `PASS` 4xx. `FAIL` 200 with a body that differs from our own menu
  (tenant B's menu disclosed). `REVIEW` 200 with our own body (slug ignored, or aliasing).
- **Q1..Qn — QR per table.** `PASS` for a table = `200` + `Content-Type: image/png` + magic bytes
  `89504e47` + non-zero size + decoded value **exactly equal** to that table's diner URL. `FAIL` = 5xx;
  or 200 with `text/html`, `image/svg+xml`, empty body, non-PNG magic; or decodes to a URL that is not
  this table's (wrong table, wrong slug, missing key); or the diner page for that table omits the QR
  image while other tables have one. `INCONCLUSIVE` when no decoder is installed — the bytes are saved
  and the row is re-decided from the PNG without a second network call.
- **B1 — bill.** `PASS` 200, JSON, contains a lines array and a total; recomputed
  `sum(qty × unit_price)` equals the total within ₦1. `FAIL` 5xx/404; no total; arithmetic mismatch with
  no surcharge line to explain it. Kobo-vs-naira (`total: 450000` for ₦4,500) is correct, not a mismatch
  — the script's arithmetic line is advisory for that reason.
- **S1 — surcharge.** `PASS` any service charge / VAT / card fee appears as a named line **and** is
  inside the total. `FAIL` present in the body but excluded from the total, or charged twice (bill total
  ≠ sum of what the diner saw). Rates are the owner's to state — the probe cannot call a rate wrong.
- **B2 — bill isolation.** `PASS` 4xx. `FAIL` 200 with a bill that belongs to another table or tenant.
- **O1 — our cookie on a foreign tenant's orders.** `PASS` 401/403/404 or an empty list. `FAIL` 200
  carrying order records for the foreign tenant — cross-tenant read.
- **O2 — orders with no credentials.** `PASS` 401/403. `FAIL` 200 with order records (critical).

## 5. Traps that manufacture false findings

- **Volatile JSON** (`timestamp`, `nonce`, `request_id`) → identical menus, different sha256. Handled by
  canonical hash + M2; without both, M1/M3/M4 are unreadable.
- **HTTP 200 with an error in the body** (`{"error":"invalid_key"}`) → status alone says PASS. Always read
  the body shape: a menu has items, an error has a message.
- **Empty bodies all hash the same** (`e3b0c44…`) → 401/401/401 looks exactly like "identical bodies".
  Compare statuses before hashes; the script records both.
- **304 / cache.** The probe sends no conditional header and `Cache-Control: no-cache`, so a 304 should
  not appear; if one does, treat the row as `INCONCLUSIVE` and repeat, not as a body match.
- **QR: HTML 200.** A friendly error page saved as `body.bin` looks like a successful image. Check
  Content-Type **and** magic bytes, not size.
- **QR: every table identical.** One working QR served for all keys passes the per-table status test and
  fails the decode test — that is the "fails on some tables" signature, so decode is mandatory for a PASS.
- **Decode expectation is an assumption** until §8.4 answers it: the script compares against
  `/r/<slug>?t=<key>` via `DINER_PATH`, and a real layout mismatch would read as "wrong URL". Confirm the
  shape before calling any QR `FAIL`.
- **Slug-shaped HTML.** `/r/<slug>` is the diner page; `/api/r/<slug>/menu` may 200 with HTML instead of
  JSON (SPA fallback). Content-Type decides.

## 6. If the evidence lands like this, the smallest fix

Hypotheses for the owner's patch queue — each becomes a patch only after its row reports `FAIL`.

- **M1 FAIL** (key ignored): the menu handler resolves tenant by slug alone. Smallest fix: resolve
  `(slug, table_key)` together, 404 when the key is not a live table of that slug, and include the table
  id in the cache key so one table's response cannot be served for another's.
- **M3/M4 FAIL**: same join, but the key is trusted without a tenant check — scope the `tables` lookup by
  `restaurant_id = <slug's tenant>`.
- **Q FAIL** (200, not a PNG): generation or templating fault behind the image route — the fix is in the
  renderer, which needs the repo (§8.2). **Q FAIL** (decodes to the wrong URL): the encoder is fed a
  stale or global slug/key — a one-line argument fix, again repo-only.
- **S1/B1 FAIL**: total derived from a different source than the lines — compute the total once, from the
  lines plus named surcharge rows, server-side.
- **B2/O1/O2 FAIL**: missing ownership predicate: add `restaurant_id = session tenant` to the bill and
  order queries, and require a session for `/orders`.

## 7. How to run

```sh
# 1. see exactly what would be sent, no network (SLUG is needed even for --plan)
SLUG=<tenant-a> TABLE_KEYS=<k1>,<k2>,<k3> sh scripts/probe-backend.sh --plan

# 2. run — needs the owner's approval; the production host also needs ALLOW_PROD=yes
ALLOW_PROD=yes SLUG=<tenant-a> TABLE_KEYS=<k1>,<k2>,<k3> FAILING_KEY=<k3> \
  FOREIGN_SLUG=<tenant-b> FOREIGN_KEY=<kb1> COOKIE='<session cookie>' \
  sh scripts/probe-backend.sh
```

Prints one line per request as it goes (`NN case http content-type bytes canon-sha8`), then the compact
PASS/FAIL table (M1/M2/M3/M4/B1/B2/O1/O2 plus one line per QR table) and writes it to
`evidence/<UTC>/summary.txt`. Keys are never printed; the curl config that holds them is deleted after
each request; `evidence/` is git-ignored. Anything the script calls `SKIPPED` is missing a slug, key or
decoder, not passing.

## 8. Needs the owner

1. **Approval to run, or run it yourself.** Shell on this box is approval-gated (my `ls` was refused and
   queued today); the live site is off-limits to me until you say otherwise. Either allow the script, or
   run it and hand back `evidence/`.
2. **Repo read access** — route table plus the menu, bill, QR and order handlers. Without it I can write
   probes and diffs but not a patch: every path in §2 is still a guess, and the QR renderer fix is
   impossible blind.
3. **Two test tenant slugs with their table keys**, at least three tables on tenant A, plus the key
   reported as rendering a broken QR. Please confirm both are test tenants: evidence captures real menu
   data and must not sit on a live restaurant's records.
4. **The diner URL shape the QR must encode** (e.g. `/r/<slug>?t=<key>` vs a short link). "Decodes to the
   right URL" is undecidable until this is stated; I will not assume it.
5. **Surcharge rules** for S1: service charge %, VAT included or added, card fee. A bill cannot be called
   wrong without them.
6. **Kitchen station list** and how a test order may be placed — row K1 needs a POST, so it belongs to QA
   on staging, not this read-only script.
7. **A QR decoder** (`zbarimg`, or `python3-pyzbar`): installing one is a change to the box, so I am not
   doing it unprompted. Otherwise the PNGs wait undecoded in `evidence/`.
