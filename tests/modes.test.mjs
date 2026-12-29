import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf } from "./helpers.mjs";

const signup = (c, slug, mode, extra = {}) => c("POST", "/api/restaurants", { body: { name: slug, slug, username: "boss", password: "boss-pass-1", email: `${slug}@diner.ng`, ...(mode ? { mode } : {}), ...extra } });
const future = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

test("sign-up picks a mode; restaurants stay as they were, shop and events have no tables or kitchen login", async () => {
  const s = await startServer(3380, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const c = client(s.base);
    assert.equal((await signup(c, "old-style")).body.mode, "restaurant", "no mode given: a normal restaurant");
    assert.equal((await c("GET", "/api/r/old-style")).body.mode, "restaurant");
    assert.equal((await signup(c, "badmode", "spa")).status, 400);
    const shop = await signup(c, "cake-lady", "shop", { tables: 12, kitchenPassword: "kitchen-pass-1" });
    assert.equal(shop.status, 201); assert.equal(shop.body.mode, "shop"); assert.equal(shop.body.kitchenUser, null, "no kitchen login");
    const me = (await c("GET", "/api/r/cake-lady")).body;
    assert.equal(me.mode, "shop");
    const mgr = { cookie: cookieOf(shop.cookie) };
    const bill = (await c("GET", "/api/r/cake-lady/billing", mgr)); assert.equal(bill.status, 200);
    assert.equal((await c("POST", "/api/r/cake-lady/auth/login", { body: { username: "kitchen", password: "kitchen-pass-1" } })).status, 401);
    // events routes do not exist for a restaurant or a shop
    assert.equal((await c("POST", "/api/r/old-style/enquiries", { body: {} })).status, 404);
    assert.equal((await c("GET", "/api/r/cake-lady/packages")).status, 404);
  } finally { s.stop(); }
});

test("Share-a-menu: the basket is priced from the menu and becomes a WhatsApp message", async () => {
  const s = await startServer(3381, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const c = client(s.base), R = "/api/r/cake-lady";
    const mgr = { cookie: cookieOf((await signup(c, "cake-lady", "shop")).cookie) };
    const add = async (name, price) => (await c("POST", `${R}/menu`, { ...mgr, body: { name, price, category: "Cakes", station: "Kitchen" } })).body.item;
    const choc = await add("Chocolate cake", 15000), pie = await add("Meat pie", 800);
    const order = (body) => c("POST", `${R}/shop-order`, { body });
    assert.equal((await order({ items: [{ id: choc.id, qty: 1 }] })).body.code, "NO_WHATSAPP", "the seller must set a number first");
    assert.equal((await c("PATCH", `${R}/settings`, { ...mgr, body: { whatsapp: "abc" } })).status, 400);
    assert.equal((await c("PATCH", `${R}/settings`, { ...mgr, body: { whatsapp: "+234 801 234 5678" } })).body.settings.whatsapp, "2348012345678");
    const ok = await order({ name: "Ada", phone: "08011112222", note: "Birthday, Sat", items: [{ id: choc.id, qty: 1 }, { id: pie.id, qty: 4 }], price: 1 });
    assert.equal(ok.status, 200); assert.equal(ok.body.total, 18200, "price comes from the menu, never from the customer");
    assert.match(ok.body.message, /1 x Chocolate cake/); assert.match(ok.body.message, /Name: Ada/);
    const u = new URL(ok.body.whatsappUrl); assert.equal(u.host, "wa.me"); assert.equal(u.pathname, "/2348012345678");
    assert.equal(u.searchParams.get("text"), ok.body.message);
    for (const bad of [{ items: [] }, { items: [{ id: "ghost", qty: 1 }] }, { items: [{ id: pie.id, qty: 0 }] }, { items: [{ id: pie.id, qty: 1.5 }] }, { items: [{ id: pie.id, qty: 1 }, { id: pie.id, qty: 2 }] }, {}])
      assert.equal((await order(bad)).status, 400, JSON.stringify(bad));
    await c("PATCH", `${R}/menu/${pie.id}/sold-out`, { ...mgr, body: { soldOut: true } });
    const gone = await order({ items: [{ id: pie.id, qty: 1 }] }); assert.equal(gone.status, 409); assert.equal(gone.body.soldOut, pie.id);
    assert.equal((await c("GET", `${R}/menu`)).status, 200, "the shop menu is public");
  } finally { s.stop(); }
});

