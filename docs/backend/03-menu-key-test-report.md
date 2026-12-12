# 03 — Menu-key isolation: the T1–T10 suite, and what it needs before it can pass

**Card:** turn the menu-key isolation cases (T1–T10) into a runnable test suite
**Author:** Ada (QA) · **Date:** 2026-12-12 · **Status:** cases written, **nothing executed yet** — no runnable environment on this box. Read §3 before quoting any "actual" status below.

## 1. What was delivered

| File | What it is |
|---|---|
| `tests/menu-key-isolation.test.mjs` | The suite. Seeds A and B itself (2 tables, 3 items each), runs T1–T10 + the §4 acceptance one-liner + 3 reference probes, writes `tests/report/menu-key-isolation.{md,json}`. Run: `npm run test:menu-key` |
| `tests/menu-key-isolation.sh` | The same cases against an **already-deployed** instance (no Node, no repo): `BASE=… A=… B=… KA=… KB=… sh tests/menu-key-isolation.sh`. Refuses `*.propertypadi.com` unless `ALLOW_PRODUCTION=1`. T6–T9 are skipped unless `ALLOW_WRITES=1` — except T10's call-waiter leg, see §6(e) |
| `package.json` | Added `"test:menu-key": "node --test tests/menu-key-isolation.test.mjs"`. `npm test` is **unchanged**, so the red rows do not break the green suite |
| this file | The report |

Fixtures: tenants `isoqa-lagos-grill` and `isoqa-abuja-suya`, 2 tables each, 3 disjoint items each (distinct ids, names *and* prices, so T5 is decided by ids and names, not by two dishes happening to cost ₦2,500 — the separate tenants in `tests/tenants.test.mjs` already collide at ₦3,500/₦4,000 and would have made a price check meaningless). Both suites send the key as **`k`** (what the shipped app reads) **and `table_key`** (what the spec writes), so whichever name the patch reads is exercised.

## 2. Cases written — the spec's rows, verbatim

| Case | Spec row (`docs/backend/01-menu-key.md` §3, quoted) |
|---|---|
| T1 | `<A>` slug + `<A>` key -> `/menu` | 200; every item's `restaurant_id` is `A` |
| T2 | `<A>` slug, no key -> `/menu` | 404 `unknown_table` |
| T3 | `<A>` slug + `<B>` key -> `/menu` | 404 `unknown_table` |
| T4 | unknown slug + any key -> `/menu` | 404 `unknown_table`, body identical to T3 |
| T5 | `<A>` slug + `<A>` key -> `/menu` | zero ids/names/prices from `B` |
| T6 | `<A>` slug + `<B>` key -> create order | 404; **no** order row written |
| T7 | `<A>` slug + an order id owned by `B` -> read/patch | 404 |
| T8 | `<A>` slug -> orders list, no filters | 200; all rows `restaurant_id = A` |
| T9 | body/header supplying `restaurant_id` or tenant | ignored, or 400 — tenant comes only from `resolveTable` |
| T10 | `<A>` slug + `<B>` key -> bill, surcharge, kitchen ticket, call-waiter | 404 on every `/api/r/` route |
| ACCEPTANCE | §4 one-liner: `for u in "" "?table_key=$KA" "?table_key=$KB"; do …; done` — PASS = `404 200 404 404`, any 200 among the last three is a FAIL |

The rows are stored in the suite as a `SPEC` map and printed verbatim into every report row, so a pass cannot be read without the sentence it was judged against.

Plus three reference probes that must hold **before and after** the fix, so a red T-row can be told apart from a broken fixture: **D1** `/api/r/<slug>/table` already resolves slug+key (the pattern `/menu` must copy), **D2** staff screens stay reachable (see S1), **D3** no table key appears in the menu body.

Two places where a case cannot be asserted as written, stated rather than worked around:
- **T1** asks for each item's `restaurant_id`; menu items in this store carry no such field (`id` is a name-slug, e.g. `beef-suya`). The suite asserts **set identity** (the three seeded ids, and no others) and, if an owner field ever appears, that it is uniform and A's.
- **T8** asks for `restaurant_id = A` on every row; order rows carry no tenant field either. The suite asserts that A's unfiltered list contains **no row carrying any of B's dish ids** and no row matching B's order ids *and* B's dishes, and records row counts on both sides. Same property, by content.

