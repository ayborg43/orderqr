import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("the demo page is a read-only walk-through with three screens and no sign-up wall", () => {
  const d = pub("demo.html");
  for (const id of ["p-guest", "p-kitchen", "p-admin"]) assert.match(d, new RegExp(`id="${id}"`));
  assert.match(d, /Nothing you do here is saved/);
  assert.doesNotMatch(d, /fetch\(/, "the demo must not call the API");
});

test("landing 'try it' links and demo buttons go to the demo, not to sign-up", () => {
  const h = pub("restaurants.html");
  assert.match(h, /href="\/demo\.html#guest">Try the guest menu/);
  assert.match(h, /href="\/demo\.html#kitchen">See the kitchen display/);
  assert.match(h, /href="\/demo\.html" data-demo/);
  assert.match(pub("site.js"), /else a\.href = '\/demo\.html'/);
});
