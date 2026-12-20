import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const pub = (f) => readFileSync(path.join(dir, f), "utf8");

test("every page has the iPhone home-screen icon", () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".html"))) {
    assert.match(pub(f), /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/, f);
  }
});

test("kitchen and admin screens link their own manifest so a home-screen shortcut opens that screen", () => {
  assert.match(pub("kitchen.html"), /<link rel="manifest" href="kitchen\/manifest\.webmanifest">/);
  assert.match(pub("admin.html"), /<link rel="manifest" href="admin\/manifest\.webmanifest">/);
});
