# Web app manifest + head/meta pack: what is on disk, and the one thing file tools cannot do

Card: *Web app manifest + head/meta pack for index.html (OG image, twitter card, canonical)* — Ngozi (Frontend), 12 Dec 2026.
Folder worked in: the project repo folder (`public/`, `assets/`, `docs/`). No live site was fetched for this card, and none was needed: everything below was read from the working tree.

**Status: 1 new file written (`public/manifest.json`, 831 bytes). `public/index.html` is deliberately NOT edited — the head block is delivered as a diff in §3 below, because the `og:image` PNG it points at does not exist yet (see §2 and §6). No commit, branch, push or deploy was made. `shell` was tried once (a `grep` on `server.js`) and was put on the project's Needs you list, so nothing here is shell-verified.**

---

## 1. What is actually on disk (read this pass, not remembered)

| Path | State |
|---|---|
| `public/` | 17 entries, **no `manifest.json`**, **no `og/`**, **no `icons/`**, **no `.png` anywhere** |
| `public/manifest.json` | **written just now** — new, 831 bytes, valid JSON (see §2) |
| `public/index.html` | has `theme-color`, `og:type`, `og:site_name`, `og:title`, `og:description`, `twitter:card=summary`, `description`, `<title>`, font preload, `favicon.svg` icon, `app.css?v=11` |
| `assets/og/og-default.svg` | 1200 × 630, real palette, headline "QR table ordering / for restaurants." |
| `assets/og/og-signup.svg` | 1200 × 630, headline "Create your restaurant" + the 5-word descriptor |
| `assets/brand/icon-512.svg` | 512 × 512, `#0e3727` tile with `rx="112"` corners, white glyph |
| `assets/brand/icon-512-maskable.svg` | 512 × 512, **full-bleed, square corners**, glyph inside the middle 56% |
| `vercel.json` | no catch-all rewrite and nothing matching `/manifest.json` or `/og/*`, so on Vercel both paths come straight from `public/` |
| `public/robots.txt` | no `Sitemap:` line, and no need for a manifest line either — a manifest is not a crawl directive |

So the 21 Nov charge "no OG tags" was already half-wrong: `og:title`, `og:description` and `og:site_name` have shipped. What is genuinely missing is **`og:image` (+ its size/alt), `og:url`/canonical, `twitter:card=summary_large_image`, a `twitter:image`, the manifest link and the manifest itself.**

Two facts that decide the shape of everything below:

- **There are no PNGs in the repo, and my file tools cannot create them.** `write_file` writes UTF-8 text only; there is no rasteriser and no shell here. This is why §3 is a diff and not an applied edit.
- **The brand is SVG-only.** `public/favicon.svg` is the only public image asset.

---

## 2. `public/manifest.json` — written, on disk now

```json
{
  "id": "/",
  "name": "Chopdesk",
  "short_name": "Chopdesk",
  "description": "QR ordering for restaurants. Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan and order from their phones, and orders land on the kitchen display.",
  "lang": "en-NG",
  "dir": "ltr",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#faf7e9",
  "theme_color": "#0e3727",
  "icons": [
    {
      "src": "/icons/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-512-maskable.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

Why each value, and where it comes from — nothing here is invented:

| Field | Value | Source |
|---|---|---|
| `name`, `short_name` | `Chopdesk` | the wordmark in every page header |
| `description` | the site's own sentences | `public/index.html` `og:description` + `<meta name="description">`, trimmed to one paragraph. No count, no price, no place claim |
| `background_color` | `#faf7e9` | the `ground` token — the paper colour behind every page |
| `theme_color` | `#0e3727` | the `brand` token; identical to the existing `theme-color` meta on every page |
| `lang` / `dir` | `en-NG` / `ltr` | requested on the card; the site is English and Naira-priced |
| `start_url`, `id`, `scope` | `/` | a single brand-wide manifest linked from `/`, so the app opens on the platform home |
| `display` | `standalone` | requested on the card; no browser chrome, no fake status bar |
| icons | 192 + 512 any, 512 maskable | Chrome's install criteria: it ignores SVG icons and wants a **192 and a 512 PNG**. The maskable one is the full-bleed source, per the Android rule in `assets/brand/icon-512-maskable.svg` |

