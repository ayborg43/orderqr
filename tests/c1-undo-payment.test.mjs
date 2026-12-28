import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

const R = `/api/r/${REST}`;

test("C1/C13: a manager can undo a wrong 'Confirm collected'; repeated statuses are not logged twice", async () => {
  const s = await startServer(3360, {});
  try {
    const api = client(s.base), mgr = { cookie: s.cookie };
    const k = await api("POST", `${R}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } });
    const kit = { cookie: cookieOf(k.cookie) };
    const placed = await api("POST", `${R}/orders`, { body: { ...s.k(1), items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(placed.status, 201);
    const id = placed.body.order.id;

    // the same status twice leaves one history line, and each line says who did it
    await api("PATCH", `${R}/orders/${id}`, { ...kit, body: { status: "Preparing" } });
    const again = await api("PATCH", `${R}/orders/${id}`, { ...kit, body: { status: "Preparing" } });
    assert.equal(again.status, 200);
    const h = again.body.order.history;
    assert.equal(h.filter((x) => x.status === "Preparing").length, 1);
    assert.equal(h.at(-1).by, "kitchen");

    // undo is for managers, and only for a paid order
    assert.equal((await api("POST", `${R}/orders/${id}/confirm-payment`, { ...kit })).status, 200);
    assert.equal((await api("POST", `${R}/orders/${id}/undo-payment`, { ...kit })).status, 403, "the kitchen cannot undo a payment");
    const undone = await api("POST", `${R}/orders/${id}/undo-payment`, { ...mgr });
    assert.equal(undone.status, 200);
    assert.equal(undone.body.order.payment.state, "awaiting-collection");
    assert.equal(undone.body.order.status, "Preparing", "the order itself is untouched");
    assert.deepEqual([undone.body.order.paymentLog[0].action, undone.body.order.paymentLog[0].by, undone.body.order.paymentLog[0].wasConfirmedBy], ["undo", "admin", "kitchen"]);
    assert.equal((await api("POST", `${R}/orders/${id}/undo-payment`, { ...mgr })).body.code, "NOT_PAID", "nothing left to undo");

    // the guest sees it unpaid again, and the receipt is locked again
    const g = await api("GET", `${R}/orders?${s.q(1)}`);
    assert.equal(g.body.orders[0].payment.state, "awaiting-collection");
    const doc = await fetch(`${s.base}${R}/orders/${id}/receipt?t=${g.body.orders[0].token}`);
    assert.equal(doc.status, 403); assert.match(await doc.text(), /Available once/);

    // a voided order cannot be un-done
    await api("POST", `${R}/orders/${id}/confirm-payment`, { ...mgr });
    await api("PATCH", `${R}/orders/${id}`, { ...mgr, body: { status: "Cancelled", voidPaid: true } });
    assert.equal((await api("POST", `${R}/orders/${id}/undo-payment`, { ...mgr })).body.code, "ORDER_VOID");
  } finally { s.stop(); }
});
