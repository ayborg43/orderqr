import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as B from "../billing.js";
import { startServer, client, DEMO } from "./helpers.mjs";

const DAY = B.DAY;
const trialOnly = ({ modePlans, defaultModePlans, ...rest }) => rest; // the Share-a-menu / Events settings have their own test
const cfg = (env = {}) => B.loadConfig({ BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: "sk_test_unit", ...env });
const mk = (c, tables = 5, now = Date.parse("2026-01-10T12:00:00Z")) => { const rest = { slug: "kano", tables: Array.from({ length: tables }, (_, i) => ({ id: String(i + 1) })) }; B.ensureBilling(c, rest, now); return rest; };

/* ---- rules (pure, explicit clock) ---- */
test("plans are config-driven and a bad config stops loudly", () => {
  const c = cfg();
  assert.deepEqual(B.plansFor(c, "restaurant").map((p) => [p.id, p.tables, p.monthly, p.annual]), [["free", 5, 0, 0], ["starter", 10, 10000, 100000], ["standard", 30, 15000, 150000], ["large", 80, 30000, 300000]]);
  assert.equal(c.trialDays, 14); assert.equal(c.graceDays, 7); assert.equal(c.trialPlan, "standard");
  const custom = cfg({ BILLING_PLANS: JSON.stringify([{ id: "solo", name: "Solo", tables: 5, monthly: 4000 }]), TRIAL_PLAN: "solo", TRIAL_DAYS: "30", GRACE_DAYS: "3" });
  assert.equal(custom.plans[0].annual, 40000, "annual defaults to 10 months");
  assert.equal(custom.trialDays, 30);
  assert.throws(() => cfg({ BILLING_PLANS: "nope" }), /not valid JSON/);
  assert.throws(() => cfg({ BILLING_PLANS: JSON.stringify([{ id: "A", tables: 1, monthly: 1000 }]) }), /bad or repeated/);
  assert.throws(() => cfg({ TRIAL_PLAN: "ghost" }), /not one of the plans/);
  assert.throws(() => cfg({ TRIAL_DAYS: "-1" }), /TRIAL_DAYS/);
});

test("a live Paystack key is refused unless explicitly allowed (test mode only)", () => {
  assert.equal(cfg({ PAYSTACK_SECRET_KEY: "sk_test_abc" }).paystack.mode, "test");
  const live = cfg({ PAYSTACK_SECRET_KEY: "sk_live_abc" });
  assert.equal(live.paystack.mode, "blocked-live-key"); assert.equal(live.paystack.secret, "");
  assert.equal(cfg({ PAYSTACK_SECRET_KEY: "sk_live_abc", PAYSTACK_ALLOW_LIVE: "1" }).paystack.mode, "live");
  assert.equal(cfg({ PAYSTACK_SECRET_KEY: "" }).paystack.mode, "off");
  assert.equal(B.loadConfig({ PAYSTACK_API_BASE: "http://x" }, { isProd: true }).paystack.base, "https://api.paystack.co", "the API base override is ignored in production");
});

test("trial, then 7 days of grace, then locked; data window reported", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), rest = mk(c, 5, t0);
  let st = B.stateOf(c, rest, t0 + 1 * DAY);
  assert.deepEqual([st.status, st.plan, st.tableLimit, st.ordering, st.daysLeft], ["trial", "standard", 30, true, 13]);
  st = B.stateOf(c, rest, t0 + 14 * DAY + 1);
  assert.deepEqual([st.status, st.ordering], ["grace", true], "ordering keeps working during grace");
  st = B.stateOf(c, rest, t0 + 21 * DAY + 1);
  assert.deepEqual([st.status, st.ordering], ["locked", false]);
  assert.equal(st.dataKeptUntil, new Date(t0 + 14 * DAY + 7 * DAY + 90 * DAY).toISOString());
  assert.equal(B.stateOf(cfg({ BILLING_ENFORCE: "0" }), rest, t0 + 99 * DAY).ordering, true, "enforcement can be switched off");
  rest.billing.exempt = true;
  assert.equal(B.stateOf(c, rest, t0 + 999 * DAY).status, "exempt");
});

test("the plan has to fit the tables the restaurant already has", () => {
  const c = cfg(), rest = mk(c, 25);
  assert.match(B.quote(c, rest, "starter", "monthly").error, /up to 10 tables and you have 25/);
  assert.equal(B.quote(c, rest, "standard", "annual").amountKobo, 15000000);
  assert.equal(B.quote(c, rest, "standard", "monthly").amountKobo, 1500000);
  assert.ok(B.quote(c, rest, "gold", "monthly").error); assert.ok(B.quote(c, rest, "large", "weekly").error);
  assert.equal(B.stateOf(c, mk(c, 30)).canAddTable, false, "at the cap, no more tables");
  assert.equal(B.stateOf(c, mk(c, 29)).canAddTable, true);
});

test("a payment counts once, extends the same plan and restarts a different one", () => {
  const c = cfg(), t0 = Date.parse("2026-01-31T10:00:00Z"), rest = mk(c, 5, t0);
  const pay = (ref, plan, interval, now) => B.applyPayment(c, rest, { reference: ref, plan, interval, amountKobo: 1, now });
  const trialLeft = Date.parse(rest.billing.trialEndsAt) - (t0 + DAY);
  assert.equal(pay("r1", "standard", "monthly", t0 + DAY).paidUntil, new Date(B.addMonths(t0 + DAY, 1).getTime() + trialLeft).toISOString(), "unused trial days ride along");
  assert.equal(B.addMonths(Date.parse("2026-01-31T00:00:00Z"), 1).toISOString(), "2026-02-28T00:00:00.000Z", "month end is clamped");
  const first = rest.billing.paidUntil;
  assert.equal(pay("r1", "standard", "monthly", t0 + 2 * DAY).duplicate, true, "same reference again does nothing");
  assert.equal(rest.billing.paidUntil, first); assert.equal(rest.billing.payments.length, 1);
  pay("r2", "standard", "monthly", t0 + 3 * DAY);
  assert.equal(rest.billing.paidUntil, B.addMonths(Date.parse(first), 1).toISOString(), "renewing early stacks on the end date");
  pay("r3", "large", "annual", t0 + 4 * DAY);
  assert.equal(rest.billing.plan, "large");
  assert.ok(Date.parse(rest.billing.paidUntil) >= B.addMonths(t0 + 4 * DAY, 12).getTime(), "a different plan starts at the payment date and never loses time");
  assert.equal(B.stateOf(c, rest, t0 + 5 * DAY).status, "active");
});

