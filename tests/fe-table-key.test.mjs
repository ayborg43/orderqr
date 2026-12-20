import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("guest page stops polling and shows the table error when the server says TABLE_KEY_INVALID", () => {
  const g = pub("guest.html");
  assert.match(g, /code === 'TABLE_KEY_INVALID'/);
  assert.match(g, /function showBadTable\(\)/);
  assert.match(g, /if \(!tableId \|\| keyBad\) return;/);
  assert.match(g, /liveSource\.close\(\)/);
  assert.match(g, /!live && !keyBad/);
});
