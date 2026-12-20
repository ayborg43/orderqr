import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { readFileSync } from "node:fs";
import * as B from "../billing.js";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

const ENV = { BILLING_ENABLED: "1", PAYSTACK_SECRET_KEY: "sk_test_abc", PAYSTACK_WEBHOOK_SECRET: "whsec_test", PAYSTACK_PLAN_STARTER: "PLN_starter", PAYSTACK_PLAN_PRO: "PLN_pro",
  BILLING_STARTER_PRICE_NGN: "10000", BILLING_PRO_PRICE_NGN: "25000", BILLING_FREE_TABLES: "5", BILLING_STARTER_TABLES: "8", BILLING_PRO_TABLES: "100", BILLING_GRACE_DAYS: "7", BILLING_TRIAL_DAYS: "14" };
const cfg = (o = {}) => B.billingConfig({ ...ENV, ...o });
const NOW = Date.parse("2026-12-20T10:00:00Z"), D = B.DAY;

/* ---------- pure rules ---------- */
test("billing is off by default and never limits anything when off", () => {
  const off = B.billingConfig({});
  assert.equal(off.enabled, false);
  assert.equal(B.canAddTable(off, { tables: new Array(500) }).ok, true);
  assert.equal(B.ensureBilling(off, {}), false, "no record is created while off");
});

test("a new restaurant gets a trial of the trial plan; no trial days means free", () => {
  const b = B.newBilling(cfg(), NOW);
  assert.equal(b.status, "trialing"); assert.equal(b.plan, "starter");
  assert.equal(B.access(cfg(), b, NOW + 13 * D).plan, "starter");
  assert.deepEqual(B.access(cfg(), b, NOW + 15 * D), { plan: "free", reason: "trial-ended" });
  assert.equal(B.newBilling(cfg({ BILLING_TRIAL_DAYS: "0" }), NOW).status, "free");
});

test("past_due keeps the plan for the grace period, then drops to free; nothing is deleted", () => {
  const c = cfg(), rest = { tables: new Array(8).fill({}), billing: { plan: "starter", status: "past_due", graceUntil: new Date(NOW + 7 * D).toISOString() } };
  assert.equal(B.access(c, rest.billing, NOW + 6 * D).reason, "grace");
  assert.deepEqual(B.access(c, rest.billing, NOW + 8 * D), { plan: "free", reason: "payment-failed" });
  const room = B.canAddTable(c, rest, NOW + 8 * D);
  assert.equal(room.ok, false); assert.equal(room.limit, 5);
  assert.equal(rest.tables.length, 8, "existing tables are untouched");
  assert.equal(B.publicStatus(c, rest, NOW + 8 * D).overLimit, true);
});

test("active access ends when a cancelled period ends, or when renewal never arrives past grace", () => {
  const c = cfg(), end = new Date(NOW + 10 * D).toISOString();
  assert.equal(B.access(c, { plan: "pro", status: "active", currentPeriodEnd: end, cancelAtPeriodEnd: true }, NOW + 9 * D).plan, "pro");
  assert.equal(B.access(c, { plan: "pro", status: "active", currentPeriodEnd: end, cancelAtPeriodEnd: true }, NOW + 11 * D).plan, "free");
  assert.equal(B.access(c, { plan: "pro", status: "active", currentPeriodEnd: end }, NOW + 16 * D).plan, "pro");
  assert.equal(B.access(c, { plan: "pro", status: "active", currentPeriodEnd: end }, NOW + 18 * D).reason, "lapsed");
});

