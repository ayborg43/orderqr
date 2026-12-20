import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pubDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const pub = (f) => readFileSync(path.join(pubDir, f), "utf8");
const ORIGIN = "https://chopcue.com.ng";
const PAGES = { "index.html": "/", "pricing.html": "/pricing", "signup.html": "/signup", "login.html": "/login", "terms.html": "/terms", "privacy.html": "/privacy" };

test("public pages point og:url, canonical and og:image at https://chopcue.com.ng (M10)", () => {
  for (const [file, route] of Object.entries(PAGES)) {
    const h = pub(file);
    assert.ok(h.includes(`<link rel="canonical" href="${ORIGIN}${route}">`), `${file} canonical`);
    assert.ok(h.includes(`<meta property="og:url" content="${ORIGIN}${route}">`), `${file} og:url`);
    const img = h.match(/<meta property="og:image" content="([^"]+)">/)?.[1];
    assert.ok(img && img.startsWith(`${ORIGIN}/og/`), `${file} og:image ${img}`);
    assert.equal(h.match(/<meta name="twitter:image" content="([^"]+)">/)?.[1], img, `${file} twitter:image matches`);
    // the image file really exists in the app's public folder
    assert.ok(existsSync(path.join(pubDir, img.slice(ORIGIN.length))), `${file} image file exists`);
  }
});

test("no page links to an old or local host", () => {
  for (const f of ["index.html", "pricing.html", "signup.html", "login.html", "terms.html", "privacy.html", "robots.txt", "manifest.json"]) {
    assert.doesNotMatch(pub(f), /chopdesk|propertypadi|azelacloud|localhost|orderqr/i, f);
  }
});

test("og images are 1200 x 630 PNGs", () => {
  for (const f of ["og/chopcue-default.png", "og/chopcue-signup.png"]) {
    const b = readFileSync(path.join(pubDir, f));
    assert.equal(b.readUInt32BE(16), 1200, f); assert.equal(b.readUInt32BE(20), 630, f);
  }
});