test("super admin actions: plan, extend trial, mark paid, exempt; each is audited", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T00:00:00Z"), rest = mk(c, 5, t0);
  assert.ok(B.adminAction(c, rest, { action: "extend-trial", days: 0 }, "sa", t0).error);
  assert.ok(B.adminAction(c, rest, { action: "set-plan", plan: "ghost" }, "sa", t0).error);
  assert.ok(B.adminAction(c, rest, { action: "nope" }, "sa", t0).error);
  B.adminAction(c, rest, { action: "extend-trial", days: 10 }, "sa", t0);
  assert.equal(rest.billing.trialEndsAt, new Date(t0 + 24 * DAY).toISOString());
  assert.equal(B.adminAction(c, rest, { action: "mark-paid", plan: "starter", interval: "monthly" }, "sa", t0).ok, true);
  assert.equal(rest.billing.plan, "starter"); assert.equal(rest.billing.payments[0].source, "manual");
  assert.ok(B.adminAction(c, mk(c, 25), { action: "mark-paid", plan: "starter", interval: "monthly" }, "sa", t0).error, "cannot mark a plan paid that the tables do not fit");
  B.adminAction(c, rest, { action: "set-exempt", exempt: true }, "sa", t0);
  assert.equal(B.stateOf(c, rest, t0 + 999 * DAY).status, "exempt");
  assert.ok(rest.billing.log.length >= 4 && rest.billing.log.every((l) => l.by && l.at && l.action));
});

test("reminders fire once per stage and re-arm after a payment", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T00:00:00Z"), rest = mk(c, 5, t0);
  assert.deepEqual(B.dueReminders(c, rest, t0 + DAY), []);
  assert.deepEqual(B.dueReminders(c, rest, t0 + 8 * DAY), ["trial-7d"]);
  rest.billing.notified["trial-7d"] = "x";
  assert.deepEqual(B.dueReminders(c, rest, t0 + 8 * DAY), []);
  assert.deepEqual(B.dueReminders(c, rest, t0 + 13 * DAY), ["trial-2d"]);
  assert.deepEqual(B.dueReminders(c, rest, t0 + 15 * DAY), ["grace"]);
  assert.deepEqual(B.dueReminders(c, rest, t0 + 25 * DAY), ["locked"]);
});

test("webhook signatures: HMAC-SHA512 of the raw body, constant time, wrong or missing = rejected", () => {
  const body = Buffer.from('{"event":"charge.success"}');
  const sig = crypto.createHmac("sha512", "sk_test_k").update(body).digest("hex");
  assert.equal(B.verifyWebhook("sk_test_k", body, sig), true);
  assert.equal(B.verifyWebhook("sk_test_k", body, sig.toUpperCase()), true);
  assert.equal(B.verifyWebhook("sk_test_k", Buffer.from('{"event":"charge.success" }'), sig), false, "a changed byte fails");
  assert.equal(B.verifyWebhook("sk_test_other", body, sig), false);
  assert.equal(B.verifyWebhook("sk_test_k", body, ""), false);
  assert.equal(B.verifyWebhook("", body, sig), false);
});

/* ---- the running server, with a mock Paystack ---- */
const KEY = "sk_test_mockmockmock";
function mockPaystack() {
  const calls = [], outcomes = new Map();
  const srv = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      const send = (code, o) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
      if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { status: false, message: "Invalid key" });
      if (req.url === "/transaction/initialize") {
        const b = JSON.parse(raw); calls.push(b);
        return send(200, { status: true, data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, reference: b.reference } });
      }
      const v = req.url.match(/^\/transaction\/verify\/(.+)$/);
      if (v) {
        const ref = decodeURIComponent(v[1]), init = calls.find((c) => c.reference === ref);
        if (!init) return send(404, { status: false, message: "Transaction reference not found" });
        const status = outcomes.get(ref) || "success";
        return send(200, { status: true, data: { reference: ref, status, amount: init.amount, currency: init.currency, metadata: init.metadata } });
      }
      send(404, { status: false });
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ base: `http://127.0.0.1:${srv.address().port}`, calls, outcomes, close: () => srv.close() })));
}
const hook = (s, body, { key = KEY, sig } = {}) => {
  const raw = JSON.stringify(body);
  return fetch(`${s.base}/api/paystack/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": sig ?? crypto.createHmac("sha512", key).update(raw).digest("hex") }, body: raw });
};
const charge = (reference, amount, extra = {}) => ({ event: "charge.success", data: { reference, amount, currency: "NGN", status: "success", metadata: { slug: DEMO }, ...extra } });
const env = (ps, extra = {}) => ({ BILLING_ENABLED: "1", SESSION_SECRET: "billing-test-secret-billing-test", PAYSTACK_SECRET_KEY: KEY, PAYSTACK_API_BASE: ps.base, PUBLIC_BASE_URL: "https://chopcue.com.ng", ...extra });

test("checkout → signed webhook activates the plan once; forged, wrong-amount and replayed events change nothing", async () => {
  const ps = await mockPaystack(), s = await startServer(3320, { env: env(ps) });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const info = (await api("GET", `${base}/billing`, { cookie: s.cookie })).body;
    assert.deepEqual([info.status, info.plan, info.tableLimit, info.paystack], ["trial", "standard", 30, "test"]);
    assert.equal((await api("GET", `${base}/billing`)).status, 401, "managers only");
    assert.equal((await api("POST", `${base}/billing/checkout`, { body: { plan: "standard", interval: "monthly" } })).status, 401);
    assert.equal((await api("POST", `${base}/billing/checkout`, { cookie: s.cookie, body: { plan: "gold", interval: "monthly" } })).status, 400);

    const co = await api("POST", `${base}/billing/checkout`, { cookie: s.cookie, body: { plan: "standard", interval: "annual" } });
    assert.equal(co.status, 200, JSON.stringify(co.body));
    const ref = co.body.reference;
    assert.match(co.body.authorizationUrl, new RegExp(ref));
    assert.deepEqual([ps.calls[0].amount, ps.calls[0].currency, ps.calls[0].email, ps.calls[0].metadata.slug], [15000000, "NGN", "admin@test.example", DEMO], "150,000 naira in kobo, NGN, receipt email, tenant");
    assert.equal(ps.calls[0].callback_url, `https://chopcue.com.ng/r/${DEMO}/billing`);

    // Forged: no signature, wrong signature, signed with another key.
    assert.equal((await hook(s, charge(ref, 15000000), { sig: "" })).status, 401);
    assert.equal((await hook(s, charge(ref, 15000000), { sig: "abc" })).status, 401);
    assert.equal((await hook(s, charge(ref, 15000000), { key: "sk_test_other" })).status, 401);
    // Signed but wrong amount, unknown reference, other tenant, failed status: acknowledged, nothing granted.
    for (const ev of [charge(ref, 100), charge("cc_unknown", 15000000), charge(ref, 15000000, { metadata: { slug: "nobody" } }), charge(ref, 15000000, { status: "failed" }), { event: "transfer.success", data: {} }]) {
      const r = await hook(s, ev); assert.equal(r.status, 200); assert.equal((await r.json()).result, "ignored");
    }
    assert.equal((await api("GET", `${base}/billing`, { cookie: s.cookie })).body.status, "trial");

    const ok = await hook(s, charge(ref, 15000000)); assert.equal((await ok.json()).result, "applied");
    let st = (await api("GET", `${base}/billing`, { cookie: s.cookie })).body;
    assert.deepEqual([st.status, st.plan, st.interval], ["active", "standard", "annual"]);
    assert.equal(st.payments[0].reference, ref); assert.equal(st.payments[0].amountKobo, 15000000);
    const until = st.paidUntil;
    const again = await hook(s, charge(ref, 15000000)); assert.equal((await again.json()).result, "duplicate");
    st = (await api("GET", `${base}/billing`, { cookie: s.cookie })).body;
    assert.equal(st.paidUntil, until, "a Paystack retry does not extend again"); assert.equal(st.payments.length, 1);
  } finally { s.stop(); ps.close(); }
});

