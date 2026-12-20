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

// Load the marketing config (public/site.js) in a sandbox so the tests see the real object.
const loadSite = () => {
  const src = readFileSync(pub("site.js"), "utf8");
  const win = {};
  const doc = { readyState: "complete", getElementById: () => null, querySelectorAll: () => [], addEventListener() {} };
  new Function("window", "document", src)(win, doc);
  return win.CHOPCUE;
};

test("site.js is the single source of plans: Free, Starter and Pro, in Naira, no invented prices", () => {
  const site = loadSite();
  assert.equal(site.brand, "ChopCue");
  assert.equal(site.domain, "chopcue.com.ng");
  assert.equal(site.currency, "₦");
  assert.deepEqual(site.plans.map((p) => p.id), ["free", "starter", "pro"]);
  assert.equal(site.plans[0].price, 0, "Free plan must be 0");
  for (const p of site.plans.slice(1)) {
    // null = labelled "price to be confirmed" placeholder; otherwise a positive whole Naira amount.
    assert.ok(p.price === null || (Number.isInteger(p.price) && p.price > 0), `${p.id}: price must be null (placeholder) or a positive integer`);
  }
  assert.ok(/^\d{0,15}$/.test(site.whatsapp.number), "whatsapp.number must be digits only (no +, spaces or dashes)");
});

test("pricing and landing pages load site.js and have a #plans mount; pricing has the demo and WhatsApp buttons", () => {
  for (const f of ["index.html", "pricing.html"]) {
    const html = readFileSync(pub(f), "utf8");
    assert.match(html, /<script src="\/site\.js\?v=\d+" defer><\/script>/, `${f}: site.js not loaded`);
    assert.match(html, /id="plans"/, `${f}: no #plans mount`);
    assert.match(html, /data-demo/, `${f}: no Book a demo button`);
    assert.match(html, /data-wa="help"/, `${f}: no WhatsApp button`);
  }
  const home = readFileSync(pub("index.html"), "utf8");
  assert.match(home, /Book a demo/);
});

test("site.js is served as JavaScript", async () => {
  const r = await fetch(`${srv.base}/site.js`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") || "", /javascript/);
});

test("no page mentions the old names or hosts", () => {
  for (const f of ["index", "pricing", "signup", "login", "terms", "privacy", "guest", "admin", "kitchen", "restaurant", "reset", "superadmin", "superadmin-reset"]) {
    const html = readFileSync(pub(`${f}.html`), "utf8");
    assert.doesNotMatch(html, /chopdesk|orderqr|propertypadi|azelacloud/i, `${f}.html still has an old name or host`);
  }
});
