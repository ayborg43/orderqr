# Billing setup (owner checklist)

Online payment is **off** until two things are both set in Dokploy: `BILLING_ENABLED=1` and `PAYSTACK_SECRET_KEY`.
Until then nothing locks: the 14-day trial and the table cap still apply, guests can always order, and the apps show "online payment opens soon".
Secrets go only in the Dokploy environment, never in chat, tickets or git. Do test mode first.

## Plans (live pricing, already the default, nothing to set)
| Plan | Tables | Monthly | Yearly (10 months) |
|---|---|---|---|
| Starter | 10 | ₦10,000 | ₦100,000 |
| Standard | 30 | ₦15,000 | ₦150,000 |
| Large | 80 | ₦30,000 | ₦300,000 |

14-day free trial from sign-up, no card, up to 30 tables (the Standard plan). 7 days of grace after the trial or a paid period ends, then guest ordering pauses. Managers can still sign in, and nothing is deleted. Prices are charged by the app (it sends the amount to Paystack), so **no Paystack plans need to be created**. Change them only with `BILLING_PLANS` and keep `public/site.js` equal.

## A. Paystack dashboard
1. Finish business registration and KYC, and add the settlement bank account.
2. Stay in **Test mode** (switch at the top of the dashboard).
3. Settings > API Keys & Webhooks: copy the **test secret key** (`sk_test_...`).
4. On the same page set the **Test Webhook URL** to `https://chopcue.com.ng/api/paystack/webhook`. Webhooks are signed with the secret key (header `x-paystack-signature`), so there is no separate webhook secret to set.
5. Optional: allow only Paystack's IPs at your proxy: `52.31.139.75`, `52.49.173.169`, `52.214.14.220`.

## B. Dokploy environment (turn on test mode)
| Variable | Value |
|---|---|
| `BILLING_ENABLED` | `1` |
| `PAYSTACK_SECRET_KEY` | `sk_test_...` |
| `PUBLIC_BASE_URL` | `https://chopcue.com.ng` (needed for the return link) |
| `SMTP_URL`, `MAIL_FROM` | for payment receipts and reminder emails (optional, see `.env.example`) |

Everything else (`BILLING_PLANS`, `TRIAL_DAYS`, `GRACE_DAYS`, `RETENTION_DAYS`, `BILLING_ENFORCE`) has a working default. Redeploy. A boot log line says whether payment is on.

## C. Test mode check
1. Sign in as a manager (with an email on the account), open Billing, and pay a plan with a Paystack test card.
2. Paystack > Developers > Webhooks logs shows `200` for `charge.success`.
3. The restaurant shows the plan as active with a "paid until" date. Paying twice for the same reference changes nothing.
4. Super admin > Billing shows the restaurant as paying.

## D. Go live
Replace the key with `sk_live_...`, add `PAYSTACK_ALLOW_LIVE=1`, set the **Live Webhook URL** to the same address, redeploy, and make one small real payment. A live key without `PAYSTACK_ALLOW_LIVE=1` is ignored on purpose.

When payment opens for the first time, restaurants whose trial already ended while it was closed get one final week to choose a plan, so nobody is locked out on the day you add the key.

## Rollback
Set `BILLING_ENABLED=0` (or remove the key) and redeploy. Ordering is never paused while payment is closed. Stored payments stay.

## Subaccounts for guest payments (later, not built)
Paystack's Create Subaccount docs disagree with themselves: the parameter table (create and update) names the bank field `bank_code` (a code from List Banks), while the sample request shows `settlement_bank`. Responses use `settlement_bank` for the bank name. Send `bank_code`, and confirm in test mode when that work starts.
