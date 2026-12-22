// Static checks for the billing screens (no server, no database).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
const css = pub("app.css");

test("every billing class the screens use is styled in app.css", () => {
  for (const cls of ["a-bill", "g-paused", "b-wrap", "b-status", "b-meter", "b-plans", "b-plan", "b-trust", "b-tools"]) {
    assert.match(css, new RegExp(`\\.${cls}[ {.,:]`), `app.css has no .${cls} rule`);
  }
});

test("admin links to the billing page, guest has the paused notice, super admin links to plans", () => {
  assert.match(pub("admin.html"), /id="billingLink"/);
  assert.match(pub("admin.html"), /id="billBanner"/);
  assert.match(pub("guest.html"), /id="pausedBox"/);
  assert.match(pub("superadmin.html"), /href="\/superadmin\/billing"/);
});

test("billing pages use ChopCue wording and the same stylesheet version as the other pages", () => {
  for (const f of ["billing.html", "superadmin-billing.html"]) {
    const html = pub(f);
    assert.match(html, /app\.css\?v=13/);
    assert.doesNotMatch(html, /chopdesk|orderqr/i);
  }
});
