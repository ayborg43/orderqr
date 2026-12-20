import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const k = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "kitchen.html"), "utf8");

test("kitchen screen has a visible Enable sound button, a test beep, vibration and wake lock", () => {
  assert.match(k, /id="soundBtn"/);
  assert.match(k, /Enable sound/);
  assert.match(k, /id="testBeep"/);
  assert.match(k, /navigator\.vibrate/);
  assert.match(k, /wakeLock\.request\('screen'\)/);
  assert.match(k, /AudioContext/);
});

test("new orders and new assist requests ping the alerts", () => {
  assert.match(k, /if \(fresh\) Alerts\.ping\(\)/);
  assert.match(k, /if \(newReq\) Alerts\.ping\(\)/);
});
