import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");

test("online payment is switched on in site.js, so pages show the pay text, not 'opens soon'", () => {
  assert.match(pub("site.js"), /onlinePayment: true,/);
  assert.match(pub("pricing.html"), /data-pay="on"/);
  assert.match(pub("pricing.html"), /data-pay="soon" hidden/);
});
test("billing and admin show a notice line with the end date", () => {
  assert.match(pub("billing.html"), /status === 'notice'/);
  assert.match(pub("billing.html"), /'Notice until ' \+ day\(/);
  assert.match(pub("admin.html"), /Notice until \$\{esc\(dayLong\(/);
  assert.match(pub("superadmin-billing.html"), /notice: 'Notice period'/);
});
