import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => new URL("../public/" + f, import.meta.url);
test("Free plan: 5 tables, price 0, listed first, says free forever", () => {
  const src = readFileSync(pub("site.js"), "utf8");
  const win = {};
  new Function("window", "document", "fetch", src)(win, { readyState: "complete", getElementById: () => null, addEventListener() {}, querySelectorAll: () => [] }, undefined);
  const p = win.CHOPCUE.plans[0];
  assert.equal(p.id, "free"); assert.equal(p.price, 0); assert.equal(p.tables, 5);
  assert.match(src, /free forever · no card needed/);
  assert.match(readFileSync(pub("pricing.html"), "utf8"), /Is there a free plan\?/);
});
