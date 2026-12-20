# ChopCue: multi-restaurant QR ordering

Any number of restaurants can use the platform. Each restaurant signs up, gets its
own address (`/r/<name>`), menu, tables, QR codes and staff logins, and runs its own
kitchen display and admin dashboard. Guests scan a table code, place an order, a waiter collects
payment in person, and orders appear live on that restaurant's kitchen display.
See [SPEC.md](SPEC.md) for scope, flows and acceptance checks.

## Run

```bash
npm install   # optional: enables QR images for table cards (app works without it)
npm start     # http://localhost:3000
```

Open http://localhost:3000 and **create a restaurant** (`/signup`). The platform
starts empty — there is no demo restaurant and there are no default logins.

| Surface | URL |
|---|---|
| Platform home | `/` |
| Create a restaurant | `/signup` |
| Restaurant overview | `/r/<slug>` |
| Guest ordering | `/r/<slug>/guest?table=5` |
| Kitchen display | `/r/<slug>/kitchen` |
| Admin dashboard | `/r/<slug>/admin` |

- **Tenancy.** Menu, tables, orders, settings, assistance requests and staff accounts
  all belong to one restaurant. A staff session is signed for one restaurant only, so
  signing in to one never opens another. Order numbers start at `ORD-1001` per restaurant.
- **Signing up.** Choose a name, address, manager username and password (8+ characters),
  the number of tables, and optionally a kitchen-screen password. Passwords are stored
  as salted scrypt hashes. Managers edit the menu (add, edit, remove dishes, mark sold
  out), add or remove tables, rename the restaurant and set surcharges. Kitchen staff
  run orders and assistance requests. A manager can also open the kitchen screen.
- **Super admin.** Set `SUPERADMIN_USER` and open `/superadmin`: one platform login (its own
  cookie, never a restaurant session) that sees every restaurant, order and collected total, the
  server's memory use, confirms collections, resets any staff password, and deletes restaurants
  (type-the-address confirmation). Unset = disabled. **Don't keep a plaintext password in the
  environment, and turn on a second factor:** run `node scripts/superadmin-setup.mjs` (it asks for a
  password, hides what you type, and prints a `SUPERADMIN_PASSWORD_HASH` plus a
  `SUPERADMIN_TOTP_SECRET` with a QR code for Google Authenticator, 1Password, Authy and similar).
  Put both in the environment, delete `SUPERADMIN_PASSWORD`, redeploy. Sign-in then asks for the
  6-digit code after the password; a code works once. A malformed hash or secret stops the app from
  starting rather than quietly weakening sign-in. (`SUPERADMIN_PASSWORD` still works but logs a
  warning in production.) Rotating the hash or secret signs the super admin out everywhere. On a
  Dokploy box without Node installed, run the script with `docker compose exec app node scripts/superadmin-setup.mjs`.
  **Forgotten super admin password.** Set `SUPERADMIN_EMAIL` (plus `SMTP_URL` and `PUBLIC_BASE_URL`, as for
  staff reset) and `/superadmin` shows "Forgot your password?". It emails that address a link that works for
  1 hour and once only; with a second factor set up, the reset page also asks for a code from the
  authenticator app, so a hijacked inbox alone cannot take over (without a second factor the inbox is the
  only protection, and the server warns about that in production). The new password (12+ characters) is
  stored as a hash in the database (`platform` table) or `DATA_DIR/platform.json`, ends every super admin
  session and sends a "password changed" notice. It applies only while the environment's credential is
  unchanged: setting a new `SUPERADMIN_PASSWORD_HASH` and redeploying always overrides it, which is also
  the way back in if you lose the authenticator or the inbox.