**Deliberate omissions**, so nobody adds them later by accident:

- No `twitter:site` / `sameAs` / social links: **there is no Twitter/X or Instagram handle anywhere in the source** (checked across `public/*.html`, `legal.js`, `app.css`, `robots.txt`).
- No `screenshots`, no `shortcuts`, no `categories`, no `prefer_related_applications`: each would need assets or claims that do not exist yet. `categories` is a hint, not a fact, but it is noise without screenshots.
- No prices, no trial, no "free" — the pilot price is still `{{PILOT_PRICE_PER_MONTH}}` in `public/pricing.html`.

**If you would rather ship a PNG-free manifest first**, this variant works and installs on desktop Chrome, but Android will ignore the SVG and show a generated letter tile instead of the logo. Use only as a stopgap:

```json
  "icons": [
    { "src": "/favicon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }
  ]
```

**One thing I could not verify without a shell:** whether `server.js`'s `serveStatic` will serve a `.json` file at `/manifest.json`, or serve `/og/*.png` and `/icons/*.png`. There is no `manifest.json` rewrite in `vercel.json`, so on Vercel both are plain static files from `public/`. On the Node path (`npm start` / Docker) `serveStatic` is a chain of `else if` arms for known paths plus, somewhere, a generic file branch — and an unlisted extension would 404 even though the file exists. §7 has the two-curl check for that; if it 404s, the fix is one arm in `server.js`, and it needs a shell.

Nothing links to `manifest.json` yet (that is §3, unapplied), so the file is inert — it cannot break a page or a test today.

---

## 3. The head block for `public/index.html` — delivered as a diff, NOT applied

**Not applied on purpose.** `og:image` must point at a PNG that does not exist yet; publishing the tag first means every WhatsApp/LinkedIn/X unfurl of the URL caches a broken image, and those caches are sticky for days. Apply this block **in the same change** that adds `public/og/chopdesk-default.png` — see §4.

### 3a. The diff

Context is the real file. The three hunks touch only lines 6–11 of `public/index.html`.

```diff
--- a/public/index.html
+++ b/public/index.html
@@ -3,11 +3,23 @@
 <head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
 <meta name="theme-color" content="#0e3727">
+<link rel="manifest" href="/manifest.json">
+<link rel="canonical" href="https://chopdesk.propertypadi.com/">
 <meta property="og:type" content="website">
 <meta property="og:site_name" content="Chopdesk">
 <meta property="og:title" content="Chopdesk: QR code ordering for restaurants">
 <meta property="og:description" content="Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan, order from their phone, and orders land on the kitchen display.">
-<meta name="twitter:card" content="summary">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/">
+<meta property="og:image" content="https://chopdesk.propertypadi.com/og/chopdesk-default.png">
+<meta property="og:image:type" content="image/png">
+<meta property="og:image:width" content="1200">
+<meta property="og:image:height" content="630">
+<meta property="og:image:alt" content="Chopdesk — QR table ordering for restaurants">
+<meta name="twitter:card" content="summary_large_image">
+<meta name="twitter:title" content="Chopdesk: QR code ordering for restaurants">
+<meta name="twitter:description" content="Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan, order from their phone, and orders land on the kitchen display.">
+<meta name="twitter:image" content="https://chopdesk.propertypadi.com/og/chopdesk-default.png">
+<meta name="twitter:image:alt" content="Chopdesk — QR table ordering for restaurants">
 <meta name="description" content="Chopdesk: QR ordering for restaurants. Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan and order from their phones, and orders land on the kitchen display.">
 <title>Chopdesk — QR Code Ordering for Restaurants</title>
```

### 3b. The same block as copy-paste

