import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, DEMO } from "./helpers.mjs";

// QA fixes: strict money parsing (M6), cancelled orders (M4), paid orders need a deliberate void (M5), receipt contact + not-found title (L9, L6).
test("money inputs, cancelled and paid orders, receipt details", async () => {
  const s = await startServer(3330);
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`, ck = { cookie: s.cookie };

    // M6: prices and surcharges are parsed strictly.
    for (const bad of ["N2500", "abc", "", "7,5", "10%", "1e3", "-5"]) {
      const r = await api("POST", `${base}/menu`, { ...ck, body: { name: "X " + bad, category: "Mains", station: "Kitchen", price: bad } });
      assert.equal(r.status, 400, `price ${JSON.stringify(bad)} is rejected`);
    }
    const ok = await api("POST", `${base}/menu`, { ...ck, body: { name: "Comma dish", category: "Mains", station: "Kitchen", price: "4,500" } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.item.price, 4500);
    for (const bad of ["abc", "N5", "", "-1", "101"]) {
      assert.equal((await api("PATCH", `${base}/settings`, { ...ck, body: { cardSurchargePct: bad } })).status, 400, `surcharge ${JSON.stringify(bad)}`);
    }
    assert.equal((await api("PATCH", `${base}/settings`, { ...ck, body: { cardSurchargePct: "7.5" } })).status, 200);

    // L9: address and phone show on the receipt.
    const st = await api("PATCH", `${base}/settings`, { ...ck, body: { address: "12 Allen Avenue, Ikeja", phone: "+234 801 234 5678" } });
    assert.equal(st.status, 200, JSON.stringify(st.body));
    assert.equal((await api("PATCH", `${base}/settings`, { ...ck, body: { phone: "call me" } })).status, 400);

    const place = async (t, key) => (await api("POST", `${base}/orders`, { body: { ...s.k(t), idempotencyKey: key, items: [{ menuItemId: "fries", qty: 1 }] } })).body.order;
    const tokenOf = async (t, id) => (await api("GET", `${base}/orders?${s.q(t)}`)).body.orders.find((o) => o.id === id).token;

    // M4: a cancelled order cannot be marked collected.
    const c = await place("1", "mg-cancel");
    assert.equal((await api("PATCH", `${base}/orders/${c.id}`, { ...ck, body: { status: "Cancelled" } })).status, 200);
    const cc = await api("POST", `${base}/orders/${c.id}/confirm-payment`, ck);
    assert.equal(cc.status, 400);
    assert.equal(cc.body.code, "ORDER_CANCELLED");
    assert.equal((await api("GET", `${base}/orders?${s.q("1")}`)).body.orders.find((o) => o.id === c.id).cancelled, true);

    // M5: a paid order is voided only on purpose, and the receipt says VOID.
    const p = await place("2", "mg-paid");
    assert.equal((await api("POST", `${base}/orders/${p.id}/confirm-payment`, ck)).status, 200);
    const tok = await tokenOf("2", p.id);
    const receipt = async () => (await fetch(`${s.base}${base}/orders/${p.id}/receipt?t=${encodeURIComponent(tok)}`)).text();
    const before = await receipt();
    assert.match(before, /12 Allen Avenue/);
    assert.match(before, /234 801 234 5678/);
    assert.doesNotMatch(before, /VOID/);
    const noForce = await api("PATCH", `${base}/orders/${p.id}`, { ...ck, body: { status: "Cancelled" } });
    assert.equal(noForce.status, 409);
    assert.equal(noForce.body.code, "PAID_ORDER");
    const voided = await api("PATCH", `${base}/orders/${p.id}`, { ...ck, body: { status: "Cancelled", voidPaid: true } });
    assert.equal(voided.status, 200);
    assert.equal(voided.body.order.payment.state, "void");
    assert.match(await receipt(), /VOID/);
    assert.equal((await api("PATCH", `${base}/orders/${p.id}`, { ...ck, body: { status: "Served" } })).status, 409);

    // Kitchen staff cannot void a paid order at all.
    const kl = await api("POST", `${base}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } });
    assert.equal(kl.status, 200, "kitchen login works");
    {
      const q = await place("3", "mg-kitchen");
      await api("POST", `${base}/orders/${q.id}/confirm-payment`, ck);
      const k = await api("PATCH", `${base}/orders/${q.id}`, { cookie: kl.cookie.split(";")[0], body: { status: "Cancelled", voidPaid: true } });
      assert.equal(k.status, 403);
    }

    // L6: a bad link gets a clear title.
    const bad = await (await fetch(`${s.base}${base}/orders/${p.id}/receipt?t=nope`)).text();
    assert.match(bad, /Receipt or invoice not available/);
    assert.doesNotMatch(bad, /Not available yet/);
  } finally { s.stop(); }
});