test("return page verifies with Paystack and activates; pending and failed payments do not", async () => {
  const ps = await mockPaystack(), s = await startServer(3321, { env: env(ps) });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, as = { cookie: s.cookie };
    const ref = (await api("POST", `${base}/billing/checkout`, { ...as, body: { plan: "standard", interval: "monthly" } })).body.reference;
    assert.equal((await api("GET", `${base}/billing/verify?reference=cc_nope`, as)).status, 404);
    ps.outcomes.set(ref, "abandoned");
    let v = await api("GET", `${base}/billing/verify?reference=${ref}`, as);
    assert.equal(v.status, 200, JSON.stringify(v.body)); assert.equal(v.body.status, "trial"); assert.equal(v.body.result, "abandoned");
    ps.outcomes.set(ref, "success");
    v = await api("GET", `${base}/billing/verify?reference=${ref}`, as);
    assert.deepEqual([v.body.status, v.body.plan, v.body.result], ["active", "standard", "paid"]);
    const until = v.body.paidUntil;
    v = await api("GET", `${base}/billing/verify?reference=${ref}`, as);
    assert.equal(v.body.paidUntil, until, "visiting the return page twice does not double-pay");
    assert.equal((await (await hook(s, charge(ref, 1500000))).json()).result, "duplicate", "the webhook after the return page is a duplicate");
  } finally { s.stop(); ps.close(); }
});