const sign = (secret, raw) => crypto.createHmac("sha512", secret).update(raw).digest("hex");
test("webhook signature: legacy header, new header, wrong secret, stale timestamp, empty body", () => {
  const c = cfg(), raw = Buffer.from('{"event":"charge.success","data":{}}');
  assert.equal(B.verifySignature(c, raw, { "x-paystack-signature": sign("sk_test_abc", raw) }, NOW), true);
  assert.equal(B.verifySignature(c, raw, { "x-paystack-signature": sign("sk_test_other", raw) }, NOW), false);
  assert.equal(B.verifySignature(c, Buffer.from(raw + " "), { "x-paystack-signature": sign("sk_test_abc", raw) }, NOW), false, "a changed body fails");
  const t = Math.floor(NOW / 1000), hex = crypto.createHmac("sha512", "whsec_test").update(`${t}.`).update(raw).digest("hex");
  assert.equal(B.verifySignature(c, raw, { "paystack-signature": `t=${t},v1=whk_1:${hex}` }, NOW), true);
  assert.equal(B.verifySignature(c, raw, { "paystack-signature": `t=${t},v1=whk_1:${"0".repeat(128)},v1=whk_2:${hex}` }, NOW), true, "any matching v1 counts");
  assert.equal(B.verifySignature(c, raw, { "paystack-signature": `t=${t},v1=whk_1:${hex}` }, NOW + 301e3), false, "older than 300 s is a replay");
  assert.equal(B.verifySignature(c, Buffer.alloc(0), { "x-paystack-signature": sign("sk_test_abc", "") }, NOW), false);
  assert.equal(B.verifySignature(B.billingConfig({ ...ENV, PAYSTACK_SECRET_KEY: "" }), raw, { "x-paystack-signature": sign("", raw) }, NOW), false, "no secret, no trust");
});

test("events move a restaurant through paid, failed, cancelled; a stale subscription's events are ignored", () => {
  const c = cfg(), rest = { slug: "r1", tables: [], billing: { ...B.newBilling(c, NOW), checkout: { reference: "ref1", plan: "pro", email: "a@b.co", at: new Date(NOW).toISOString() } } };
  const paid = { event: "charge.success", data: { reference: "ref1", currency: "NGN", paid_at: new Date(NOW).toISOString(), customer: { customer_code: "CUS_1", email: "a@b.co" }, plan: { plan_code: "PLN_pro" }, metadata: { slug: "r1" } } };
  assert.equal(B.applyEvent(c, rest, paid, NOW).applied, true);
  assert.equal(rest.billing.status, "active"); assert.equal(rest.billing.plan, "pro"); assert.equal(rest.billing.paystack.customerCode, "CUS_1");
  assert.equal(rest.billing.checkout, undefined, "checkout is closed once paid");
  B.applyEvent(c, rest, { event: "subscription.create", data: { subscription_code: "SUB_1", email_token: "tok", status: "active", next_payment_date: new Date(NOW + 30 * D).toISOString(), plan: { plan_code: "PLN_pro" }, customer: { customer_code: "CUS_1" } } }, NOW);
  assert.equal(rest.billing.currentPeriodEnd, new Date(NOW + 30 * D).toISOString()); assert.equal(rest.billing.paystack.emailToken, "tok");
  assert.equal(B.applyEvent(c, rest, { event: "invoice.payment_failed", data: { subscription: { subscription_code: "SUB_OLD" } } }, NOW).why, "other-subscription");
  assert.equal(rest.billing.status, "active");
  B.applyEvent(c, rest, { event: "invoice.payment_failed", data: { subscription: { subscription_code: "SUB_1" } } }, NOW + 30 * D);
  assert.equal(rest.billing.status, "past_due"); const grace = rest.billing.graceUntil;
  assert.equal(B.applyEvent(c, rest, { event: "invoice.payment_failed", data: { subscription: { subscription_code: "SUB_1" } } }, NOW + 31 * D).applied, false);
  assert.equal(rest.billing.graceUntil, grace, "a repeat does not extend the grace period");
  B.applyEvent(c, rest, { event: "invoice.update", data: { paid: true, status: "success", subscription: { subscription_code: "SUB_1", next_payment_date: new Date(NOW + 60 * D).toISOString() } } }, NOW + 31 * D);
  assert.equal(rest.billing.status, "active"); assert.equal(rest.billing.graceUntil, null);
  B.applyEvent(c, rest, { event: "subscription.disable", data: { subscription_code: "SUB_1" } }, NOW + 40 * D);
  assert.equal(rest.billing.status, "canceled");
});