- **Password recovery.** A manager can add an email at sign-up or under "Your account" in admin, and
  change their password or the kitchen login there (the current password is required to change the
  email or password). "Forgot your password?" on the log-in page then emails a link that works for
  1 hour and once only (using it, changing the password, or changing the email kills it; it carries
  the token after `#`, so it never reaches a server log or referrer). The reply is the same whether or
  not the account exists, and requests are limited per address (6/hour) and per account (3/hour).
  Resetting also ends every other session, and the owner gets a "your password was changed" email.
  Links are built from `PUBLIC_BASE_URL`, never from the request's Host header. It needs outgoing
  email: set `SMTP_URL` (for example `smtps://user:password@smtp.example.com:465`) and optionally
  `MAIL_FROM` (`ChopCue <no-reply@yourdomain>`). Without `SMTP_URL` the log-in page tells people to
  ask their manager or the operator instead. Kitchen logins have no email: the manager sets a new
  kitchen password in admin. The super admin can still reset any staff password.
  **Email setup (`SMTP_URL`).** The value is a standard URL: `smtp(s)://USER:PASSWORD@HOST:PORT`. Put special
  characters in the user or password in percent-encoding (`@` is `%40`, `:` is `%3A`, `/` is `%2F`, `$` is `%24`).
  - Port 465, implicit TLS: `smtps://USER:PASSWORD@smtp.example.com:465` (the usual choice).
  - Port 587, STARTTLS: `smtp://USER:PASSWORD@smtp.example.com:587`. Add `?requireTLS=true` so it never falls back to
    plain text: `smtp://USER:PASSWORD@smtp.example.com:587?requireTLS=true`.
  - Set `PUBLIC_BASE_URL=https://chopcue.com.ng` (links in the email) and, if your provider insists the sender is a
    verified address, `MAIL_FROM='ChopCue <no-reply@chopcue.com.ng>'` (that is also the default). In Dokploy put these
    in the Environment tab; `SMTP_URL` holds a password, so never commit it.
  - A wrong host or password is logged as a `mail failed` line and the guest still gets the same reply (so the
    form never reveals whether an account exists); look in the app logs if no mail arrives.
  - **Resend** (chosen provider option): host `smtp.resend.com`, user is the literal word `resend`, password is a Resend
    API key (`re_...`, create one under API Keys with "Sending access"). Use
    `SMTP_URL=smtps://resend:re_YOURKEY@smtp.resend.com:465` (implicit TLS; port 587 with `smtp://` and `?requireTLS=true`
    also works). Then verify the domain: Resend dashboard, Domains, Add `chopcue.com.ng`, and add the DNS records it lists at
    your DNS host: a DKIM `TXT` record (`resend._domainkey`) and the SPF records (an `MX` and a `TXT` on its `send` subdomain).
    Wait until the domain shows "Verified" before relying on mail; unverified, Resend only delivers from its test sender.
    `MAIL_FROM` must then be an address on that domain: `MAIL_FROM='ChopCue <no-reply@chopcue.com.ng>'`.
  - **Brevo**: host `smtp-relay.brevo.com`, port 587 (STARTTLS) or 465 (TLS). The user is the **SMTP login** shown on
    Brevo's SMTP & API page (not your account email and not the host name) and the password is an **SMTP key** (not an API
    key). Use `SMTP_URL=smtp://LOGIN:SMTPKEY@smtp-relay.brevo.com:587?requireTLS=true`, percent-encoding any `@` in the
    login as `%40`. Authenticate the domain under Senders, Domains & Dedicated IPs: add `chopcue.com.ng`, then at your DNS
    host add the Brevo verification `TXT` code, the DKIM record(s) Brevo shows (one `TXT` or two `CNAME`, depending on the
    account) and a DMARC `TXT` (`_dmarc`, for example `v=DMARC1; p=none; rua=mailto:you@chopcue.com.ng`). DNS changes can take
    up to 24 to 48 hours. A "sender is not valid" error from Brevo means the domain or sender is not authenticated yet.
  - DNS records are shown by the provider for your account; copy them exactly, do not guess them. Both providers also
    want an SPF/DKIM pass before Gmail and Yahoo accept bulk-looking mail, which is why the domain step is not optional.
  - **Check it locally** with a catcher such as [Mailpit](https://mailpit.axllent.org) (`docker run -p 8025:8025 -p 1025:1025 axllent/mailpit`),
    then `SMTP_URL=smtp://127.0.0.1:1025 PUBLIC_BASE_URL=http://localhost:3000 npm start`, add an email under
    "Your account", use "Forgot your password?" and read the mail at http://localhost:8025.
    `tests/smtp-recovery.test.mjs` does the same against a built-in SMTP server (with AUTH and an encoded password)
    and follows the emailed link to a new password.
- **No default accounts.** Every login is created at signup for that restaurant only.
  The pre-launch demo tenant (`the-corner-table`) is deleted automatically on boot.
- **Payments.** There is no payment in the app: a waiter collects the money in
  person, any staff member confirms collection in admin or the kitchen display,
  and only then can the guest open that order's invoice and receipt (printable
  pages, saveable as PDF) from their order on the guest page.
