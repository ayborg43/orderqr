import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf } from "./helpers.mjs";

// Cross-tenant leak test beyond the menu (board card k4bb63be8b5a6).
// Two restaurants exist side by side. Every route that reads or writes tenant data is exercised
// from the OTHER tenant: staff cookie of B against A's slug, and guest table key of B against A's
// slug. Nothing of A may be read, changed or confirmed, and A's own state must be byte-for-byte
// unchanged afterwards. (The menu read has its own suite: tests/menu-key-isolation.test.mjs.)

const PORT = 3260;
const SA = "lekki-island-kitchen", SB = "maitama-grill";
const A = { name: "Lekki Island Kitchen", username: "adaora", password: "cross-tenant-a1", kitchenPassword: "cross-kitchen-a1", email: "a@lekki.example", sampleMenu: true, tables: 3 };
const B = { name: "Maitama Grill", username: "bello", password: "cross-tenant-b2", kitchenPassword: "cross-kitchen-b2", email: "b@maitama.example", sampleMenu: false, tables: 3 };
let srv, req, ckA, ckB, kA = {}, kB = {};
const gk = (slug, id, key) => ({ tableId: id, k: key });

let aItem, bItem, aOrder, bOrder, aAssist, aSettings, aMenuLen, aName;

before(async () => {
  srv = await startServer(PORT, { env: { SIGNUP_PER_HOUR: "100" } });
  req = client(srv.base);
  const a = await req("POST", "/api/restaurants", { body: A }); assert.equal(a.status, 201); assert.equal(a.body.slug, SA); ckA = cookieOf(a.cookie);
  const b = await req("POST", "/api/restaurants", { body: B }); assert.equal(b.status, 201); assert.equal(b.body.slug, SB); ckB = cookieOf(b.cookie);
  kA = Object.fromEntries((await req("GET", `/api/r/${SA}/tables`, { cookie: ckA })).body.tables.map((t) => [t.id, t.key]));
  kB = Object.fromEntries((await req("GET", `/api/r/${SB}/tables`, { cookie: ckB })).body.tables.map((t) => [t.id, t.key]));
  assert.equal(Object.keys(kA).length, 3); assert.equal(Object.keys(kB).length, 3);
  // Each tenant gets its own signature dish, so an item or order from one is unmistakable in the other.
  const amenu = (await req("GET", `/api/r/${SA}/menu`)).body; aItem = amenu.items.find((m) => m.available && !(m.modifierGroups || []).length) || amenu.items.find((m) => m.available); aSettings = amenu.settings; aMenuLen = amenu.items.length;
  aName = (await req("GET", `/api/r/${SA}/`)).body.name;
  const add = await req("POST", `/api/r/${SB}/menu`, { cookie: ckB, body: { name: "Suya Platter", category: "Mains", price: 4500, station: "Grill" } });
  assert.equal(add.status, 201); bItem = add.body.item;
  // One guest order per tenant on table 1, with the SAME idempotency key: the dedupe lookup must stay inside the tenant.
  const ao = await req("POST", `/api/r/${SA}/orders`, { body: { ...gk(SA, "1", kA["1"]), items: [{ menuItemId: aItem.id, qty: 1 }], idempotencyKey: "shared-key-1" } });
  assert.equal(ao.status, 201); aOrder = ao.body.order;
  const bo = await req("POST", `/api/r/${SB}/orders`, { body: { ...gk(SB, "1", kB["1"]), items: [{ menuItemId: bItem.id, qty: 1 }], idempotencyKey: "shared-key-1" } });
  assert.equal(bo.status, 201); bOrder = bo.body.order;
  // One open assistance request in A, for B's staff to try to close.
  const as = await req("POST", `/api/r/${SA}/assist`, { body: gk(SA, "1", kA["1"]) }); assert.equal(as.status, 201); aAssist = as.body.request;
});

after(() => srv?.stop());

