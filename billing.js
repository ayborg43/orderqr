/* Subscription billing rules for ChopCue (Paystack). Pure logic with an explicit clock, so tests can drive it.
   server.js owns storage and routes; this file owns plans, trial, grace, webhook checks and the Paystack client.

   Off by default: nothing here changes behaviour unless BILLING_ENABLED=1. Config is env only (see .env.example):
     BILLING_ENABLED=1                 master switch
     PAYSTACK_SECRET_KEY               sk_test_... / sk_live_...   (also signs the legacy x-paystack-signature header)
     PAYSTACK_WEBHOOK_SECRET           whsec_... (new Paystack-Signature header; optional while the secret key signs)
     PAYSTACK_PLAN_STARTER / _PRO      plan codes (PLN_...) created in the Paystack dashboard
     BILLING_TRIAL_DAYS (14)  BILLING_GRACE_DAYS (7)  BILLING_FREE_TABLES (5)  BILLING_STARTER_TABLES (20)  BILLING_PRO_TABLES (100)
     BILLING_STARTER_PRICE_NGN / BILLING_PRO_PRICE_NGN   display only; Paystack charges the amount on the plan itself
     PAYSTACK_API_BASE                 non-production only, lets tests talk to a fake Paystack

   Verified against paystack.com/docs (2026-12-20): amounts are in the currency subunit (kobo); plans take name, amount,
   interval; Initialize Transaction takes email, amount, plan, reference, callback_url, metadata (stringified JSON);
   a subscription is created when a transaction is initialised with `plan`; subscriptions are not retried when a
   charge fails (status "attention", next try on the next payment date); disable takes {code, token}; webhooks are
   signed with HMAC SHA512 (x-paystack-signature over the raw body with the secret key, or Paystack-Signature
   "t=<unix>,v1=<kid>:<hex>" over "<t>.<raw body>" with the whsec_ secret). */
import crypto from "node:crypto";

export const DAY = 86400e3;
export const CURRENCY = "NGN";
const int = (v, d, max = 1e6) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= 0 && n <= max ? n : d; };
const price = (v) => { const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : null; };

export function billingConfig(env = process.env, { isProd = false } = {}) {
  const enabled = env.BILLING_ENABLED === "1" || env.BILLING_ENABLED === "true";
  const plans = {
    free: { id: "free", name: "Free", tables: Math.max(1, int(env.BILLING_FREE_TABLES, 5, 1000)), priceNgn: 0, code: "" },
    starter: { id: "starter", name: "Starter", tables: Math.max(1, int(env.BILLING_STARTER_TABLES, 20, 1000)), priceNgn: price(env.BILLING_STARTER_PRICE_NGN), code: String(env.PAYSTACK_PLAN_STARTER || "").trim() },
    pro: { id: "pro", name: "Pro", tables: Math.max(1, int(env.BILLING_PRO_TABLES, 100, 1000)), priceNgn: price(env.BILLING_PRO_PRICE_NGN), code: String(env.PAYSTACK_PLAN_PRO || "").trim() },
  };
  return {
    enabled, plans,
    secret: String(env.PAYSTACK_SECRET_KEY || "").trim(),
    webhookSecret: String(env.PAYSTACK_WEBHOOK_SECRET || "").trim(),
    apiBase: (!isProd && env.PAYSTACK_API_BASE) || "https://api.paystack.co",
    trialDays: int(env.BILLING_TRIAL_DAYS, 14, 365),
    graceDays: int(env.BILLING_GRACE_DAYS, 7, 90),
    trialPlan: "starter",
  };
}
/* What the owner still has to set before a restaurant can pay. Shown to the super admin, never to restaurants. */
export function configProblems(cfg) {
  const p = [];
  if (!cfg.secret) p.push("PAYSTACK_SECRET_KEY is not set");
  if (!cfg.plans.starter.code) p.push("PAYSTACK_PLAN_STARTER is not set");
  if (!cfg.plans.pro.code) p.push("PAYSTACK_PLAN_PRO is not set");
  return p;
}
const paidPlanByCode = (cfg, code) => (code ? Object.values(cfg.plans).find((p) => p.id !== "free" && p.code && p.code === code) || null : null);

/* --- Per-restaurant record: rest.billing (lives in the restaurant's JSONB row, so it is stored and backed up with it) ---
   status: trialing | active | past_due | canceled | comp | free */
