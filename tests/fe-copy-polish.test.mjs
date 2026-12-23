import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");

// N9: copy that promised things the product does not do yet, and small link/footer fixes.
test("no page promises reminder emails while email is off", () => {
  for (const f of ["pricing.html", "billing.html", "index.html"]) assert.doesNotMatch(pub(f), /we (send you a )?remind(er)?|we remind you/i, f);
});
test("Privacy says email is only used once sending is switched on", () => {
  assert.match(pub("privacy.html"), /once email sending is switched on/);
  assert.match(pub("privacy.html"), /Until then we send no email/);
});
test("footer 'Surcharges' goes to the admin demo, not the sign-up form", () => {
  for (const f of ["demo.html", "index.html", "pricing.html"]) {
    assert.doesNotMatch(pub(f), /<a href="\/signup">Surcharges<\/a>/, f);
    assert.match(pub(f), /<a href="\/demo\.html#admin">Surcharges<\/a>/, f);
  }
});
test("demo footer shows the company name and contact links like the other pages", () => {
  const d = pub("demo.html");
  assert.match(d, /© <span data-legal="operator">ChopCue<\/span>/);
  assert.match(d, /data-wa="help">WhatsApp us/);
  assert.match(d, /data-email="link">Email us/);
});