Insert point: `public/index.html`, inside `<head>` — the manifest and canonical lines go **immediately after the `theme-color` line (line 6)**, and the `og:url` … `twitter:image:alt` run goes **immediately after the `og:description` line (line 10)**, replacing the single `twitter:card` line (line 11). Here is lines 3–17 as they read after the edit, one tag per line, matching the file's existing style (no attributes reordered, no self-closing slashes, no comment banner):

```html
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0e3727">
<link rel="manifest" href="/manifest.json">
<link rel="canonical" href="https://chopdesk.propertypadi.com/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Chopdesk">
<meta property="og:title" content="Chopdesk: QR code ordering for restaurants">
<meta property="og:description" content="Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan, order from their phone, and orders land on the kitchen display.">
<meta property="og:url" content="https://chopdesk.propertypadi.com/">
<meta property="og:image" content="https://chopdesk.propertypadi.com/og/chopdesk-default.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Chopdesk — QR table ordering for restaurants">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Chopdesk: QR code ordering for restaurants">
<meta name="twitter:description" content="Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan, order from their phone, and orders land on the kitchen display.">
<meta name="twitter:image" content="https://chopdesk.propertypadi.com/og/chopdesk-default.png">
<meta name="twitter:image:alt" content="Chopdesk — QR table ordering for restaurants">
<meta name="description" content="Chopdesk: QR ordering for restaurants. Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan and order from their phones, and orders land on the kitchen display.">
<title>Chopdesk — QR Code Ordering for Restaurants</title>
<link rel="preload" href="/fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/app.css?v=11">
</head>
```

Notes on the choices, so nobody "corrects" them into a regression:

