/* Billing: plans, trial, grace, lock, and the Paystack client. Pure logic, no server state, so tests can drive it
   with an explicit clock. server.js owns storage and routes; this file owns the rules.

   Everything a human might want to change is configuration (env), not code:
     BILLING_PLANS     JSON array [{id,name,tables,monthly,annual}] in naira. Default: Starter/Standard/Large.
     TRIAL_DAYS        free trial length (default 14), TRIAL_PLAN the plan whose limits apply during it (default standard)
     NOTICE_DAYS       notice given to restaurants that outgrew the Free plan (default 30, see onPaymentsOpen / give-notice)
     GRACE_DAYS        days ordering keeps working after the paid/trial period ends (default 7)
     RETENTION_DAYS    how long data is kept after ordering is locked (default 90); reported, never deleted by this code
     BILLING_ENFORCE   "0" turns off the table cap and the lock (plans and statuses are still tracked)
     BILLING_ENABLED   "1" opens online payment. Off by default. Payments open only when this is 1 AND a Paystack key is set.
     PAYSTACK_SECRET_KEY, PAYSTACK_ALLOW_LIVE, PAYSTACK_API_BASE (non-production only, for tests)

   While payments are closed, nobody is locked out: the trial and the table cap still apply, guests can always order, and
   an ended trial shows as "pilot" (online payment opens soon). Locking only exists once a restaurant could actually pay.

   Money is naira in config and in the restaurant record; Paystack wants kobo (x100), converted at the edge. */
import crypto from "node:crypto";

export const DAY = 86400e3;
export const CURRENCY = "NGN";

export const DEFAULT_PLANS = [
  { id: "free", name: "Free", tables: 5, monthly: 0, annual: 0 },
  { id: "starter", name: "Starter", tables: 10, monthly: 10000, annual: 100000 },
  { id: "standard", name: "Standard", tables: 30, monthly: 15000, annual: 150000 },
  { id: "large", name: "Large", tables: 80, monthly: 30000, annual: 300000 },
];

