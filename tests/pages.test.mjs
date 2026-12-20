// Regression tests for the marketing pages served off the bare path.
//
// Why: bare paths on the Node server are decided by a hardcoded allow-list in
// serveStatic() (server.js), not by checking that the file exists. Adding a page
// to public/ is not enough; without its arm the path 404s. /pricing was 404 on
// the live site for exactly that reason.
//
// Run:  npm test   (this file is in the main test suite; it is static and needs no database)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startServer } from "./helpers.mjs";

const pub = (f) => new URL(`../public/${f}`, import.meta.url);
let srv;

before(async () => { srv = await startServer(3255); });
after(() => srv?.stop());

test("/pricing is served, and it is public/pricing.html itself", async () => {
  const r = await fetch(`${srv.base}/pricing`, { redirect: "manual" });
  assert.equal(r.status, 200, "/pricing must not 404 (server.js allow-list arm missing?)");
  assert.match(r.headers.get("content-type") || "", /text\/html/);
  const served = await r.text();
  const onDisk = readFileSync(pub("pricing.html"), "utf8");
  assert.equal(served, onDisk, "/pricing must serve public/pricing.html byte for byte");
});

test("the homepage links to /pricing in the desktop nav, the mobile menu and the footer", async () => {
  const html = readFileSync(pub("index.html"), "utf8");
  const hits = html.match(/href="\/pricing"/g) || [];
  assert.ok(hits.length >= 3, `expected at least 3 href="/pricing" in index.html, found ${hits.length}`);
});

test("every internal page link on the homepage resolves", async () => {
  const html = readFileSync(pub("index.html"), "utf8");
  const paths = [...new Set([...html.matchAll(/href="(\/[a-z0-9][a-z0-9/-]*)"/g)].map((m) => m[1]))];
  assert.ok(paths.length > 0, "no internal links found in index.html");
  const bad = [];
  for (const p of paths) {
    const r = await fetch(srv.base + p, { redirect: "manual" });
    if (r.status >= 400) bad.push(`${p} -> ${r.status}`);
  }
  assert.deepEqual(bad, [], "dead internal links on the homepage");
});

test("the pricing page takes its figures from one PRICING object, in naira, with no placeholders left", async () => {
  const html = readFileSync(pub("pricing.html"), "utf8");
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/, "an unfilled {{PLACEHOLDER}} is still on the page");
  const obj = (html.match(/const PRICING = \{[\s\S]*?\n\};/) || [])[0] || "";
  assert.ok(obj, "could not find the PRICING object in pricing.html");
  const monthly = [...obj.matchAll(/monthly:\s*(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(monthly.length >= 1 && monthly.every((n) => n > 0), "every plan needs a monthly price");
  assert.match(html, /class="n-plan__price">\$\{naira\(/, "the price line is built from the PRICING object");
  assert.match(html, /const naira = .*₦/, "prices are shown in naira");
  assert.doesNotMatch(html, /forever|₦0\b|no payment integration/i, "the old free-forever claim is gone");
});
