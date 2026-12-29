import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadConfig } from "../billing.js";

// The restaurant plans are written in two places: billing.js (what the server enforces and charges)
// and public/site.js (the fallback list the pricing page shows when the server does not answer).
// If they drift apart, the page promises one thing and checkout does another. This test fails when they differ.
test("site.js plans match billing.js plans (id, name, tables, monthly and yearly price)", () => {
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "site.js"), "utf8");
  const win = {}; const noop = () => {};
  vm.runInNewContext(src, { window: win, document: { readyState: "complete", querySelectorAll: () => [], getElementById: () => null, addEventListener: noop } });
  const page = win.CHOPCUE.plans.map((p) => ({ id: p.id, name: p.name, tables: p.tables, monthly: p.price, annual: p.yearly }));
  const server = loadConfig({}).plans.filter((p) => !p.mode || p.mode === "restaurant").map((p) => ({ id: p.id, name: p.name, tables: p.tables, monthly: p.monthly, annual: p.annual }));
  assert.deepEqual(JSON.parse(JSON.stringify(page)), server, "public/site.js plans and billing.js DEFAULT_PLANS must say the same thing");
});
