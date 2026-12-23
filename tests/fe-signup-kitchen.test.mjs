import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");

// N6: sign-up mentions the 14-day trial and caps tables at the trial limit in site.js.
test("sign-up mentions the 14-day trial and caps tables at 30", () => {
  const site = new Function("window", `${pub("site.js").match(/const SITE = [\s\S]*?\n  };/)?.[0] || ""}; return typeof SITE !== 'undefined' ? SITE : null;`)({});
  const html = pub("signup.html");
  assert.match(html, /14-day free trial/);
  assert.doesNotMatch(html, /1 and 60|n > 60/);
  const cap = site ? site.trial.tables : 30;
  assert.match(html, new RegExp(`Between 1 and ${cap}\\.`));
  assert.match(html, new RegExp(`n > ${cap}`));
});

// N7: the kitchen never offers "Can't fulfil" on a paid order (it always fails).
test("kitchen hides Can't fulfil on paid orders and says why", () => {
  const html = pub("kitchen.html");
  assert.match(html, /o\.payment\?\.state === 'paid' \? '<span class="muted t-paidnote">Paid\. Only a manager can void it/);
});