test("a charge is ignored when it is not NGN, not for a known plan, or names a plan only in metadata", () => {
  const c = cfg(), mk = () => ({ slug: "r2", tables: [], billing: B.newBilling(c, NOW) });
  const r1 = mk(); assert.equal(B.applyEvent(c, r1, { event: "charge.success", data: { currency: "USD", plan: { plan_code: "PLN_pro" } } }, NOW).why, "currency");
  const r2 = mk(); assert.equal(B.applyEvent(c, r2, { event: "charge.success", data: { currency: "NGN", plan: { plan_code: "PLN_unknown" } } }, NOW).applied, false);
  const r3 = mk(); assert.equal(B.applyEvent(c, r3, { event: "charge.success", data: { currency: "NGN", reference: "x", metadata: { slug: "r2", plan: "pro", billing: true } } }, NOW).applied, false);
  assert.equal(r3.billing.status, "trialing");
});

test("the Docker image copies every file server.js imports", () => {
  const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
  const copied = dockerfile.split("\n").filter((l) => l.startsWith("COPY ")).join(" ");
  const imports = [...readFileSync(new URL("../server.js", import.meta.url), "utf8").matchAll(/from "\.\/([\w.-]+\.js)"/g)];
  assert.ok(imports.length >= 1);
  for (const m of imports) assert.ok(copied.includes(m[1]), `Dockerfile must COPY ${m[1]}`);
});