test("starter is refused when the restaurant already has more tables than it allows; no payments without keys", async () => {
  const ps = await mockPaystack(), s = await startServer(3322, { env: env(ps) });
  const off = await startServer(3323, { env: { SESSION_SECRET: "billing-test-secret-billing-test" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, as = { cookie: s.cookie };
    for (let i = 0; i < 0; i++) await api("POST", `${base}/tables`, { ...as, body: {} });
    // 12 tables exist: starter (10) must be refused, standard accepted.
    const r = await api("POST", `${base}/billing/checkout`, { ...as, body: { plan: "starter", interval: "monthly" } });
    assert.equal(r.status, 400); assert.equal(r.body.code, "TOO_MANY_TABLES"); assert.equal(ps.calls.length, 0, "Paystack was never called");
    // No Paystack key at all: clear 503, trial still works.
    const o = client(off.base);
    const c = await o("POST", `/api/r/${DEMO}/billing/checkout`, { cookie: off.cookie, body: { plan: "standard", interval: "monthly" } });
    assert.equal(c.status, 503); assert.equal(c.body.code, "PAYMENTS_OFF");
    assert.equal((await o("GET", `/api/r/${DEMO}/billing`, { cookie: off.cookie })).body.paystack, "off");
    assert.equal((await fetch(`${off.base}/api/paystack/webhook`, { method: "POST", body: "{}" })).status, 503, "webhook is off without a key");
  } finally { s.stop(); off.stop(); ps.close(); }
});

test("table cap: plan limit blocks adding tables; signup beyond the trial limit is refused", async () => {
  const small = JSON.stringify([{ id: "tiny", name: "Tiny", tables: 12, monthly: 5000 }, { id: "bigger", name: "Bigger", tables: 14, monthly: 9000 }]);
  const s = await startServer(3324, { env: { SESSION_SECRET: "billing-test-secret-billing-test", BILLING_PLANS: small, TRIAL_PLAN: "tiny" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, as = { cookie: s.cookie };
    const full = await api("POST", `${base}/tables`, { ...as, body: {} });
    assert.equal(full.status, 402); assert.equal(full.body.code, "PLAN_LIMIT"); assert.equal(full.body.tableLimit, 12);
    assert.equal((await api("GET", `${base}/tables`, as)).body.tables.length, 12, "nothing was added");
    const tooMany = await api("POST", "/api/restaurants", { body: { name: "Big Place", slug: "big-place", username: "bigmgr", password: "password123", email: "b@x.example", tables: 13 } });
    assert.equal(tooMany.status, 400); assert.equal(tooMany.body.field, "tables"); assert.match(tooMany.body.error, /up to 12 tables/);
    const ok = await api("POST", "/api/restaurants", { body: { name: "Fits Place", slug: "fits-place", username: "fitsmgr", password: "password123", email: "f@x.example", tables: 12 } });
    assert.equal(ok.status, 201);
    const plans = await api("GET", "/api/billing/plans");
    assert.deepEqual(plans.body.plans.map((p) => p.id), ["tiny", "bigger"]); assert.equal(plans.body.currency, "NGN");
  } finally { s.stop(); }
});

test("expiry: grace keeps ordering, then guest ordering pauses while the manager keeps access and data; paying turns it back on", async () => {
  const ps = await mockPaystack();
  const dir = mkdtempSync(path.join(tmpdir(), "chopcue-bill-"));
  // GRACE_DAYS=0 and TRIAL_DAYS=0: the trial is already over at signup, so the restaurant is locked at once.
  const s = await startServer(3325, { dir, env: env(ps, { TRIAL_DAYS: "0", GRACE_DAYS: "0" }) });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, as = { cookie: s.cookie };
    assert.equal((await api("GET", `${base}/`)).body.ordering, false);
    assert.equal((await api("GET", `${base}/menu`)).body.ordering, false);
    const blocked = await api("POST", `${base}/orders`, { body: { ...s.k("1"), items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(blocked.status, 403); assert.equal(blocked.body.code, "ORDERING_PAUSED"); assert.match(blocked.body.error, /ask a waiter/);
    // Manager keeps everything: login, menu, tables, billing, orders.
    assert.equal((await api("GET", `${base}/tables`, as)).status, 200);
    assert.equal((await api("GET", `${base}/orders?scope=open`, as)).status, 200);
    const st = (await api("GET", `${base}/billing`, as)).body;
    assert.deepEqual([st.status, st.ordering], ["locked", false]); assert.ok(st.dataKeptUntil);
    assert.equal((await api("GET", `${base}/menu`)).body.items.length > 0, true, "menu data is intact");

    const ref = (await api("POST", `${base}/billing/checkout`, { ...as, body: { plan: "standard", interval: "monthly" } })).body.reference;
    await hook(s, charge(ref, 1500000));
    assert.equal((await api("GET", `${base}/`)).body.ordering, true);
    const placed = await api("POST", `${base}/orders`, { body: { ...s.k("1"), items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));

    // The paid period survives a restart.
    s.stop(); await new Promise((r) => setTimeout(r, 400));
    const s2 = await startServer(3326, { dir, env: env(ps, { TRIAL_DAYS: "0", GRACE_DAYS: "0" }) });
    try {
      const again = client(s2.base);
      const login = await again("POST", `${base}/auth/login`, { body: { username: "admin", password: "admin123" } });
      const st2 = (await again("GET", `${base}/billing`, { cookie: login.cookie.split(";")[0] })).body;
      assert.deepEqual([st2.status, st2.plan, st2.interval, st2.payments.length], ["active", "standard", "monthly", 1]);
    } finally { s2.stop(); }
  } finally { s.stop(); ps.close(); }
});

test("an upgraded store without billing data gets a fresh trial at boot", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "chopcue-bill-old-"));
  const s = await startServer(3327, { dir, env: { SESSION_SECRET: "billing-test-secret-billing-test" } });
  s.stop(); await new Promise((r) => setTimeout(r, 400));
  const file = path.join(dir, "store.json"), store = JSON.parse(readFileSync(file, "utf8"));
  delete store.restaurants[DEMO].billing; (await import("node:fs")).writeFileSync(file, JSON.stringify(store));
  const s2 = await startServer(3328, { dir, env: { SESSION_SECRET: "billing-test-secret-billing-test" } });
  try {
    const api = client(s2.base);
    const login = await api("POST", `/api/r/${DEMO}/auth/login`, { body: { username: "admin", password: "admin123" } });
    const st = (await api("GET", `/api/r/${DEMO}/billing`, { cookie: login.cookie.split(";")[0] })).body;
    assert.deepEqual([st.status, st.daysLeft], ["trial", 14]);
  } finally { s2.stop(); }
});

test("super admin sees plan status and can change plan, extend trial, mark paid, exempt", async () => {
  const s = await startServer(3329, { env: { SESSION_SECRET: "billing-test-secret-billing-test", SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD: "super-secret-1", TRIAL_DAYS: "0", GRACE_DAYS: "0", BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: KEY } });
  try {
    const api = client(s.base);
    const sa = { cookie: (await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "super-secret-1" } })).cookie.split(";")[0] };
    const ov = (await api("GET", "/api/superadmin/overview", sa)).body;
    assert.equal(ov.restaurants.find((r) => r.slug === DEMO).billing.status, "locked");
    assert.deepEqual(ov.totals.billing, { locked: 1 });
    const url = `/api/superadmin/restaurants/${DEMO}/billing`;
    assert.equal((await api("GET", url)).status, 401, "super admin only");
    assert.equal((await api("POST", url, { ...sa, body: { action: "extend-trial", days: 0 } })).status, 400);
    assert.equal((await api("POST", url, { ...sa, body: { action: "extend-trial", days: 20 } })).body.billing.status, "trial");
    assert.equal((await api("POST", url, { ...sa, body: { action: "mark-paid", plan: "standard", interval: "monthly" } })).body.billing.status, "active");
    assert.equal((await api("POST", url, { ...sa, body: { action: "set-exempt", exempt: true } })).body.billing.status, "exempt");
    const detail = (await api("GET", url, sa)).body;
    assert.equal(detail.payments[0].source, "manual"); assert.ok(detail.log.some((l) => l.action === "set-exempt" && l.by === "superadmin:owner"));
  } finally { s.stop(); }
});

test("reminder emails go out once", async () => {
  const outbox = mkdtempSync(path.join(tmpdir(), "chopcue-bill-mail-"));
  const s = await startServer(3330, { env: { SESSION_SECRET: "billing-test-secret-billing-test", MAIL_OUTBOX_DIR: outbox, PUBLIC_BASE_URL: "https://chopcue.com.ng", BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: KEY, TRIAL_DAYS: "1", BILLING_SWEEP_MS: "150" } });
  try {
    const sent = async () => { await new Promise((r) => setTimeout(r, 900)); return readdirSync(outbox).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(outbox, f), "utf8"))).filter((m) => /trial ends/.test(m.subject)); };
    const first = await sent();
    assert.equal(first.length, 1, "one reminder for the one trial that is about to end");
    assert.equal(first[0].to, "admin@test.example"); assert.match(first[0].text, /https:\/\/chopcue\.com\.ng\/r\/test-restaurant\/billing/);
    assert.match(first[0].text, /Free plan: up to 5 tables, free forever/, "the reminder tells a restaurant it can switch to Free");
    assert.equal((await sent()).length, 1, "the next sweeps do not repeat it");
  } finally { s.stop(); }
});

