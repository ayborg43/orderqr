import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { startServer, client, cookieOf } from "./helpers.mjs";

const hashSync = (pw) => { const salt = "testsalt"; return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 32).toString("base64url")}`; };
const mkOrder = (n, at, o = {}) => ({
  id: `ORD-${n}`, tableId: "1", tableLabel: "Table 1", sessionId: "s1", token: `tok${n}`,
  items: [{ menuItemId: "fries", name: "Fries", station: "Kitchen", qty: 2, unitPrice: 5, modifiers: [], note: "", lineTotal: 10 }],
  subtotal: 10, surcharges: [], total: 10, status: "Served", payment: { state: "paid", confirmedAt: at, confirmedBy: "boss" }, idempotencyKey: null,
  createdAt: at, history: [{ status: "Served", at }], ...o,
});

test("sales report over a date range: per day, best dishes, busiest hours, staff, CSV, and sensible limits", async () => {
  const rest = {
    slug: "range-rep", name: "range-rep", createdAt: "2026-01-01T00:00:00.000Z",
    tables: [{ id: "1", label: "Table 1", key: "key1" }],
    menu: [{ id: "fries", name: "Fries", desc: "", price: 5, category: "Sides", station: "Kitchen", dietary: [], available: true, modifierGroups: [] }],
    orders: [
      mkOrder(1001, "2026-01-05T10:00:00.000Z"),                                  // 11:00 Lagos, 5 Jan
      mkOrder(1002, "2026-01-05T10:20:00.000Z", { payment: { state: "paid", confirmedAt: "2026-01-06T09:00:00.000Z", confirmedBy: "kitchen" } }), // paid next day
      mkOrder(1003, "2026-01-06T09:30:00.000Z", { status: "Cancelled", payment: { state: "void" } }),
      mkOrder(1004, "2026-01-08T18:00:00.000Z", { items: [{ menuItemId: "x", name: "=Jollof", station: "Kitchen", qty: 1, unitPrice: 30, modifiers: [], note: "", lineTotal: 30 }], total: 30 }),
      mkOrder(1005, "2025-12-01T10:00:00.000Z"),                                  // outside the range
    ],
    assistRequests: [], settings: { cardSurchargePct: 0, holidaySurchargePct: 10, holidayMode: false, v: 2 }, seq: 1100,
    staff: [{ username: "boss", role: "manager", hash: hashSync("boss-pass-1") }, { username: "cook", role: "kitchen", hash: hashSync("cook-pass-1") }], sessions: {},
  };
  const s = await startServer(3370, { store: { restaurants: { "range-rep": rest } } });
  try {
    const c = client(s.base), R = "/api/r/range-rep";
    const url = `${R}/report/range?from=2026-01-05&to=2026-01-08`;
    assert.equal((await c("GET", url)).status, 401, "staff only");
    const kitchen = { cookie: cookieOf((await c("POST", `${R}/auth/login`, { body: { username: "cook", password: "cook-pass-1" } })).cookie) };
    assert.equal((await c("GET", url, kitchen)).status, 403, "manager only");
    const mgr = { cookie: cookieOf((await c("POST", `${R}/auth/login`, { body: { username: "boss", password: "boss-pass-1" } })).cookie) };
    const r = (await c("GET", url, mgr)).body;
    assert.deepEqual([r.from, r.to, r.days], ["2026-01-05", "2026-01-08", 4]);
    assert.deepEqual(r.daily.map((d) => [d.date, d.placed, d.cancelled, d.collectedCount, d.collectedTotal]), [["2026-01-05", 2, 0, 1, 10], ["2026-01-06", 1, 1, 1, 10], ["2026-01-07", 0, 0, 0, 0], ["2026-01-08", 1, 0, 1, 30]]);
    assert.deepEqual(r.totals, { placed: 4, cancelled: 1, collectedCount: 3, collectedTotal: 50 });
    assert.deepEqual(r.topItems[0], { name: "Fries", qty: 4, revenue: 20 }, "cancelled orders are not counted, the old one is outside");
    assert.deepEqual(r.busiestHours[0], { hour: 11, orders: 2 }, "Lagos time, not UTC");
    assert.deepEqual(r.byStaff, [{ by: "boss", count: 2, total: 40 }, { by: "kitchen", count: 1, total: 10 }].sort((a, b) => b.total - a.total));
    const csv = await fetch(`${s.base}${url}&format=csv`, { headers: { Cookie: mgr.cookie } });
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    const lines = (await csv.text()).trimEnd().split("\r\n");
    assert.equal(lines[0], "Date,Orders placed,Cancelled,Payments collected,Collected (NGN)");
    assert.equal(lines.at(-1), "Total,4,1,3,50");
    for (const q of ["from=nope", "to=2026-13-40", "from=2026-02-01&to=2026-01-01", "from=2026-01-01&to=2026-06-01"]) assert.equal((await c("GET", `${R}/report/range?${q}`, mgr)).status, 400, q);
    assert.equal((await c("GET", `${R}/report/range`, mgr)).status, 200, "defaults to the last 30 days");
  } finally { s.stop(); }
});