- **Currency.** Every amount (menu, basket, bills, invoices, receipts) is Nigerian naira (NGN, `₦`); invoices and receipts say so next to the total.
- **Service charge.** Optional and **0% by default** (it was a silent 1.5% "card
  surcharge" before, though the app takes no card payments; restaurants still on exactly
  that old default are reset to 0 once on boot). Managers can set it in admin, and it is
  itemised as "Service charge" on the guest basket and bills.
- **Table QR codes are secret.** Each table has its own key, printed inside its QR code
  (`/r/<slug>/guest?table=5&k=KEY`). Guests need it to order, call staff, watch their
  order or see their bill, so someone who only knows a restaurant and a table number
  cannot. Only a signed-in manager can fetch the QR images (`/qr`), because they carry
  the key. A manager can issue a new code per table ("New QR": the printed card stops
  working) or "Clear table" (the next diner starts with an empty order list and bill).
  Tables created before keys existed have none and keep working until a manager clicks
  "Secure QR" on them and reprints the card.
- **A table's visit.** Guests only see the orders of the table's current visit, which
  ends when the table is cleared, sits idle for 2 hours, or passes 12 hours. A guest
  never sees a previous diner's orders or bill. Invoice and receipt links carry the
  order's own private token, and order lookup by number is staff-only.
- **Abuse limits** on the public endpoints: 6 orders per table per 10 minutes, 30 per
  address per hour, 15 unfinished orders per table, 40 lines / 200 portions per order,
  one open staff call per table. Sign-ups default to 5 per address per hour
  (`SIGNUP_PER_HOUR`).
- **Sessions** are bound to the account they were issued for: resetting a password,
  or deleting and re-registering an address, ends every old session. (Sessions issued
  before this change stop working once, so staff sign in again after the upgrade.)
- **Sign-in lockout.** Besides the per-address limit (8 wrong passwords per address per
  5 minutes), an account locks for 15 minutes after 10 wrong passwords from any addresses
  (`LOGIN_MAX_FAILS`, `LOGIN_LOCK_MS`), so a botnet cannot guess one manager's password.
  While locked even the right password is refused, and unknown usernames lock the same way,
  so the reply never reveals whether an account exists. The platform login behaves the same.
  A browser that has signed in to an account before holds a signed "known device" cookie (90
  days) for it, and the lockout does not apply to that browser (the password is still checked),
  so someone who only knows a username cannot lock the real user out of their own device.
  A new device that hits a lock waits it out; restarting the app clears all locks.
- **Cross-site protection.** State-changing API calls (anything but GET) are refused with 403
  when the browser says they came from another site: `Sec-Fetch-Site` other than
  `same-origin`/`none`, or an `Origin` that is not this site (or `PUBLIC_BASE_URL`). This
  matters because other subdomains of the same domain count as "same site" for cookies.
  curl and other tools that send neither header are unaffected.
- **Guest basket recovery.** A dish that is sold out or deleted while it sits in a guest's
  basket is removed for them (with a notice) and the rest of the basket is priced again; any
  other pricing problem shows the basket with Remove buttons instead of leaving the guest stuck.
  An empty menu says so instead of "no dishes match".