test("B's staff cookie is refused on every write and read route of A", async () => {
  const tryB = (method, p, body) => req(method, `/api/r/${SA}${p}`, { cookie: ckB, body });
  const attempts = [
    ["GET", "/orders"], ["GET", "/orders?scope=open"], ["GET", `/orders/${aOrder.id}`],
    ["PATCH", `/orders/${aOrder.id}`, { status: "Served" }], ["POST", `/orders/${aOrder.id}/confirm-payment`],
    ["GET", "/orders"], ["GET", "/assist"], ["POST", `/assist/${aAssist.id}/done`],
    ["GET", "/tables"], ["POST", "/tables", { label: "Rogue" }], ["DELETE", "/tables/1"], ["POST", "/tables/1/rotate-key"], ["POST", "/tables/1/close"],
    ["PATCH", "/settings", { restaurantName: "Hijacked", cardSurchargePct: 9, holidaySurchargePct: 9, holidayMode: true }],
    ["GET", "/account"], ["PATCH", "/account", { currentPassword: A.password, newPassword: "hijack-pass-1" }],
    ["PUT", "/kitchen-password", { password: "hijack-kitchen-1" }],
    ["PATCH", `/menu/${aItem.id}`, { name: "Hijacked Dish", price: 1 }], ["PATCH", `/menu/${aItem.id}/availability`, { available: false }],
    ["DELETE", `/menu/${aItem.id}`], ["PUT", `/menu/${aItem.id}/photo`], ["DELETE", `/menu/${aItem.id}/photo`],
    ["GET", "/events"],
  ];
  for (const [m, p, body] of attempts) {
    const r = await tryB(m, p, body);
    assert.equal(r.status, 401, `${m} ${p} answered ${r.status}`);
    assert.equal(r.body.code, "AUTH_REQUIRED", `${m} ${p}`);
  }
  // Re-labelling B's cookie with A's name does not help: the slug is signed into the session.
  const relabelled = ckB.replace(`qr_staff_${SB}`, `qr_staff_${SA}`);
  assert.equal((await req("GET", `/api/r/${SA}/orders`, { cookie: relabelled })).status, 401);
  // No cookie at all gets nothing from the staff routes, the table list included.
  assert.equal((await req("GET", `/api/r/${SA}/orders`)).status, 401);
  assert.equal((await req("GET", `/api/r/${SA}/tables`)).status, 401);
  assert.equal((await req("GET", `/api/r/${SA}/assist`)).status, 401);
});

test("A is unchanged after B's staff tried every route", async () => {
  const tables = (await req("GET", `/api/r/${SA}/tables`, { cookie: ckA })).body.tables;
  assert.deepEqual(tables.map((t) => t.id), ["1", "2", "3"]);
  assert.deepEqual(Object.fromEntries(tables.map((t) => [t.id, t.key])), kA, "no table key was rotated");
  const o = (await req("GET", `/api/r/${SA}/orders/${aOrder.id}`, { cookie: ckA })).body.order;
  assert.equal(o.status, "Received"); assert.equal(o.payment.state, "awaiting-collection");
  const assist = (await req("GET", `/api/r/${SA}/assist`, { cookie: ckA })).body.requests;
  assert.ok(assist.some((r) => r.id === aAssist.id && r.done === false), "assist request still open");
  const menu = (await req("GET", `/api/r/${SA}/menu`)).body;
  assert.equal(menu.restaurant, aName, "restaurant name untouched");
  assert.equal(menu.items.length, aMenuLen, "menu untouched");
  assert.equal(menu.settings.cardSurchargePct, aSettings.cardSurchargePct);
  assert.equal(menu.settings.holidaySurchargePct, aSettings.holidaySurchargePct);
  assert.equal(menu.settings.holidayMode, aSettings.holidayMode);
  assert.equal(menu.items.find((m) => m.id === aItem.id).name, aItem.name);
  assert.equal(menu.items.find((m) => m.id === aItem.id).available, true);
  // A's own logins still work with the passwords it signed up with.
  assert.equal((await req("POST", `/api/r/${SA}/auth/login`, { body: { username: A.username, password: A.password } })).status, 200);
  assert.equal((await req("POST", `/api/r/${SA}/auth/login`, { body: { username: "kitchen", password: A.kitchenPassword } })).status, 200);
});

test("a guest holding B's table key cannot order, call staff or watch a table in A", async () => {
  const ordersBefore = (await req("GET", `/api/r/${SA}/orders?table=1&k=${kA["1"]}`)).body.orders.length;
  const bad = [
    ["POST", "/orders", { tableId: "1", k: kB["1"], items: [{ menuItemId: aItem.id, qty: 1 }] }, 400],
    ["POST", "/assist", { tableId: "1", k: kB["1"] }, 400],
    ["GET", "/table?table=1&k=" + kB["1"], undefined, 404],
    ["GET", "/orders?table=1&k=" + kB["1"], undefined, 400],
    ["GET", "/table-events?table=1&k=" + kB["1"], undefined, 400],
  ];
  for (const [m, p, body, want] of bad) {
    const r = await req(m, `/api/r/${SA}${p}`, { body });
    assert.equal(r.status, want, `${m} ${p} answered ${r.status}`);
  }
  // A table key from A, presented to B, is refused the same way.
  assert.equal((await req("POST", `/api/r/${SB}/orders`, { body: { tableId: "1", k: kA["1"], items: [{ menuItemId: bItem.id, qty: 1 }] } })).status, 400);
  assert.equal((await req("GET", `/api/r/${SB}/table?table=1&k=${kA["1"]}`)).status, 404);
  assert.equal((await req("GET", `/api/r/${SB}/orders?table=1&k=${kA["1"]}`)).status, 400);
  // Nothing was written to A by the refused calls.
  assert.equal((await req("GET", `/api/r/${SA}/orders?table=1&k=${kA["1"]}`)).body.orders.length, ordersBefore);
  assert.equal((await req("GET", `/api/r/${SA}/assist`, { cookie: ckA })).body.requests.filter((r) => r.tableId === "1" && !r.done).length, 1);
});

