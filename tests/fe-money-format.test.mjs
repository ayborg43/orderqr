import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("amounts that sit together use the same decimals (L8)", () => {
  const g = pub("guest.html");
  const src = g.match(/const moneyFor = [^\n]*/)[0];
  const moneyFor = new Function(`${src}; return moneyFor;`)();
  const f = moneyFor([112.5, 150, 1612.5]);
  assert.equal(f(112.5), "₦112.50");
  assert.equal(f(150), "₦150.00");
  assert.equal(moneyFor([150, 300])(150), "₦150"); // whole naira stay clean
  // the basket, confirmation, order card and bill all use it
  assert.equal((g.match(/const fm = moneyFor\(/g) || []).length, 4);
});