/* ---------- end to end with a fake Paystack ---------- */
let fake, fakeCalls = [], srvOn, srvOff, reqOn, reqOff, ck, saCk, ref1;
const SA = { username: "owner", password: "super-secret-1" };
const webhook = (raw, secret = "sk_test_abc") => fetch(`${srvOn.base}/api/billing/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": sign(secret, raw) }, body: raw });

before(async () => {
  fake = http.createServer((rq, rs) => {
    let body = ""; rq.on("data", (c) => (body += c)); rq.on("end", () => {
      fakeCalls.push({ method: rq.method, url: rq.url, auth: rq.headers.authorization, body: body ? JSON.parse(body) : null });
      rs.setHeader("Content-Type", "application/json");
      if (rq.url === "/transaction/initialize") return rs.end(JSON.stringify({ status: true, data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc", reference: JSON.parse(body).reference } }));
      if (rq.url.startsWith("/transaction/verify/")) return rs.end(JSON.stringify({ status: true, data: { status: "success", amount: 1000000, currency: "NGN", reference: decodeURIComponent(rq.url.split("/").pop()), customer: { customer_code: "CUS_9", email: "admin@test.example" }, paid_at: new Date().toISOString() } }));
      if (rq.url === "/subscription/disable") return rs.end(JSON.stringify({ status: true, message: "Subscription disabled successfully" }));
      if (rq.url.endsWith("/manage/link")) return rs.end(JSON.stringify({ status: true, data: { link: "https://paystack.com/manage/subscriptions/x" } }));
      rs.statusCode = 404; rs.end("{}");
    });
  });
  await new Promise((r) => fake.listen(3171, r));
  srvOn = await startServer(3172, { env: { ...ENV, PAYSTACK_API_BASE: "http://localhost:3171", BILLING_TRIAL_DAYS: "0", PUBLIC_BASE_URL: "http://localhost:3172", SUPERADMIN_USER: SA.username, SUPERADMIN_PASSWORD: SA.password, SESSION_SECRET: "test-secret" } });
  srvOff = await startServer(3173, {});
  reqOn = client(srvOn.base); reqOff = client(srvOff.base); ck = srvOn.cookie;
  saCk = cookieOf((await reqOn("POST", "/api/superadmin/auth/login", { body: SA })).cookie);
});
after(() => { srvOn?.stop(); srvOff?.stop(); fake?.close(); });

test("with billing off: no limit, no billing routes, no webhook", async () => {
  assert.equal((await reqOff("GET", `/api/r/${REST}/billing`, { cookie: srvOff.cookie })).status, 404);
  assert.equal((await fetch(`${srvOff.base}/api/billing/webhook`, { method: "POST", body: "{}" })).status, 404);
  assert.equal((await reqOff("GET", "/api/superadmin/billing")).status, 401);
  for (let i = 0; i < 3; i++) assert.equal((await reqOff("POST", `/api/r/${REST}/tables`, { cookie: srvOff.cookie, body: {} })).status, 201);
});

test("with billing on and no trial: the free table limit blocks adding, never removing", async () => {
  const st = await reqOn("GET", `/api/r/${REST}/billing`, { cookie: ck });
  assert.equal(st.status, 200); assert.equal(st.body.effectivePlan, "free"); assert.equal(st.body.limits.tables, 5);
  assert.equal(st.body.usage.tables, 12); assert.equal(st.body.overLimit, true);
  const add = await reqOn("POST", `/api/r/${REST}/tables`, { cookie: ck, body: {} });
  assert.equal(add.status, 402); assert.equal(add.body.code, "PLAN_LIMIT");
  assert.equal((await reqOn("GET", `/api/r/${REST}/tables`, { cookie: ck })).body.tables.length, 12, "all 12 tables still there");
  const order = await reqOn("POST", `/api/r/${REST}/orders`, { body: { ...srvOn.k("12"), idempotencyKey: "over-1", items: [{ menuItemId: "fries", qty: 1 }] } });
  assert.equal(order.status, 201, "guests can still order at every table");
  assert.equal((await reqOn("GET", `/api/r/${REST}/billing`)).status, 401, "managers only");
});

test("checkout starts a Paystack transaction for the chosen plan and returns the hosted page", async () => {
  fakeCalls = [];
  const co = await reqOn("POST", `/api/r/${REST}/billing/checkout`, { cookie: ck, body: { plan: "pro" } });
  assert.equal(co.status, 200); assert.equal(co.body.url, "https://checkout.paystack.com/abc");
  const call = fakeCalls.find((c) => c.url === "/transaction/initialize");
  assert.equal(call.auth, "Bearer sk_test_abc"); assert.equal(call.body.plan, "PLN_pro"); assert.equal(call.body.email, "admin@test.example"); assert.equal(call.body.currency, "NGN");
  assert.deepEqual(JSON.parse(call.body.metadata), { slug: REST, plan: "pro", billing: true });
  assert.match(call.body.callback_url, /^http:\/\/localhost:3172\/r\/test-restaurant\/admin\?billing=return/);
  assert.equal((await reqOn("POST", `/api/r/${REST}/billing/checkout`, { cookie: ck, body: { plan: "free" } })).status, 400);
  ref1 = co.body.reference;
});

test("webhook: bad signature 401, valid charge activates pro, a resend is a no-op, then the limit rises", async () => {
  const body = JSON.stringify({ event: "charge.success", data: { reference: ref1, currency: "NGN", status: "success", paid_at: new Date().toISOString(), customer: { customer_code: "CUS_1", email: "admin@test.example" }, plan: { plan_code: "PLN_pro" }, metadata: { slug: REST } } });
  assert.equal((await webhook(body, "wrong-secret")).status, 401);
  assert.equal((await fetch(`${srvOn.base}/api/billing/webhook`, { method: "POST", body })).status, 401, "unsigned");
  const ok = await webhook(body); assert.equal(ok.status, 200); assert.equal((await ok.json()).applied, true);
  const again = await (await webhook(body)).json(); assert.equal(again.duplicate, true);
  const st = (await reqOn("GET", `/api/r/${REST}/billing`, { cookie: ck })).body;
  assert.equal(st.status, "active"); assert.equal(st.effectivePlan, "pro"); assert.equal(st.limits.tables, 100); assert.equal(st.overLimit, false);
  assert.equal((await reqOn("POST", `/api/r/${REST}/tables`, { cookie: ck, body: {} })).status, 201);
});

test("webhook: subscription.create links the subscription; payment failure starts grace; unplaceable events are retried", async () => {
  const sc = JSON.stringify({ event: "subscription.create", data: { subscription_code: "SUB_77", email_token: "etok", status: "active", next_payment_date: new Date(Date.now() + 30 * D).toISOString(), plan: { plan_code: "PLN_pro" }, customer: { customer_code: "CUS_1", email: "admin@test.example" } } });
  assert.equal((await webhook(sc)).status, 200);
  const fail = JSON.stringify({ event: "invoice.payment_failed", data: { subscription: { subscription_code: "SUB_77" }, customer: { customer_code: "CUS_1" } } });
  assert.equal((await webhook(fail)).status, 200);
  const st = (await reqOn("GET", `/api/r/${REST}/billing`, { cookie: ck })).body;
  assert.equal(st.status, "past_due"); assert.equal(st.effectivePlan, "pro", "still pro during grace"); assert.ok(st.graceUntil);
  const lost = JSON.stringify({ event: "subscription.create", data: { subscription_code: "SUB_X", plan: { plan_code: "PLN_pro" }, customer: { customer_code: "CUS_NOBODY", email: "nobody@x.co" } } });
  assert.equal((await webhook(lost)).status, 409, "non-2xx so Paystack retries");
  assert.equal((await webhook(JSON.stringify({ event: "transfer.success", data: {} }))).status, 200, "events we do not use are acknowledged");
});

test("verify after redirect, cancel and manage link call Paystack with the stored subscription", async () => {
  fakeCalls = [];
  const co = await reqOn("POST", `/api/r/${REST}/billing/checkout`, { cookie: ck, body: { plan: "starter" } });
  assert.equal(co.status, 200, "past_due allows a fresh checkout");
  const v = await reqOn("POST", `/api/r/${REST}/billing/verify`, { cookie: ck, body: { reference: co.body.reference } });
  assert.equal(v.status, 200); assert.equal(v.body.paid, true); assert.equal(v.body.billing.plan, "starter"); assert.equal(v.body.billing.status, "active");
  assert.equal((await reqOn("POST", `/api/r/${REST}/billing/verify`, { cookie: ck, body: { reference: "someone-elses" } })).status, 400);
  assert.equal((await reqOn("GET", `/api/r/${REST}/billing/manage`, { cookie: ck })).body.url, "https://paystack.com/manage/subscriptions/x");
  const cancel = await reqOn("POST", `/api/r/${REST}/billing/cancel`, { cookie: ck });
  assert.equal(cancel.status, 200); assert.equal(cancel.body.billing.cancelAtPeriodEnd, true);
  const dis = fakeCalls.find((c) => c.url === "/subscription/disable");
  assert.deepEqual(dis.body, { code: "SUB_77", token: "etok" });
  assert.equal(cancel.body.billing.effectivePlan, "starter", "paid time is kept until the period ends");
});

test("super admin sees who pays, can grant a plan, and sees the problems left to configure", async () => {
  const ov = await reqOn("GET", "/api/superadmin/billing", { cookie: saCk });
  assert.equal(ov.status, 200); assert.deepEqual(ov.body.config.problems, []);
  const row = ov.body.restaurants.find((r) => r.slug === REST);
  assert.equal(row.plan, "starter"); assert.equal(row.mrrNgn, 10000); assert.equal(ov.body.totals.mrrNgn, 10000); assert.equal(ov.body.totals.paying, 1);
  assert.equal(JSON.stringify(ov.body).includes("sk_test_abc"), false, "no secret in the response");
  assert.equal((await reqOn("GET", "/api/superadmin/billing", { cookie: ck })).status, 401);
  assert.equal((await reqOn("POST", `/api/superadmin/restaurants/${REST}/billing/grant`, { cookie: saCk, body: { plan: "pro", days: 30 } })).status, 409, "refuses to override a live Paystack subscription");
  const other = await reqOn("POST", "/api/restaurants", { body: { name: "Comp Kitchen", username: "comp", password: "password-1", email: "c@k.example", tables: 2 } });
  assert.equal(other.status, 201);
  const g = await reqOn("POST", "/api/superadmin/restaurants/comp-kitchen/billing/grant", { cookie: saCk, body: { plan: "pro", days: 30 } });
  assert.equal(g.status, 200); assert.equal(g.body.billing.status, "comp"); assert.equal(g.body.billing.effectivePlan, "pro");
  assert.equal((await reqOn("POST", "/api/superadmin/restaurants/comp-kitchen/billing/grant", { cookie: saCk, body: { plan: "pro", days: 0 } })).status, 400);
});