function posInt(v, name, { min = 0, max = 1e9, fallback } = {}) {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

function parsePlans(raw) {
  let list = DEFAULT_PLANS;
  if (raw) {
    try { list = JSON.parse(raw); } catch { throw new Error("BILLING_PLANS is not valid JSON"); }
    if (!Array.isArray(list) || !list.length || list.length > 10) throw new Error("BILLING_PLANS must be a list of 1 to 10 plans");
  }
  const seen = new Set();
  return list.map((p) => {
    const id = String(p?.id ?? "");
    if (!/^[a-z0-9-]{2,24}$/.test(id) || seen.has(id)) throw new Error(`BILLING_PLANS: bad or repeated plan id "${id}"`);
    seen.add(id);
    const monthly = posInt(p.monthly, `plan ${id} monthly`, { min: 0, max: 1e8 });
    if (monthly !== 0 && monthly < 100) throw new Error(`plan ${id} monthly must be 0 (a free plan) or at least 100`);
    return {
      id, name: String(p.name || id).slice(0, 40),
      tables: posInt(p.tables, `plan ${id} tables`, { min: 1, max: 1000 }),
      monthly, annual: monthly === 0 ? 0 : posInt(p.annual, `plan ${id} annual`, { min: 100, max: 1e9, fallback: monthly * 10 }),
    };
  });
}

/* Plans for the two other account kinds. Share-a-menu ("shop") is limited by items on the menu, Events by events
   confirmed per month. These numbers and prices are PLACEHOLDERS until the owner decides: they live in the platform
   settings and the super admin can change them from the dashboard. Restaurant plans above never change with them. */
export const DEFAULT_MODE_SETTINGS = {
  shop: { freeItems: 3, basicItems: 10, basicMonthly: 2500, paidItems: 0, paidMonthly: 5000, freeBadge: true }, // paidItems 0 = unlimited
  events: { freeEventsPerMonth: 2, basicEventsPerMonth: 10, basicMonthly: 7500, paidEventsPerMonth: 100, paidMonthly: 15000 },
};
const MODE_LIMITS = { freeItems: [1, 10000], basicItems: [1, 10000], paidItems: [0, 10000], basicMonthly: [100, 1e8], paidMonthly: [100, 1e8], freeEventsPerMonth: [1, 1000], basicEventsPerMonth: [1, 10000], paidEventsPerMonth: [1, 10000] };
/* Merge a partial change into the current settings. Returns { value } or { error, field }. */
export function cleanModeSettings(current, input) {
  const out = JSON.parse(JSON.stringify(current));
  if (input === null || input === undefined) return { value: JSON.parse(JSON.stringify(DEFAULT_MODE_SETTINGS)) };
  if (typeof input !== "object" || Array.isArray(input)) return { error: "modePlans must be an object.", field: "modePlans" };
  for (const [mode, fields] of Object.entries(input)) {
    if (!out[mode]) return { error: `Unknown mode "${mode}". Use shop or events.`, field: "modePlans" };
    if (!fields || typeof fields !== "object") return { error: `modePlans.${mode} must be an object.`, field: `modePlans.${mode}` };
    for (const [k, v] of Object.entries(fields)) {
      if (!(k in out[mode])) return { error: `Unknown setting "${k}" for ${mode}.`, field: `modePlans.${mode}.${k}` };
      if (k === "freeBadge") { if (typeof v !== "boolean") return { error: "freeBadge must be true or false.", field: `modePlans.${mode}.${k}` }; out[mode][k] = v; continue; }
      const [lo, hi] = MODE_LIMITS[k], n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v;
      if (!Number.isInteger(n) || n < lo || n > hi) return { error: `${k} must be a whole number from ${lo} to ${hi}.`, field: `modePlans.${mode}.${k}` };
      out[mode][k] = n;
    }
  }
  for (const [mode, [lim, label]] of Object.entries({ shop: [["basicItems", "paidItems"], "items"], events: [["basicEventsPerMonth", "paidEventsPerMonth"], "events a month"] })) {
    const o = out[mode];
    if (o[lim[1]] !== 0 && o[lim[0]] >= o[lim[1]]) return { error: `The middle plan must allow fewer ${label} than the top plan.`, field: `modePlans.${mode}.${lim[0]}` };
    if (o.basicMonthly >= o.paidMonthly) return { error: "The middle plan must cost less than the top plan.", field: `modePlans.${mode}.basicMonthly` };
  }
  return { value: out };
}
export function modePlans(ms) {
  const sh = ms.shop, ev = ms.events;
  return [
    { id: "shop-free", mode: "shop", name: "Free", tables: 0, items: sh.freeItems, monthly: 0, annual: 0 },
    { id: "shop-basic", mode: "shop", name: "Seller", tables: 0, items: sh.basicItems, monthly: sh.basicMonthly, annual: sh.basicMonthly * 10 },
    { id: "shop-pro", mode: "shop", name: "Seller Plus", tables: 0, items: sh.paidItems, monthly: sh.paidMonthly, annual: sh.paidMonthly * 10 },
    { id: "events-free", mode: "events", name: "Free", tables: 0, events: ev.freeEventsPerMonth, monthly: 0, annual: 0 },
    { id: "events-basic", mode: "events", name: "Caterer", tables: 0, events: ev.basicEventsPerMonth, monthly: ev.basicMonthly, annual: ev.basicMonthly * 10 },
    { id: "events-pro", mode: "events", name: "Planner", tables: 0, events: ev.paidEventsPerMonth, monthly: ev.paidMonthly, annual: ev.paidMonthly * 10 },
  ];
}
export function applyModeSettings(cfg, ms) {
  cfg.modeSettings = JSON.parse(JSON.stringify(ms));
  cfg.plans = cfg.basePlans.concat(modePlans(cfg.modeSettings));
}
const TRIAL_PLAN_FOR = { shop: "shop-pro", events: "events-pro" };
export const modeOfRest = (rest) => (rest?.mode === "shop" || rest?.mode === "events" ? rest.mode : "restaurant");
export const plansFor = (cfg, mode) => cfg.plans.filter((p) => (p.mode || "restaurant") === mode);
export const freePlanFor = (cfg, mode) => plansFor(cfg, mode).find(isFreePlan) || null;
const trialPlanFor = (cfg, rest) => TRIAL_PLAN_FOR[modeOfRest(rest)] || cfg.trialPlan;
/* What the plan limits, in words a seller understands: "15 tables", "500 items", "100 events a month". */
export const limitOf = (plan) => plan.items === 0 ? { unit: "items", amount: null, label: "unlimited items" } : plan.items != null ? { unit: "items", amount: plan.items, label: `${plan.items} items` } : plan.events != null ? { unit: "events a month", amount: plan.events, label: `${plan.events} events a month` } : { unit: "tables", amount: plan.tables, label: `${plan.tables} tables` };
export const countItems = (rest) => (rest.menu || []).length;
/* Confirmed events whose date falls in the month "YYYY-MM". */
export const eventsInMonth = (rest, ym) => (rest.enquiries || []).filter((e) => e.status === "confirmed" && String(e.date || "").startsWith(ym)).length;
const lagosMonth = (now) => new Date(now + 3600e3).toISOString().slice(0, 7);

export function loadConfig(env = process.env, { isProd = false } = {}) {
  const plans = parsePlans(env.BILLING_PLANS);
  const trialPlan = String(env.TRIAL_PLAN || "standard");
  if (!plans.some((p) => p.id === trialPlan)) throw new Error(`TRIAL_PLAN "${trialPlan}" is not one of the plans`);
  const key = String(env.PAYSTACK_SECRET_KEY || "").trim();
  const live = key.startsWith("sk_live_");
  const blockedLive = live && env.PAYSTACK_ALLOW_LIVE !== "1"; // test mode only until the owner says otherwise
  const secret = blockedLive ? "" : key;
  const enabled = env.BILLING_ENABLED === "1" || env.BILLING_ENABLED === "true";
  const cfg = {
    plans, basePlans: plans, trialPlan, enabled, paymentsOpen: enabled && !!secret,
    trialDays: posInt(env.TRIAL_DAYS, "TRIAL_DAYS", { min: 0, max: 365, fallback: 14 }),
    noticeDays: posInt(env.NOTICE_DAYS, "NOTICE_DAYS", { min: 1, max: 365, fallback: 30 }),
    graceDays: posInt(env.GRACE_DAYS, "GRACE_DAYS", { min: 0, max: 90, fallback: 7 }),
    retentionDays: posInt(env.RETENTION_DAYS, "RETENTION_DAYS", { min: 0, max: 3650, fallback: 90 }),
    enforce: env.BILLING_ENFORCE !== "0",
    paystack: {
      secret, blockedLive,
      base: (!isProd && env.PAYSTACK_API_BASE) || "https://api.paystack.co",
      mode: !key ? "off" : blockedLive ? "blocked-live-key" : live ? "live" : "test",
    },
  };
  applyModeSettings(cfg, DEFAULT_MODE_SETTINGS);
  return cfg;
}

export const isFreePlan = (plan) => !!plan && plan.monthly === 0;
export const planById = (cfg, id) => cfg.plans.find((p) => p.id === id) || null;
export const publicPlans = (cfg, mode = "restaurant") => plansFor(cfg, mode).map((p) => ({ ...p, limit: limitOf(p) }));

/* Calendar months, clamped to the end of a short month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date, n) {
  const d = new Date(date), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => (v ? Date.parse(v) || 0 : 0);

/* A restaurant without a billing record (created before billing existed, or just now) starts its trial now. */
export function ensureBilling(cfg, rest, now = Date.now()) {
  if (rest.billing && typeof rest.billing === "object") {
    rest.billing.payments ||= []; rest.billing.pending ||= {}; rest.billing.log ||= []; rest.billing.notified ||= {};
    return false;
  }
  rest.billing = {
    plan: trialPlanFor(cfg, rest), interval: null, trialEndsAt: iso(now + cfg.trialDays * DAY), paidUntil: null, exempt: false,
    payments: [], pending: {}, log: [{ at: iso(now), by: "system", action: "trial-started", days: cfg.trialDays }], notified: {},
  };
  if (cfg.paymentsOpen) rest.billing.openedAt = iso(now); // born into open payments: the one-time "final week" flip must never apply to it
  return true;
}

/* Payments just opened (flag on and a key set): restaurants whose trial already ended while payments were closed get a
   final week to pick a plan, once, instead of being locked the moment the owner adds the key. Returns true on change. */
export function onPaymentsOpen(cfg, rest, now = Date.now()) {
  const b = rest.billing;
  if (!cfg.paymentsOpen || b.openedAt || b.exempt) return false;
  b.openedAt = iso(now);
  const end = Math.max(ms(b.trialEndsAt), ms(b.paidUntil));
  if (end < now + 7 * DAY) {
    // A restaurant too big for the Free plan has been using the service for nothing; it gets the full notice period.
    // A small one can simply switch to Free, so a final week is enough.
    const free = freePlanFor(cfg, modeOfRest(rest)), big = !!free && overLimit(rest, free);
    if (big) giveNotice(cfg, rest, cfg.noticeDays, "system", now);
    else { b.trialEndsAt = iso(now + 7 * DAY); audit(rest, "system", "payments-opened", { trialEndsAt: b.trialEndsAt }, now); }
  }
  return true;
}

/* A notice period: ordering keeps working untouched until it ends, whatever the plan. Afterwards the normal grace
   applies, then the lock. It only ever extends: a longer trial or paid period already running is left alone.
   The restaurant is told once by email (see dueReminders) and again a week before the end. */
export function giveNotice(cfg, rest, days, by, now = Date.now()) {
  const b = rest.billing, n = days ?? cfg.noticeDays;
  if (!Number.isInteger(n) || n < 1 || n > 365) return { error: "Days must be a whole number from 1 to 365." };
  const target = now + n * DAY;
  if (ms(b.noticeEndsAt) < target) {
    b.noticeEndsAt = iso(target); b.notified = Object.fromEntries(Object.entries(b.notified || {}).filter(([k]) => !k.startsWith("notice")));
    audit(rest, by, "give-notice", { days: n, noticeEndsAt: b.noticeEndsAt }, now);
  }
  return { ok: true, noticeEndsAt: b.noticeEndsAt };
}

/* Where a restaurant stands right now. status: trial | notice | active | grace | locked | pilot | free | exempt.
   "notice" = a notice period is running (see giveNotice): ordering works, nothing is locked.
   "pilot" = the trial ended while online payment is still closed: ordering keeps working. */
export function stateOf(cfg, rest, now = Date.now()) {
  const b = rest.billing;
  const mode = modeOfRest(rest);
  const plan = planById(cfg, b.plan) || planById(cfg, trialPlanFor(cfg, rest));
  const trialEnds = ms(b.trialEndsAt), paidUntil = ms(b.paidUntil), noticeEnds = ms(b.noticeEndsAt);
  const endsAt = Math.max(trialEnds, paidUntil, noticeEnds), graceEnds = endsAt + cfg.graceDays * DAY;
  let status;
  if (b.exempt) status = "exempt";
  else if (isFreePlan(plan) && b.plan === plan.id) status = "free"; // a free plan never ends and never locks
  else if (now < endsAt) status = paidUntil > now ? "active" : noticeEnds > trialEnds ? "notice" : "trial";
  else if (!cfg.paymentsOpen) status = "pilot";
  else if (now < graceEnds) status = "grace";
  else status = "locked";
  const locked = cfg.enforce && cfg.paymentsOpen && status === "locked";
  const tableCount = (rest.tables || []).length, items = countItems(rest), ym = lagosMonth(now), evCount = eventsInMonth(rest, ym);
  const free = isFreePlan(plan) && b.plan === plan.id;
  return {
    mode, plan: plan.id, planName: plan.name, tableLimit: plan.tables, tables: tableCount, limit: limitOf(plan),
    itemLimit: plan.items || null, items, canAddItem: !cfg.enforce || b.exempt || !plan.items || items < plan.items, // plan.items 0 = unlimited
    eventLimit: plan.events ?? null, eventsThisMonth: evCount, canConfirmEvent: !cfg.enforce || b.exempt || plan.events == null || evCount < plan.events,
    poweredBy: mode === "shop" && free && !!cfg.modeSettings?.shop?.freeBadge,
    interval: b.interval || null, status, exempt: !!b.exempt, paymentsOpen: cfg.paymentsOpen,
    trialEndsAt: b.trialEndsAt || null, paidUntil: b.paidUntil || null, noticeEndsAt: noticeEnds > now ? iso(noticeEnds) : null,
    endsAt: endsAt ? iso(endsAt) : null, graceEndsAt: endsAt ? iso(graceEnds) : null,
    daysLeft: status === "trial" || status === "notice" || status === "active" ? Math.max(0, Math.ceil((endsAt - now) / DAY)) : status === "grace" ? Math.max(0, Math.ceil((graceEnds - now) / DAY)) : 0,
    ordering: !locked,
    canAddTable: !cfg.enforce || b.exempt || tableCount < plan.tables,
    dataKeptUntil: status === "locked" || status === "grace" ? iso(graceEnds + cfg.retentionDays * DAY) : null,
  };
}

/* Does the account hold more than this plan allows? Restaurants count tables, sellers count items on the menu. */
function overLimit(rest, plan) {
  const mode = modeOfRest(rest);
  return mode === "shop" ? plan.items > 0 && countItems(rest) > plan.items : mode === "events" ? false : (rest.tables || []).length > plan.tables;
}
function tooBig(rest, plan, hint) {
  if (!overLimit(rest, plan)) return null;
  const mode = modeOfRest(rest);
  if (mode === "shop") return { error: `${plan.name} allows up to ${plan.items} items and you have ${countItems(rest)}. ${hint}`, field: "plan", code: "TOO_MANY_ITEMS" };
  const tables = (rest.tables || []).length;
  return { error: `${plan.name} allows up to ${plan.tables} tables and you have ${tables}. ${hint.replace("Remove some", "Remove tables")}`, field: "plan", code: "TOO_MANY_TABLES" };
}

/* What a checkout would charge, or why it cannot. The plan must fit the tables the restaurant already has. */
export function quote(cfg, rest, planId, interval) {
  const plan = planById(cfg, planId);
  if (!plan) return { error: "Choose one of the listed plans.", field: "plan" };
  if (isFreePlan(plan)) return { error: `${plan.name} needs no payment. Use “Switch to ${plan.name}” instead.`, field: "plan", code: "FREE_PLAN" };
  if (interval !== "monthly" && interval !== "annual") return { error: "Choose monthly or annual billing.", field: "interval" };
  if ((plan.mode || "restaurant") !== modeOfRest(rest)) return { error: "That plan is not for your kind of account.", field: "plan", code: "WRONG_MODE" };
  const over = tooBig(rest, plan, "Remove some or choose a bigger plan.");
  if (over) return over;
  const amount = interval === "annual" ? plan.annual : plan.monthly;
  return { plan, interval, months: interval === "annual" ? 12 : 1, amount, amountKobo: amount * 100 };
}

const newRef = (slug) => `cc_${slug.slice(0, 20)}_${crypto.randomBytes(8).toString("hex")}`;

/* Remember a checkout we started, so a webhook can only grant what we asked for, at the price we asked. */
export function addPending(rest, q, email, now = Date.now()) {
  const b = rest.billing;
  for (const [ref, p] of Object.entries(b.pending)) if (now - ms(p.at) > 7 * DAY) delete b.pending[ref];
  const keys = Object.keys(b.pending);
  if (keys.length >= 20) delete b.pending[keys.sort((a, c) => ms(b.pending[a].at) - ms(b.pending[c].at))[0]];
  const reference = newRef(rest.slug);
  b.pending[reference] = { plan: q.plan.id, interval: q.interval, amountKobo: q.amountKobo, email, at: iso(now) };
  return reference;
}

/* What the restaurant still holds when a payment starts a NEW period (a different plan or interval, or the first
   payment during the trial): unused trial days carry over one for one, and unused paid time carries over by value
   (days left x old price per month / new price per month). Upgrading therefore neither loses time nor gives it away. */
function carryOverMs(cfg, b, plan, interval, now) {
  const perMonth = (p, i) => (i === "annual" ? p.annual / 12 : p.monthly);
  if (ms(b.paidUntil) > now) {
    const old = planById(cfg, b.plan);
    if (!old || isFreePlan(old) || (b.interval !== "monthly" && b.interval !== "annual")) return 0;
    const oldRate = perMonth(old, b.interval), newRate = perMonth(plan, interval);
    return oldRate > 0 && newRate > 0 ? Math.floor((ms(b.paidUntil) - now) * oldRate / newRate) : 0;
  }
  return ms(b.trialEndsAt) > now ? ms(b.trialEndsAt) - now : 0;
}

/* Grant a paid period. Idempotent on the reference: the webhook, the return page and a Paystack retry may all
   arrive for the same payment, and it counts once. Same plan and interval extend the current period; a different
   plan or interval (or a trial/lapsed restaurant) starts now plus whatever carryOverMs says is still owed. */
export function applyPayment(cfg, rest, { reference, plan: planId, interval, amountKobo, source = "paystack", by = "paystack", now = Date.now() }) {
  const b = rest.billing;
  if (b.payments.some((p) => p.reference === reference)) return { duplicate: true };
  const plan = planById(cfg, planId);
  if (!plan || isFreePlan(plan) || (interval !== "monthly" && interval !== "annual")) return { error: "unknown plan or interval" };
  const paidUntil = ms(b.paidUntil);
  const extend = b.plan === plan.id && b.interval === interval && paidUntil > now;
  const from = extend ? paidUntil : now;
  const carry = extend ? 0 : carryOverMs(cfg, b, plan, interval, now);
  const until = new Date(addMonths(from, interval === "annual" ? 12 : 1).getTime() + carry);
  const carriedDays = Math.round(carry / DAY * 10) / 10;
  b.plan = plan.id; b.interval = interval; b.paidUntil = until.toISOString();
  b.payments.push({ reference, plan: plan.id, interval, amountKobo: amountKobo ?? null, at: iso(now), source, from: iso(from), until: b.paidUntil, ...(carry ? { carriedDays } : {}) });
  if (b.payments.length > 200) b.payments.splice(0, b.payments.length - 200);
  delete b.pending[reference];
  b.notified = {}; // a fresh period re-arms the reminders
  audit(rest, by, "payment", { reference, plan: plan.id, interval, until: b.paidUntil, ...(carry ? { carriedDays } : {}) }, now);
  return { duplicate: false, paidUntil: b.paidUntil };
}

export function audit(rest, by, action, detail = {}, now = Date.now()) {
  const log = rest.billing.log; log.push({ at: iso(now), by, action, ...detail });
  if (log.length > 100) log.splice(0, log.length - 100);
}

/* A manager moves to the free plan. It must fit the tables they already have, and it must not throw away a period
   they have paid for: that one has to run out first. */
export function chooseFree(cfg, rest, by, now = Date.now()) {
  const plan = freePlanFor(cfg, modeOfRest(rest));
  if (!plan) return { error: "There is no free plan.", code: "NO_FREE_PLAN" };
  const b = rest.billing;
  if (b.plan === plan.id) return { ok: true, already: true };
  const over = tooBig(rest, plan, "Remove some or choose a paid plan.");
  if (over) return over;
  if (ms(b.paidUntil) > now) return { error: "Your paid plan is still running. You can switch to Free when it ends.", code: "PAID_RUNNING" };
  b.plan = plan.id; b.interval = null; audit(rest, by, "choose-free", { plan: plan.id }, now); return { ok: true };
}

/* Super admin controls. Each returns { error } or { ok }. */
export function adminAction(cfg, rest, body, by, now = Date.now()) {
  const b = rest.billing, a = String(body.action || "");
  if (a === "set-plan") {
    const plan = planById(cfg, body.plan);
    if (!plan) return { error: "Unknown plan." };
    if ((plan.mode || "restaurant") !== modeOfRest(rest)) return { error: "That plan is for a different kind of account." };
    b.plan = plan.id; audit(rest, by, a, { plan: plan.id }, now); return { ok: true };
  }
  if (a === "extend-trial") {
    const days = Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) return { error: "Days must be a whole number from 1 to 365." };
    const base = Math.max(ms(b.trialEndsAt), now);
    b.trialEndsAt = iso(base + days * DAY); b.notified = {}; audit(rest, by, a, { days, trialEndsAt: b.trialEndsAt }, now); return { ok: true };
  }
  if (a === "mark-paid") {
    const q = quote(cfg, rest, body.plan || b.plan, body.interval || "monthly");
    if (q.error) return q;
    const r = applyPayment(cfg, rest, { reference: `manual_${now}_${crypto.randomBytes(3).toString("hex")}`, plan: q.plan.id, interval: q.interval, amountKobo: q.amountKobo, source: "manual", by, now });
    if (body.note) audit(rest, by, "note", { note: String(body.note).slice(0, 200) }, now);
    return r.error ? r : { ok: true, paidUntil: r.paidUntil };
  }
  if (a === "give-notice") return giveNotice(cfg, rest, body.days === undefined || body.days === "" ? undefined : Number(body.days), by, now);
  if (a === "set-exempt") { b.exempt = body.exempt === true; audit(rest, by, a, { exempt: b.exempt }, now); return { ok: true }; }
  return { error: "Unknown action." };
}

