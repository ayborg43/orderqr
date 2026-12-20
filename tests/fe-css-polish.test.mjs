import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("phone header: Log in moves into the menu on small screens", () => {
  assert.match(pub("app.css"), /max-width:480px\)\{\s*\.n-nav__cta \.n-btn--outline\{display:none\}/);
  for (const f of ["index.html", "pricing.html"]) assert.match(pub(f), /n-menu__only" href="\/login"/);
});

test("table cards print with the restaurant name and 'Scan to order', without the sales tiles", () => {
  const a = pub("admin.html"), c = pub("app.css");
  assert.match(a, /tcard__rest print-only/);
  assert.match(a, /Scan to order/);
  assert.match(c, /@media print\{[^]*\.a-summary/);
});

test("tap targets are at least 44px for small buttons and the dish add button", () => {
  const c = pub("app.css");
  assert.match(c, /button\.btn\.small,\.btn\.small\.plain\{min-height:44px\}/);
  assert.match(c, /\.dish__add\{width:44px;height:44px\}/);
});