test("order ids collide across tenants without leaking: ORD-1 means each tenant's own order", async () => {
  // Both tenants numbered their first order ORD-1; the guest view of each table shows only its own dish.
  const ga = await req("GET", `/api/r/${SA}/orders?table=1&k=${kA["1"]}`);
  assert.equal(ga.status, 200);
  assert.ok(ga.body.orders.some((o) => o.id === aOrder.id));
  assert.ok(ga.body.orders.every((o) => o.items.every((i) => i.name !== bItem.name)), "B's dish never in A's guest view");
  const gb = await req("GET", `/api/r/${SB}/orders?table=1&k=${kB["1"]}`);
  assert.ok(gb.body.orders.some((o) => o.items.some((i) => i.name === bItem.name)));
  assert.ok(gb.body.orders.every((o) => o.items.every((i) => i.name !== aItem.name)), "A's dish never in B's guest view");
  // B's manager confirming payment on its own ORD-1 must not touch A's ORD-1.
  const conf = await req("POST", `/api/r/${SB}/orders/${aOrder.id}/confirm-payment`, { cookie: ckB });
  assert.equal(conf.status, 200);
  assert.equal(conf.body.order.tableLabel, gb.body.orders[0].tableLabel);
  const stillA = (await req("GET", `/api/r/${SA}/orders/${aOrder.id}`, { cookie: ckA })).body.order;
  assert.equal(stillA.payment.state, "awaiting-collection", "A's order was not marked paid by B");
  // The shared idempotency key did not dedupe B's order into A's: B got a 201 with B's own dish.
  assert.equal(bOrder.items[0].name, "Suya Platter");
  assert.equal(aOrder.items[0].name, aItem.name);
});

test("invoice/receipt tokens are tenant-scoped and dish photos are not served across tenants", async () => {
  // A's real order token under B's slug does not open anything in B.
  const doc = await req("GET", `/api/r/${SB}/orders/${aOrder.id}/invoice?t=${encodeURIComponent(aOrder.token)}`);
  assert.equal(doc.status, 403);
  // Even under A, a token from another tenant's order is refused.
  const swap = await req("GET", `/api/r/${SA}/orders/${aOrder.id}/receipt?t=${encodeURIComponent(bOrder.token)}`);
  assert.equal(swap.status, 403);
  // A's dish id asked for as a photo under B's slug: B has no such dish, so 404, never A's bytes.
  assert.equal((await fetch(`${srv.base}/api/r/${SB}/photos/${aItem.id}`)).status, 404);
  assert.equal((await req("GET", `/api/r/${SB}/menu/${aItem.id}/photo`, { cookie: ckB })).status, 404, "no photo GET here, and no photo PUT by B on A's dish id");
  assert.equal((await req("PUT", `/api/r/${SB}/menu/${aItem.id}/photo`, { cookie: ckB })).status, 404);
  // B's manager cannot attach or drop a photo on A's id through A either.
  assert.equal((await req("DELETE", `/api/r/${SA}/menu/${bItem.id}/photo`, { cookie: ckA })).status, 404);
});

test("slug variants (casing, encoding, trailing characters) never resolve to a tenant", async () => {
  // Banner call 9 of ADR 0001: a different spelling of A's slug must not resolve to A's data.
  const variants = ["Lekki-Island-Kitchen", "LEKKI-ISLAND-KITCHEN", "lekki%2disland-kitchen", "lekki-island-kitchen%2F", "lekki-island-kitchen-", "lekki-island-kitchen-x", "lekki_island_kitchen"];
  for (const v of variants) {
    const menu = await req("GET", `/api/r/${v}/menu`);
    assert.equal(menu.status, 404, `variant ${v} must not resolve to the API`);
    const root = await req("GET", `/api/r/${v}/`);
    assert.equal(root.status, 404, `variant ${v} must not resolve`);
    assert.notEqual(root.body && root.body.name, aName);
  }
  for (const v of ["Lekki-Island-Kitchen", "lekki-island-kitchen-x"]) {
    const page = await fetch(`${srv.base}/r/${v}`);
    assert.equal(page.status, 404, `page variant ${v} must not serve a tenant page`);
  }
  // The exact slug still works, so the variants were refused for their spelling and not because A is gone.
  assert.equal((await req("GET", `/api/r/${SA}/`)).body.name, aName);
});
