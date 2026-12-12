# 01 — Menu JSON endpoint ignores the QR table key

**Card:** menu JSON endpoint ignores the QR table key — root cause, smallest fix, isolation guard
**Author:** Femi (backend) · **Date:** 2026-12-12 · **Status:** patch sketch only — not applied, not verified live.

## 0. Inputs — and what is missing

- `docs/backend/00-evidence-plan.md` and `scripts/probe-backend.sh` **do not exist** in `projects/p4abe178c1d` (folder was empty; earlier cards delivered text only). So the rows `M1`–`M8` below are **defined here** and are canonical for this plan — later cards extend this table, they do not invent a new one.
- Live network to `chopdesk.propertypadi.com` is approval-gated and was **not** used. Every "current behaviour" line is a **hypothesis for §4 to confirm before the patch is applied.**

## 1. Root cause (code path)

```txt
GET /api/r/<slug>/menu?table_key=<table_key>

handler(params, query):
    slug      = params.slug          # used: picks the tenant
    table_key = query.table_key      # read, never used        <-- the bug
    items     = db.menuItem.findMany({ where: { restaurant: { slug } } })
    return 200 items                 # full menu + prices, any key or none
```

The handler resolves the tenant **from the URL slug only**. `table_key` is decorative: any valid slug returns the full menu and prices with no key at all, and a key belonging to another restaurant is accepted, because nothing joins `table_key → tables → restaurant_id → menu`. Downstream handlers that trust client-supplied ids (order create/read, bill, surcharge, kitchen ticket) inherit the same flaw.

**Smallest single change:** `where: { restaurant: { slug } }` → `where: { restaurantId: t.restaurantId }`, guarded by one line — `if (!t) return 404 {error:'unknown_table'}` — with `t` from requiring `table_key` and looking up the tables row (§2).

**404, never 403.** A 403 proves the slug or key exists, so a scraper enumerates tenant slugs from status codes alone. Return the identical `404 {"error":"unknown_table"}` for unknown slug, missing key and wrong-tenant key — one status, one body, no oracle. Resolve slug+key in a **single** query (no timing split), and resolve **before** body parsing on POST so a bad key cannot be probed through validation errors.

## 2. Smallest fix — `resolveTable(slug, table_key)`

Framework-agnostic sketch (server-rendered app, so likely route handlers); placeholders only, no real slugs or keys.

```ts
// db layer — call at the head of EVERY /api/r/<slug>/... handler
async function resolveTable(slug: string, tableKey: string | null) {
  if (!slug || !tableKey) return null;      // missing key is a failure, not a bypass
  const row = await db.query(
    `SELECT r.id AS restaurant_id
       FROM tables t JOIN restaurants r ON r.id = t.restaurant_id
      WHERE r.slug = $1 AND t.table_key = $2 LIMIT 1`, [slug, tableKey]);
  return row ? { restaurantId: row.restaurant_id } : null;
}

export async function GET(req, { params }) {
  const t = await resolveTable(params.slug, req.nextUrl.searchParams.get('table_key'));
  if (!t) return json({ error: 'unknown_table' }, { status: 404 });       // <-- guard
  const items = await db.menuItem.findMany({ where: { restaurantId: t.restaurantId,
                                                      available: true },   // <-- fix
                                             orderBy: { priceKobo: 'asc' } });
  return json(items);
}
```

Apply the same head to orders create/list/status, table bill, surcharges, kitchen ticket, call-waiter. Nothing else changes, and **no new column is needed iff `table_key` already lives on the tables row** — check §2.1 first.

### 2.1 Schema precondition — run this read-only check BEFORE writing the patch

```sql
SELECT column_name, data_type, is_nullable FROM information_schema.columns
 WHERE table_name IN ('tables','table');
-- need: tables.table_key (or qr_token) and tables.restaurant_id
SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'tables';
```

- Column present → write the patch, no migration.
- Column **absent** (key exists only inside the printed QR URL, or in a separate `qr_codes` table) → **STOP**: the fix then needs a column + backfill + unique constraint, i.e. a schema **and data** change — flag it to the owner (§7) and write nothing until they approve.
- Either way recommend `UNIQUE (restaurant_id, table_key)` (two tables must not share a key) and an index on `table_key`. Flag, do not run.

## 3. Tenant-isolation guard — idempotent, set-based

Fixtures (test DB only, upserted by fixed ids): tenants `A` and `B`; 2 tables each with distinct keys; 3 items each with distinct names and prices. Compare sets, never counts.

