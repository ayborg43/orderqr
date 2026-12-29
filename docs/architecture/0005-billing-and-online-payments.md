# 0005: Billing and online payments (Paystack)

Status: restaurant subscriptions are built. Online payment opens only with `BILLING_ENABLED=1` plus a Paystack key. Guest payments (part 2) are design only.

## 1. Restaurant plans (built)

**Plans** (config, `BILLING_PLANS`; keep equal to `public/site.js`): Starter 15 tables ₦10,000/month, Standard 30 tables ₦15,000, Large 120 tables ₦30,000. Yearly is 10 months. No free plan.

**Lifecycle** (state in `rest.billing`, inside the restaurant's JSONB row):

| Status | When | Guests can order |
|---|---|---|
| trial | 14 days from sign-up, no card, Standard limits (30 tables) | yes |
| active | a paid period is running | yes |
| grace | trial or paid period ended, 7 days | yes |
| locked | grace over and payment is open | no (manager still signs in, nothing is deleted, data kept 90 days) |
| pilot | trial ended while online payment is still closed | yes |
| exempt | super admin switch | yes |

**Payment is closed by default.** `paymentsOpen = BILLING_ENABLED=1 AND a usable key`. While closed, nothing can lock, no reminders go out, checkout and the webhook answer 503, and the screens read `paymentsOpen:false` to show "online payment opens soon". The table cap and trial are always on. A `sk_live_` key is ignored unless `PAYSTACK_ALLOW_LIVE=1`. The first boot with payment open gives restaurants whose trial already ended one final week.

**Table cap.** `POST /tables` returns 402 `PLAN_LIMIT` at the plan limit. Sign-up refuses more than the trial limit. Existing restaurants above their limit keep everything and just cannot add tables.

**Checkout.** The app, not Paystack, owns the price. `POST /api/r/:slug/billing/checkout {plan, interval}` stores a pending record (plan, interval, amount in kobo), calls Initialize Transaction with that amount, and returns the hosted `authorization_url`. A plan is refused if the restaurant has more tables than it allows.

**Webhook** `POST /api/paystack/webhook`: the raw body is checked with HMAC SHA512 and the secret key (`x-paystack-signature`, constant-time). Only `charge.success` counts, and only for a pending checkout this server started, with the same reference, amount and NGN. It is idempotent on the reference, so the webhook, the return-page verify and Paystack resends count once. Other events get 200 so Paystack stops retrying. Paystack retries failures every 3 minutes four times, then hourly for 72 hours.

**Reminders.** An hourly sweep emails managers once per stage: trial 7 days and 2 days, renewal 3 days, grace, locked. A new payment re-arms them.

**Super admin.** `/superadmin/billing` and `/api/superadmin/restaurants/:slug/billing`: set plan, extend trial, mark paid (bank transfer), exempt. Every action is audited.

**Status API for screens.** `GET /api/billing/plans` (public), `GET /api/r/:slug/billing` (manager): status, plan, limits, days left, `paymentsOpen`, `ordering`, payments. `GET /api/r/:slug/` and `/menu` carry `ordering`.

## 2. Guest online payment (design only)
Pay at the counter stays the default. Per-restaurant Paystack subaccount (`ACCT_...`), order gets a platform fee column, `POST /orders/:id/pay` initializes with `subaccount`, flat `transaction_charge` (kobo) and `bearer`. Payment is confirmed by `charge.success` plus verify, never by the browser redirect. The money rule in ADR 0004 must be rewritten to include the fee. Subaccount creation: the docs table names the bank field `bank_code`, while the sample request shows `settlement_bank`. Send `bank_code` and confirm in test mode.

## Decisions for the owner
Platform fee and who pays Paystack's fee; whether to hard-lock tables above the limit; legal wording on Terms and Privacy.
