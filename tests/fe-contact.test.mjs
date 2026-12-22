import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const pub = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f);
const html = (f) => readFileSync(pub(f), "utf8");

test("one config in site.js carries company, email, WhatsApp and the online-payment switch", () => {
  const win = {}; const noop = () => {};
  vm.runInNewContext(readFileSync(pub("site.js"), "utf8"), {
    window: win, document: { readyState: "complete", querySelectorAll: () => [], getElementById: () => null, addEventListener: noop },
  });
  const s = win.CHOPCUE;
  assert.equal(typeof s.company, "string");
  assert.equal(typeof s.email, "string");
  assert.equal(typeof s.whatsapp.number, "string");
  assert.equal(typeof s.onlinePayment, "boolean");
});

test("Terms and Privacy take the company and contact from site.js and no longer claim there are no payments", () => {
  for (const f of ["terms.html", "privacy.html"]) {
    const h = html(f);
    assert.ok(h.indexOf("/site.js") !== -1 && h.indexOf("/site.js") < h.indexOf("/legal.js"), `${f}: site.js must load before legal.js`);
    assert.doesNotMatch(h, /No payments are processed by ChopCue|takes no card payments|does not take card or online payments/i, `${f}: stale no-payments wording`);
    assert.match(h, /data-legal="email"/);
  }
  assert.match(html("terms.html"), /Paystack/);
  assert.match(html("privacy.html"), /Paystack/);
});

test("pricing page tells one payment story: free trial button, and a soon/on pair for online payment", () => {
  const h = html("pricing.html");
  assert.match(h, /href="\/signup">Start free trial/);
  assert.match(h, /data-pay="soon"/);
  assert.match(h, /data-pay="on"/);
  assert.match(h, /Online payment opens soon/);
});

test("landing and pricing footers show the shared contact links", () => {
  for (const f of ["index.html", "pricing.html"]) {
    const h = html(f);
    assert.match(h, /data-email/); assert.match(h, /data-wa="help"/); assert.match(h, /data-legal="operator"/);
  }
});

test("operator is ABIC Consults with its registered business name number, set in site.js only", () => {
  const site = html("site.js");
  assert.match(site, /company: 'ABIC Consults \(trading as ChopCue\)'/);
  assert.match(site, /regNo: '8142436'/);
  for (const f of ["terms.html", "privacy.html"]) {
    const h = html(f);
    assert.match(h, /operated by ABIC Consults/); assert.match(h, /data-legal="regno"/);
  }
});
