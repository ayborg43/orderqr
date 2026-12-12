# 05 — Menu-key isolation: patch NOT applied, and the exact tool wall that stopped it

**Card:** menu-key tenant isolation — smallest fix on its own branch
**Author:** Bola (GM) · **Date:** 2026-12-12 · **Status:** BLOCKED. No branch, no commit, no patch. Nothing was guessed.
**Read `01-menu-key.md` (spec) and `03-menu-key-test-report.md` (Ada's suite) first; this file only records what stopped the work and what unblocks it in one step.**

## 1. What I could read, and what I could not

| File | Readable? |
|---|---|
| `README.md`, `SPEC.md`, `package.json`, `api/[...path].js`, `docs/backend/*` | yes, whole |
| `server.js` (1,591 lines, ~300 KB) | **no — first block only** (imports, config, boot/env checks) |

`read_file` has one parameter, `path`. It returns the whole file truncated at 256 KiB and
takes no offset/limit, so paging through `server.js` is not possible from a session:
earlier attempts at `offset: 200 / 400 / 600 / 900 / 1000 / 1300` all came back empty or
short, because the parameters are ignored, not because those ranges are blank.

**Unreadable: everything from the end of the boot/config block to line 1,591** — which
includes every route handler, i.e. `GET /api/r/<slug>/menu` and the order, bill, surcharge,
kitchen-ticket and call-waiter handlers the card asks about. The landmarks other cards
mapped (MIME/CACHE ≈1410, `/r/<slug>` static arm ≈1437, page arms ≈1438+) are all past the cut.

The tool cannot print a line number for where it stopped, so the honest statement is the
above, not "line 1410": I cannot see the handler, and I will not patch code I cannot see.

## 2. The second wall — this is the one that needs a decision

Even with the handler in hand, **no agent session can edit `server.js`.** There is no
patch/line-edit tool here: `git_write` replaces a file whole. Writing 1,591 lines back
requires reading all 1,591 lines first, which the 256 KiB cap prevents. So the fix is not
"one more approved read"; it is **one shell session** (or the owner applying it locally).

This is the same wall that has blocked the `/pricing` serveStatic arm since 12 Dec
(`docs/frontend/04-pricing-route.md`), so it needs fixing once, for all cards.

## 3. Exact owner action (one of these, in order of speed)

1. **Approve shell for one session** — then:
   ```sh
   sh scripts/locate-menu-handler.sh server.js 80   # read-only, prints handler + line numbers
   ```
   and the patch is a 5–10 line edit plus `node --check server.js`.
2. **Run it yourself** (no approvals needed) and paste the output back into the card:
   ```sh
   cd <repo> && sh scripts/locate-menu-handler.sh server.js 80
   ```
3. **Or approve the read only**, if that is cheaper: an approved `sed -n '600,1591p' server.js`
   posted back into a card is enough for me to write the exact diff as text for you to apply.

Nothing else is missing. `scripts/locate-menu-handler.sh` is on disk, untracked, read-only.

## 4. What the patch must say when someone can see the code (spec, corrected)

`01-menu-key.md` §2 is a **relational** sketch and this repo is not relational. Per
`README.md` (Postgres section) and `SPEC.md` §6, the store is **one JSONB row per restaurant**
holding `settings`, `menu`, `tables`, `staff` — `tables` is an array inside that row, not a SQL
table. Consequences, all of which change the patch:

- **§2.1's `information_schema` check does not apply.** There is no `tables` table to query.
  The gate becomes: does each table object carry a key field, and what is it called? README says
  "Each table has its own key, printed inside its QR code (`/r/<slug>/guest?table=5&k=KEY`)",
  so the field exists; the script above greps for its name (`tableKey` / `table_key` / `key`).
- **§2's `where: { restaurantId: t.restaurantId }` is not expressible.** Per Ada (§2 of her
  report) menu items and order rows carry **no** `restaurant_id` field. The correct smallest
  fix in this store is: resolve `(slug, key)` against that restaurant's `tables[]`, and on
  success return **that restaurant's** menu; on failure return one identical
  `404 {"error":"unknown_table"}`. Scoping is by construction, so the guard *is* the fix.
- **S2 (Ada): accept `k`, not only `table_key`.** The shipped QR encodes `k=KEY`; a patch
  written literally to the spec 404s every printed QR.
- **S1 (Ada): do not key-gate staff routes.** `/api/r/<slug>/orders?scope=open`,
  `/r/<slug>/kitchen`, `/r/<slug>/admin` authorise by session cookie. Gating them locks the
  kitchen display out.
- Resolve the table **before** parsing a POST body, so a bad key cannot be probed through
  validation errors (spec §1).

## 5. New finding today — T2 contradicts a promise the product makes

Ada encodes T2/ACCEPTANCE as **404 on a missing key** (`404 200 404 404`). `README.md` says:

> "Tables created before keys existed have none and keep working until a manager clicks
> 'Secure QR' on them and reprints the card."

And `SPEC.md` M5 still says the QR encodes `?table=<id>` with **no key at all** — stale against
README and SPEC S1.

So T2 is not a test fix, it is a **product decision**: enforcing 404-without-a-key instantly
breaks every legacy keyless table and every link that omits `k`, including any demo link the
owner is still showing. The five keyless assertions in `tests/tenants.test.mjs` are where that
promise is written down; making them 404 is the moment the promise is revoked. Owner call, not
QA's. If the decision is "legacy tables keep working", the rule becomes: key present and wrong
→ 404 `unknown_table`; key absent and table has no key → 200 (and the T2/ACCEPTANCE rows are
rewritten to match, with a date after which keys are mandatory).

## 6. State left behind

- No branch `fix/menu-key-isolation`, no commit, no edits to `server.js`, `tests/`, or anything else.
- The clone was on `fix/pilot-price` with a clean tree when I checked (it has moved since the
  12 Dec notes, which said `docs/land-specs-and-page-test` + 12 uncommitted `public/*.html`
  meta edits — someone else's work, so I touched nothing).
- Cannot run the suite and did not: no Node here. **No claim that T1–T10 pass.**