test("payments stay closed unless BILLING_ENABLED=1 AND a key is set; closed never locks anyone out", () => {
  const t0 = Date.parse("2026-01-10T12:00:00Z");
  for (const env of [{ PAYSTACK_SECRET_KEY: "sk_test_x" }, { BILLING_ENABLED: "1" }, { BILLING_ENABLED: "0", PAYSTACK_SECRET_KEY: "sk_test_x" }, {}]) {
    const c = B.loadConfig(env), rest = mk(c, 5, t0);
    assert.equal(c.paymentsOpen, false);
    const st = B.stateOf(c, rest, t0 + 400 * DAY);
    assert.deepEqual([st.status, st.ordering, st.paymentsOpen, st.tableLimit], ["pilot", true, false, 30], "a long-ended trial is a pilot, ordering stays on, the table cap still holds");
    assert.deepEqual(B.dueReminders(c, rest, t0 + 13 * DAY), [], "no reminders before paying is possible");
  }
  assert.equal(B.loadConfig({ BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: "sk_live_x" }).paymentsOpen, false, "a live key stays closed without PAYSTACK_ALLOW_LIVE");
  assert.equal(B.loadConfig({ BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: "sk_test_x" }).paymentsOpen, true);
});

test("opening payments gives restaurants with an ended trial one final week, once", () => {
  const closed = B.loadConfig({}), open = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), now = t0 + 60 * DAY;
  const old = mk(closed, 5, t0), fresh = mk(closed, 5, now - 2 * DAY), paid = mk(closed, 5, t0), ex = mk(closed, 5, t0);
  B.applyPayment(closed, paid, { reference: "r1", plan: "starter", interval: "annual", amountKobo: 1e7, now: t0 }); ex.billing.exempt = true;
  assert.equal(B.onPaymentsOpen(open, old, now), true);
  assert.equal(B.stateOf(open, old, now).status, "trial"); assert.equal(B.stateOf(open, old, now).daysLeft, 7);
  assert.equal(B.onPaymentsOpen(open, old, now + 3 * DAY), false, "only once");
  assert.equal(B.stateOf(open, old, now + 7 * DAY + 1).status, "grace");
  B.onPaymentsOpen(open, fresh, now); assert.equal(B.stateOf(open, fresh, now).daysLeft, 12, "a trial with time left is not shortened or extended");
  B.onPaymentsOpen(open, paid, now); assert.equal(B.stateOf(open, paid, now).status, "active");
  assert.equal(B.onPaymentsOpen(open, ex, now), false);
  assert.equal(B.onPaymentsOpen(closed, mk(closed, 1, t0), now), false, "nothing happens while payments are closed");
});

