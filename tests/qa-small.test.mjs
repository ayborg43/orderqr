import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, REST } from "./helpers.mjs";

const R = `/api/r/${REST}`;

test("F3: an idempotency key over 80 characters is hashed and still de-duplicates", async () => {
  const s = await startServer(3392, {});
  try {
    const api = client(s.base);
    const key = "k".repeat(150);
    const body = { ...s.k(1), items: [{ menuItemId: "fries", qty: 1 }], idempotencyKey: key };
    const a = await api("POST", `${R}/orders`, { body });
    assert.equal(a.status, 201);
    const b = await api("POST", `${R}/orders`, { body });
    assert.equal(b.status, 200); assert.equal(b.body.duplicate, true); assert.equal(b.body.order.id, a.body.order.id);
    // two long keys that differ only after character 80 are different orders
    const c = await api("POST", `${R}/orders`, { body: { ...body, idempotencyKey: "k".repeat(100) + "x" } });
    assert.equal(c.status, 201); assert.notEqual(c.body.order.id, a.body.order.id);
  } finally { s.stop(); }
});

test("F9: signup and reset limits send Retry-After and say how long to wait", async () => {
  const s = await startServer(3393, { env: { SIGNUP_PER_HOUR: "2" } });
  try {
    const post = (p, body) => fetch(s.base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const mk = (n) => ({ name: `Shop ${n}`, slug: `shop-${n}`, username: `owner${n}`, password: "longenough1", email: `o${n}@x.example`, kitchenPassword: "kitchen-pass-1", tables: 3 });
    const first = await post("/api/restaurants", mk(1));
    const second = await post("/api/restaurants", mk(2));
    assert.equal(first.status, 201); assert.equal(second.status, 429);
    const wait = Number(second.headers.get("retry-after"));
    assert.ok(wait > 3000 && wait <= 3600, "seconds until the hour is up");
    const err = (await second.json()).error; assert.match(err, /Try again in (about \d+ minutes|\d+ seconds)\./); assert.doesNotMatch(err, /later/);
    let last;
    for (let i = 0; i < 7; i++) last = await post(`${R}/auth/forgot`, { identifier: "admin" });
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get("retry-after")) > 3000);
    assert.match((await last.json()).error, /Try again in about \d+ minutes\./);
  } finally { s.stop(); }
});

test("S4 and S5: plan-limit message in closed-payments mode, and no free dishes", async () => {
  const s = await startServer(3394, {});
  try {
    const api = client(s.base), c = s.cookie;
    let last;
    for (let i = 0; i < 20; i++) { last = await api("POST", `${R}/tables`, { cookie: c, body: {} }); if (last.status !== 201) break; }
    assert.equal(last.status, 402); assert.equal(last.body.code, "PLAN_LIMIT");
    assert.match(last.body.error, /Contact support/); assert.doesNotMatch(last.body.error, /bigger plan/);

    const dish = (price) => ({ name: "Free thing", category: "Sides", station: "Kitchen", price });
    for (const bad of [0, "0", -5]) {
      const r = await api("POST", `${R}/menu`, { cookie: c, body: dish(bad) });
      assert.equal(r.status, 400, `price ${bad}`); assert.equal(r.body.field, "price");
    }
    const ok = await api("POST", `${R}/menu`, { cookie: c, body: dish(500) });
    assert.equal(ok.status, 201);
    assert.equal((await api("PATCH", `${R}/menu/${ok.body.item.id}`, { cookie: c, body: { price: 0 } })).status, 400);
    assert.equal((await api("PATCH", `${R}/menu/${ok.body.item.id}`, { cookie: c, body: { name: "Renamed" } })).status, 200, "other edits still fine");
  } finally { s.stop(); }
});