export function newBilling(cfg, now = Date.now()) {
  if (!cfg.trialDays) return { plan: "free", status: "free", trialEndsAt: null, currentPeriodEnd: null, graceUntil: null, cancelAtPeriodEnd: false, paystack: {}, seen: [], updatedAt: new Date(now).toISOString() };
  return { plan: cfg.trialPlan, status: "trialing", trialEndsAt: new Date(now + cfg.trialDays * DAY).toISOString(), currentPeriodEnd: null, graceUntil: null, cancelAtPeriodEnd: false, paystack: {}, seen: [], updatedAt: new Date(now).toISOString() };
}
/* Gives restaurants from before billing a record (a fresh trial from now). Returns true when it changed the record. */
export function ensureBilling(cfg, rest, now = Date.now()) {
  if (!cfg.enabled || rest.billing) return false;
  rest.billing = newBilling(cfg, now); return true;
}
const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : 0; };

/* Which plan's limits apply right now, and why. Never throws, never deletes anything. */
export function access(cfg, b, now = Date.now()) {
  if (!cfg.enabled) return { plan: "pro", reason: "billing-off", unlimited: true };
  if (!b) return { plan: "free", reason: "no-record" };
  const grace = cfg.graceDays * DAY, plan = cfg.plans[b.plan] ? b.plan : "free";
  switch (b.status) {
    case "trialing": return now < ms(b.trialEndsAt) ? { plan, reason: "trial" } : { plan: "free", reason: "trial-ended" };
    case "active":
      if (b.cancelAtPeriodEnd && now > ms(b.currentPeriodEnd)) return { plan: "free", reason: "canceled" };
      // The renewal webhook normally moves currentPeriodEnd forward. If it never arrives, access ends after the grace period.
      return now <= ms(b.currentPeriodEnd) + grace ? { plan, reason: "paid" } : { plan: "free", reason: "lapsed" };
    case "past_due": return now < ms(b.graceUntil) ? { plan, reason: "grace" } : { plan: "free", reason: "payment-failed" };
    case "canceled": return now <= ms(b.currentPeriodEnd) ? { plan, reason: "paid-until-period-end" } : { plan: "free", reason: "canceled" };
    case "comp": return now <= ms(b.currentPeriodEnd) ? { plan, reason: "comp" } : { plan: "free", reason: "comp-ended" };
    default: return { plan: "free", reason: "free" };
  }
}
export const limitsFor = (cfg, planId) => ({ tables: (cfg.plans[planId] || cfg.plans.free).tables });
/* Over the limit is allowed (nothing is deleted or switched off); adding more is not. */
export function canAddTable(cfg, rest, now = Date.now()) {
  if (!cfg.enabled) return { ok: true };
  const acc = access(cfg, rest.billing, now), limit = limitsFor(cfg, acc.plan).tables;
  return rest.tables.length < limit ? { ok: true, limit } : { ok: false, limit, plan: acc.plan, reason: acc.reason };
}
export function publicStatus(cfg, rest, now = Date.now()) {
  const b = rest.billing || {}, acc = access(cfg, rest.billing, now), limit = limitsFor(cfg, acc.plan).tables;
  const days = (iso) => (iso ? Math.max(0, Math.ceil((ms(iso) - now) / DAY)) : null);
  return {
    enabled: cfg.enabled, plan: b.plan || "free", status: b.status || "free", effectivePlan: acc.plan, reason: acc.reason,
    trialEndsAt: b.trialEndsAt || null, trialDaysLeft: b.status === "trialing" ? days(b.trialEndsAt) : null,
    currentPeriodEnd: b.currentPeriodEnd || null, graceUntil: b.graceUntil || null, cancelAtPeriodEnd: !!b.cancelAtPeriodEnd,
    limits: { tables: limit }, usage: { tables: rest.tables.length }, overLimit: rest.tables.length > limit,
    canPay: !configProblems(cfg).length, hasSubscription: !!b.paystack?.subscriptionCode,
    plans: ["free", "starter", "pro"].map((id) => ({ id, name: cfg.plans[id].name, tables: cfg.plans[id].tables, priceNgn: cfg.plans[id].priceNgn })),
  };
}
/* Monthly price of what a restaurant pays today (super admin revenue view). Comp and trial pay nothing. */
export const mrrNgn = (cfg, b) => (b?.status === "active" || b?.status === "past_due" ? cfg.plans[b.plan]?.priceNgn || 0 : 0);

