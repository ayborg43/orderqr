import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, REST } from "./helpers.mjs";

const signup = (api, slug, tables) => api("POST", "/api/restaurants", { body: { name: "Cap " + slug, slug, username: "boss", password: "boss-pass-123", email: `${slug}@test.example`, tables } });

test("percent boxes refuse comma decimals; VAT and tax number show on the receipt; sign-up refuses more than 30 tables", async () => {
  const s = await startServer(3350);
  try {
    const api = client(s.base), R = `/api/r/${REST}`, ck = { cookie: s.cookie };
    for (const f of ["cardSurchargePct", "holidaySurchargePct", "vatPct"]) {
      for (const bad of ["7,5", "1,000", "7,50"]) {
        const r = await api("PATCH", `${R}/settings`, { ...ck, body: { [f]: bad } });
        assert.equal(r.status, 400, `${f} ${bad}`);
        assert.equal(r.body.field, f);
      }
    }
    assert.equal((await api("GET", `${R}/menu`)).body.settings.cardSurchargePct, 0, "nothing was saved");
    assert.equal((await api("PATCH", `${R}/settings`, { ...ck, body: { cardSurchargePct: "7.5", vatPct: "7.5", taxNumber: "TIN 1234-5678" } })).status, 200);
    assert.equal((await api("PATCH", `${R}/settings`, { ...ck, body: { vatPct: 101 } })).status, 400);
    assert.equal((await api("PATCH", `${R}/settings`, { ...ck, body: { taxNumber: "<b>x</b>" } })).status, 400);

    const o = (await api("POST", `${R}/orders`, { body: { ...s.k("1"), idempotencyKey: "vat-1", items: [{ menuItemId: "fries", qty: 1 }] } })).body.order;
    await api("POST", `${R}/orders/${o.id}/confirm-payment`, ck);
    const tok = (await api("GET", `${R}/orders?${s.q("1")}`)).body.orders.find((x) => x.id === o.id).token;
    const html = await (await fetch(`${s.base}${R}/orders/${o.id}/receipt?t=${encodeURIComponent(tok)}`)).text();
    assert.match(html, /Tax no\. TIN 1234-5678/);
    assert.match(html, /Includes VAT \(7\.5%\)/);
    // Clearing the rate removes the line.
    await api("PATCH", `${R}/settings`, { ...ck, body: { vatPct: "" } });
    assert.doesNotMatch(await (await fetch(`${s.base}${R}/orders/${o.id}/receipt?t=${encodeURIComponent(tok)}`)).text(), /Includes VAT/);

    const big = await signup(api, "cap-31", 31);
    assert.equal(big.status, 400);
    assert.equal(big.body.field, "tables");
    assert.match(big.body.error, /up to 30 tables/);
    assert.equal((await signup(api, "cap-30", 30)).status, 201);
  } finally { s.stop(); }
});

test("COLLECT_MANAGER_ONLY: off by default, on stops the kitchen login from marking orders paid", async () => {
  for (const [port, on] of [[3351, false], [3352, true]]) {
    const s = await startServer(port, { env: on ? { COLLECT_MANAGER_ONLY: "1" } : {} });
    try {
      const api = client(s.base), R = `/api/r/${REST}`;
      assert.equal((await api("GET", `${R}/`)).body.collectManagerOnly, on);
      const kl = await api("POST", `${R}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } });
      const kc = { cookie: kl.cookie.split(";")[0] };
      const mk = async (key) => (await api("POST", `${R}/orders`, { body: { ...s.k("2"), idempotencyKey: key, items: [{ menuItemId: "fries", qty: 1 }] } })).body.order;
      const a = await mk("cm-1");
      const k = await api("POST", `${R}/orders/${a.id}/confirm-payment`, kc);
      assert.equal(k.status, on ? 403 : 200);
      if (on) assert.equal(k.body.code, "MANAGER_ONLY");
      assert.equal((await api("POST", `${R}/orders/${a.id}/confirm-payment`, { cookie: s.cookie })).status, 200, "manager can always collect");
    } finally { s.stop(); }
  }
});
