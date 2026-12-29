import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");

// N9: copy that promised things the product does not do yet, and small link/footer fixes.
test("no page promises reminder emails while email is off", () => {
  for (const f of ["pricing.html", "billing.html", "index.html"]) assert.doesNotMatch(pub(f), /we (send you a )?remind(er)?|we remind you/i, f);
});
test("Privacy says what email we send and that email is required", () => {
  assert.match(pub("privacy.html"), /required at sign-up/);
  assert.doesNotMatch(pub("privacy.html"), /we send no email|email address is optional/i);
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

test("wording fixes: sign-up hint, reset-link button, Free switch help, old-free notice", () => {
  assert.doesNotMatch(pub("signup.html"), /Used only to email you a link/);
  assert.match(pub("signup.html"), /notices about your account and plan, and receipts later/);
  assert.match(pub("reset.html"), /Ask for a new link/);
  assert.match(pub("reset.html"), /#forgot/);
  assert.match(pub("billing.html"), /remove \$\{b\.tables - p\.tables\} table/);
  assert.match(pub("billing.html"), /notice period/);
  assert.match(pub("pricing.html"), /notice period/);
  assert.match(pub("terms.html"), /Fees/);
});

test("pricing page plan sizes: Starter 15, Large 120, Standard is the Most popular card", () => {
  const site = pub("site.js"), pr = pub("pricing.html");
  assert.match(site, /id: 'starter'[\s\S]*?tables: 15,/);
  assert.match(site, /id: 'large'[\s\S]*?tables: 120,/);
  assert.match(site, /Most popular/);
  assert.match(pr, /Starter \(15 tables\)[\s\S]*Large \(120\)/);
  assert.match(pr, /Starter is up to 15, Standard up to 30 and Large up to 120/);
});