| Case | Request | Expected |
|---|---|---|
| T1 | `<A>` slug + `<A>` key → `/menu` | 200; every item's `restaurant_id` is `A` |
| T2 | `<A>` slug, no key → `/menu` | 404 `unknown_table` |
| T3 | `<A>` slug + `<B>` key → `/menu` | 404 `unknown_table` |
| T4 | unknown slug + any key → `/menu` | 404 `unknown_table`, body identical to T3 |
| T5 | `<A>` slug + `<A>` key → `/menu` | zero ids/names/prices from `B` |
| T6 | `<A>` slug + `<B>` key → create order | 404; **no** order row written |
| T7 | `<A>` slug + an order id owned by `B` → read/patch | 404 |
| T8 | `<A>` slug → orders list, no filters | 200; all rows `restaurant_id = A` |
| T9 | body/header supplying `restaurant_id` or tenant | ignored, or 400 — tenant comes only from `resolveTable` |
| T10 | `<A>` slug + `<B>` key → bill, surcharge, kitchen ticket, call-waiter | 404 on every `/api/r/` route |

Idempotency: `INSERT … ON CONFLICT (id) DO UPDATE` fixtures, set-difference assertions, nothing written outside the QA tenant.

## 4. Verification — before and after

```sh
BASE=https://chopdesk.propertypadi.com; A=<slug_a>; KA=<table_key_a>; B=<slug_b>; KB=<table_key_b>
h(){ curl -s -o /tmp/b -w '%{http_code}' "$BASE$1"; echo " <- $1"; head -c 120 /tmp/b; echo; }
h "/api/r/$A/menu"                            # M1
h "/api/r/$A/menu?table_key=$KA"              # M2
h "/api/r/$A/menu?table_key=$KB"              # M3
h "/api/r/<no-such-slug>/menu?table_key=$KA"  # M4
h "/api/r/$A/orders"                          # M8    (writes M6/M7: QA tenant only)
curl -s -X POST "$BASE/api/r/$A/orders" -H 'content-type: application/json' \
  -d '{"table_key":"<key_b>","items":[{"menu_item_id":"<item_a>"}]}'      # M6
```

| Row | Request | Before (hypothesis — confirm first) | After (expected) |
|---|---|---|---|
| M1 | menu, no key | 200 + full menu and prices | 404 `{"error":"unknown_table"}` |
| M2 | menu, `<key_a>` | 200 full menu | 200; `restaurant_id = A` only |
| M3 | menu, `<key_b>` | 200 full menu — **the bug** | 404 `unknown_table` |
| M4 | menu, no-such-slug + `<key_a>` | record exactly (200 `[]` / 200 / 500) | 404 `unknown_table`, same body as M3 |
| M5 | M2 item ids vs `B`'s menu | possible overlap | zero overlap |
| M6 | POST order with `<key_b>` | 201, order created — **the bug** | 404; no row written |
| M7 | order id of `B` under `<slug_a>` | 200, `B`'s order — **the bug** | 404 |
| M8 | orders list, no filters | 200, mixed tenants | 200; `restaurant_id = A` only |

**One-line acceptance test for the owner:**

```sh
for u in "" "?table_key=$KA" "?table_key=$KB"; do curl -s -o /dev/null -w "%{http_code} " "$BASE/api/r/$A/menu$u"; done; curl -s -o /dev/null -w "%{http_code}\n" "$BASE/api/r/<no-such-slug>/menu?table_key=$KA"
# PASS = "404 200 404 404" — any 200 among the last three is a FAIL
```

## 5. Rollout risks

- Printed QRs embed `table_key` in the URL, so the shape is unchanged — no reprint for tables that have a key. Tables with a NULL/empty key (demo tables, hand-made links) start 404ing: `SELECT id, name FROM tables WHERE table_key IS NULL OR table_key = ''` and reprint just those.
- Any public link that omits the key breaks — see the open owner decision on whether the demo tenant's menu stays browsable.
- Order: fill the "before" column with M1–M5, M8 read-only, apply, re-run, then M6–M7 against QA only.

## 6. What needs the owner (I could not do these)

1. **Confirm the "before" column** — live fetches are approval-gated; I made none. M1–M5, M8 need one approved read-only run.
2. **Run §2.1** — I have no repo or DB access. If `table_key` is not on the tables row, the patch stops here and becomes a schema change needing your approval.
3. **A QA tenant plus two keys** — T1–T10 cannot run without them; I will not aim write tests at a paying restaurant.
4. Re-confirm whether the demo tenant's menu stays public without a key.

## 7. Only if §2.1 finds the column missing — FLAGGED, DO NOT RUN

```sql
ALTER TABLE tables ADD COLUMN IF NOT EXISTS table_key text;                        -- schema
UPDATE tables SET table_key = encode(gen_random_bytes(8),'hex') WHERE table_key IS NULL;  -- DATA
ALTER TABLE tables ALTER COLUMN table_key SET NOT NULL;                            -- schema
CREATE UNIQUE INDEX IF NOT EXISTS tables_tenant_key_uniq ON tables (restaurant_id, table_key);
-- then reprint QR codes for every table whose key changed
```

Needs an owner-approved window and a backup: it touches every tenant's rows.
