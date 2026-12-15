# ADR 0001: Tenancy and isolation

Status: proposed · 2026-12-12 · Segun (Solutions Architect) · card k807bd6880ba2

> **UNPROVEN banner — answered 15 Dec 2026.** Ada's leak test (card k4bb63be8b5a6) is on main as `tests/cross-tenant-leak.test.mjs`, wired into `npm test`, CI green (PR #14, 10cd726; slug-variant call 9 in PR #15, da98ac5). Addendum 2026-12-15b below maps every call in this list to the test that proves it. Isolation is therefore proven in CI for everything here **except the public menu read** (call 3's `/menu` half), which is the owner's open product decision — the keyed-menu suite `tests/menu-key-isolation.test.mjs` is NOT in `npm test` (`npm run test:menu-key` runs it alone). The original banner text is kept below as the record of what had to be proven:
> 1. `POST /api/r/B/orders` with A's `k` and B's table id.
> 2. `POST /api/r/B/orders` with B's table id and no `k` (the legacy keyless path).
> 3. `GET /api/r/B/orders` and `GET /api/r/B/menu` with A's cookie.
> 4. `GET /api/r/B/orders/ORD-1001` where ORD-1001 belongs to A.
> 5. `PATCH /api/r/B/menu/<A dish id>/availability` with A's cookie.
> 6. `POST /api/r/B/tables/<A table id>/rotate-key` with A's cookie.
> 7. A's cookie replayed with the suffix changed from `_lagos-grill-house` to `_abuja-suya-spot`, and A's cookie against a slug that does not exist.
> 8. `GET /api/r/B/events` with A's cookie, and check B's stream never carries an A order event.
> 9. `GET /api/r/Lagos-Grill-House/...`, `%2f` and trailing-character slug variants: must 404, never resolve to A.
> Expected in all nine: 401, 403 or 404, no other tenant's data in body, headers or event stream.

## Decision

1. **Tenant identity is the restaurant slug in the path.** Pages `/r/<slug>`, `/guest?table=<id>&k=<key>`, `/kitchen`, `/admin`, `/reset` (vercel.json:16-20); data under `/api/r/<slug>/...`. The slug is the tenant key everywhere: URL, file, session, print.
2. **Tenant data is partitioned by restaurant inside one Postgres database, not schema- or DB-per-tenant.** One restaurant record holds settings, menu, tables and staff; orders are separate rows. The invariant that matters: every request resolves the slug to exactly one restaurant record, and every order row carries its restaurant. Physical layout differs from the card's wording: the store is one JSONB row per restaurant with `tables[]` nested, and docs/backend/01-menu-key.md §2 records that orders carry no `restaurant_id` while README says Postgres keeps one row per order. Column name and existence UNVERIFIED (settle with `grep -n "restaurant_id" server.js` on a shell-enabled box).
3. **Diner access: the QR `table_key` is the only credential a diner holds.** The guest link is the credential: `/r/<slug>/guest?table=<id>&k=<key>`; the QR image is `/qr?r=<slug>&table=<id>`. Tables created before keys existed still order without `k` (server.js:1025 path, README), and rotating a key kills the printed card by design (public/admin.html, "the printed one stops working"). Blockers #7 (menu JSON ignores the key) and #8 (QRs failing) sit inside this decision; the menu is public and unauthenticated by design today, which is a product decision for the owner, not an isolation break.
4. **Staff access: username and password per restaurant, scrypt-hashed, session signed for one restaurant and one account.** Cookie `qr_staff_<slug>` carries the slug inside the signature, so relabelling it fails 401 (tests/tenants.test.mjs, "a manager session only works for its own restaurant"). Roles are exactly manager and kitchen. The admin surface requires manager (`ensureStaff({ roles: ['manager'] })`, public/admin.html); the manager creates the single kitchen login, username `kitchen`. Superadmin is a separate cookie and is never a restaurant session.

## Alternatives rejected

- **Schema-per-tenant or DB-per-tenant.** At 5 to 50 tenants the migrations, backups, restores and connection pools multiply per tenant while the isolation benefit is theoretical, since we do not have a tenant who pays for regulatory separation. Reversible later for a single enterprise tenant; not now.
- **Subdomain per tenant** (`lagosgrill.chopdesk.com`). Needs DNS and a TLS certificate per signup, adds a step to onboarding, and changes the QR payload shape, so every printed card encodes a different origin than `/r/<slug>`.
- **Unkeyed menu** (`/api/r/<slug>/menu` with no table key), per docs/backend/01-menu-key.md. It makes the table QR decorative and leaves the diner URL guessable table to table.

## Why

The slug keeps one code path for every tenant: one route pattern, one session format, one backup, one restore, one thing to test. It also survives the deployment shape, since `api/[...path].js` forwards everything to server.js and the pages are static rewrites. Keys and slugs are cheap to rotate at the platform end, which is the right place to hold risk while isolation is unproven.

## What would change my mind

A tenant that needs contractual separation, data residency, or a per-tenant backup restore; evidence of a real cross-tenant read from card k4bb63be8b5a6; or Postgres contention past roughly 300 active restaurants on one instance. Any of those moves decision 2 to schema-per-tenant first, DB-per-tenant only with money attached.

## Cost of reversing