test("key set but BILLING_ENABLED off: no checkout, no webhook, ordering open, plan API says payment opens soon", async () => {
  const ps = await mockPaystack();
  const s = await startServer(3331, { env: { SESSION_SECRET: "billing-test-secret-billing-test", PAYSTACK_SECRET_KEY: KEY, PAYSTACK_API_BASE: ps.base, TRIAL_DAYS: "0", GRACE_DAYS: "0" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const c = await api("POST", `${base}/billing/checkout`, { cookie: s.cookie, body: { plan: "standard", interval: "monthly" } });
    assert.equal(c.status, 503); assert.equal(c.body.code, "PAYMENTS_OFF"); assert.equal(ps.calls.length, 0);
    assert.equal((await hook(s, charge("x", 1500000))).status, 503);
    const b = await api("GET", `${base}/billing`, { cookie: s.cookie });
    assert.equal(b.body.paymentsOpen, false); assert.equal(b.body.status, "pilot"); assert.equal(b.body.ordering, true);
    assert.equal((await api("GET", `/api/billing/plans`)).body.paymentsOpen, false);
    assert.equal((await api("GET", `${base}/menu`)).body.ordering, true);
  } finally { s.stop(); ps.close(); }
});

test("a restaurant created while payments are open is never touched by the opening flip", () => {
  const open = cfg(), t0 = Date.parse("2026-03-01T12:00:00Z");
  const r = mk(open, 5, t0);
  assert.equal(r.billing.openedAt, new Date(t0).toISOString(), "stamped at creation");
  // trial runs out (grace) and a later boot must not hand out a fresh week
  const later = t0 + (open.trialDays + 2) * DAY, before = r.billing.trialEndsAt;
  assert.equal(B.onPaymentsOpen(open, r, later), false);
  assert.equal(r.billing.trialEndsAt, before);
  assert.equal(B.stateOf(open, r, later).status, "grace");
  assert.ok(!(r.billing.log || []).some((l) => l.action === "payments-opened"));
  // created while closed: no stamp until payments open
  const c = mk(B.loadConfig({}), 5, t0); assert.equal(c.billing.openedAt, undefined);
});

test("a free plan never locks, cannot be paid for, and fits only small restaurants", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z");
  const big = mk(c, 6, t0), small = mk(c, 4, t0);
  assert.equal(B.chooseFree(c, big, "m", t0).code, "TOO_MANY_TABLES");
  assert.equal(big.billing.plan, "standard", "a refused switch changes nothing");
  assert.equal(B.chooseFree(c, small, "m", t0).ok, true);
  for (const d of [1, 20, 400]) {
    const st = B.stateOf(c, small, t0 + d * DAY);
    assert.equal(st.status, "free"); assert.equal(st.ordering, true); assert.equal(st.tableLimit, 5); assert.equal(st.planName, "Free");
  }
  assert.equal(B.stateOf(c, small, t0).canAddTable, true);
  small.tables.push({ id: "5" });
  assert.equal(B.stateOf(c, small, t0).canAddTable, false, "the 5-table cap still applies");
  assert.deepEqual(B.dueReminders(c, small, t0 + 400 * DAY), [], "no payment reminders on a free plan");
  assert.equal(B.quote(c, small, "free", "monthly").code, "FREE_PLAN");
  assert.ok(B.applyPayment(c, small, { reference: "x", plan: "free", interval: "monthly", now: t0 }).error);
  assert.equal(B.chooseFree(c, small, "m", t0).already, true);
  // a paid period that is still running is not thrown away
  const paid = mk(c, 3, t0);
  B.applyPayment(c, paid, { reference: "p1", plan: "starter", interval: "monthly", amountKobo: 1e6, now: t0 });
  assert.equal(B.chooseFree(c, paid, "m", t0 + DAY).code, "PAID_RUNNING");
  assert.equal(B.chooseFree(c, paid, "m", t0 + 70 * DAY).ok, true);
  // a paid plan can be bought again from free
  B.applyPayment(c, small, { reference: "p2", plan: "standard", interval: "monthly", amountKobo: 1e6, now: t0 + 50 * DAY });
  assert.equal(B.stateOf(c, small, t0 + 51 * DAY).status, "active");
  assert.throws(() => cfg({ BILLING_PLANS: JSON.stringify([{ id: "tiny", tables: 1, monthly: 50 }]) }), /0 \(a free plan\) or at least 100/);
});

test("free plan over HTTP: listed, cannot be checked out, and switching is checked against the tables", async () => {
  const s = await startServer(3353, { env: { SESSION_SECRET: "billing-test-secret-billing-test" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, as = { cookie: s.cookie };
    const plans = await api("GET", "/api/billing/plans");
    assert.deepEqual(plans.body.plans.map((p) => p.id), ["free", "starter", "standard", "large"]);
    const c = await api("POST", `${base}/billing/checkout`, { ...as, body: { plan: "free", interval: "monthly" } });
    assert.equal(c.status, 400); assert.equal(c.body.code, "FREE_PLAN");
    const f = await api("POST", `${base}/billing/free`, { ...as, body: {} });
    assert.equal(f.status, 400); assert.equal(f.body.code, "TOO_MANY_TABLES", "the demo has more than 5 tables");
    assert.notEqual((await api("GET", `${base}/billing`, as)).body.plan, "free");
  } finally { s.stop(); }
});

test("super admin sets the default trial length without a redeploy; it applies to new sign-ups and survives a restart", async () => {
  const env = { SESSION_SECRET: "billing-test-secret-billing-test", SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD: "super-secret-1", BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: KEY, SIGNUP_PER_HOUR: "50" };
  const s = await startServer(3347, { env });
  let dir = s.dir;
  try {
    const api = client(s.base);
    const url = "/api/superadmin/settings";
    assert.equal((await api("GET", url)).status, 401, "super admin only");
    const sa = { cookie: (await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "super-secret-1" } })).cookie.split(";")[0] };
    assert.deepEqual(trialOnly((await api("GET", url, sa)).body), { trialDays: 14, envTrialDays: 14, customTrialDays: false });
    for (const bad of [-1, 366, 1.5, "abc", "", undefined]) assert.equal((await api("PUT", url, { ...sa, body: { trialDays: bad } })).status, 400, `rejects ${bad}`);
    assert.deepEqual(trialOnly((await api("PATCH", url, { ...sa, body: { trialDays: 30 } })).body), { trialDays: 30, envTrialDays: 14, customTrialDays: true });
    assert.equal((await api("GET", "/api/billing/plans")).body.trialDays, 30, "public pages show the new length");
    const signup = (slug) => api("POST", "/api/restaurants", { body: { name: slug, slug, username: "boss", password: "boss-pass-1", email: `${slug}@diner.ng`, tables: 5 } });
    assert.equal((await signup("new-one")).status, 201);
    const detail = (await api("GET", `/api/superadmin/restaurants/new-one/billing`, sa)).body;
    assert.equal(detail.billing.daysLeft, 30, "a new restaurant gets 30 days");
    assert.equal((await api("GET", `/api/superadmin/restaurants/${DEMO}/billing`, sa)).body.billing.daysLeft, 14, "restaurants already running keep theirs");
    s.stop(); await new Promise((r) => setTimeout(r, 300));
    const s2 = await startServer(3347, { env, dir });
    try {
      const api2 = client(s2.base);
      const sa2 = { cookie: (await api2("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "super-secret-1" } })).cookie.split(";")[0] };
      assert.equal((await api2("GET", url, sa2)).body.trialDays, 30, "kept after restart");
      assert.deepEqual(trialOnly((await api2("PUT", url, { ...sa2, body: { trialDays: null } })).body), { trialDays: 14, envTrialDays: 14, customTrialDays: false }, "null goes back to the server setting");
    } finally { s2.stop(); }
  } finally { s.stop(); }
});

/* ---- notice period for restaurants that outgrew the Free plan ---- */
test("a notice period keeps everything working, then the normal grace and lock follow", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), now = t0 + 60 * DAY;
  const big = mk(c, 8, t0);
  assert.equal(c.noticeDays, 30); assert.equal(cfg({ NOTICE_DAYS: "45" }).noticeDays, 45); assert.throws(() => cfg({ NOTICE_DAYS: "0" }), /NOTICE_DAYS/);
  assert.equal(B.stateOf(c, big, now).status, "locked", "without a notice this restaurant would already be locked");
  assert.deepEqual(B.giveNotice(c, big, undefined, "superadmin:owner", now), { ok: true, noticeEndsAt: new Date(now + 30 * DAY).toISOString() });
  for (const d of [0, 15, 29]) { const st = B.stateOf(c, big, now + d * DAY); assert.deepEqual([st.status, st.ordering, st.canAddTable], ["notice", true, true]); }
  assert.equal(B.stateOf(c, big, now).daysLeft, 30); assert.equal(B.stateOf(c, big, now).noticeEndsAt, new Date(now + 30 * DAY).toISOString());
  assert.equal(B.stateOf(c, big, now + 31 * DAY).status, "grace");
  assert.equal(B.stateOf(c, big, now + 38 * DAY).status, "locked");
  assert.equal(big.billing.log.at(-1).action, "give-notice");
});

test("a notice only ever extends, and a restaurant that moves to Free or pays is unaffected by it", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), now = t0 + 60 * DAY;
  const r = mk(c, 4, t0);
  B.giveNotice(c, r, 30, "x", now); const first = r.billing.noticeEndsAt;
  B.giveNotice(c, r, 10, "x", now + DAY); assert.equal(r.billing.noticeEndsAt, first, "a shorter notice never shortens");
  assert.ok(B.giveNotice(c, r, 0, "x", now).error); assert.ok(B.giveNotice(c, r, 1.5, "x", now).error); assert.ok(B.giveNotice(c, r, 366, "x", now).error);
  assert.equal(B.chooseFree(c, r, "m", now).ok, true); assert.equal(B.stateOf(c, r, now + 90 * DAY).status, "free");
  const p = mk(c, 4, t0); B.applyPayment(c, p, { reference: "r", plan: "starter", interval: "annual", amountKobo: 1e7, now }); B.giveNotice(c, p, 5, "x", now);
  assert.equal(B.stateOf(c, p, now + 10 * DAY).status, "active", "a paid year is not shortened or relabelled");
  assert.equal(B.adminAction(c, mk(c, 6, t0), { action: "give-notice", days: "abc" }, "sa", now).error, "Days must be a whole number from 1 to 365.");
});

