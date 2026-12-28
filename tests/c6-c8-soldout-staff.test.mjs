import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

const R = `/api/r/${REST}`;

test("C6: the kitchen can mark a dish sold out, and open tickets holding it are flagged", async () => {
  const s = await startServer(3363, {});
  try {
    const api = client(s.base), mgr = { cookie: s.cookie };
    const kit = { cookie: cookieOf((await api("POST", `${R}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } })).cookie) };
    const placed = await api("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: "fries", qty: 1 }, { menuItemId: "iced-tea", qty: 1 }] } });
    assert.equal(placed.status, 201);
    const id = placed.body.order.id;
    assert.equal((await api("GET", `${R}/orders?scope=open`, kit)).body.orders.find((o) => o.id === id).soldOutItems, undefined);

    assert.equal((await api("PATCH", `${R}/menu/fries/sold-out`, { body: { soldOut: true } })).status, 401, "staff only");
    assert.equal((await api("PATCH", `${R}/menu/fries/sold-out`, { ...kit, body: { soldOut: "yes" } })).status, 400);
    assert.equal((await api("PATCH", `${R}/menu/nope/sold-out`, { ...kit, body: { soldOut: true } })).status, 404);
    assert.equal((await api("PATCH", `${R}/menu/fries/sold-out`, { ...kit, body: { soldOut: true } })).status, 200);
    assert.equal((await api("PATCH", `${R}/menu/fries/availability`, { ...kit, body: { available: false } })).status, 403, "editing availability stays manager-only");
    const blocked = await api("POST", `${R}/orders`, { body: { ...s.k(2), items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(blocked.status, 400); assert.equal(blocked.body.soldOut, "fries");

    const open = (await api("GET", `${R}/orders?scope=open`, kit)).body.orders.find((o) => o.id === id);
    assert.deepEqual(open.soldOutItems, ["Hand-Cut Fries"]);
    await api("PATCH", `${R}/orders/${id}`, { ...kit, body: { status: "Served" } });
    assert.equal((await api("GET", `${R}/orders`, mgr)).body.orders.find((o) => o.id === id).soldOutItems, undefined, "finished orders are not flagged");
    assert.equal((await api("PATCH", `${R}/menu/fries/sold-out`, { ...kit, body: { soldOut: false } })).status, 200);
  } finally { s.stop(); }
});

test("C8: a manager gives each person their own login; removing it signs them out", async () => {
  const s = await startServer(3364, {});
  try {
    const api = client(s.base), mgr = { cookie: s.cookie };
    const kit = { cookie: cookieOf((await api("POST", `${R}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } })).cookie) };
    assert.equal((await api("GET", `${R}/staff`, kit)).status, 403, "manager only");
    const bad = (b) => api("POST", `${R}/staff`, { ...mgr, body: b });
    assert.equal((await bad({ username: "a b", role: "waiter", password: "longenough1" })).body.field, "username");
    assert.equal((await bad({ username: "amaka", role: "manager", password: "longenough1" })).body.field, "role");
    assert.equal((await bad({ username: "amaka", role: "waiter", password: "short" })).body.field, "password");
    assert.equal((await bad({ username: "KITCHEN", role: "waiter", password: "longenough1" })).status, 409);
    const ok = await bad({ username: "Amaka", role: "waiter", password: "longenough1" });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.body.staff.map((a) => [a.username, a.role]), [["admin", "manager"], ["kitchen", "kitchen"], ["Amaka", "waiter"]]);
    assert.ok(!JSON.stringify(ok.body).includes("hash"), "no password data leaves the server");

    // the waiter works the floor like the kitchen
    const w = await api("POST", `${R}/auth/login`, { body: { username: "amaka", password: "longenough1" } });
    assert.equal(w.status, 200); assert.equal(w.body.role, "waiter");
    const wc = { cookie: cookieOf(w.cookie) };
    const placed = await api("POST", `${R}/orders`, { body: { ...s.k(3), items: [{ menuItemId: "tomato-soup", qty: 1 }] } });
    const patched = await api("PATCH", `${R}/orders/${placed.body.order.id}`, { ...wc, body: { status: "Served" } });
    assert.equal(patched.status, 200);
    assert.equal((await api("PATCH", `${R}/settings`, { ...wc, body: { cardSurchargePct: 9 } })).status, 403, "a waiter cannot change settings");
    assert.equal((await api("GET", `${R}/staff`, wc)).status, 403);

    // the shared kitchen password route still targets the "kitchen" login
    assert.equal((await api("PUT", `${R}/kitchen-password`, { ...mgr, body: { password: "another-pass-9" } })).status, 200);
    assert.equal((await api("GET", `${R}/auth/me`, wc)).status, 200, "the waiter was not touched");

    assert.equal((await api("DELETE", `${R}/staff/admin`, mgr)).body.code, "MANAGER_LOGIN");
    assert.equal((await api("DELETE", `${R}/staff/nobody`, mgr)).status, 404);
    assert.equal((await api("DELETE", `${R}/staff/amaka`, mgr)).status, 200);
    assert.equal((await api("GET", `${R}/auth/me`, wc)).status, 401, "the removed login is signed out");
    assert.equal((await api("POST", `${R}/auth/login`, { body: { username: "amaka", password: "longenough1" } })).status, 401);
  } finally { s.stop(); }
});
