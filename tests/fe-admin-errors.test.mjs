import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const admin = readFileSync(new URL("../public/admin.html", import.meta.url), "utf8");

// Pull parseNum out of the page and run it, so the rules are tested rather than just grepped.
const parseNum = new Function(`${admin.match(/function parseNum[\s\S]*?\n}\n/)[0]}; return parseNum;`)();

test("N1: a comma in a percentage box is refused with its own message", () => {
  assert.match(admin, /PCT_COMMA_MSG = 'Use a dot, not a comma/);
  assert.match(admin, /if \(\/,\/\.test\(v\)\) return PCT_COMMA_MSG/);
  assert.equal(parseNum("7.5", { max: 100 }), 7.5);
});

test("N8: 0 and -5 get 'must be more than 0', letters keep the 'plain number' message", () => {
  assert.match(admin, /PRICE_ZERO_MSG = 'The price must be more than 0/);
  assert.ok(Number.isNaN(parseNum("0")) && Number.isNaN(parseNum("-5")) && Number.isNaN(parseNum("N2500")));
  assert.equal(parseNum("4,500"), 4500);
});

test("N4: dish errors scroll into view and mark the price box", () => {
  assert.match(admin, /function dishError\(/);
  assert.match(admin, /\$\('#dishErr'\)\.scrollIntoView\(/);
  assert.match(admin, /input\.setAttribute\('aria-invalid', 'true'\)/);
  assert.doesNotMatch(admin, /\$\('#dishErr'\)\.hidden = false; \$\('#dPrice'\)\.focus\(\)/);
});
