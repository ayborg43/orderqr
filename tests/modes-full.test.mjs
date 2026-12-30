import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";
import { cleanWhatsapp } from "../modes.js";

const SA_ENV = { SESSION_SECRET: "modes-test-secret-modes-test-secret", SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD: "super-secret-1", SIGNUP_PER_HOUR: "50" };
const signup = (c, slug, mode) => c("POST", "/api/restaurants", { body: { name: slug, slug, username: "boss", password: "boss-pass-1", email: `${slug}@diner.ng`, mode } });
const superAdmin = async (c) => ({ cookie: (await c("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "super-secret-1" } })).cookie.split(";")[0] });
const dish = (c, R, mgr, name, price, extra = {}) => c("POST", `${R}/menu`, { ...mgr, body: { name, price, category: "Food", station: "Kitchen", ...extra } });

test("Inventory: counts, adjustments with a log, auto sold-out, and orders take stock off the shelf", async () => {
  const s = await startServer(3383, { env: SA_ENV });
  try {
    const c = client(s.base), R = `/api/r/${REST}`, mgr = { cookie: s.cookie };
    const kitchen = { cookie: cookieOf((await c("POST", `${R}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } })).cookie) };
    const it = (await dish(c, R, mgr, "Zobo bottle", 500, { stock: 3, lowStockAt: 1, ingredients: [{ name: "Hibiscus", qty: 0.05, unit: "kg" }] })).body.item;
    assert.equal(it.stock, 3); assert.equal(it.lowStockAt, 1);
    assert.equal((await dish(c, R, mgr, "Bad", 500, { stock: -2 })).status, 400);
    assert.equal((await dish(c, R, mgr, "Bad", 500, { stock: 1.5 })).status, 400);
    assert.equal((await dish(c, R, mgr, "Bad", 500, { ingredients: [{ name: "", qty: 1 }] })).status, 400);
    const inv = (await c("GET", `${R}/inventory`, mgr)).body;
    assert.equal(inv.items.length, 1); assert.equal(inv.items[0].low, false); assert.ok(inv.untracked.length >= 0);
    assert.equal((await c("GET", `${R}/inventory`)).status, 401, "staff only");
    const adj = (body, who = mgr) => c("POST", `${R}/menu/${it.id}/stock`, { ...who, body });
    assert.equal((await adj({ type: "remove", qty: 1 })).body.item.stock, 2);
    const w = await adj({ type: "waste", qty: 1, note: "spilled" }, kitchen); assert.equal(w.status, 200, "the kitchen may count stock"); assert.equal(w.body.low, true);
    for (const bad of [{ type: "steal", qty: 1 }, { type: "add", qty: 0 }, { type: "add", qty: 1.5 }, { type: "add" }, {}]) assert.equal((await adj(bad)).status, 400, JSON.stringify(bad));
    assert.equal((await adj({ type: "remove", qty: 5 })).status, 409);
    assert.equal((await c("POST", `${R}/menu/${it.id}/stock`, { body: { type: "add", qty: 1 } })).status, 401);
    // an order takes stock; too many is refused; the last one flips the dish to sold out by itself
    const order = (qty) => c("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: it.id, qty }] } });
    const over = await order(2); assert.equal(over.status, 409); assert.equal(over.body.code, "OUT_OF_STOCK"); assert.equal(over.body.left, 1);
    assert.equal((await order(1)).status, 201);
    const after = (await c("GET", `${R}/menu`, mgr)).body.items.find((m) => m.id === it.id);
    assert.equal(after.stock, 0); assert.equal(after.available, false, "zero stock means sold out");
    assert.equal((await order(1)).status, 400, "sold out dishes cannot be ordered");
    const pub = (await c("GET", `${R}/menu`)).body.items.find((m) => m.id === it.id);
    assert.equal(pub.stock, undefined, "guests never see counts"); assert.equal(pub.ingredients, undefined); assert.equal(pub.available, false);
    // stock coming back reopens it
    assert.equal((await adj({ type: "add", qty: 10 })).body.item.available, true);
    const log = (await c("GET", `${R}/inventory/log?itemId=${it.id}`, mgr)).body.log;
    assert.deepEqual(log.map((l) => l.type), ["add", "order", "waste", "remove", "set"]);
    assert.equal(log[2].note, "spilled"); assert.equal(log[2].by, "kitchen"); assert.equal(log[1].before, 1); assert.equal(log[1].after, 0);
    // a person who marks it sold out keeps that decision when stock arrives
    await c("PATCH", `${R}/menu/${it.id}/sold-out`, { ...mgr, body: { soldOut: true } });
    assert.equal((await adj({ type: "add", qty: 1 })).body.item.available, false);
    // untrack
    const un = await c("PATCH", `${R}/menu/${it.id}`, { ...mgr, body: { stock: null } }); assert.equal(un.body.item.stock, undefined);
    assert.equal((await c("GET", `${R}/inventory`, mgr)).body.items.length, 0);
    // other businesses cannot touch this stock
    const other = await signup(c, "other-shop", "shop"), om = { cookie: cookieOf(other.cookie) };
    assert.ok([401, 403].includes((await c("POST", `${R}/menu/${it.id}/stock`, { ...om, body: { type: "add", qty: 1 } })).status));
    assert.equal((await c("POST", `/api/r/other-shop/menu/${it.id}/stock`, { ...om, body: { type: "add", qty: 1 } })).status, 404, "an item id from another business is unknown");
    assert.equal((await c("GET", `/api/r/other-shop/inventory`, om)).body.items.length, 0);
  } finally { s.stop(); }
});

test("Share a menu: item limit is a setting, Powered by ChopCue on free, seller page, stock on WhatsApp orders, plans by mode", async () => {
  const s = await startServer(3384, { env: SA_ENV });
  try {
    const c = client(s.base), sa = await superAdmin(c), SET = "/api/superadmin/settings";
    const base = (await c("GET", SET, sa)).body;
    assert.equal(base.modePlans.shop.freeItems, 3); assert.equal(base.modePlans.shop.basicItems, 10); assert.equal(base.modePlans.shop.paidItems, 0, "0 = unlimited"); assert.equal(base.modePlans.shop.freeBadge, true);
    assert.equal((await c("GET", SET)).status, 401);
    for (const bad of [{ shop: { freeItems: 0 } }, { shop: { freeItems: "x" } }, { spa: {} }, { shop: { nope: 1 } }, { shop: { freeBadge: "yes" } }, { events: { paidMonthly: 5 } }, []])
      assert.equal((await c("PATCH", SET, { ...sa, body: { modePlans: bad } })).status, 400, JSON.stringify(bad));
    const set = await c("PATCH", SET, { ...sa, body: { modePlans: { shop: { freeItems: 2 } } } });
    assert.equal(set.body.modePlans.shop.freeItems, 2); assert.equal(set.body.modePlans.shop.paidItems, 0, "other numbers stay");
    const shopPlans = (await c("GET", "/api/billing/plans?mode=shop")).body.plans, evPlans = (await c("GET", "/api/billing/plans?mode=events")).body.plans;
    assert.deepEqual(shopPlans.map((p) => [p.name, p.monthly, p.annual, p.items]), [["Free", 0, 0, 2], ["Seller", 2500, 25000, 10], ["Seller Plus", 5000, 50000, 0]], "proposed Share a menu prices; Seller Plus has no item limit (0); free items were set to 2 just above");
    assert.deepEqual(evPlans.map((p) => [p.name, p.monthly, p.annual, p.events]), [["Free", 0, 0, 2], ["Caterer", 7500, 75000, 10], ["Planner", 15000, 150000, 100]], "proposed Events prices");
    for (const bad of [{ shop: { paidItems: 5 } }, { shop: { basicMonthly: 5000 } }, { events: { basicEventsPerMonth: 100 } }, { events: { basicMonthly: 20000 } }])
      assert.equal((await c("PATCH", SET, { ...sa, body: { modePlans: bad } })).status, 400, "middle plan must stay below the top plan: " + JSON.stringify(bad));
    assert.equal(set.body.trialDays, 14, "saving plan numbers does not touch the trial length");

    const R = "/api/r/cake-lady", mgr = { cookie: cookieOf((await signup(c, "cake-lady", "shop")).cookie) };
    const b0 = (await c("GET", `${R}/billing`, mgr)).body;
    assert.deepEqual(b0.plans.map((p) => p.id), ["shop-free", "shop-basic", "shop-pro"], "a shop sees shop plans only");
    assert.equal(b0.plan, "shop-pro"); assert.equal(b0.status, "trial"); assert.equal(b0.limit.unit, "items"); assert.equal(b0.limit.label, "unlimited items"); assert.equal(b0.itemLimit, null); assert.equal(b0.canAddItem, true); assert.equal(b0.poweredBy, false, "no badge during the trial");
    const rb = (await c("GET", `/api/r/${REST}/billing`, { cookie: s.cookie })).body;
    assert.deepEqual(rb.plans.map((p) => p.id), ["free", "starter", "standard", "large"], "restaurant plans and prices are untouched");
    assert.deepEqual(rb.plans.map((p) => p.monthly), [0, 10000, 15000, 30000]);
    assert.equal(rb.limit.unit, "tables");
    assert.deepEqual((await c("GET", "/api/billing/plans")).body.plans.map((p) => p.id), ["free", "starter", "standard", "large"]);
    assert.deepEqual((await c("GET", "/api/billing/plans?mode=events")).body.plans.map((p) => p.id), ["events-free", "events-basic", "events-pro"]);
    assert.equal((await c("POST", `${R}/billing/checkout`, { ...mgr, body: { plan: "starter", interval: "monthly" } })).body.code, "WRONG_MODE");
    assert.equal((await c("POST", `/api/r/${REST}/billing/checkout`, { cookie: s.cookie, body: { plan: "shop-pro", interval: "monthly" } })).body.code, "WRONG_MODE");

    const a = (await dish(c, R, mgr, "Chocolate cake", 15000, { stock: 5 })).body.item, b = (await dish(c, R, mgr, "Meat pie", 800, { station: undefined })).body.item;
    assert.equal(b.station, "Kitchen", "a shop need not pick a station");
    assert.equal((await c("POST", `${R}/billing/free`, mgr)).body.plan, "shop-free");
    const third = await dish(c, R, mgr, "Puff puff", 300); assert.equal(third.status, 402); assert.equal(third.body.code, "ITEM_LIMIT"); assert.equal(third.body.limit, 2);
    assert.equal((await c("PATCH", SET, { ...sa, body: { modePlans: { shop: { freeItems: 3 } } } })).status, 200);
    assert.equal((await dish(c, R, mgr, "Puff puff", 300)).status, 201, "raising the setting takes effect at once");

    const page = await c("GET", `${R}/shop`); assert.equal(page.status, 200);
    assert.equal(page.body.poweredBy, true); assert.equal(page.body.name, "cake-lady"); assert.deepEqual(page.body.categories, ["Food"]);
    assert.equal(page.body.items.length, 3); assert.equal(page.body.items[0].stock, undefined); assert.equal(page.body.items[0].soldOut, false);
    assert.equal((await c("PATCH", SET, { ...sa, body: { modePlans: { shop: { freeBadge: false } } } })).status, 200);
    assert.equal((await c("GET", `${R}/shop`)).body.poweredBy, false, "the owner can turn the badge off");
    assert.equal((await c("GET", `/api/r/${REST}/shop`)).status, 404, "restaurants have no seller page");

    await c("PATCH", `${R}/settings`, { ...mgr, body: { whatsapp: "2348012345678" } });
    const send = (qty) => c("POST", `${R}/shop-order`, { body: { items: [{ id: a.id, qty }] } });
    assert.equal((await send(6)).status, 409); assert.equal((await send(5)).status, 200);
    assert.equal((await c("GET", `${R}/shop`)).body.items.find((i) => i.id === a.id).soldOut, true, "the last cake sold, so it shows sold out");
    assert.equal((await send(1)).body.soldOut, a.id);
    // too many items to drop to free: the move is refused and says why
    const big = (await signup(c, "big-shop", "shop")).cookie, bm = { cookie: cookieOf(big) };
    await c("PATCH", SET, { ...sa, body: { modePlans: { shop: { freeItems: 1 } } } });
    await dish(c, "/api/r/big-shop", bm, "One", 100); await dish(c, "/api/r/big-shop", bm, "Two", 100);
    const sw = await c("POST", `/api/r/big-shop/billing/free`, bm); assert.equal(sw.status, 400); assert.equal(sw.body.code, "TOO_MANY_ITEMS");
  } finally { s.stop(); }
});

test("Events: calendar, checklist, staff and suppliers, menu choices, shopping list and the events-a-month limit", async () => {
  const s = await startServer(3385, { env: SA_ENV });
  try {
    const c = client(s.base), sa = await superAdmin(c), R = "/api/r/chef-ola";
    const mgr = { cookie: cookieOf((await signup(c, "chef-ola", "events")).cookie) };
    const year = new Date().getUTCFullYear() + 1;
    const enquire = async (date, guests, name = "Tolu") => (await c("POST", `${R}/enquiries`, { body: { name, phone: "08031234567", date, guests } })).body.id;
    const e1 = await enquire(`${year}-06-10`, 100), e2 = await enquire(`${year}-06-20`, 40), e3 = await enquire(`${year}-07-05`, 60);
    assert.ok(e1 && e2 && e3);
    // calendar
    assert.equal((await c("GET", `${R}/calendar`)).status, 401);
    assert.equal((await c("GET", `${R}/calendar?month=2026-13`, mgr)).status, 400);
    const cal = (await c("GET", `${R}/calendar?month=${year}-06`, mgr)).body;
    assert.deepEqual(cal.events.map((e) => e.date), [`${year}-06-10`, `${year}-06-20`]); assert.equal(cal.limit, 100);
    // events-a-month limit is a setting
    await c("PATCH", "/api/superadmin/settings", { ...sa, body: { modePlans: { events: { freeEventsPerMonth: 1 } } } });
    assert.equal((await c("POST", `${R}/billing/free`, mgr)).body.plan, "events-free");
    const confirm = (id) => c("PATCH", `${R}/enquiries/${id}`, { ...mgr, body: { status: "confirmed" } });
    assert.equal((await confirm(e1)).status, 200);
    const full = await confirm(e2); assert.equal(full.status, 402); assert.equal(full.body.code, "EVENT_LIMIT"); assert.equal(full.body.used, 1);
    assert.equal((await confirm(e3)).status, 200, "another month has its own count");
    assert.equal((await c("GET", `${R}/calendar?month=${year}-06`, mgr)).body.confirmed, 1);
    // checklist
    const CL = `${R}/enquiries/${e1}/checklist`;
    assert.equal((await c("POST", CL, { body: { text: "x" } })).status, 401);
    assert.equal((await c("POST", CL, { ...mgr, body: { text: "" } })).status, 400);
    assert.equal((await c("POST", CL, { ...mgr, body: { text: "Book tent", due: "2026-02-30" } })).status, 400);
    const t1 = (await c("POST", CL, { ...mgr, body: { text: "Book tent", due: `${year}-05-01` } })).body.task;
    await c("POST", CL, { ...mgr, body: { text: "Order drinks" } });
    assert.equal((await c("PATCH", `${CL}/${t1.id}`, { ...mgr, body: { done: "yes" } })).status, 400);
    assert.equal((await c("PATCH", `${CL}/${t1.id}`, { ...mgr, body: { done: true } })).body.task.done, true);
    assert.equal((await c("GET", `${R}/calendar?month=${year}-06`, mgr)).body.events[0].checklistOpen, 1);
    assert.equal((await c("DELETE", `${CL}/${t1.id}`, mgr)).status, 200);
    assert.equal((await c("GET", CL, mgr)).body.checklist.length, 1);
    assert.equal((await c("PATCH", `${CL}/nope`, { ...mgr, body: { done: true } })).status, 404);
    // staff and suppliers
    assert.equal((await c("GET", `${R}/contacts`)).status, 401);
    assert.equal((await c("POST", `${R}/contacts`, { ...mgr, body: { kind: "chef", name: "Bola" } })).status, 400);
    assert.equal((await c("POST", `${R}/contacts`, { ...mgr, body: { kind: "staff", name: "B" } })).status, 400);
    assert.equal((await c("POST", `${R}/contacts`, { ...mgr, body: { kind: "staff", name: "Bola", phone: "abc" } })).status, 400);
    const bola = (await c("POST", `${R}/contacts`, { ...mgr, body: { kind: "staff", name: "Bola", phone: "0803 111 2222", role: "Server" } })).body.contact;
    const mama = (await c("POST", `${R}/contacts`, { ...mgr, body: { kind: "supplier", name: "Mama Put Foods" } })).body.contact;
    assert.equal((await c("GET", `${R}/contacts?kind=supplier`, mgr)).body.contacts.length, 1);
    assert.equal((await c("PATCH", `${R}/contacts/${bola.id}`, { ...mgr, body: { role: "Head server" } })).body.contact.role, "Head server");
    const TEAM = `${R}/enquiries/${e1}/team`;
    assert.equal((await c("PUT", TEAM, { ...mgr, body: { contactIds: ["ghost"] } })).status, 400);
    assert.equal((await c("PUT", TEAM, { ...mgr, body: { contactIds: [bola.id, mama.id] } })).status, 200);
    assert.equal((await c("GET", TEAM, mgr)).body.team.length, 2);
    await c("DELETE", `${R}/contacts/${mama.id}`, mgr);
    assert.deepEqual((await c("GET", TEAM, mgr)).body.contactIds, [bola.id], "removing a person removes them from events");
    // menu choices and the shopping list
    const jollof = (await dish(c, R, mgr, "Jollof rice", 2000, { ingredients: [{ name: "Rice", qty: 0.2, unit: "kg" }, { name: "Tomato", qty: 0.1, unit: "kg" }] })).body.item;
    const chicken = (await dish(c, R, mgr, "Fried chicken", 3000, { ingredients: [{ name: "Chicken", qty: 1, unit: "piece" }, { name: "tomato", qty: 0.05, unit: "KG" }] })).body.item;
    const salad = (await dish(c, R, mgr, "Salad", 1000)).body.item;
    const MENU = `${R}/enquiries/${e1}/menu`;
    assert.equal((await c("PUT", MENU, { ...mgr, body: { items: [{ itemId: "ghost" }] } })).status, 400);
    assert.equal((await c("PUT", MENU, { ...mgr, body: { items: [{ itemId: jollof.id }, { itemId: jollof.id }] } })).status, 400);
    assert.equal((await c("PUT", MENU, { ...mgr, body: { items: [{ itemId: jollof.id, qty: 0 }] } })).status, 400);
    const put = await c("PUT", MENU, { ...mgr, body: { items: [{ itemId: jollof.id }, { itemId: chicken.id, qty: 50 }, { itemId: salad.id, qty: 10 }] } });
    assert.deepEqual(put.body.menu.map((m) => m.qty), [100, 50, 10], "portions default to the guest count");
    const list = (await c("GET", `${R}/enquiries/${e1}/shopping-list`, mgr)).body;
    assert.deepEqual(list.items, [{ name: "Chicken", unit: "piece", qty: 50 }, { name: "Rice", unit: "kg", qty: 20 }, { name: "Tomato", unit: "kg", qty: 12.5 }]);
    assert.deepEqual(list.dishesWithoutIngredients, ["Salad"]);
    // other businesses see none of it
    const R2 = "/api/r/chef-bisi", m2 = { cookie: cookieOf((await signup(c, "chef-bisi", "events")).cookie) };
    assert.equal((await c("GET", `${R2}/contacts`, m2)).body.contacts.length, 0);
    assert.equal((await c("GET", `${R2}/enquiries`, m2)).body.enquiries.length, 0);
    assert.equal((await c("GET", `${R2}/enquiries/${e1}/shopping-list`, m2)).status, 404);
    assert.equal((await c("PATCH", `${R2}/enquiries/${e1}`, { ...m2, body: { status: "declined" } })).status, 404);
    assert.ok([401, 403].includes((await c("GET", `${R}/contacts`, m2)).status), "another business's login does not open this one");
    const e4 = await c("POST", `${R2}/enquiries`, { body: { name: "Ife", phone: "08031234567", date: `${year}-06-12`, guests: 20 } });
    assert.equal((await c("PUT", `${R2}/enquiries/${e4.body.id}/team`, { ...m2, body: { contactIds: [bola.id] } })).status, 400, "cannot use another business's people");
    // restaurants and shops have none of these routes
    for (const p of ["/calendar", "/contacts"]) assert.equal((await c("GET", `/api/r/${REST}${p}`, { cookie: s.cookie })).status, 404);
    assert.equal((await c("GET", `/api/r/${REST}/enquiries/${e1}/shopping-list`, { cookie: s.cookie })).status, 404);
  } finally { s.stop(); }
});

test("Cancelled orders give stock back (restaurant and Share a menu), and Events takes no money before a quote", async () => {
  const s = await startServer(3386, { env: SA_ENV });
  try {
    const c = client(s.base), R = `/api/r/${REST}`, mgr = { cookie: s.cookie };
    // restaurant: cancel puts the dish back and logs it; reopening takes it again; a second cancel does not double up
    const it = (await dish(c, R, mgr, "Jollof", 1500, { stock: 5 })).body.item;
    const stockOf = async (base, who, id) => (await c("GET", `${base}/menu`, who)).body.items.find((m) => m.id === id);
    const o = (await c("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: it.id, qty: 2 }] } })).body.order;
    assert.equal((await stockOf(R, mgr, it.id)).stock, 3);
    const setStatus = (status) => c("PATCH", `${R}/orders/${o.id}`, { ...mgr, body: { status } });
    assert.equal((await setStatus("Cancelled")).status, 200);
    assert.equal((await stockOf(R, mgr, it.id)).stock, 5, "cancelled order gave its dishes back");
    assert.equal((await setStatus("Cancelled")).status, 200);
    assert.equal((await stockOf(R, mgr, it.id)).stock, 5, "cancelling twice does not add twice");
    assert.equal((await setStatus("Received")).status, 200);
    assert.equal((await stockOf(R, mgr, it.id)).stock, 3, "reopened order takes them again");
    await setStatus("Cancelled");
    const log = (await c("GET", `${R}/inventory/log?itemId=${it.id}`, mgr)).body.log;
    assert.deepEqual(log.map((l) => l.type), ["return", "order", "return", "order", "set"]); // newest first
    assert.equal(log[2].qty, 2); assert.match(log[2].note, /cancelled/);
    // a dish that sold out by itself comes back on sale when the order is cancelled
    const last = (await dish(c, R, mgr, "Last one", 900, { stock: 1 })).body.item;
    const o2 = (await c("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: last.id, qty: 1 }] } })).body.order;
    assert.equal((await stockOf(R, mgr, last.id)).available, false);
    await c("PATCH", `${R}/orders/${o2.id}`, { ...mgr, body: { status: "Cancelled" } });
    const back = await stockOf(R, mgr, last.id); assert.equal(back.stock, 1); assert.equal(back.available, true);
    // an uncounted dish is untouched
    const plain = (await dish(c, R, mgr, "Water", 200)).body.item;
    const o3 = (await c("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: plain.id, qty: 1 }] } })).body.order;
    await c("PATCH", `${R}/orders/${o3.id}`, { ...mgr, body: { status: "Cancelled" } });
    assert.equal((await stockOf(R, mgr, plain.id)).stock, undefined);

    // Share a menu: the seller cancels a menu order and the stock returns
    const S = "/api/r/cake-lady", sm = { cookie: cookieOf((await signup(c, "cake-lady", "shop")).cookie) };
    await c("PATCH", `${S}/settings`, { ...sm, body: { whatsapp: "2348012345678" } });
    const cake = (await dish(c, S, sm, "Cake", 4000, { stock: 4 })).body.item;
    const sent = await c("POST", `${S}/shop-order`, { body: { items: [{ id: cake.id, qty: 3 }] } });
    assert.equal(sent.status, 200); assert.ok(sent.body.id);
    assert.equal((await stockOf(S, sm, cake.id)).stock, 1);
    assert.equal((await c("GET", `${S}/shop-orders`)).status, 401, "staff only");
    const first = (await c("GET", `${S}/shop-orders`, sm)).body.orders[0];
    assert.equal(first.status, "sent");
    assert.deepEqual([first.name, first.phone, first.note], ["", "", ""], "an order sent without contact details shows empty fields, not missing ones");
    // the seller sees who ordered: name, phone and note are kept with the order (and cut to the same lengths as the WhatsApp message)
    const named = await c("POST", `${S}/shop-order`, { body: { items: [{ id: cake.id, qty: 1 }], name: "  Ada  Obi ", phone: "0803 111 2222", note: "No nuts\nplease" } });
    assert.equal(named.status, 200); assert.equal(named.body.name, undefined, "the public reply does not echo contact details");
    const seen = (await c("GET", `${S}/shop-orders`, sm)).body.orders[0];
    assert.equal(seen.id, named.body.id); assert.deepEqual([seen.name, seen.phone, seen.note], ["Ada Obi", "0803 111 2222", "No nuts please"]);
    assert.match(named.body.message, /Name: Ada Obi/);
    assert.equal((await c("POST", `${S}/shop-orders/${named.body.id}/cancel`, sm)).status, 200, "only one cake is left, so give it back first");
    const longName = await c("POST", `${S}/shop-order`, { body: { items: [{ id: cake.id, qty: 1 }], name: "x".repeat(200), note: "y".repeat(900) } });
    const lo = (await c("GET", `${S}/shop-orders`, sm)).body.orders[0]; assert.equal(lo.id, longName.body.id); assert.deepEqual([lo.name.length, lo.note.length], [60, 300]);
    assert.equal((await c("POST", `${S}/shop-orders/${longName.body.id}/cancel`, sm)).status, 200, "put the stock back for the checks below");
    assert.equal((await c("POST", `${S}/shop-orders/${sent.body.id}/cancel`)).status, 401);
    const can = await c("POST", `${S}/shop-orders/${sent.body.id}/cancel`, sm);
    assert.equal(can.status, 200); assert.equal(can.body.order.status, "cancelled"); assert.equal(can.body.restocked[0].stock, 4);
    assert.equal((await stockOf(S, sm, cake.id)).stock, 4);
    assert.equal((await c("POST", `${S}/shop-orders/${sent.body.id}/cancel`, sm)).status, 409, "cannot cancel twice");
    assert.equal((await c("POST", `${S}/shop-orders/nope/cancel`, sm)).status, 404);
    assert.equal((await c("GET", `/api/r/${REST}/shop-orders`, mgr)).status, 404, "restaurants have no menu orders");
    const other = { cookie: cookieOf((await signup(c, "cake-two", "shop")).cookie) };
    assert.equal((await c("POST", `/api/r/cake-two/shop-orders/${sent.body.id}/cancel`, other)).status, 404, "another business cannot cancel it");
    const types = (await c("GET", `${S}/inventory/log?itemId=${cake.id}`, sm)).body.log.map((l) => l.type);
    assert.deepEqual(types, ["return", "return", "order", "return", "order", "order", "set"]);

    // Events: no deposit or payment before there is a quote
    const E = "/api/r/party-pro", em = { cookie: cookieOf((await signup(c, "party-pro", "events")).cookie) };
    const year = new Date().getUTCFullYear() + 1;
    const id = (await c("POST", `${E}/enquiries`, { body: { name: "Tolu", phone: "08031234567", date: `${year}-06-10`, guests: 50 } })).body.id;
    const upd = (body) => c("PATCH", `${E}/enquiries/${id}`, { ...em, body });
    for (const body of [{ depositAmount: 1000 }, { depositPaid: 1000 }, { balancePaid: 500 }]) {
      const r = await upd(body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.body.code, "QUOTE_REQUIRED"); assert.match(r.body.error, /quote first/i);
    }
    assert.equal((await upd({ quoteAmount: 0, depositPaid: 1000 })).status, 400, "a zero quote is no quote");
    assert.equal((await upd({ note: "call back" })).status, 200, "other edits still work without a quote");
    assert.equal((await upd({ quoteAmount: 100000, depositAmount: 30000 })).status, 200);
    assert.equal((await upd({ depositPaid: 30000 })).body.enquiry.owing, 70000);
    assert.equal((await upd({ quoteAmount: 0 })).status, 400, "the quote cannot be removed while money is recorded");
    assert.equal((await upd({ balancePaid: 80000 })).status, 400, "payments above the quote are still refused");
    assert.equal((await upd({ balancePaid: 70000 })).body.enquiry.owing, 0);
  } finally { s.stop(); }
});

test("Share a menu WhatsApp number: local numbers become 234 format on save, in public data and order links; old saved numbers are fixed once", async () => {
  assert.equal(cleanWhatsapp("0801 234 5678"), "2348012345678");
  for (const v of ["08012345678", "8012345678", "+234 801 234 5678", "2348012345678", "2340801234567 8", "002348012345678", "(0801) 234-5678"]) assert.equal(cleanWhatsapp(v), "2348012345678", v);
  assert.equal(cleanWhatsapp("447911123456"), "447911123456", "other country codes pass through");
  for (const v of ["0801234567", "080123456789", "12345", "abc", "", null, "234801234567"]) assert.equal(cleanWhatsapp(v), null, String(v));

  const s = await startServer(3387, { env: SA_ENV });
  let dir;
  try {
    dir = s.dir;
    const c = client(s.base), S = "/api/r/num-shop", sm = { cookie: cookieOf((await signup(c, "num-shop", "shop")).cookie) };
    const save = (whatsapp) => c("PATCH", `${S}/settings`, { ...sm, body: { whatsapp } });
    const saved = await save("0801 234 5678"); assert.equal(saved.status, 200);
    assert.equal(saved.body.settings.whatsapp, "2348012345678", "saved in 234 format");
    assert.equal((await c("GET", `${S}/menu`)).body.settings.whatsapp, "2348012345678", "the public menu data matches");
    const it = (await dish(c, S, sm, "Cake", 4000)).body.item;
    assert.equal((await c("GET", `${S}/shop`)).body.whatsapp, "2348012345678");
    const order = await c("POST", `${S}/shop-order`, { body: { items: [{ id: it.id, qty: 1 }] } });
    assert.match(order.body.whatsappUrl, /^https:\/\/wa\.me\/2348012345678\?text=/);
    for (const bad of ["0801234", "abc", "234801"]) { const r = await save(bad); assert.equal(r.status, 400, bad); assert.equal(r.body.field, "whatsapp"); assert.match(r.body.error, /country code/); }
    assert.equal((await save("")).status, 200); assert.equal((await c("GET", `${S}/shop`)).body.whatsapp, null, "cleared");
  } finally { s.stop(); }

  // one-time fix: a number stored in local format before this change is rewritten when the server starts
  await new Promise((r) => setTimeout(r, 400));
  const file = path.join(dir, "store.json"), store = JSON.parse(readFileSync(file, "utf8"));
  store.restaurants["num-shop"].settings.whatsapp = "08012345678";
  store.restaurants["num-shop"].settings.v = 2;
  writeFileSync(file, JSON.stringify(store));
  const s2 = await startServer(3388, { env: SA_ENV, dir });
  try {
    const c = client(s2.base);
    assert.equal((await c("GET", "/api/r/num-shop/shop")).body.whatsapp, "2348012345678", "public data is fixed");
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(JSON.parse(readFileSync(file, "utf8")).restaurants["num-shop"].settings.whatsapp, "2348012345678", "and the saved copy is rewritten");
  } finally { s2.stop(); }
});