- **Accessibility.** Every page passes an automated axe-core run (WCAG 2.2 AA and best practices,
  13 page states including dialogs on phone and desktop): sufficient contrast, labelled controls,
  landmarks, one `h1` per page, a skip link on the home page, keyboard access to scrolling regions.
  This does not replace testing with a screen reader and on real phones.
- **Live feeds follow access.** A staff screen's feed is re-checked every 20 seconds and
  closed when the session expires or is revoked. Resetting a staff password, replacing a
  table's QR code, removing a table or deleting a restaurant closes the affected feeds at once.
- In production (`NODE_ENV=production`) the server refuses to start without
  `SESSION_SECRET` and `PUBLIC_BASE_URL`.
- **Transport.** Static files and JSON replies over 1 KB are brotli/gzip compressed;
  pages revalidate with an ETag (so a deploy shows at once), CSS/JS are cached for
  10 minutes and fonts for 30 days. A diner's first page load is about 130 KB and a
  repeat visit is close to nothing. Staff screens refresh on live events, with a slow
  safety poll (60 s admin, 30 s kitchen) that pauses while the tab is hidden. The server
  keeps idle connections open for 65 s (`KEEP_ALIVE_MS`) so Traefik/nginx never reuse a
  connection Node has already closed.
- **Headers.** Every response sends a Content-Security-Policy (same-origin only, no
  framing), `X-Frame-Options`, `nosniff`, a same-origin referrer policy and a
  permissions policy, plus HSTS when the request came in over https. Restaurant pages,
  staff screens and the API are marked `noindex`, and `/robots.txt` keeps them out of search.