- **`twitter:card` stays at `summary_large_image` only when `twitter:image` is present.** The two go together; leaving the old `summary` with a 1200 × 630 image shows a squashed square thumbnail and wastes the card (Zainab's note, `docs/content/01-og-cards.md` §7.2).
- **`og:title` / `twitter:title` reuse the existing `og:title`**, not the `<title>`. The page's title is `Chopdesk — QR Code Ordering for Restaurants` (em dash, Title Case); the OG line is the sentence the site already ships. The card copy decision belongs to content, not to this diff — flagging the mismatch rather than silently picking one (Zainab §7.3).
- **Absolute URLs, `https://chopdesk.propertypadi.com/`, with the trailing slash.** OG and canonical must be absolute; the trailing slash matches the canonical form of `/` and the manifest's `start_url`.
- **No `og:image:secure_url`** — the image URL is already https, and it is only needed when `og:image` is http.
- **No `twitter:site`, no `twitter:creator`, no `og:locale`** — no handle exists in the source, and `og:locale` is optional (`lang="en"` on `<html>` already carries the language). Adding a guessed `@chopdesk` handle would be a claim about an account nobody has confirmed.
- **`theme-color` is already on line 6 and is left alone.** The manifest repeats `#0e3727` as `theme_color`; that is not a conflict, that is how the spec works.
- **`og:image:alt` and `twitter:image:alt` are the card's own alt text** from `assets/og/og-default.svg`: "Chopdesk — QR table ordering for restaurants".

### 3c. Optional: JSON-LD (only if you accept the two qualifiers below)

A `Organization` block, with **only** facts that are already true in the repo — name, URL, logo, description. The logo is `favicon.svg`, which exists and is served:

```html
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Organization","name":"Chopdesk","url":"https://chopdesk.propertypadi.com/","logo":"https://chopdesk.propertypadi.com/favicon.svg","description":"QR ordering for restaurants. Each restaurant gets its own menu, tables, QR codes and staff logins. Guests scan and order from their phones, and orders land on the kitchen display."}
</script>
```

Place it as the last element before `</head>`. Two honest qualifiers:

1. **`areaServed: Nigeria` is NOT in that block.** The card allowed it "if already true on the site" — and the site's copy never says Nigeria: it says "restaurants" throughout, and the only Naira price on the page is in the hero phone mockup (`₦9,500`, `₦3,500`, `₦5,000`, `₦18,000`). Naira strongly implies Nigeria, but a structured-data field is read by machines as a claim, so it should be the owner's word, not an inference. If you confirm Nigeria-only for now, add one line inside the block:
   `"areaServed":{"@type":"Country","name":"Nigeria"},`
   Same reasoning Zainab used to keep "Nigerian" off the OG card (§8.1 of her doc).
2. **No `email`, no `telephone`, no `address`, no `sameAs`, no `offers`.** `LEGAL.email` in `public/legal.js` is still empty, so /terms §Contact and /privacy §Contact still read "the contact details published by the platform operator" (see the project notes). A machine-readable contact point that no human can use is worse than none.

A `SoftwareApplication` block would need `offers` (a real price) or `aggregateRating` (reviews we do not have) to be useful, so I left it out until finance publishes the pilot price. `Organization` alone is accurate today.

---

## 4. The ordering rule that matters (do not skip)

> **`og:image` and `https://chopdesk.propertypadi.com/og/chopdesk-default.png` must go live in the same change.**

Until that PNG exists at that path, the URL is a **404**, and:

- WhatsApp, LinkedIn, Slack, X and Facebook cache the failed unfurl for days to weeks and keep showing a bare link card;
- a 404 `og:image` is worse than no `og:image`, because those same platforms may treat the page as "has an image" and show a blank/placeholder rectangle;
- the manifest has the same problem for a different reason: linking it before `/icons/*.png` exist gives a manifest panel full of broken icons and **no install prompt** (Chrome needs the 192 + 512 PNGs).

So there are exactly two safe sequences. Pick one:

- **A — one change (recommended):** export the PNGs (§5) **and** apply the §3 diff **and** keep `manifest.json` in the same commit. Nothing broken appears in between.
- **B — meta waits.** Keep `manifest.json` on disk unlinked and leave `index.html` alone (that is the state I left the repo in), until whoever can run §5 has done it. Then one small commit: the PNGs + the §3 diff.

What must **not** happen is a commit of the §3 diff, or a deploy, with `public/og/` missing.

---

## 5. The PNG export commands (the owner, or a shell — not me)

**Why it has to be you:** my file tools here are text-only (`write_file` writes UTF-8), there is no image rasteriser and no shell in this session. I can write the SVG source and the exact command; I cannot render a PNG. That is the one unfinished piece of this card.

### 5a. The two OG cards — use Chromium, not rsvg

Both card SVGs carry an `@font-face` pointing at `public/fonts/bricolage-grotesque-latin.woff2`. **Chromium honours it; `rsvg-convert` and sharp's bundled librsvg generally do not read woff2 and will silently fall back to a system sans** — a card that is right in colour and wrong in typeface. Run from the repo root:

```sh
mkdir -p public/og

# Linux
chromium --headless --disable-gpu --hide-scrollbars --window-size=1200,630 \
  --screenshot="$PWD/public/og/chopdesk-default.png" "file://$PWD/assets/og/og-default.svg"
chromium --headless --disable-gpu --hide-scrollbars --window-size=1200,630 \
  --screenshot="$PWD/public/og/chopdesk-signup.png" "file://$PWD/assets/og/og-signup.svg"

# macOS (same commands, different binary)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless --disable-gpu --hide-scrollbars --window-size=1200,630 \
  --screenshot="$PWD/public/og/chopdesk-default.png" "file://$PWD/assets/og/og-default.svg"
"$CHROME" --headless --disable-gpu --hide-scrollbars --window-size=1200,630 \
  --screenshot="$PWD/public/og/chopdesk-signup.png" "file://$PWD/assets/og/og-signup.svg"
```

`--screenshot` takes an absolute path (`$PWD/...`), and each SVG is already 1200 × 630, so the viewport is exactly the canvas — no scaling, no crop. If the result has a white band or a cut edge, the viewport and the SVG size disagreed: set `--window-size=1200,630` again rather than resizing afterwards.

**No Chromium and no Chrome?** `rsvg-convert -w 1200 -h 630 -b '#0e3727' assets/og/og-default.svg -o public/og/chopdesk-default.png` produces a correct-coloured card in the wrong font; open the SVG in a browser (or Figma/Inkscape with Bricolage installed) and screenshot at exactly 1200 × 630 instead. Either way, check the pixels before trusting it.

### 5b. The three icons — rsvg is fine here

The icon SVGs contain **no text**, only strokes and fills, so the font caveat above does not apply to them:

```sh
mkdir -p public/icons

rsvg-convert -w 512 -h 512 -b '#0e3727' assets/brand/icon-512.svg          -o public/icons/icon-512.png
rsvg-convert -w 192 -h 192 -b '#0e3727' assets/brand/icon-512.svg          -o public/icons/icon-192.png
rsvg-convert -w 512 -h 512 -b '#0e3727' assets/brand/icon-512-maskable.svg -o public/icons/icon-512-maskable.png
```

`-b '#0e3727'` paints the transparent corners of the rounded tile in the brand green, so the icon is opaque everywhere. Drop `-b` only if you want transparent corners on the "any" icon (iOS does that itself; Android masks the maskable one).

**If you have neither `rsvg-convert` nor a browser** — sharp, as a throwaway script (it must be installed first; it is not a current dependency, and this does **not** need to be added to `package.json`):

```sh
npm i --no-save sharp
node --input-type=module -e '
import sharp from "sharp";
await sharp("assets/brand/icon-512.svg", { density: 384 }).resize(512,512)
  .flatten({ background: "#0e3727" }).png({ compressionLevel: 9 }).toFile("public/icons/icon-512.png");
await sharp("assets/brand/icon-512.svg", { density: 384 }).resize(192,192)
  .flatten({ background: "#0e3727" }).png({ compressionLevel: 9 }).toFile("public/icons/icon-192.png");
await sharp("assets/brand/icon-512-maskable.svg", { density: 384 }).resize(512,512)
  .flatten({ background: "#0e3727" }).png({ compressionLevel: 9 }).toFile("public/icons/icon-512-maskable.png");
'
```

### 5c. Check the exports before committing

```sh
ls -l public/og/*.png public/icons/*.png
# OG cards must be 1200x630 and under ~300 KB. If a card is over:
#   pngquant --quality=70-90 --force --ext .png public/og/chopdesk-default.png
file public/og/*.png public/icons/*.png     # expect: PNG image data, 1200 x 630 / 192 x 192 / 512 x 512
```

Then look at the card at 300 px wide (that is roughly the WhatsApp thumbnail), not only at 1200 px.

---

## 6. What I could not do, stated plainly

- **No binary files.** `public/og/chopdesk-default.png`, `public/og/chopdesk-signup.png`, `public/icons/icon-192.png`, `icon-512.png` and `icon-512-maskable.png` **do not exist**, because my file tools write UTF-8 text and there is no rasteriser or shell in this session. §5 is the command that closes it.
- **`public/index.html` is unedited.** The diff in §3 is the deliverable, as the card required while the PNGs are missing.
- **`server.js` static handling for `.json` and `.png` is unverified.** My one `shell` attempt this pass (`grep -n "manifest\|text/css\|image/svg\|\.json\|MIME\|mime" server.js`) was put on the project's **Needs you** list, so I stopped rather than look for another route. §7 has the check.
- **The live site was not fetched** (card instruction), so no claim here is a live-site fact — every line is a working-tree fact.
- **No commit, branch, push or deploy.** `public/manifest.json` and this doc are uncommitted in the working tree.

---

## 7. How the owner verifies this work

Locally, from the repo root — these all work today:

```sh
ls -l public/manifest.json                                  # expect 831 bytes
python3 -m json.tool public/manifest.json > /dev/null && echo ok   # expect: ok
grep -c 'icons/icon-' public/manifest.json                  # expect 3
grep -n 'og:image\|manifest' public/index.html               # expect NOTHING before the §3 diff is applied
```

After the §3 diff and the §5 exports are in the same change:

```sh
grep -n 'og:image\|manifest' public/index.html
# expect 6 lines: rel="manifest", og:image, og:image:type, og:image:width,
#                 og:image:height, og:image:alt
grep -n 'rel="canonical"\|og:url\|twitter:card' public/index.html
# expect 3 lines: canonical, og:url, twitter:card=summary_large_image
ls -l public/og public/icons                                # expect 2 + 3 PNGs
```

Through the running server (`npm start`, then port 3000) — **this is also the check on the `server.js` question in §1/§6**:

```sh
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://localhost:3000/manifest.json
# expect: 200 application/manifest+json   (application/json is also acceptable;
#         404 means serveStatic needs a .json arm in server.js — needs a shell)
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://localhost:3000/og/chopdesk-default.png
# expect: 200 image/png     (404 here while the file exists = a .png arm missing instead)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/icons/icon-512.png
# expect: 200
node server.js   # then open http://localhost:3000/ and use DevTools — see below
```

In Chrome DevTools on `http://localhost:3000/` (or on the deployed URL):

- **Application → Manifest**: name "Chopdesk", start URL `/`, `standalone`, and the three icons rendering (not broken squares).
- **Application → Manifest → Installability**: should read installable. A warning about a missing 192 or 512 icon means the export in §5b did not land.
- **Elements → `<head>`**: the `og:image` URL must return an image, not a 404, when pasted into the address bar.
- **Lighthouse**: SEO and PWA sections — "Does not have a `<meta name="viewport">" and "manifest" warnings should both be gone.

After deploy:

```sh
curl -sI https://chopdesk.propertypadi.com/manifest.json | head -6   # expect 200
curl -sI https://chopdesk.propertypadi.com/og/chopdesk-default.png | head -6  # expect 200 image/png
```

and open **https://chopdesk.propertypadi.com/manifest.json** in a browser — you should see the JSON, not a 404 page. Then post the URL in a private WhatsApp chat to yourself and check the card renders; that is the unfurl that matters most in Lagos.

---

## 8. Still open, and whose it is

1. **The PNG exports** (§5) — needs a machine with Chromium/rsvg/sharp. Nothing else on this card can ship before it.
2. **Applying the §3 diff** — same change as the exports, never before.
3. **`server.js` static arms for `.json` and `.png`**, if the §7 curls 404 on the Node path — one `else if` arm beside the `/terms` one, needs a shell (see `docs/frontend/01-pricing-page.md` §3 for the shape of that chain).
4. **The other pages' heads.** `/signup`, `/login`, `/terms`, `/privacy`, `/pricing` have a `<title>`, description, `theme-color` and favicon but **no OG/Twitter tags at all**, so a link to /pricing currently unfurls bare. Zainab §7.5 calls this a separate card. The `/signup` card (`public/og/chopdesk-signup.png`) exists for exactly that job.
5. **`twitter:site` / `sameAs`** — only when a real handle exists. Nothing to guess.
6. **`LEGAL.email` in `public/legal.js` is still empty**, so `Organization.email` in the JSON-LD stays out, and /terms §Contact / /privacy §Contact still point at "the contact details published by the platform operator". Owner decision, already on the project notes.
7. **Manifest as a staff app.** `start_url` is `/` because the manifest is brand-wide and linked from the home page. If you later want an installable *staff* app, that is a second manifest on `/login` (or `/dashboard`) with `start_url: "/login"` — a different card, not a change to this file.

---

## 9. Left out on purpose

- **`apple-touch-icon`** (needs a 180 × 180 PNG): real value on iPhone home-screen installs, but it is another export and the card did not ask for it. One line in the head once `public/icons/icon-180.png` exists.
- **`sitemap.xml` / `robots.txt` `Sitemap:` line**: belongs to the SEO card, still not applied.
- **`og:image` on `/pricing`**: the pricing page is also still waiting on finance's `{{PILOT_PRICE_PER_MONTH}}`, so tagging its head now would advertise a placeholder.
