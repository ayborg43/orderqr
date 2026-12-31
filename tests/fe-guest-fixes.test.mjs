import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");
const g = pub("guest.html");

test("guest menu: diet chips are built from the dishes and the active chip toggles off", () => {
  assert.match(g, /function renderFilters\(\)/);
  assert.match(g, /filter = b\.dataset\.f === filter \? '' : b\.dataset\.f/);
  assert.match(pub("app.css"), /#filters \.chip:first-child\{position:sticky/);
});

test("guest menu refreshes by itself, and Review & order survives being offline", () => {
  assert.match(g, /setInterval\(refreshMenu, 15000\)/);
  assert.match(g, /You appear to be offline<\/strong><br>Check your connection/);
});

test("first tap on Add works after typing a note, and toasts sit above the basket bar", () => {
  assert.match(g, /addBtn'\)\.addEventListener\('pointerdown', \(e\) => e\.preventDefault\(\)\)/);
  assert.match(g, /#alert\{top:auto;bottom:calc\(88px/);
});

test("cancelled orders promise no payment collection, and admin offers no Confirm collected for them", () => {
  assert.match(g, /o\.status === 'Cancelled'\)? \? '' : o\.payment/);
  assert.match(pub("admin.html"), /cancelled = o\.status === 'Cancelled'/);
  assert.match(pub("admin.html"), /else if \(cancelled\) pay = 'Cancelled, nothing to collect'/);
});