Reversing decision 1 is physical. Every printed card encodes `/r/<slug>`, so a slug rename is a reprint: a 10-table restaurant reprinting A6 cards as a fresh small job is around ₦15,000 to ₦30,000 total, roughly ₦1,500 to ₦3,000 per table, using a Lagos printer's published guide (business cards from ₦15,000 per unit; 500 A5 flyers from ₦45,000, about ₦90 each, abidexproprintz.com, 6 Aug 2026). Tables in the test tenants run 4 and 6, so call a typical tenant 8 to 20 cards. The restaurant prints and laminates its own cards (public/admin.html: "Print the cards and place one on every table"), so today a platform-initiated rename sends that bill to the tenant. Rule: the slug is immutable once a card is printed; if we must rename, we print and we pay. Indexed-URL cost is small because diner pages are noindex and robots.txt disallows `/r/`; WhatsApp bookmarks staff keep are the real inbound loss.

## What I could not verify

- Route handlers in server.js: my read stops in the startup and seed block, so handler behaviour, the `restaurant_id` question and the `/api/r/` arms are UNVERIFIED. One grep on a shell-enabled box settles it: `grep -n "api/r/" server.js`.
- Whether production runs the Vercel rewrites at all (the Dockerfile does not copy vercel.json, per docs/frontend/04-pricing-route.md), so no live page could be checked; all of chopdesk.propertypadi.com is approval-gated.
- No cross-tenant call has been executed by anyone; the leak test does not exist yet.
- The reprint figure is an estimate from one printer's published guide, not a quote, and no sticker or table-tent price could be sourced.

---

## Addendum 2026-12-15 (Talaria, on the owner's standing instruction — shell-enabled box)

Three of the four "could not verify" lines above are now settled from source and the live site; the UNPROVEN banner is answered by the second addendum below (suite on main, CI green); the public menu read stays the owner's open decision.

- **`restaurant_id` question settled: it does not exist.** `grep -c restaurant_id server.js api/[...path].js` returns 0 and 0. Orders carry the tenant in the `slug` column (`orders(slug TEXT, id TEXT, seq INTEGER, data JSONB, updated_at, PRIMARY KEY(slug, id))`, server.js:230-236), matching the test header's "menu items carry no `restaurant_id`". See ADR 0002 decision 3 for the full schema.
- **Deployment shape settled: production is the Docker Compose stack, not Vercel rewrites** (ADR 0002 decision 2). Live 2026-12-15: `/pricing` 200 with server.js headers, `/sitemap.xml` per-request with today's lastmod. Decision 1's URL shapes hold; the `vercel.json` rewrites are a shim only.
- **Handler behaviour read.** `serveStatic` (server.js:1430-1480) maps `/r/<slug>` to `<page>.html` only when the slug resolves; `/api/r/` arms live in `handleRestaurantApi` (server.js:1045+) and every one resolves `restaurant` from the path slug before touching data. `tests/tenants.test.mjs` covers cross-tenant sessions, orders/tickets/assist isolation and other-tenant menu invisibility in CI; `tests/hardening.test.mjs` covers diner-visit isolation and table-key retirement. Whether those cases match all nine calls in the banner one-for-one has NOT been checked here — that is Ada's card, and it remains open.
- **Still open from the banner:** the leak test as a nine-call suite, the keyed-menu product decision (decision 3 / plan step 13), and the reprint price is still an estimate.

## Addendum 2026-12-15b (Talaria) — the leak suite exists and passes in CI

`tests/cross-tenant-leak.test.mjs` is on main (PR #14, 10cd726) and runs in `npm test` (CI job `test`, both shards green). It seeds two tenants (`lekki-island-kitchen`, `maitama-grill`), each with 3 tables, a dish, an `ORD-1` on table 1 under the SAME idempotency key, and one open assist call, then attacks A from B's side. Against the nine calls in the banner:

1. **B's key on A's table id** — `POST /orders`, `POST /assist`, guest `GET /orders`, `GET /table-events`: 400; `GET /table`: 404. Nothing written.
2. **No key** — same routes with `k` omitted: 400/404.
3. **A's cookie on B's routes** — 401 `AUTH_REQUIRED` on every staff read/write route (orders list/scope=open/single/patch/confirm-payment, assist list/done, tables list/add/delete/rotate-key/close, settings, account GET/PATCH, kitchen password, menu POST/PATCH/availability/delete/photo, events). A is asserted byte-identical afterwards (tables, keys, order state, assist, name, settings, menu, logins). **The menu read is the exception**: `GET /menu` is public by slug by design today (decision 3, owner's open choice), and the keyed-menu cases live in `tests/menu-key-isolation.test.mjs`, which is NOT in `npm test` (`npm run test:menu-key` runs it alone).
4. **Order ids collide, not leak** — both tenants' first order is `ORD-1`; own cookie sees own order; B's manager confirming payment on `ORD-1` leaves A's awaiting collection; the shared idempotency key does not dedupe across tenants; invoice/receipt tokens are tenant-scoped (403 on the other tenant or a swapped token).
5. **`PATCH /menu/<A dish>/availability` with B's cookie** — 401; dish still available.
6. **`POST /tables/<id>/rotate-key`, `DELETE /tables/<id>` with B's cookie** — 401; A's keys unchanged.
7. **Re-labelled cookie** (`_lekki-island-kitchen` → `_maitama-grill`, own A signature): 401.
8. **`GET /events` with B's cookie on A** — 401 handshake, no stream.
9. **Slug variants** — `Lekki-Island-Kitchen`, `LEKKI-ISLAND-KITCHEN`, `%2d`, `%2F` trailing, trailing `-`/`-x`, `_` spelling: 404 on API and `/r/<slug>` pages.

What the banner still does not cover: the public menu read (decision 3), and whether the live deployment behaves as the suite does — that is the same `server.js`, so CI is the proof until a live probe is wanted. The reprint price is still an estimate.
