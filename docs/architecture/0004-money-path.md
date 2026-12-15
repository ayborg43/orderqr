# ADR 0004: The money path — prices, totals, and no payment integration

Status: accepted (evidence-checked 2026-12-15) · 2026-12-15 · written by Talaria on the owner's
standing instruction to close the ADR set; amend on Segun's word. · card k807bd6880ba2

## Decision

1. **Chopdesk takes no money. The guest pays the restaurant in person; the app only records the
   bill and the fact that it was collected.** Stated in server.js:465-468, `SPEC.md`, `README.md`,
   `/terms` §1 and `public/pricing.html`. There is no payment processor in the tree:
   `grep -in "paystack\|commission" server.js` returns nothing, and no other file calls a payment
   API. Pricing is ₦0/month forever, no setup fee, no per-order fee (owner decision 2026-12-12,
   docs/status/note-free-pricing-2026-12-12.md) — so there is no Chopdesk revenue to collect either.
2. **Money is computed server-side, never trusted from the client.** `priceOrder(rest, rawItems)`
   (server.js:434-463) looks up each `menuItemId` in the tenant's own menu, rejects unknown dishes
   and sold-out dishes, clamps quantity 1-20 per line, caps a basket at 40 lines and 200 units, adds
   each chosen modifier's `delta` to the unit price, then:
   - `lineTotal = money(unit * qty)`, `subtotal = money(sum(lineTotal))`;
   - optional `service charge (cardSurchargePct%)` and, when `holidayMode` is on, `public holiday
     surcharge (holidaySurchargePct%)`, each `money(subtotal * pct / 100)`;
   - `total = money(subtotal + sum(amounts))`.
   `money(n) = Math.round(n * 100) / 100` (server.js:51) — every figure is truncated to kobo at each
   step. Currency is Naira throughout: `₦` + `toLocaleString('en-NG')` (public/ui.js:35, whole naira
   without kobo; server.js:696 documents with two decimals). App time zone defaults to
   `Africa/Lagos` (server.js:694).
3. **Surcharges are the restaurant's own, and default off.** `defaultSettings()` (server.js:59):
   `cardSurchargePct: 0`, `holidaySurchargePct: 10`, `holidayMode: false`. The old 1.5% "card
   surcharge" default is migrated to 0 on load (server.js:361-364) because the app takes no cards.
   Both percentages are validated 0-100 on save (server.js:1384-1388). The field name
   `cardSurchargePct` is legacy; the UI labels it "Service charge".
4. **Order states: `awaiting-collection` → `paid` (manual).** A new order is created with
   `payment: { state: "awaiting-collection" }` (server.js:1182). Staff (any role) confirm collection
   at `POST /api/r/<slug>/orders/<id>/confirm-payment` (server.js:1244-1247); the platform super
   admin can do the same as an override, recorded as `confirmedBy: "superadmin:<user>"`
   (server.js:912-918). Older states are normalised on load: `pay-at-counter` →
   `awaiting-collection`, `paid-demo` → `paid` with `method: "manual"` (server.js:367-370).
   Archiving skips unpaid orders so nothing awaiting collection disappears (server.js:128, 130).
5. **The invoice and receipt are locked behind a per-order token.** `GET /api/r/<slug>/orders/<id>/(invoice|receipt)?t=<token>`
   (server.js:1257-1262) serves an HTML document only when `t` matches the order's `token` by
   constant-time compare; otherwise a locked page. The document is `Cache-Control: private, no-store`,
   and `Referrer-Policy: same-origin` on every response keeps that token from leaking to any other
   site (server.js:1470). `/terms` §3 backs the free promise: if a price is ever introduced it is
   told before it applies and a restaurant may stop rather than pay.

## Alternatives rejected

- **Paystack or card payment in-app** (the original OrderQR pitch). It needs a processor account
  under the operator's name, KYC, webhooks, refunds and dispute handling — a business decision the
  owner has not taken, and the pilot price behind it was withdrawn. Manual collection ships today.
- **Client-side totals or client-supplied prices.** Would let anyone set their own total; the basket
  is re-priced from the menu on every order instead.
- **Floating naira everywhere.** Rounding drift on totals and ledger confusion; values are rounded
  to kobo at every step and formatted for display only.

## Why

Manual collection lets a restaurant start with no merchant setup, which is what a free product
promising "no payment integration to set up" has to deliver. Server-side pricing keeps the
restaurant's bill correct without any hardware. The token keeps a guest's order details private
without an account.

## What would change my mind

The owner deciding to monetise: the first revenue feature is a platform fee on orders, and that
needs a fee column on the order row, a totals rule (fee added before or after surcharges), and a
processor — all of which this ADR would be rewritten to cover.

## What I could not verify

- A live payment confirmation was not exercised (it needs a restaurant sign-in, and no tenant was
  touched from this box). The route behaviour is read from source; `tests/hardening.test.mjs` covers the
  token lock and `tests/hardening.test.mjs`/`tests/db.test.mjs` cover manual confirmation in CI.
- Whether any processed-by-third-party fee exists on the host outside the repo (e.g. a reverse proxy
  fee) — not observable from here.
