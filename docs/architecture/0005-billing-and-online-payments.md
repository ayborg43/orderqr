# 0005: Billing and online payments (Paystack)

Status: part 1 (subscriptions) implemented behind `BILLING_ENABLED` (off by default). Part 2 (guest payments) is design only.
Supersedes the "no money" stance of 0004 only when the flag is on. With the flag off nothing changes.

## 1. Restaurant subscriptions (built)

**Plans.** `free` (5 tables), `starter` (20), `pro` (100). Limits are env-tunable. Paid plans map to Paystack plan codes (`PAYSTACK_PLAN_STARTER`, `PAYSTACK_PLAN_PRO`) created by hand in the dashboard. Amounts are kobo on Paystack's side; the app never sets prices.

**Lifecycle** (state in `rest.billing`, one JSONB doc per restaurant, no new tables):

| State | How it starts | Access |
|---|---|---|
| trialing | New restaurant, `BILLING_TRIAL_DAYS` (14), no card, starter limits | paid limits |
| active | `charge.success` or `subscription.create` for a known plan | paid limits |
| past_due | `invoice.payment_failed` | paid limits for `BILLING_GRACE_DAYS` (7) |
| lapsed / canceled | Grace over, trial over, or cancel | free limits |
| comp | Super admin grant (bank-transfer payers) | granted plan until expiry |

Paystack does not retry failed subscription charges (status becomes `attention`), so the grace window is ours.

**Downgrade is soft.** Nothing is deleted or hidden. An over-limit restaurant keeps all tables and guests keep ordering. Only adding tables returns `402 PLAN_LIMIT`. Hard-locking tables above the limit is an owner decision (open question 1).

**Checkout.** Manager calls `POST /api/r/:slug/billing/checkout {plan}`. Server calls Paystack Initialize Transaction with `plan`, the manager email and metadata (slug), and returns `authorization_url`. Checking out charges at once, so remaining trial days are lost. `POST /billing/verify {reference}` confirms on return. Cancel uses `POST /subscription/disable`; manage-card link uses `GET /subscription/:code/manage/link`.

**Webhook** `POST /api/billing/webhook`:
- Raw body is read as bytes. Signature is checked in constant time. Supported: legacy `x-paystack-signature` (HMAC SHA512 of body, secret key) and `Paystack-Signature: t=..,v1=..` (HMAC SHA512 of `t.body`, `whsec_` secret, 300 s tolerance).
- Idempotent: sha256 of the raw body is kept in `rest.billing.seen` (last 100). Paystack resends are not idempotent, so this matters.
- Handlers set absolute values, never increments. Events for an older subscription are ignored.
- A charge counts only if currency is NGN and the plan is known by Paystack `plan_code` or by an open checkout reference. A plan named only in metadata is never trusted.
- Unplaceable events return 409 so Paystack retries; unused events return 200.
- Failure on first `invoice.payment_failed` emails the manager.

**Super admin.** `GET /api/superadmin/billing` (paying, trialing, past due, comp, free, MRR in NGN, config problems, per-restaurant rows). `POST /api/superadmin/restaurants/:slug/billing/grant {plan, days}` for manual comps (refused when a live Paystack subscription exists).

**Deploy note.** The Dockerfile now copies `billing.js`; without it production would crash on import.

## 2. Guest online payment (design only)

Default stays pay-at-counter. Online payment is optional per restaurant.

1. Restaurant onboarding creates a Paystack subaccount (`business_name`, bank, `account_number`, `percentage_charge`) and stores only the `ACCT_...` code on the restaurant. Docs show `settlement_bank` in the example but the parameter table says `bank_code`: test both in test mode before coding.
2. Add `platformFee` (kobo) and `payment {provider, reference, status}` to the order. ADR 0004's totals rule must be rewritten to include the fee; totals stay priced server-side.
3. `POST /api/r/:slug/orders/:id/pay` initializes a transaction with `amount` (server total), `subaccount`, flat `transaction_charge` (platform fee, goes to the main account) and `bearer`.
4. Confirmation only by `charge.success` webhook plus `verify`, never by the browser redirect. Reuse the same signature and dedupe code. Order moves `awaiting-collection` to `paid` through the existing transition.
5. Refunds, chargebacks and fee disclosure to guests need owner policy before launch.

## Open decisions for the owner
1. Soft limit vs hard lock of tables above the free limit.
2. Prices and table limits per plan.
3. Platform fee level and who bears the Paystack fee (`bearer`).
4. Trial length and whether trial needs a card.

## Out of scope
Frontend billing screens (admin "Billing" tab, super admin view). API is ready; frontend owns `public/*.html`.