/* --- Webhook signature. Two Paystack schemes; either one valid is enough. Raw body bytes only. --- */
const hexEq = (a, hex) => /^[0-9a-f]{128}$/.test(hex) && crypto.timingSafeEqual(a, Buffer.from(hex, "hex"));
export function verifySignature(cfg, raw, headers, now = Date.now()) {
  if (!Buffer.isBuffer(raw) || raw.length === 0) return false;
  const newer = String(headers["paystack-signature"] || "");
  if (newer && cfg.webhookSecret) {
    let t = null; const sigs = [];
    for (const part of newer.split(",")) {
      const i = part.indexOf("="); if (i < 0) continue;
      const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
      if (k === "t") { if (t !== null || !/^[0-9]+$/.test(v)) { t = null; sigs.length = 0; break; } t = Number(v); }
      else if (k === "v1") { const j = v.indexOf(":"); if (j >= 0) sigs.push(v.slice(j + 1)); }
    }
    if (t !== null && sigs.length && Math.abs(now / 1000 - t) <= 300) {
      const expected = crypto.createHmac("sha512", cfg.webhookSecret).update(`${t}.`).update(raw).digest();
      if (sigs.some((h) => hexEq(expected, h))) return true;
    }
  }
  const legacy = String(headers["x-paystack-signature"] || "");
  if (legacy && cfg.secret) return hexEq(crypto.createHmac("sha512", cfg.secret).update(raw).digest(), legacy);
  return false;
}
export const eventKey = (raw) => crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);

