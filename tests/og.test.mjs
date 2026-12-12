// Static checks on what the six indexable pages put in <head> for social cards,
// and on the PNG assets those tags point at.
//
// Why static: these are files and declarations, not behaviour. Nothing here starts
// a server, so it cannot be flaky. What it catches is the failure mode that has
// actually bitten this repo twice — a tag that promises an image at a path that is
// not in the deploy (/og/... was referenced before public/og/ existed), and a
// PNG that is not the size the tag claims, which makes every platform crop it.
//
// Run: node --test tests/og.test.mjs   (part of `npm test`)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const pub = (f) => new URL(`../public/${f}`, import.meta.url);
const PAGES = ["index", "signup", "login", "pricing", "terms", "privacy"];
const HOST = "https://chopdesk.propertypadi.com";

const meta = (html, key) => {
  const out = [];
  for (const m of html.matchAll(/<meta\s+([^>]+)>/g)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([a-z:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    if (attrs.property === key || attrs.name === key) out.push(attrs.content);
  }
  return out;
};

// Width/height straight out of the PNG IHDR chunk — no image library needed.
const pngSize = (buf) => {
  assert.equal(buf.subarray(0, 8).toString("latin1"), "\x89PNG\r\n\x1a\n", "not a PNG file");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
};

test("every indexable page declares a social image, of the size it advertises", () => {
  for (const page of PAGES) {
    const html = readFileSync(pub(`${page}.html`), "utf8");
    const imgs = meta(html, "og:image");
    assert.equal(imgs.length, 1, `${page}.html: expected exactly one og:image, found ${imgs.length}`);

    const url = imgs[0];
    assert.ok(url.startsWith(`${HOST}/`), `${page}.html: og:image must be absolute on ${HOST}, got ${url}`);
    const rel = url.slice(HOST.length + 1);
    assert.ok(existsSync(pub(rel)), `${page}.html: og:image ${url} has no file at public/${rel}`);

    const { w, h } = pngSize(readFileSync(pub(rel)));
    assert.equal(String(w), meta(html, "og:image:width")[0], `${page}.html: og:image:width lies (file is ${w}px)`);
    assert.equal(String(h), meta(html, "og:image:height")[0], `${page}.html: og:image:height lies (file is ${h}px)`);

    // Platforms that read Twitter/X cards want their own copy of the same image.
    assert.deepEqual(meta(html, "twitter:image"), [url], `${page}.html: twitter:image must repeat og:image`);
    assert.deepEqual(meta(html, "twitter:card"), ["summary_large_image"], `${page}.html: needs twitter:card summary_large_image for the image to be shown`);
    assert.equal(meta(html, "og:image:alt").length, 1, `${page}.html: og:image:alt is required (screen readers, and some platforms show it)`);
  }
});

test("plain og:title, og:description and og:url are present on every indexable page", () => {
  for (const page of PAGES) {
    const html = readFileSync(pub(`${page}.html`), "utf8");
    for (const key of ["og:title", "og:description", "og:url", "og:type", "og:site_name"]) {
      assert.equal(meta(html, key).length, 1, `${page}.html: expected exactly one ${key}`);
    }
    // og:url and canonical must agree, or the two disagree about which URL is the page.
    const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
    assert.equal(canonical, meta(html, "og:url")[0], `${page}.html: canonical and og:url disagree`);
  }
});

test("every page links the manifest, and every icon the manifest declares is deployed", () => {
  const manifestUrl = new URL("/manifest.json", HOST);
  assert.equal(manifestUrl.pathname, "/manifest.json");
  const manifest = JSON.parse(readFileSync(pub("manifest.json"), "utf8"));

  for (const page of PAGES) {
    const html = readFileSync(pub(`${page}.html`), "utf8");
    assert.match(html, /<link rel="manifest" href="\/manifest\.json">/, `${page}.html: does not link /manifest.json`);
  }

  assert.ok(manifest.icons.length >= 3, "manifest: expected at least the 192, 512 and maskable icons");
  assert.ok(manifest.icons.some((i) => i.purpose === "maskable"), "manifest: no maskable icon (Android will letterbox the icon)");
  for (const icon of manifest.icons) {
    const rel = icon.src.replace(/^\//, "");
    assert.ok(existsSync(pub(rel)), `manifest: ${icon.src} is declared but public/${rel} does not exist`);
    const { w, h } = pngSize(readFileSync(pub(rel)));
    assert.equal(`${w}x${h}`, icon.sizes, `manifest: ${icon.src} is ${w}x${h}, declared ${icon.sizes}`);
    assert.equal(icon.type, "image/png", `manifest: ${icon.src} declares the wrong type`);
  }
});
