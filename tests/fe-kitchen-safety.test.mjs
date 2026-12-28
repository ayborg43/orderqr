import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");

test("C1: Served and Confirm collected ask before they act", () => {
  const k = pub("kitchen.html");
  assert.match(k, /status === 'Served' && !confirm\(/);
  assert.match(k, /window\.confirmPay = async \(id\) => \{[\s\S]*?if \(!confirm\(/);
});
test("C2: kitchen taps report a failure and never leave the Live light on", () => {
  const k = pub("kitchen.html");
  assert.match(k, /id="kErr" role="alert"/);
  assert.match(k, /Could not reach the server, so nothing was saved/);
  for (const fn of ["setStatus", "confirmPay", "doneAssist", "cancelOrder"]) {
    const m = k.match(new RegExp(`window\\.${fn} = async[\\s\\S]*?\\n(?:\\};?|\\})`));
    assert.ok(m, fn);
    assert.doesNotMatch(m[0], /await send\(/, `${fn} must use kSend`);
  }
});
test("C7: a station view says it shows part of the order", () => {
  assert.match(pub("kitchen.html"), /The total and the buttons are for the whole order/);
});
test("C11: signed-out kitchen says so instead of connecting", () => {
  assert.match(pub("kitchen.html"), /setConn\('bad', 'Signed out'\)/);
  assert.match(pub("ui.js"), /You were signed out\./);
});