/* --- Webhook events -> restaurant record. Every handler sets absolute values, so a repeat is harmless. --- */
const asObj = (m) => { if (m && typeof m === "object") return m; try { const v = JSON.parse(m); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const dateOrNull = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

export function resolveRestaurant(restaurants, event, now = Date.now()) {
  const d = event?.data || {}, list = Object.values(restaurants);
  const slug = String(asObj(d.metadata).slug || "");
  if (slug && Object.prototype.hasOwnProperty.call(restaurants, slug)) return restaurants[slug];
  const subCode = d.subscription_code || d.subscription?.subscription_code, cust = d.customer?.customer_code;
  const hit = list.find((r) => (subCode && r.billing?.paystack?.subscriptionCode === subCode) || (cust && r.billing?.paystack?.customerCode === cust));
  if (hit) return hit;
  // subscription.create can arrive before the first charge.success has linked the customer: match the open checkout by email.
  const email = String(d.customer?.email || "").toLowerCase();
  if (email) {
    const open = list.filter((r) => r.billing?.checkout && r.billing.checkout.email === email && now - ms(r.billing.checkout.at) < 2 * 3600e3);
    if (open.length === 1) return open[0];
  }
  return null;
}
const BILLING_EVENTS = new Set(["charge.success", "subscription.create", "invoice.update", "invoice.payment_failed", "subscription.not_renew", "subscription.disable"]);
export const isBillingEvent = (name) => BILLING_EVENTS.has(name);

function linkPaystack(b, d) {
  b.paystack ||= {};
  const c = d.customer?.customer_code, s = d.subscription_code || d.subscription?.subscription_code, t = d.email_token || d.subscription?.email_token;
  if (c) b.paystack.customerCode = c;
  if (s) b.paystack.subscriptionCode = s;
  if (t) b.paystack.emailToken = t;
}
function activate(b, planId, periodEnd) {
  b.plan = planId; b.status = "active"; b.graceUntil = null; b.cancelAtPeriodEnd = false;
  if (periodEnd) b.currentPeriodEnd = periodEnd;
}
/* The plan a charge paid for: the plan code Paystack reports, else the plan we asked for in the checkout it belongs to. */
function chargePlan(cfg, b, d) {
  const byCode = paidPlanByCode(cfg, d.plan?.plan_code || d.plan_object?.plan_code || (typeof d.plan === "string" ? d.plan : ""));
  if (byCode) return byCode.id;
  if (b.checkout && d.reference && b.checkout.reference === d.reference && b.checkout.plan !== "free" && cfg.plans[b.checkout.plan]) return b.checkout.plan;
  return null; // a plan named only in metadata is not trusted: the reference must match a checkout we started
}
/* Applies one event. Returns { applied, why }. `rest` has already been found by resolveRestaurant. */
export function applyEvent(cfg, rest, event, now = Date.now()) {
  const d = event.data || {}, b = (rest.billing ||= newBilling(cfg, now)), nowIso = new Date(now).toISOString();
  let applied = true;
  // A late event about an older subscription (the restaurant has since subscribed again) must not touch the current one.
  const evSub = d.subscription_code || d.subscription?.subscription_code;
  if (["invoice.payment_failed", "subscription.not_renew", "subscription.disable"].includes(event.event) && evSub && b.paystack?.subscriptionCode && evSub !== b.paystack.subscriptionCode) return { applied: false, why: "other-subscription" };
  switch (event.event) {
    case "charge.success": {
      if (d.currency && d.currency !== CURRENCY) return { applied: false, why: "currency" };
      const planId = chargePlan(cfg, b, d);
      if (!planId) return { applied: false, why: "not-a-plan-charge" };
      linkPaystack(b, d);
      const paidAt = ms(d.paid_at) || now, guess = new Date(paidAt + 31 * DAY).toISOString();
      activate(b, planId, !b.currentPeriodEnd || ms(b.currentPeriodEnd) < ms(guess) ? guess : b.currentPeriodEnd);
      b.lastPaymentAt = new Date(paidAt).toISOString(); b.lastReference = d.reference || b.lastReference;
      if (b.checkout?.reference === d.reference) delete b.checkout;
      break;
    }
    case "subscription.create": {
      const planId = paidPlanByCode(cfg, d.plan?.plan_code)?.id;
      if (!planId) return { applied: false, why: "unknown-plan" };
      linkPaystack(b, d);
      if (d.status && d.status !== "active") return { applied: false, why: "subscription-not-active" };
      activate(b, planId, dateOrNull(d.next_payment_date) || b.currentPeriodEnd);
      break;
    }
    case "invoice.update": {
      if (!(d.paid === true || d.status === "success")) return { applied: false, why: "invoice-not-paid" };
      linkPaystack(b, d);
      activate(b, b.plan === "free" ? "starter" : b.plan, dateOrNull(d.subscription?.next_payment_date) || b.currentPeriodEnd);
      b.lastPaymentAt = dateOrNull(d.paid_at) || nowIso;
      break;
    }
    case "invoice.payment_failed": {
      linkPaystack(b, d);
      if (b.status !== "past_due") { b.status = "past_due"; b.graceUntil = new Date(now + cfg.graceDays * DAY).toISOString(); }
      else applied = false; // already counting down: a repeat must not extend the grace period
      break;
    }
    case "subscription.not_renew": {
      linkPaystack(b, d);
      b.cancelAtPeriodEnd = true;
      b.currentPeriodEnd = dateOrNull(d.next_payment_date) || b.currentPeriodEnd;
      break;
    }
    case "subscription.disable": {
      linkPaystack(b, d);
      b.status = "canceled"; b.cancelAtPeriodEnd = true; b.graceUntil = null;
      break;
    }
    default: return { applied: false, why: "ignored" };
  }
  if (applied) b.updatedAt = nowIso;
  return { applied, why: applied ? "ok" : "no-change" };
}
/* Remembers an event so that a resend (Paystack retries for up to 72 hours, and resends are not idempotent) does nothing. */
export function seenBefore(rest, key) { return !!rest.billing?.seen?.includes(key); }
export function markSeen(rest, key) { const s = ((rest.billing ||= {}).seen ||= []); s.push(key); if (s.length > 100) s.splice(0, s.length - 100); }

/* --- Paystack client (server side only; the secret key never leaves this process) --- */
export async function paystack(cfg, method, p, body) {
  if (!cfg.secret) throw Object.assign(new Error("Paystack is not configured"), { status: 503, code: "BILLING_NOT_CONFIGURED" });
  let r;
  try {
    r = await fetch(cfg.apiBase + p, {
      method, headers: { Authorization: `Bearer ${cfg.secret}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch { throw Object.assign(new Error("Could not reach Paystack. Try again in a moment."), { status: 502, code: "PAYSTACK_UNREACHABLE" }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === false) throw Object.assign(new Error(j.message || "Paystack refused the request"), { status: 502, code: "PAYSTACK_ERROR" });
  return j.data;
}
export const checkoutRef = (slug) => `cc-${slug}-${crypto.randomBytes(6).toString("hex")}`.slice(0, 100);
export const initCheckout = (cfg, { email, plan, slug, reference, callbackUrl }) => paystack(cfg, "POST", "/transaction/initialize", {
  email, plan: plan.code, reference, callback_url: callbackUrl, currency: CURRENCY,
  // `amount` is required by the API but the plan's own amount overrides it, so the display price is only a placeholder.
  amount: String(Math.round((plan.priceNgn || 100) * 100)),
  metadata: JSON.stringify({ slug, plan: plan.id, billing: true }),
});
export const verifyTransaction = (cfg, reference) => paystack(cfg, "GET", `/transaction/verify/${encodeURIComponent(reference)}`);
export const disableSubscription = (cfg, code, token) => paystack(cfg, "POST", "/subscription/disable", { code, token });
export const manageLink = (cfg, code) => paystack(cfg, "GET", `/subscription/${encodeURIComponent(code)}/manage/link`);
