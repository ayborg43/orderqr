# Billing setup (owner checklist)

Billing code is always on; online payment turns on when `PAYSTACK_SECRET_KEY` is set. Without it the 14-day trial and the super admin controls still work. Use **test mode** until the owner says go live. Put every secret only in the Dokploy environment, never in chat, tickets or git.

## A. Paystack dashboard
1. Create the Paystack business account, finish KYC, add the settlement bank account.
2. Stay in **Test mode** (toggle at the top of the dashboard).
3. Settings > API Keys & Webhooks: copy the **test secret key** (`sk_test_...`).
4. On the same page set the **Test Webhook URL** to `https://chopcue.com.ng/api/paystack/webhook`.
No Paystack Plans are needed: each payment is a one-off hosted checkout for one month or one year.

## B. Dokploy environment
| Variable | Value |
|---|---|
| `PAYSTACK_SECRET_KEY` | `sk_test_...` (an `sk_live_` key is refused unless `PAYSTACK_ALLOW_LIVE=1`) |
| `PUBLIC_BASE_URL` | `https://chopcue.com.ng` (required in production) |
| `BILLING_PLANS`, `TRIAL_DAYS`, `TRIAL_PLAN`, `GRACE_DAYS`, `RETENTION_DAYS`, `BILLING_ENFORCE` | Optional; defaults are Starter 10 / Standard 30 / Large 80 tables, 14-day trial, 7-day grace. See README "Plans and billing". |

Redeploy.

## C. Test mode check
1. As a manager open `/r/<slug>/billing`, pick a plan and pay with a Paystack test card.
2. Confirm the webhook shows 200 in Paystack (Settings > API Keys & Webhooks > logs) and the restaurant shows active at `/superadmin/billing`.

## D. Go live
Set the live key, `PAYSTACK_ALLOW_LIVE=1`, set the **Live Webhook URL** to the same address, redeploy, run one small real payment.

## Rollback
Set `BILLING_ENFORCE=0` and redeploy: nothing is locked and no table cap applies. Stored billing data stays.
