# 0005: Billing and online payments (Paystack)

Status: restaurant subscriptions implemented (`billing.js`, routes in `server.js`). Guest payments are not built; orders still take no online payment.

**Model.** Plans are config (`BILLING_PLANS`), not code. Defaults: Starter 10 tables, Standard 30, Large 80; same features; annual = 10 months. State lives in `rest.billing` (the restaurant's JSONB document, no new tables).

**Lifecycle.** trial (14 days, no card, Standard limits) -> active (paid) -> grace (7 days) -> locked. Locked means guest ordering is paused (`403 ORDERING_PAUSED`); the manager's admin and all data stay. Nothing is deleted; `RETENTION_DAYS` (90) is reported only.

**Payments.** One hosted Paystack checkout per period (card or bank transfer), not Paystack Plans, so there is no auto-renew; reminder emails cover renewal. A payment counts once per reference. It is confirmed by the signed webhook or by the return page, whichever comes first.

**Webhook.** `POST /api/paystack/webhook`: HMAC-SHA512 of the raw body with the secret key, compared in constant time (`x-paystack-signature`). Amount, currency and reference must match a checkout this server started. Bad signatures get 401 and are rate limited; valid events always get 200.

**Safety.** Keys come from the environment only. Live keys are refused unless `PAYSTACK_ALLOW_LIVE=1`. `PAYSTACK_API_BASE` (used by tests with a mock server) is ignored in production.

Operations: `docs/operations/billing-setup.md`. Config reference: README "Plans and billing".