test("opening payments gives a restaurant over the Free limit the full notice, a small one a final week", () => {
  const closed = B.loadConfig({}), open = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), now = t0 + 60 * DAY;
  const big = mk(closed, 9, t0), small = mk(closed, 5, t0);
  B.onPaymentsOpen(open, big, now); B.onPaymentsOpen(open, small, now);
  assert.deepEqual([B.stateOf(open, big, now).status, B.stateOf(open, big, now).daysLeft], ["notice", 30]);
  assert.deepEqual([B.stateOf(open, small, now).status, B.stateOf(open, small, now).daysLeft], ["trial", 7]);
});

test("the notice is mailed when given and again a week before it ends, with the Free plan explained", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z"), now = t0 + 60 * DAY, closed = B.loadConfig({});
  const r = mk(c, 8, t0); B.giveNotice(c, r, 30, "sa", now);
  assert.deepEqual(B.dueReminders(c, r, now), ["notice"]);
  assert.deepEqual(B.dueReminders(closed, r, now), ["notice"], "mailed even while payments are still closed: an operator chose to give it");
  r.billing.notified.notice = "x";
  assert.deepEqual(B.dueReminders(c, r, now + 10 * DAY), []);
  assert.deepEqual(B.dueReminders(c, r, now + 24 * DAY), ["notice-7d"]);
  const short = mk(c, 8, t0); B.giveNotice(c, short, 3, "sa", now);
  assert.deepEqual(B.dueReminders(c, short, now), ["notice"], "a notice shorter than a week must not send both mails at once");
});

test("super admin can give notice over HTTP and the restaurant gets one email naming the Free plan", async () => {
  const outbox = mkdtempSync(path.join(tmpdir(), "chopcue-notice-mail-"));
  const s = await startServer(3340, { env: { SESSION_SECRET: "billing-test-secret-billing-test", SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD: "super-secret-1", MAIL_OUTBOX_DIR: outbox, BILLING_SWEEP_MS: "150" } });
  try {
    const api = client(s.base);
    const sa = { cookie: (await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "super-secret-1" } })).cookie.split(";")[0] };
    const url = `/api/superadmin/restaurants/${DEMO}/billing`;
    assert.equal((await api("POST", url, { ...sa, body: { action: "give-notice", days: -3 } })).status, 400);
    const r = await api("POST", url, { ...sa, body: { action: "give-notice" } });
    assert.equal(r.status, 200); assert.equal(r.body.billing.status, "notice"); assert.ok(r.body.billing.noticeEndsAt);
    const mails = async () => { await new Promise((x) => setTimeout(x, 900)); return readdirSync(outbox).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(outbox, f), "utf8"))).filter((m) => /Notice:/.test(m.subject)); };
    const got = await mails();
    assert.equal(got.length, 1); assert.match(got[0].text, /Free plan: up to 5 tables, free forever/); assert.match(got[0].text, /Nothing changes until/);
    assert.equal((await mails()).length, 1, "sent once");
  } finally { s.stop(); }
});

test("switching plan or interval carries unused time over by value, and never gives time away", () => {
  const c = cfg(), t0 = Date.parse("2026-01-10T12:00:00Z");
  const pay = (r, ref, plan, interval, now) => B.applyPayment(c, r, { reference: ref, plan, interval, amountKobo: 1, now });
  // paying during the trial keeps the trial days (one for one)
  const t = mk(c, 3, t0), left = Date.parse(t.billing.trialEndsAt) - (t0 + 4 * DAY);
  pay(t, "t1", "starter", "monthly", t0 + 4 * DAY);
  assert.equal(Date.parse(t.billing.paidUntil), B.addMonths(t0 + 4 * DAY, 1).getTime() + left);
  assert.equal(t.billing.payments[0].carriedDays, Math.round(left / DAY * 10) / 10);
  // starter yearly (10 months of price for 12) then large monthly: credit is worth less time, not 11 free months
  const r = mk(c, 3, t0 + 60 * DAY);
  pay(r, "a1", "starter", "annual", t0 + 60 * DAY);
  const day = t0 + 90 * DAY, remaining = Date.parse(r.billing.paidUntil) - day;
  pay(r, "a2", "large", "monthly", day);
  const carried = Date.parse(r.billing.paidUntil) - B.addMonths(day, 1).getTime();
  const expected = Math.floor(remaining * (c.plans.find((p) => p.id === "starter").annual / 12) / c.plans.find((p) => p.id === "large").monthly);
  assert.equal(carried, expected);
  assert.ok(carried > 0 && carried < remaining / 2, "worth less than the time left, because large costs more");
  // same plan and interval still just extends
  const e = mk(c, 3, t0 + 60 * DAY);
  pay(e, "e1", "standard", "monthly", t0 + 60 * DAY); const end = e.billing.paidUntil;
  pay(e, "e2", "standard", "monthly", t0 + 65 * DAY);
  assert.equal(e.billing.paidUntil, B.addMonths(Date.parse(end), 1).toISOString());
  assert.equal(e.billing.payments[1].carriedDays, undefined);
  // after a lapse nothing is carried
  const l = mk(c, 3, t0 + 60 * DAY);
  pay(l, "l1", "standard", "monthly", t0 + 60 * DAY);
  pay(l, "l2", "standard", "annual", t0 + 200 * DAY);
  assert.equal(l.billing.paidUntil, B.addMonths(t0 + 200 * DAY, 12).toISOString());
});

