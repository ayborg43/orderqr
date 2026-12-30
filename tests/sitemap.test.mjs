// Acceptance test for GET /sitemap.xml (docs/backend/03-sitemap.md).
// Fails before the route exists (404), passes after it is registered.
// Run on its own:  node --test tests/sitemap.test.mjs
// Wired into package.json "test" (CTO, 13 Dec) so CI proves it on every PR.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startServer, freePort } from "./helpers.mjs";

const CANONICAL = "https://chopcue.com.ng";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC = path.join(ROOT, "public");

// Parsed from public/robots.txt at run time, so the sitemap and robots.txt cannot drift apart
// without this test failing. `$` and `*` are Google-only anchors, not literal prefixes.
const DISALLOW = readFileSync(path.join(PUBLIC, "robots.txt"), "utf8")
  .split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim())
  .filter((l) => /^disallow:/i.test(l))
  .map((l) => l.slice(l.indexOf(":") + 1).trim())
  .filter((p) => p && p !== "/" && !/[*$]/.test(p));

const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

async function get(port, p) {
  const r = await fetch(`http://localhost:${port}${p}`);
  return { status: r.status, type: r.headers.get("content-type") || "", cache: r.headers.get("cache-control") || "", body: await r.text() };
}

function assertWellFormed(xml) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), "missing XML declaration");
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), "missing/renamed <urlset> namespace");
  assert.ok(xml.trimEnd().endsWith("</urlset>"), "unclosed <urlset>");
  assert.ok(!/&(?!(?:amp|lt|gt|quot|apos|#\d+);)/.test(xml), "unescaped & in XML");
  assert.equal((xml.match(/<url>/g) || []).length, (xml.match(/<\/url>/g) || []).length, "unbalanced <url> elements");
  assert.equal((xml.match(/<loc>/g) || []).length, (xml.match(/<\/loc>/g) || []).length, "unbalanced <loc> elements");
}

test("GET /sitemap.xml: 200, valid XML, absolute canonical URLs, public pages only", async () => {
  const s = await startServer(3240, { env: { PUBLIC_BASE_URL: CANONICAL } });
  try {
    const r = await get(s.port, "/sitemap.xml");
    assert.equal(r.status, 200, "route not registered — this is the live 404 reproduced locally");
    assert.match(r.type, /^application\/xml/, "Content-Type must be application/xml");
    assert.match(r.cache, /max-age=\d+/, "sensible Cache-Control required");

    assertWellFormed(r.body);
    const urls = locs(r.body);
    assert.ok(urls.length > 0, "no <loc> in the sitemap");

    for (const u of urls) {
      assert.ok(u.startsWith("https://"), `not an https URL: ${u}`);
      assert.ok(u.startsWith(CANONICAL + "/"), `not on the canonical host: ${u}`);
    }
    for (const p of ["/", "/signup", "/login", "/terms", "/privacy"]) {
      assert.ok(urls.includes(CANONICAL + p), `missing public page ${p}`);
    }
    assert.ok(urls.includes(CANONICAL + "/restaurants.html"), "missing /restaurants.html (its canonical address)");
    assert.ok(!urls.some((u) => /share-a-menu|events/.test(u)), "noindex pages must not be listed");
    // /pricing is listed exactly when the page is actually deployed (docs/frontend/01-pricing-page.md).
    assert.equal(urls.includes(CANONICAL + "/pricing"), existsSync(path.join(PUBLIC, "pricing.html")),
      "/pricing must appear in the sitemap iff public/pricing.html exists");

    // Agreement with robots.txt: nothing disallowed may be listed.
    for (const d of DISALLOW) {
      assert.ok(!urls.some((u) => new URL(u).pathname.startsWith(d)), `sitemap lists ${d}, which robots.txt disallows`);
    }
    // Restaurant pages carry X-Robots-Tag: noindex while SITEMAP_INCLUDE_TENANTS is false.
    assert.ok(!urls.some((u) => u.includes("/r/")), "restaurant pages are noindex and must not be listed");

    // The route matches the path, not the query.
    const q = await get(s.port, "/sitemap.xml?utm_source=test");
    assert.equal(q.status, 200);
    assert.deepEqual(locs(q.body), urls);
  } finally { s.stop(); }
});

test("an empty database still returns a valid sitemap, never a 500", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "orderqr-sitemap-"));
  const port = await freePort();
  const proc = spawn("node", ["server.js"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, PUBLIC_BASE_URL: CANONICAL }, stdio: "ignore",
  });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch(`http://localhost:${port}/health`)).ok; } catch { await new Promise((r) => setTimeout(r, 150)); }
    }
    assert.ok(up, "server did not start");
    const r = await get(port, "/sitemap.xml");   // fresh DATA_DIR, no signup: zero restaurants
    assert.equal(r.status, 200);
    assert.match(r.type, /^application\/xml/);
    assertWellFormed(r.body);
    assert.ok(locs(r.body).includes(CANONICAL + "/"), "the root page must survive an empty database");
  } finally { proc.kill(); }
});

test("clean addresses /restaurants, /share-a-menu, /events serve their pages; unknown ones stay 404", async () => {
  const s = await startServer(3241, {});
  try {
    for (const p of ["/restaurants", "/share-a-menu", "/events"]) {
      const r = await get(s.port, p);
      assert.equal(r.status, 200, `${p} should be 200`);
    }
    assert.equal((await get(s.port, "/nope")).status, 404);
  } finally { await s.stop(); }
});
