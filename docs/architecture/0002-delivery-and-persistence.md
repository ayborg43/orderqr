# ADR 0002: Delivery shape and persistence

Status: accepted (evidence-checked 2026-12-15) · 2026-12-15 · written by Talaria on the owner's
standing instruction ("no unfinished work") to close the ADR set Segun's card k807bd6880ba2 asked for.
Not reviewed by Segun; amend or replace on his word. · card k807bd6880ba2

## Decision

1. **One Node process serves everything: pages, API, sitemap, QR images.** `server.js` exports a single
   `appHandler` (server.js:1600 `export default appHandler;`) and `npm start` runs it on `PORT`.
   `api/[...path].js` is a five-line Vercel shim that re-exports the same handler, so a Vercel
   deployment would not be a second code path. Dispatch order in `appHandler` (server.js:1558-1593):
   cross-site POST guard → `/health` → `/qr` → `/api/*` → `serveStatic`.
2. **Production is the Docker Compose stack (Dokploy), not Vercel static output.** `docker-compose.yml`
   builds `Dockerfile`, exposes :3000 to Traefik, and runs Postgres 17 (`db`) with a healthcheck.
   Verified live 2026-12-15: `curl -D - https://chopdesk.propertypadi.com/pricing` returns 200 with
   server.js's own headers (`content-security-policy`, `etag: "yn5ZY4qC1o3XG1T9HlmY"`, `x-request-id`,
   `strict-transport-security`), and `/sitemap.xml` is generated per request with
   `lastmod 2026-12-15`. A static Vercel deployment could not produce either.
3. **Postgres when `DATABASE_URL` is set; a JSON file otherwise.** server.js:15-16 puts the store in
   `DATA_DIR/store.json` (`/tmp/orderqr-data` under Vercel, `data/` locally). With `DATABASE_URL`
   the schema is four tables (server.js:228-238):
   - `restaurants(slug TEXT PRIMARY KEY, data JSONB, updated_at)` — one row per tenant; settings, menu,
     tables and staff live inside `data`.
   - `orders(slug TEXT, id TEXT, seq INTEGER, data JSONB, updated_at, PRIMARY KEY(slug, id))` — one
     row per order. **There is no `restaurant_id` column and no `restaurant_id` field anywhere**:
     `grep -c restaurant_id server.js api/[...path].js` → 0 and 0. Tenant identity on an order is the
     `slug` column. (Settles ADR 0001 decision 2 and the test header in
     tests/menu-key-isolation.test.mjs:51, which already says "menu items carry no restaurant_id".)
   - `platform(...)` — the super-admin record (fallback file `DATA_DIR/platform.json`, mode 0600).
   - `photos(slug, id, mime, data BYTEA)` — dish photos; the file store writes one file per dish
     under `DATA_DIR/photos/<slug>/` instead.
   The JSON file is imported into an empty database once on boot (server.js:254-260), then discarded
   as truth: `orderqr-data` volume is kept for that single import.
4. **Finished orders leave memory, not the database.** `ARCHIVE_AFTER_DAYS` (default 14, `0` off;
   server.js:122-126) drops old finished-and-paid or cancelled orders from the in-memory restaurant
   record; they stay readable from Postgres (server.js:150-151) and guests can still open their
   receipt. Unpaid orders are never archived. The JSON-file store never archives.
5. **Backup is `scripts/backup.sh`, restore is `scripts/restore-test.sh`.** The backup dumps Postgres
   with `pg_dump -Fc` into `backups/chopdesk-<stamp>.dump` (inside compose, or via `DATABASE_URL`),
   refuses an empty file, keeps 14 days. The restore test restores the newest dump into a scratch
   database and compares row counts. **It is wired to a schedule, not to CI**: a CI job for it is
   blocked on the GitHub token scope (`workflow` is not granted; see
   docs/status/kill-list-2026-12-15.md). Running it is an operator step on the host today.
6. **Pages are an allow-list, not a directory listing.** `serveStatic` (server.js:1430-1473) maps
   `/r/<slug>(/guest|/kitchen|/admin|/reset)?` to `<page>.html` only for a slug that exists, and maps
   only `/signup`, `/login`, `/pricing`, `/superadmin`, `/privacy`, `/terms` as bare top-level pages.
   Anything else 404s with an HTML page. `public/robots.txt` and `SITEMAP_PAGES` (server.js:1500-1511)
   are kept in step: `/r/`, `/api/`, `/superadmin`, `/qr` are disallowed and never listed.

## Alternatives rejected

- **Vercel-only (static `public/` + one serverless function).** The store would sit in `/tmp`
  (server.js:15) and be lost on every cold start, and the QR renderer depends on an optional
  `qrcode` package. Vercel stays a supported shim, not the deployment of record.
- **SQLite or a JSON file in production.** The file store rewrites the whole document per save
  (`saveStore`, server.js:380) and cannot page archived orders; Postgres gives per-order rows and
  the only restore path we have been able to test.
- **A second service for static pages (CDN origin).** The pages need server-rendered head tags and
  the per-request sitemap; a second origin would drift from the allow-list.

## Why

One process means one thing to deploy, restart, back up and test, and it is what is actually live.
The slug column keeps every query scoped by the same tenant key used in the URL (ADR 0001), and
archiving keeps memory bounded at one paid restaurant's worth of open orders per tenant.

## What would change my mind

Memory pressure past `MEMORY_WARN_MB` with few open orders; a tenant asking for data residency or a
per-tenant restore; or Vercel becoming the deployment of record, which forces the store off `/tmp`
first.

## What I could not verify

- The running container's env (`DATABASE_URL` present?) cannot be read from this box. The live
  headers prove server.js is serving; that Postgres is connected is inferred from the compose file,
  not observed.
- No restore has been executed here: `pg_restore` needs a database this box has no network path to.
