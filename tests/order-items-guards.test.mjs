// Regression test for the order-items guards, in the pages that render an order.
//
// Why: PR #2 ("Guard order-items rendering against a missing items array") guarded
// server.js and public/admin.html + public/guest.html, but four dereferences slipped
// through in the kitchen display and one in the super-admin order table. An order row
// with a missing `items` array — an old row imported from data/store.json, or a partial
// write — makes `o.items.some(...)` throw before the board renders, so the kitchen sees
// an empty screen mid-service instead of the orders it does have.
//
// The guard form is `(o.items || []).map(...)`. The unguarded form is `o.items.map(...)`.
// A test can tell them apart by the dot immediately after `items`, so this is a source
// check, not a DOM test — it needs no browser, no server and no database.
//
// Run:  npm test   (this file is in the main suite)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGES = ["admin.html", "guest.html", "kitchen.html", "superadmin.html"];
const pub = (f) => new URL(`../public/${f}`, import.meta.url);

// `o.items.some(` is a dereference; `(o.items || []).some(` is not, because the dot
// that follows `items` sits after the guard. Same for `i.modifiers.length`.
const BAD = [
  { re: /(?<![\w$])o\.items\.(some|filter|map|length)\b/g, what: "o.items.<method> without a `|| []` guard" },
  { re: /(?<![\w$])i\.modifiers\.(some|filter|map|length)\b/g, what: "i.modifiers.<method> without a `|| []` guard" },
];

const lineOf = (src, index) => src.slice(0, index).split("\n").length;

for (const page of PAGES) {
  test(`${page} renders an order without assuming items/modifiers exist`, () => {
    const src = readFileSync(pub(page), "utf8");
    const found = [];
    for (const { re, what } of BAD) {
      for (const m of src.matchAll(re)) found.push(`${page}:${lineOf(src, m.index)} ${what} → ${m[0]}`);
    }
    assert.deepEqual(found, [], `Unguarded order rendering:\n  ${found.join("\n  ")}`);
  });
}

// The guard must still be doing its job elsewhere: if someone "fixes" a page by deleting
// the render call, the test above goes quiet and the kitchen loses its tickets. Pin the
// kitchen's ticket render and the station filter to their guarded form.
test("the kitchen still renders tickets and filters by station", () => {
  const src = readFileSync(pub("kitchen.html"), "utf8");
  assert.match(src, /\(o\.items \|\| \[\]\)\.some\(/, "station filter lost its guard or its call");
  assert.match(src, /\(o\.items \|\| \[\]\)\.filter\(/, "ticket item list lost its guard or its call");
  assert.match(src, /\(items \|\| \[\]\)\.map\(/, "ticket items are no longer rendered");
});
