import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("admin checks prices and percentages before sending them", () => {
  const a = pub("admin.html");
  assert.match(a, /function parseNum\(/);
  assert.match(a, /Do not type ₦ or N/);
  assert.match(a, /Type a percentage between 0 and 100/);
  // the same helper, run on the inputs from the QA report
  const src = a.match(/function parseNum[^]*?\n\}/)[0];
  const parseNum = new Function(`${src}; return parseNum;`)();
  assert.equal(parseNum("4,500"), 4500);
  assert.equal(parseNum("2500"), 2500);
  for (const bad of ["N2500", "₦2500", "abc", "", "-5"]) assert.ok(Number.isNaN(parseNum(bad)), bad);
  assert.ok(Number.isNaN(parseNum("101", { max: 100 })));
});

test("marketing pages do not promise a sample menu or per-dish options that the product cannot set up", () => {
  for (const f of ["index.html", "signup.html", "pricing.html"]) {
    assert.doesNotMatch(pub(f), /sample menu|choose options|choose their own options|prices and options/i, f);
  }
});
