# Decision: Chopdesk is free — no pilot price, no payment integration

**Date:** Sat 12 Dec 2026 · **Decided by:** Ayobamidele (owner)

## What changed

The pilot price is withdrawn. Chopdesk is offered at **₦0: no monthly fee, no setup fee, no per-order
fee and no commission**, and **no payment integration** (no Paystack, no card, nothing charged
automatically). Restaurants sign up and use the whole product for free while we grow.

`public/pricing.html` now says this in the page title, every meta/OG description, the plan card
(₦0 / "per month, forever · no card required · no trial to expire"), the "How it works" section and
the pricing FAQ. The pilot wording (₦5,000/month, VAT inclusive, first month free), the Paystack
section and the refunds section are gone.

## What did **not** change

- **Guests still pay the restaurant in person.** Chopdesk processes no payment; a waiter collects and
  staff confirm it in the app before the invoice and receipt open. `server.js`, `SPEC.md`, `README.md`
  and `/terms` §1 already say this and needed no edit.
- `public/terms.html` §3 "Fees" reads: *"If we charge for any part of Chopdesk, we will tell you the
  price before it applies, and you may stop using the service rather than pay."* That stays — it is
  the promise `/pricing` points at ("No surprises", "Will it stay free?").
- Service charge / holiday surcharge in the admin dashboard are the restaurant's own optional
  additions to a guest's bill, not a Chopdesk fee. Default is 0%.

## Stale figures elsewhere — historical, do not treat as current

- `docs/operations/01-ops-audit-2026-12-12.md` §1 and §5: proposes ₦15,000/month for 3 months as an
  unconfirmed GM recommendation. **Superseded by this note.** The "pilot price" gap it flags is closed
  by making the price zero; the legal-contact and QR gaps it flags are still open.
- `docs/status/cto-command-2026-12-13.md` §2 row 1: records `/pricing` live at ₦5,000/month as of
  12 Dec 15:0x UTC. **Superseded by this note.**
- `docs/status/00-delivery-plan-2026-12-12.md` §3.1: the ₦15,000/month proposal. Same status.

The pricing test (`tests/pages.test.mjs`) accepts any Naira figure in the price line, so ₦0 passes it;
`tests/og.test.mjs` only checks head tags, not their wording.