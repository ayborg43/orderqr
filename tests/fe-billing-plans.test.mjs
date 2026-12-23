import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => new URL(`../public/${f}`, import.meta.url);

// N2: site.js rewrites the element with id "plans" (marketing plan cards). The billing page must not use that id,
// or its own plan list is wiped and its script crashes.
test("billing page does not reuse the marketing id 'plans'", () => {
  const html = readFileSync(pub("billing.html"), "utf8");
  assert.doesNotMatch(html, /id="plans"/);
  assert.doesNotMatch(html, /\$\('#plans'\)/);
  assert.match(html, /id="payPlans"/);
  assert.match(html, /\$\('#payPlans'\)/);
  assert.match(readFileSync(pub("site.js"), "utf8"), /getElementById\('plans'\)/, "site.js still owns #plans");
});

test("billing page disables pay buttons while payment is off and says so", () => {
  const html = readFileSync(pub("billing.html"), "utf8");
  assert.match(html, /paymentsOpen === false/);
  assert.match(html, /Online payment opens soon/);
});