## 3. Cases run: **none** — and why the "actual" column below is a prediction

I have no shell or command-execution tool in this session (browser, web and file tools only), and the suite needs `node` or a deployed host. **No request in this report was executed by me.** The "predicted now" column is inferred from assertions the repo's own green suites already make, file by file — a hypothesis for the first real run, not a measurement, and marked as such everywhere. It is also the §4 "before" column Femi could not fill either (his live fetches were approval-gated too).

| Case | Expected after the fix | Predicted against current code | Why (evidence in the repo) |
|---|---|---|---|
| T1 | 200, only A's items | **PASS** (200, A's set) | Tenant comes from the slug alone; A's slug already serves A's menu |
| T2 | 404 `unknown_table` | **FAIL — 200 with the full menu** | `tests/tenants.test.mjs` asserts `GET /api/r/lagos-grill-house/menu` (no key) `.items.length > 5` **as a passing expectation**. The green suite currently locks the bug in |
| T3 | 404 `unknown_table` | **FAIL — 200 with A's full menu** | Same handler; the key is never read on this route. T3 and T1 are predicted byte-identical today, which is the bug in one line |
| T4 | 404, body identical to T3 | **INCONCLUSIVE** — 404 but `unknown_restaurant`, not `unknown_table`; and not identical to T3 | `tests/tenants.test.mjs`: `GET /api/r/nope/menu` -> 404 (unknown restaurant) |
| T5 | no B id/name/price in A | **PASS** (A's own menu only) | Menu is scoped by slug today, so nothing of B's appears — T5 passes *before* the fix too, and must keep passing after |
| T6 | 404; no order row | **INCONCLUSIVE** — 4xx likely, T6's 404 unconfirmed | Order create validates `tableId` + `k` (`tests/tenants.test.mjs` places orders only with a matching pair; `tests/hardening.test.mjs` records missing key -> 400 and `k:"nope"` on `/assist` -> 400). Whether a **valid foreign** key is refused is exactly what T6 settles. A 2xx here is the worst finding in the suite: a cross-tenant write |
| T7 | 404 on read and patch | **PASS** (404/404) | `tests/tenants.test.mjs`: B's manager reading A's `ORD-1001` -> 404. Suite handles the trap that order numbers are **per-tenant** (each starts at `ORD-1001`) by also comparing the response's order token, and runs T7 before T6/T8 so A has no orders yet |
| T8 | 200, only A's rows | **PASS** | `tests/tenants.test.mjs`: A's list 1, B's list 0, both unfiltered |
| T9 | ignored or 400 | **PASS** (201, lands in A) | Unknown body fields are ignored and the tenant comes from the URL slug — passes today, for the wrong reason; must still pass after `resolveTable` |
| T10 | 404 on every leg | **FAIL** — the surcharge leg 2xx | `tests/hardening.test.mjs` posts `/orders/preview` with items and **no table and no key** and expects 200: preview never resolves a table, so a foreign key cannot change its answer. Bill/ticket/assist/stream legs are predicted 400 or 401 -> INCONCLUSIVE |
| ACCEPTANCE | `404 200 404 404` | **FAIL — `200 200 200 404`** | Follows T2/T3/T4 |
| D1 | 200 / 404 / 404 / 404 | **PASS** | `/table` already checks the table's key (`tests/hardening.test.mjs`) |
| D2 | staff screens 200 | **PASS** | Staff routes are session-scoped (`tests/tenants.test.mjs`) — see S1: the spec as written would break this |
| D3 | no key in the menu body | **PASS** | Keys are returned only by the manager's table list |

Predicted tally: **8 PASS, 4 FAIL (T2, T3, T10, ACCEPTANCE), 2 INCONCLUSIVE** of 14. The 4 FAILs are the before-column evidence the card asked for; a red row is a spec-vs-code gap, not a regression, and the test must not be adjusted to go green.

## 4. What the owner must provide before any of this can pass

1. **An environment.** Either Node ≥20 with this repo on a machine I can run commands on (then `npm run test:menu-key`), or a **QA/staging** deployment (then the shell suite). Neither exists today. `chopdesk.propertypadi.com` is production and is not an acceptable target for T6–T9.
2. **Two QA tenants** with 2 tables each and 3 items each. The Node suite creates its own through the signup API on a temp data dir (3 of the 5 signups/hour the app allows: the harness's own fixture plus A plus B). The shell suite needs the slugs, two table keys, and **A's manager session cookie** for T6–T9.
3. **The `resolveTable` patch deployed**, with the two corrections in §5 (S1, S2) applied — as written, the sketch would lock the kitchen display out and would 404 every QR already printed.
4. **Owner's OK for writes on the QA tenant** (T6, T7, T9 and T10's assist leg write; T8 places A's own order as a fixture). Nothing is written anywhere else.
5. **`jq` on the box** for the shell suite; without it T5, T7 and T8 report COULD-NOT-CHECK rather than guessing.
6. **Five assertions in `tests/tenants.test.mjs` updated in the same change as the patch**, or `npm test` goes red for the wrong reason: the keyless `menu` reads in the signup test (`.items.length > 5` and `=== 0`), the keyless read in the menu-editing test (`=== 1`), and the legacy-store assertions that a keyless table still 200s and still orders. The menu assertions in `tests/hardening.test.mjs` (gzip/items) are the same shape and need the same edit — I did not re-read that file today.

## 5. Defects found in the spec while encoding it (not in the code)

- **S1 — "every `/api/r/<slug>/…` handler" is too broad.** Staff and kitchen screens live under the same prefix and are authorised by session cookie (`GET /api/r/<slug>/orders?scope=open`, `/r/<slug>/kitchen`, `/r/<slug>/admin`). Requiring a table key on every handler would lock the kitchen display out. It should say: guest/table-facing handlers resolve the table; staff handlers authorise by session. D2 guards this.
- **S2 — the key's name is `k`, not `table_key`, in the shipped app.** `tests/helpers.mjs` and `tests/tenants.test.mjs` both use `k`, and the printed QR encodes that shape. A patch written literally to the spec (`table_key`) would 404 every QR already on a table. Both suites send both names so this is caught, but the patch must accept `k`.
- **S3 — T4's "body byte-identical to T3" cannot hold while T3 is a 200 and T4 a 404.** It is only assertable after the fix; until then the suite records INCONCLUSIVE rather than a misleading PASS. The comparison is on raw body bytes, not statuses, so a slug oracle (unknown slug and unknown key answering differently) is caught once the fix lands.
- **S4 — §3's `INSERT … ON CONFLICT (id) DO UPDATE` assumes Postgres.** This repo's test run has no `DATABASE_URL`; each tenant is one JSON document under `DATA_DIR`. The suite gets upsert semantics by going through the API (201 creates; 409 -> sign in, then add only the missing items by name), which converges on the same two tenants, two tables and three items on a re-run instead of failing on duplicates — the semantics the card asks for, on the store this repo has. The Postgres form is recorded in the suite header for when a QA database exists.

## 6. Blockers and gaps, plainly

- **(a) No repo environment and no QA/staging instance on this box.** Node cannot run here, so §3's "predicted" column has to stand in until someone runs it.
- **(b) The fix is a patch sketch, not applied.** The 4 FAIL rows are the point; they are the before-column.
- **(c) Write tests are pointed at fixtures only.** The Node suite asserts its base is `localhost` at boot; the shell suite refuses `*.propertypadi.com` unless `ALLOW_PRODUCTION=1` and skips T6–T9 without `ALLOW_WRITES=1`.
- **(d) Live fetches to `chopdesk.propertypadi.com` are approval-gated**, and I made none this session. Anything about the live site's behaviour is **COULD-NOT-CHECK**, not a finding.
- **(e) A gap in my own shell suite.** T10's call-waiter leg (`c10d=`) POSTs `/assist`, which creates an assist request — a write — and it is **not** behind `ALLOW_WRITES`. On a QA host that is one spurious waiter call; the `ALLOW_PRODUCTION` guard is what stops it reaching a paying restaurant. The fix is to wrap that line in the same `ALLOW_WRITES` test; I have not applied it (no editor on this box beyond whole-file writes, and a faithful whole-file rewrite risked corrupting a 300-line script for a one-line change). Treat this line as a known defect to fix before the script is pointed anywhere but QA. The Node suite has no such gap: T10 there only reads, and its assist probe is a POST at A's own table with A's own key.

Nothing was signed up, paid for or posted outside local fixtures; no messages sent.