/* Reminder emails still owed, by kind. The caller sends them and records them in billing.notified. */
export function dueReminders(cfg, rest, now = Date.now()) {
  const b = rest.billing, st = stateOf(cfg, rest, now), due = [];
  if (st.exempt) return due;
  const left = ms(st.endsAt) - now;
  const on = (k) => !b.notified[k];
  // A notice is an explicit decision by the operator, so it is mailed even while payments are still closed.
  if (st.status === "notice" && on("notice")) due.push("notice");
  if (st.status === "notice" && left <= 7 * DAY && on("notice-7d") && !due.includes("notice")) due.push("notice-7d");
  if (!cfg.paymentsOpen) return due; // never nag about paying before paying is possible
  if (st.status === "trial" && cfg.trialDays >= 7 && left <= 7 * DAY && on("trial-7d")) due.push("trial-7d");
  if (st.status === "trial" && left <= 2 * DAY && on("trial-2d")) due.push("trial-2d");
  if (st.status === "active" && left <= 3 * DAY && on("renew-3d")) due.push("renew-3d");
  if (st.status === "grace" && on("grace")) due.push("grace");
  if (st.status === "locked" && on("locked")) due.push("locked");
  return due;
}

/* --- Paystack --- */
function signWebhook(secret, rawBody) { return crypto.createHmac("sha512", secret).update(rawBody).digest("hex"); }
export function verifyWebhook(secret, rawBody, signature) {
  if (!secret || !signature) return false;
  const want = Buffer.from(signWebhook(secret, rawBody)), got = Buffer.from(String(signature).toLowerCase());
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

async function paystack(cfg, method, path, body) {
  if (!cfg.paystack.secret) throw Object.assign(new Error("Payments are not set up yet."), { status: 503, code: "PAYMENTS_OFF" });
  const r = await fetch(cfg.paystack.base + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${cfg.paystack.secret}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === false) throw Object.assign(new Error(j.message || `Paystack answered ${r.status}`), { status: 502, code: "PAYSTACK" });
  return j.data;
}
export const paystackInit = (cfg, { email, amountKobo, reference, callbackUrl, metadata }) =>
  paystack(cfg, "POST", "/transaction/initialize", { email, amount: amountKobo, currency: CURRENCY, reference, callback_url: callbackUrl, metadata });
export const paystackVerify = (cfg, reference) => paystack(cfg, "GET", `/transaction/verify/${encodeURIComponent(reference)}`);

/* Does a Paystack charge match a checkout we started? Returns the pending record or null. */
export function matchesPending(rest, data) {
  const p = rest.billing?.pending?.[data?.reference];
  return p && data.status === "success" && data.currency === CURRENCY && Number(data.amount) === p.amountKobo ? p : null;
}
