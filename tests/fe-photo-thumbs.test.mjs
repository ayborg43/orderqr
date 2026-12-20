import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("admin makes a 320px thumbnail in the browser and uploads it with ?size=thumb", () => {
  const a = pub("admin.html");
  assert.match(a, /draw\(320,/);
  assert.match(a, /photo\?size=thumb/);
  assert.match(a, /thumb\.size > 110000/); // server limit is 120 KB
});

test("menu lists ask for the thumbnail, the dish sheet keeps the full photo", () => {
  const g = pub("guest.html");
  assert.match(g, /photoUrl\(i, true\)/);
  assert.match(g, /sheet__strip--photo"><img src="\$\{esc\(photoUrl\(i\)\)\}"/);
  assert.match(pub("admin.html"), /photoUrl\(i, true\)/);
});
