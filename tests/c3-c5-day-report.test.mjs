import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { startServer, client, cookieOf } from "./helpers.mjs";

const hashSync = (pw) => { const salt = "testsalt"; return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 32).toString("base64url")}`; };
const now = () => new Date().toISOString();
const mkOrder = (n, o = {}) => ({
  id: `ORD-${n}`, tableId: "1", tableLabel: "Table 1", sessionId: "s1", token: `tok${n}`,
  items: [{ menuItemId: "fries", name: "Fries", station: "Kitchen", qty: 2, unitPrice: 5, modifiers: [], note: "", lineTotal: 10 }],
  subtotal: 10, surcharges: [], total: 10, status: "Received", payment: { state: "awaiting-collection" }, idempotencyKey: null,
  createdAt: now(), history: [{ status: "Received", at: now() }], ...o,
});
const mkRest = (slug, o = {}) => ({
  slug, name: slug, createdAt: "2026-01-01T00:00:00.000Z",
  tables: [{ id: "1", label: "Table 1", key: "key1" }, { id: "2", label: "=Table 2", key: "key2" }],
  menu: [{ id: "fries", name: "Fries", desc: "", price: 5, category: "Sides", station: "Kitchen", dietary: [], available: true, modifierGroups: [] }],
  orders: [], assistRequests: [], settings: { cardSurchargePct: 0, holidaySurchargePct: 10, holidayMode: false, v: 2 }, seq: 1100,
  staff: [{ username: "boss", role: "manager", hash: hashSync("boss-pass-1") }], sessions: {}, ...o,
});

test("C5: a finished, paid visit ends after 20 quiet minutes; an unpaid one does not", async () => {
  const t = Date.now() - 30 * 60e3;
  const rest = mkRest("visit-end", {
    sessions: { 1: { id: "s1", startedAt: t, lastAt: t }, 2: { id: "s2", startedAt: t, lastAt: t } },
    orders: [
      mkOrder(1001, { status: "Served", payment: { state: "paid", confirmedAt: now(), confirmedBy: "boss" } }),
      mkOrder(1002, { tableId: "2", tableLabel: "Table 2", sessionId: "s2", status: "Served" }),
    ],
  });
  const s = await startServer(3361, { store: { restaurants: { "visit-end": rest } } });
  try {
    const c = client(s.base);
    assert.equal((await c("GET", "/api/r/visit-end/orders?table=1&k=key1")).body.orders.length, 0, "paid and served: the next party starts clean");
    assert.equal((await c("GET", "/api/r/visit-end/orders?table=2&k=key2")).body.orders.length, 1, "served but unpaid: the bill stays");
  } finally { s.stop(); }
});

test("C3: the day report counts only what was collected, by staff, and exports CSV", async () => {
  const rest = mkRest("day-rep", {
    orders: [
      mkOrder(1001, { status: "Served", payment: { state: "paid", confirmedAt: now(), confirmedBy: "boss" } }),
      mkOrder(1002, { status: "Preparing" }),
      mkOrder(1003, { tableId: "2", tableLabel: "=Table 2", status: "Cancelled" }),
      mkOrder(1004, { status: "Cancelled", payment: { state: "void", voidedAt: now() } }),
      mkOrder(1005, { status: "Served", payment: { state: "paid", confirmedAt: now(), confirmedBy: "kitchen" }, createdAt: "2026-01-05T10:00:00.000Z" }),
    ],
  });
  const s = await startServer(3362, { store: { restaurants: { "day-rep": rest } } });
  try {
    const c = client(s.base), R = "/api/r/day-rep";
    const lg = await c("POST", `${R}/auth/login`, { body: { username: "boss", password: "boss-pass-1" } });
    const mgr = { cookie: cookieOf(lg.cookie) };
    assert.equal((await c("GET", `${R}/report`)).status, 401, "staff only");
    const r = await c("GET", `${R}/report`, mgr);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.orders, { placed: 4, cancelled: 2, voided: 1, stillOpen: 1 });
    assert.equal(r.body.collected.total, 20, "ORD-1001 and the older order paid today");
    assert.deepEqual(r.body.collected.byStaff.map((x) => [x.by, x.count, x.total]).sort(), [["boss", 1, 10], ["kitchen", 1, 10]]);
    assert.deepEqual([r.body.awaitingCollection.count, r.body.awaitingCollection.total], [1, 10], "only the open unpaid order");
    assert.deepEqual(r.body.topItems[0], { name: "Fries", qty: 4, revenue: 20 }, "cancelled orders are not counted");
    const old = await c("GET", `${R}/report?date=2026-01-05`, mgr);
    assert.deepEqual([old.body.orders.placed, old.body.collected.total], [1, 0]);
    assert.equal((await c("GET", `${R}/report?date=nope`, mgr)).status, 400);
    const csv = await fetch(`${s.base}${R}/report?format=csv`, { headers: { Cookie: mgr.cookie } });
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    const text = await csv.text();
    assert.match(text.split("\r\n")[0], /^Order,Time,Table,Status,Payment,Total \(NGN\)/);
    assert.match(text, /ORD-1003,[^\n]*,'=Table 2,/, "a table name that looks like a formula is neutralised");
  } finally { s.stop(); }
});