- **Live connections** are capped: `STREAMS_PER_IP_RESTAURANT` (default 300, since a
  restaurant's guests share one Wi-Fi address), `STREAMS_PER_IP` (600) and `MAX_STREAMS` (5000).
- **Logs and crashes.** In production every request is logged as one JSON line on stdout (time, id, method,
  path, status, duration, client address, restaurant); the query string is never logged because it carries table
  keys and invoice tokens, and `/health` is skipped. Each response has an `X-Request-Id` header that matches its
  log line (`LOG_REQUESTS=0` turns logging off). An uncaught exception or unhandled rejection is logged as a
  `fatal` line, pending writes are saved, and the process exits with code 1 so Docker restarts it. Clients get
  30 s to send a whole request (`REQUEST_TIMEOUT_MS`).
- **Times on invoices and receipts** are printed in `APP_TIMEZONE` (default `Africa/Lagos`),
  not the server's clock.
- Data persists to Postgres when `DATABASE_URL` is set, otherwise to
  `data/store.json` (override the folder with `DATA_DIR`). A store from the
  single-restaurant version is upgraded in place under its own name.
- **Order archiving (Postgres only).** Memory only holds orders still in play. A finished order that is
  paid (or cancelled) and untouched for `ARCHIVE_AFTER_DAYS` (default 14, minimum 1, `0` = off) is dropped
  from memory every 30 minutes and is not loaded at boot, but stays in the database: admin "Load older
  orders" pages back through it, staff can open it, and the guest's receipt link still works. Archived
  orders are read-only (an edit gets a 409 saying why), unpaid orders are never archived, and the restaurant
  and platform totals still include them. The super admin screen shows memory use, orders in memory and
  archived, and in production a `stats` line is logged every 5 minutes (a `warn` above `MEMORY_WARN_MB`,
  default 700: set it to about 70% of the container's memory limit). The JSON file store never archives.
- **Staff order lists are paged.** The kitchen loads only unfinished orders; admin loads
  unfinished orders plus the last 24 hours and has a "Load older orders" button.

## Plans and billing (Paystack)

Pricing is **provisional** (see `/Users/ayokhm/OpenBot/Shared/chopcue/pricing.md`), so every number is config, not code. Defaults: Starter ₦10,000/month (up to 10 tables), Standard ₦15,000 (30), Large ₦30,000 (80); a year costs 10 months. Same features on every plan. New restaurants get a 14-day trial on the Standard limits, no card.

| Env var | Default | Meaning |
|---|---|---|
| `PAYSTACK_SECRET_KEY` | unset | Unset = online payment off (trial and superadmin controls still work). Use an `sk_test_` key. An `sk_live_` key is refused unless `PAYSTACK_ALLOW_LIVE=1`. |
| `BILLING_PLANS` | built-in three | JSON `[{"id","name","tables","monthly","annual"}]` in naira. `annual` defaults to 10 × monthly. |
| `TRIAL_DAYS` / `TRIAL_PLAN` | 14 / `standard` | Trial length and the plan whose table limit it uses. |
| `GRACE_DAYS` | 7 | Days after the paid period ends when guests can still order. |
| `RETENTION_DAYS` | 90 | How long data is kept after a lapse. **Reported only; nothing is deleted yet.** |
| `BILLING_ENFORCE` | on | `0` turns off locking and the table cap. |

**Life cycle:** trial → (pay) active → period ends → 7 days grace → locked. When locked, guests get "ordering paused" (`403 ORDERING_PAUSED`; `GET /api/r/<slug>/` and `/menu` return `ordering:false`). The manager's admin, menu and orders stay open and nothing is deleted. Paying turns ordering back on at once. Tables over the plan limit are refused with `402 PLAN_LIMIT`. Restaurants that existed before billing get a fresh trial the first time the new version boots.

**Paying:** the manager opens `/r/<slug>/billing`, picks a plan (monthly or annual) and is sent to Paystack's hosted page (card or bank transfer; card details never touch this server). One payment covers one period. Auto-renewal is not built; reminders go by email 7 and 2 days before the trial ends and 3 days before renewal, and when grace starts and ends.

**Webhook:** in the Paystack dashboard (Settings → API Keys & Webhooks) set the webhook URL to `https://chopcue.com.ng/api/paystack/webhook`. Calls are checked with HMAC-SHA512 of the raw body (`x-paystack-signature`) and a payment counts once per reference, so retries and the return page cannot double-pay. The amount, currency and reference must match a checkout this server started. The keys go in the environment only.

**Superadmin:** `/superadmin/billing` lists every restaurant with its status and can change the plan, extend a trial, mark a restaurant paid (manual payment) or give a free pass. API: `GET/POST /api/superadmin/restaurants/<slug>/billing`. The overview also shows status counts.

**Testing without keys:** `npm test` runs a mock Paystack server (`PAYSTACK_API_BASE`, ignored in production) and signs webhooks itself, so nothing real is called.

## Legal pages

`/privacy` (Privacy Policy) and `/terms` (Terms of Service) are public, indexable, and linked from the home
footer, sign-up, log-in, the restaurant page and the guest ordering page. Sign-up says that creating a restaurant
means agreeing to them. The operator name, contact email and "last updated" date live in one place,
[public/legal.js](public/legal.js): **set `email` before launch**. Bump `updated` whenever either page changes.
They describe the app as built (what is stored, the cookies it sets, how long data is kept), so update them if
you add analytics, payments, email or SMS. Have a lawyer review them before real restaurants rely on them.

## Deploy on Dokploy (recommended)

The app ships a [Dockerfile](Dockerfile) and [docker-compose.yml](docker-compose.yml). Data lives in **Postgres** (a small JSONB row per restaurant for settings, menu, tables and staff, plus **one row per order**, so a new order is a single tiny write however much history exists): the compose file runs a `db` service on the `orderqr-db-data` volume, the app connects via `DATABASE_URL`, and `GET /health` backs the container healthcheck. On first boot an empty database imports the legacy `data/store.json` once (from the kept `orderqr-data` volume); after that Postgres is the source of truth. Without `DATABASE_URL` (local dev, tests, Vercel) the app falls back to the JSON file store. An older database that kept orders inside the restaurant row is upgraded automatically on boot.

**Run one instance, on purpose.** The app keeps its working data in memory and writes changes through, so it holds a Postgres advisory lock: a second instance on the same database waits (and does not serve) until the first stops, instead of overwriting its data. A rolling deploy therefore hands over cleanly. The sign-in limits, lockouts, order rate limits and live-screen connections also live in that process, which is fine for one instance and is the reason a second one cannot simply be switched on. One Node process comfortably serves hundreds of restaurants at this app's request sizes (archiving keeps its memory flat); if you ever need to scale beyond that, the work is to move reads to Postgres queries and the counters to a shared store, not to add replicas. If the database connection drops, the app exits and Docker's `restart: unless-stopped` brings it back once Postgres is up; a write that fails is answered with a 503 (never reported as success), kept, and retried every few seconds, and `/health` returns 503 while the database is unreachable. On `docker stop` / redeploy the app finishes pending writes, releases the lock and exits in under a second.

**Backups (required before real restaurants use it).** Nothing backs the database up by default. In Dokploy enable scheduled backups for the Postgres service (or schedule `pg_dump -Fc` from the host to storage off the server), and test a restore once. The `orderqr-db-data` volume is the only copy of the data. (The volume, database and user keep their old `orderqr` names after the ChopCue rename on purpose: renaming a Docker volume creates an empty one and the data would look lost.)

**Option A — Compose (full setup):** in Dokploy create a **Compose** service from this repo (`docker-compose.yml`), then under **Domains** add your domain for service `app`, port `3000`, HTTPS on. Set the variables from [.env.example](.env.example) in the **Environment** tab — `SESSION_SECRET` and `POSTGRES_PASSWORD` are required (letters/numbers only for the latter; it is embedded in `DATABASE_URL`), and `PUBLIC_BASE_URL` must be `https://chopcue.com.ng` before printing QR codes. Deploy; check `https://chopcue.com.ng/health` returns `{"status":"ok"}`.

**Option B — Application/Dockerfile:** create an **Application**, build type **Dockerfile**, container port `3000`, same env vars plus `DATABASE_URL` pointing at a Postgres you provision (e.g. a Dokploy database service), and mount a volume at `/app/data` if you want the one-time `store.json` import.

`TRUST_PROXY=1` is set by the image/compose: it is the number of proxy hops in front of the app (1 for Dokploy's Traefik; use 2 if Cloudflare or another proxy sits in front of Traefik too). The app takes the client address that many entries from the **right** of `X-Forwarded-For`, so a visitor cannot dodge the login and signup limits by sending a made-up header; with `TRUST_PROXY` unset the header is ignored. If the throttles ever look wrong, check this number first. Local check without Dokploy: `docker compose up -d --build` then add a temporary `ports: ["3000:3000"]` mapping (omitted by default — Dokploy itself uses host :3000 and routes via Traefik).

## Deploy on Vercel

Set `PUBLIC_BASE_URL=https://chopcue.com.ng` in the Vercel project so table QR codes always encode that production guest URL (the code falls back to the production domain on Vercel, and to the request origin for local/LAN demos).

Import the GitHub repo as-is (no build command, no framework preset). `public/`
is served statically, [vercel.json](vercel.json) maps the `/r/<slug>/...` pages and
`/signup`, and `api/[...path].js` runs the same app logic as a serverless function for
all `/api/*` calls.

**Not ready for real restaurants on Vercel yet.** Data is kept in the function's `/tmp`
(best-effort, per instance), so restaurants, menus and orders can disappear on a cold
start, and live updates are not shared between instances. Before real restaurants rely
on it, move the store to a database (e.g. Vercel Postgres / Upstash) or host the
long-lived server (`npm start`) on Render/Railway/Fly with a persistent disk.

## Test

```bash
npm test
```

GitHub Actions ([.github/workflows/test.yml](.github/workflows/test.yml)) runs the suite on Node 20 and 22
against a Postgres service on every push and pull request, so the four database tests run there too. Locally they
are skipped unless `TEST_DATABASE_URL` points at a throwaway Postgres (see the top of `tests/db.test.mjs`).

Tests start their own server on a temporary data folder, so they never touch
`data/store.json` and can be run repeatedly.