test("Events: packages, enquiries, quote and deposit records, with the right people allowed in", async () => {
  const s = await startServer(3382, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const c = client(s.base), R = "/api/r/chef-ola";
    const mgr = { cookie: cookieOf((await signup(c, "chef-ola", "events")).cookie) };
    assert.equal((await c("POST", `${R}/packages`, { body: { name: "Wedding", pricePerHead: 9000 } })).status, 401, "managers only");
    assert.equal((await c("POST", `${R}/packages`, { ...mgr, body: { name: "x", pricePerHead: 9000 } })).status, 400);
    assert.equal((await c("POST", `${R}/packages`, { ...mgr, body: { name: "Wedding", pricePerHead: -1 } })).status, 400);
    assert.equal((await c("POST", `${R}/packages`, { ...mgr, body: { name: "Wedding", pricePerHead: 9000, minGuests: 50, maxGuests: 10 } })).status, 400);
    const pkg = (await c("POST", `${R}/packages`, { ...mgr, body: { name: "Wedding", description: "Rice, stew, small chops", pricePerHead: 9000, minGuests: 50, maxGuests: 400, includes: ["Jollof", "Chicken"] } })).body.package;
    const hidden = (await c("POST", `${R}/packages`, { ...mgr, body: { name: "Draft", pricePerHead: 1 } })).body.package;
    await c("PATCH", `${R}/packages/${hidden.id}`, { ...mgr, body: { active: false } });
    assert.deepEqual((await c("GET", `${R}/packages`)).body.packages.map((x) => x.name), ["Wedding"], "the public sees active packages only");
    assert.equal((await c("GET", `${R}/packages`, mgr)).body.packages.length, 2);
    const enq = (body) => c("POST", `${R}/enquiries`, { body });
    const good = { name: "Bisi", phone: "08033334444", date: future(30), place: "Ikeja", guests: 120, budget: 1500000, packageId: pkg.id, message: "Outdoor, evening" };
    for (const bad of [{ ...good, name: "" }, { ...good, phone: "abc" }, { ...good, date: "2020-01-01" }, { ...good, date: "2026-02-30" }, { ...good, guests: 0 }, { ...good, packageId: hidden.id }, { ...good, email: "nope" }])
      assert.equal((await enq(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
    const made = await enq(good); assert.equal(made.status, 201);
    assert.deepEqual(Object.keys(made.body).sort(), ["id", "ok"], "the customer gets nothing back about other enquiries or notes");
    assert.equal((await c("GET", `${R}/enquiries`)).status, 401);
    const list = (await c("GET", `${R}/enquiries`, mgr)).body.enquiries; assert.equal(list.length, 1); assert.equal(list[0].status, "new");
    const id = list[0].id, upd = (body) => c("PATCH", `${R}/enquiries/${id}`, { ...mgr, body });
    assert.equal((await upd({ status: "maybe" })).status, 400);
    assert.equal((await upd({ quoteAmount: -5 })).status, 400);
    assert.equal((await upd({ quoteAmount: 1000000, depositAmount: 2000000 })).status, 400, "deposit cannot exceed the quote");
    assert.equal((await upd({ status: "quoted", quoteAmount: 1080000, depositAmount: 500000 })).status, 200);
    const paid = (await upd({ status: "confirmed", depositPaid: 500000 })).body.enquiry; assert.equal(paid.owing, 580000);
    assert.equal((await upd({ balancePaid: 600000 })).status, 400, "payments cannot exceed the quote");
    assert.equal((await upd({ balancePaid: 580000, status: "done" })).body.enquiry.owing, 0);
    assert.deepEqual((await c("GET", `${R}/enquiries?status=confirmed`, mgr)).body.enquiries, [], "filter by status");
    assert.equal((await c("DELETE", `${R}/packages/${hidden.id}`, mgr)).status, 200);
    // five enquiries an hour from one address
    for (let i = 0; i < 4; i++) assert.equal((await enq(good)).status, 201);
    assert.equal((await enq(good)).status, 429);
  } finally { s.stop(); }
});
