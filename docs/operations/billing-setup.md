# Billing setup (owner checklist)

Billing is off until you set `BILLING_ENABLED=1`. Do test mode first. Put every secret only in the Dokploy environment, never in chat, tickets or git.

## A. Paystack dashboard
1. Create the Paystack business account, finish KYC and add your settlement bank account.
2. Stay in **Test mode** (toggle top of dashboard).
3. Products > Plans: create two **monthly, NGN** plans, "ChopCue Starter" and "ChopCue Pro". Copy each `PLN_...` code.
4. Settings > API Keys & Webhooks: copy the **test secret key** (`sk_test_...`).
5. On the same page set the **Test Webhook URL** to `https://chopcue.com.ng/api/billing/webhook`.
6. Optional, stronger signing: Developers > API configuration, create a webhook signing secret (`whsec_...`).
7. Optional: allow only Paystack IPs `52.31.139.75`, `52.49.173.169`, `52.214.14.220` at your proxy.
8. Subscriptions support card and direct debit (Nigeria) only.

## B. Dokploy environment
| Variable | Value |
|---|---|
| `BILLING_ENABLED` | `1` |
| `PUBLIC_BASE_URL` | `https://chopcue.com.ng` (required in production) |
| `PAYSTACK_SECRET_KEY` | `sk_test_...` then `sk_live_...` |
| `PAYSTACK_WEBHOOK_SECRET` | `whsec_...` (only if you made one) |
| `PAYSTACK_PLAN_STARTER` | `PLN_...` |
| `PAYSTACK_PLAN_PRO` | `PLN_...` |
| `BILLING_STARTER_PRICE_NGN`, `BILLING_PRO_PRICE_NGN` | Display prices, must match the Paystack plans |
| `BILLING_TRIAL_DAYS` / `BILLING_GRACE_DAYS` | Default 14 / 7 |
| `BILLING_FREE_TABLES` / `BILLING_STARTER_TABLES` / `BILLING_PRO_TABLES` | Default 5 / 20 / 100 |

Redeploy. Startup logs a "billing on" line, and `GET /api/superadmin/billing` lists any config problems.

## C. Test mode check
1. Pay a Starter checkout with a Paystack test card.
2. Confirm the webhook shows 200 in Paystack (Developers > Webhooks logs) and the restaurant shows active in the super admin billing view.
3. Cancel, and check it ends as canceled.

## D. Go live
Swap in the live secret key and live plan codes, set the **Live Webhook URL** to the same address, redeploy, and run one real small payment.

## Rollback
Set `BILLING_ENABLED=0` and redeploy. Stored billing data stays; no limits apply.