test("Starter fits 10 tables and Large fits 80: checkout and adding tables both respect the limits", async () => {
  const c = cfg(), t0 = Date.now();
  const mkTables = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), label: `Table ${i + 1}`, key: `k${i + 1}` }));
  const quoteFor = (n) => { const r = mk(c, n, t0); return (plan) => B.quote(c, r, plan, "monthly"); };
  assert.equal(quoteFor(10)("starter").error, undefined, "10 tables fit Starter");
  assert.equal(quoteFor(11)("starter").code, "TOO_MANY_TABLES", "11 tables do not");
  assert.equal(quoteFor(80)("large").error, undefined, "80 tables fit Large");
  assert.equal(quoteFor(81)("large").code, "TOO_MANY_TABLES");
  assert.equal(quoteFor(31)("standard").code, "TOO_MANY_TABLES");

  const hashSync = (pw) => { const salt = "testsalt"; return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 32).toString("base64url")}`; };
  const mkRest = (slug, tables, plan) => {
    const r = { slug, name: slug, createdAt: "2026-01-01T00:00:00.000Z", tables: mkTables(tables), menu: [], orders: [], assistRequests: [], settings: { cardSurchargePct: 0, holidaySurchargePct: 10, holidayMode: false, v: 2 }, seq: 1100, sessions: {}, staff: [{ username: "boss", role: "manager", email: "boss@diner.ng", hash: hashSync("boss-pass-1") }] };
    B.ensureBilling(c, r, t0); B.applyPayment(c, r, { reference: `p_${slug}`, plan, interval: "annual", amountKobo: 1, now: t0 });
    return r;
  };
  const s = await startServer(3371, { store: { restaurants: { "big-place": mkRest("big-place", 79, "large"), "mid-place": mkRest("mid-place", 30, "standard") } }, env: { SESSION_SECRET: "billing-test-secret-billing-test" } });
  try {
    const api = client(s.base);
    const login = async (slug) => ({ cookie: (await api("POST", `/api/r/${slug}/auth/login`, { body: { username: "boss", password: "boss-pass-1" } })).cookie.split(";")[0] });
    const big = await login("big-place"), mid = await login("mid-place");
    assert.equal((await api("GET", "/api/r/big-place/billing", big)).body.tableLimit, 80);
    assert.equal((await api("POST", "/api/r/big-place/tables", { ...big, body: {} })).status, 201, "the 80th table is allowed on Large");
    const full = await api("POST", "/api/r/big-place/tables", { ...big, body: {} });
    assert.equal(full.status, 402); assert.equal(full.body.code, "PLAN_LIMIT"); assert.equal(full.body.tableLimit, 80);
    const midFull = await api("POST", "/api/r/mid-place/tables", { ...mid, body: {} });
    assert.equal(midFull.status, 402); assert.equal(midFull.body.tableLimit, 30, "Standard still stops at 30");
  } finally { s.stop(); }
});

test("live key path: with PAYSTACK_ALLOW_LIVE=1 payments open and the live key signs webhooks; without it everything stays closed", async () => {
  const LIVE = "sk_live_unit_test_key_not_real";
  const base = { SESSION_SECRET: "billing-test-secret-billing-test", BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: LIVE };
  const closed = await startServer(3372, { env: base });
  const open = await startServer(3373, { env: { ...base, PAYSTACK_ALLOW_LIVE: "1" } });
  try {
    assert.equal((await (await fetch(`${closed.base}/api/billing/plans`)).json()).paymentsOpen, false, "a live key without the allow flag keeps payments closed");
    assert.equal((await hook(closed, charge("cc_x", 100), { key: LIVE })).status, 503, "and the webhook is off");
    assert.equal((await (await fetch(`${open.base}/api/billing/plans`)).json()).paymentsOpen, true, "with the allow flag payments open");
    const api = client(open.base);
    assert.equal((await api("GET", `/api/r/${DEMO}/billing`, { cookie: open.cookie })).body.paystack, "live");
    assert.equal((await hook(open, charge("cc_x", 100), { sig: "" })).status, 401, "no signature");
    assert.equal((await hook(open, charge("cc_x", 100), { key: "sk_test_other" })).status, 401, "signed with another key");
    const r = await hook(open, charge("cc_unknown", 100), { key: LIVE });
    assert.equal(r.status, 200); assert.equal((await r.json()).result, "ignored", "signed with the live key but nothing was asked for: nothing granted");
  } finally { closed.stop(); open.stop(); }
});

test("the marketing plans in public/site.js equal the server's DEFAULT_PLANS (id, tables, monthly, yearly)", () => {
  const src = readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "../public/site.js"), "utf8");
  const win = {};
  new Function("window", "document", src)(win, { readyState: "complete", getElementById: () => null, querySelectorAll: () => [], addEventListener() {} });
  const site = win.CHOPCUE.plans.map((p) => [p.id, p.tables, p.price, p.yearly]);
  assert.deepEqual(site, B.DEFAULT_PLANS.map((p) => [p.id, p.tables, p.monthly, p.annual]), "site.js and billing.js DEFAULT_PLANS must list the same plans");
});
