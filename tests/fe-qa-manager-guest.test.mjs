import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");

test("C3: the Collected today tile counts paid orders, not every order", () => {
  assert.match(pub("admin.html"), /\$\{paidToday\.length\} paid of \$\{ordersToday\} order/);
});
test("C12: the manager's order list shows kitchen notes", () => {
  assert.match(pub("admin.html"), /Note: \$\{esc\(i\.note\)\}/);
});
test("C14/C1: the manager is asked before going back, serving or confirming collection", () => {
  const a = pub("admin.html");
  assert.match(a, /Put order \$\{id\} back from/);
  assert.match(a, /Mark order \$\{id\} \(\$\{o\.tableLabel\}\) as served\?/);
  assert.match(a, /was collected for/);
});
test("C9: guests are told to tap Call staff to change an order", () => {
  assert.match(pub("guest.html"), /Need to change or cancel something\? Tap <b>Call staff<\/b>/);
});
