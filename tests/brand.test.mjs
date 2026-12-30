import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer, client, DEMO } from "./helpers.mjs";

const SECRET = "brand-test-secret-brand-test-secret";
const mails = (dir) => readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8"))).filter((m) => !/^Welcome to ChopCue/.test(m.subject)); // the welcome mail from sign-up is tested in welcome.test.mjs
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 50)); } };

test("ChopCue branding: mail sender, mail text, naira invoice and receipt", async () => {
  const outbox = mkdtempSync(path.join(tmpdir(), "chopcue-brand-"));
  const s = await startServer(3310, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outbox, PUBLIC_BASE_URL: "https://chopcue.com.ng" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;

    // Default sender is derived from PUBLIC_BASE_URL; reset mail names the product.
    await api("POST", `${base}/auth/forgot`, { body: { identifier: "admin" } });
    const [mail] = await waitFor(() => { const m = mails(outbox); return m.length ? m : null; }) || [];
    assert.ok(mail, "a reset mail was written");
    assert.equal(mail.from, "ChopCue <no-reply@chopcue.com.ng>");
    assert.match(mail.text, /on ChopCue\./);
    assert.match(mail.text, /^[\s\S]*https:\/\/chopcue\.com\.ng\/r\/test-restaurant\/reset#t=/m);
    assert.doesNotMatch(JSON.stringify(mail), /chopdesk|orderqr|propertypadi/i);

    // A collected order's invoice and receipt are in naira (NGN), never dollars.
    const placed = await api("POST", `${base}/orders`, { body: { ...s.k("1"), items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    const id = placed.body.order.id;
    assert.equal((await api("POST", `${base}/orders/${id}/confirm-payment`, { cookie: s.cookie })).status, 200);
    const tok = (await api("GET", `${base}/orders?${s.q("1")}`)).body.orders[0].token;
    for (const kind of ["invoice", "receipt"]) {
      const r = await fetch(`${s.base}${base}/orders/${id}/${kind}?t=${encodeURIComponent(tok)}`);
      assert.equal(r.status, 200);
      const html = await r.text();
      assert.match(html, /₦[\d,]+\.\d{2}/, `${kind} shows naira with kobo`);
      assert.match(html, /\(NGN\)/, `${kind} names the currency`);
      assert.doesNotMatch(html, /\$\d|USD|£|€/, `${kind} has no other currency`);
    }
  } finally { s.stop(); }
});
