# OG / Twitter social cards — brand asset brief

**Status: DRAFT — nothing published, nothing deployed.** Owner approval needed before any
`og:image`, `twitter:card` or manifest change goes into the live site.
Written by Zainab (content & brand), 12 Dec 2026. Supersedes the 11 Dec version of this doc,
which carried placeholder colours and a placeholder monogram because the live site could not be read.

**Where the facts come from.** The owner's answer to the 11 Dec question was: *"you can get it from
the cloned source code."* So every value below was read from the project's source, not from the live
site, and not guessed:

| Claim | Read from |
|---|---|
| brand/primary `#0e3727`, brand-deep `#0a2e20`, ink `#1a221d`, ground `#faf7e9`, yolk `#f4c430`, muted `#5b665f`, line `#dce2da` | `public/app.css` (token block) |
| `theme-color` = `#0e3727` on every page | `public/index.html`, `login.html`, `privacy.html` |
| logo mark = 24×24 QR-like glyph, white on a `#0e3727` rounded tile | `public/favicon.svg` (64×64), and the same `<svg viewBox="0 0 24 24">` in the header of every page |
| the two typefaces are Bricolage Grotesque (display) + Hanken Grotesk (text), served locally as woff2 | `public/fonts/`, `<link rel="preload">` in each page head |
| **no** `manifest.json`, **no** PNG icon anywhere | `public/` has 17 files, no `manifest.json`, no `icons/`, no `.png`; `/manifest.json` also returned 404 when fetched |
| no Twitter/X or Instagram handle | see §5 |

Nothing here repeats a number, a price, a customer count or a testimonial, because the source has none
and the card must not invent one.

---

## 1. The default card (the asset to produce)

**File to produce:** `public/og/chopdesk-default.png` — 1200 × 630 px, PNG (JPG acceptable), **under 300 KB**.
`public/` is served at the site root (`/app.css` ← `public/app.css`, `/favicon.svg`, `/legal.js`), so the PNG
in `public/og/` is what makes the URL `/og/chopdesk-default.png` work. **The path does not change**, so
Chidi's spec can keep `https://chopdesk.propertypadi.com/og/chopdesk-default.png` as the canonical
`og:image` URL. The folder `public/og/` does not exist yet; it is created by adding the file.

**On-image copy — exactly this, nothing else:**

```
Chopdesk                                     <- wordmark, top left, beside the logo mark
QR table ordering
for restaurants.                             <- the descriptor, 5 words
```

- Descriptor is 5 words, inside the ≤6-word limit, and is the site's own wording: the header
  sub-line reads "QR ordering for restaurants", the home page's `og:title` reads "Chopdesk: QR code
  ordering for restaurants". "QR table ordering for restaurants" says the same thing in the site's
  words and adds the one word that matters — *table*.
- I did **not** use the hero line "Order from the table, straight to the kitchen." on the card. It is
  8 words and, set large enough to read in a 300 px WhatsApp thumbnail, it takes two full lines by
  itself and leaves no room for the descriptor. It stays in the page copy, not on the card.
- No URL chip. At 1200 px a URL line reads well, but at 300 px it is ~7 px — exactly the "small
  print" the card rules out, and every platform prints the domain under the card anyway.
- Nothing else: no price, no "free", no trial, no restaurant count, no customer name, no third-party
  logo, no photograph. There is no restaurant we have written permission from.
- The tile motif top right is decorative, and the glyph is the logo, not a scannable QR code. Do not
  put a real QR code in a social card: it gets recompressed and will not scan.

**Design:** deep-green field `#0e3727` with a cream inset rule (the enamel-sign border from the site's
own components), white wordmark and headline, one yolk `#f4c430` accent (three tile outlines + a yolk
dot, and a bottom stripe). Source: `assets/og/og-default.svg`.

**Legibility check:** headline 96 px, wordmark 66 px. At 300 px wide (1/4 scale) that is 24 px and
16.5 px — comfortably readable. Nothing on the card is below 52 px at full size.

## 2. The /signup card (optional, recommended)

Same layout, headline is the signup page's own `<h1>` — **"Create your restaurant"** — with the 5-word
descriptor kept as a secondary line at 52 px (13 px at thumbnail size; it is a secondary line, not
small print).

**File:** `public/og/chopdesk-signup.png` — 1200 × 630, PNG, under 300 KB. Source: `assets/og/og-signup.svg`.

**/terms and /privacy stay on the default card.** They are documents, not acquisition pages; a distinct
card would only add assets to keep in sync.

## 3. The three hex values

| Role | Hex | Where it comes from |
|---|---|---|
| Primary / brand (the field, the logo tile, `theme-color`) | **`#0e3727`** | `app.css` brand token; `theme-color` on every page |
| Dark / ink (text, dark buttons) | **`#1a221d`** | `app.css` ink token |
| Background / ground (the paper the site sits on) | **`#faf7e9`** | `app.css` ground token |

Supporting, if the design needs them: brand-deep `#0a2e20`, accent/yolk `#f4c430`, muted text
`#5b665f`, hairline `#dce2da`.

## 4. Logo status

- **A square mark exists**, as SVG only: `public/favicon.svg`, 64 × 64, a `#0e3727` rounded tile with a
  white QR-like glyph. The same glyph is inlined at 24 × 24 in the header of every page. There is no
  monogram letter, no wordmark file — the wordmark is live text in the font, which is why the cards set
  "Chopdesk" as text.
- **No PNG icons exist, and no `manifest.json` exists.** Both facts are confirmed by listing `public/`
  (17 files, no `manifest.json`, no `.png` at all) and by `/manifest.json` returning 404.
- **Producing the PWA icons is a separate, small job, and the sources are now ready:**
  - `assets/brand/icon-512.svg` → export to `public/icons/icon-192.png` and `public/icons/icon-512.png`
    (any-purpose: rounded green tile, as the favicon).
  - `assets/brand/icon-512-maskable.svg` → export to `public/icons/icon-512-maskable.png`. Maskable rule:
    **full-bleed background, no rounded corners** (Android applies its own mask), and all important
    content inside the middle 80% — the glyph here occupies roughly the middle 56%, well inside it, so a
    circle or squircle mask cannot clip it.
  - Both must be **PNG** (the manifest spec does not accept SVG for these two sizes). The maskable 512 is
    mandatory for a Lighthouse-passing install prompt; 192 is what most Android launchers use.
- The cards use the SVG glyph directly, so **no logo rasterisation is needed for the OG images** — only
  the final 1200 × 630 flattening.

## 5. Handle status

**No Twitter/X or Instagram handle was found, so the spec keeps `twitter:site` out.** Checked: the full
`<head>` and the whole page body of `public/index.html` (including the footer), `public/signup.html`,
`public/login.html`, `public/terms.html`, `public/privacy.html`, `public/legal.js`, `public/app.css`,
`public/favicon.svg`, and `public/robots.txt`. There is no social link, no `@handle`, and
`twitter:site` appears nowhere in the source. The footers are text-only (©, Privacy Policy, Terms of
Service).

Consequence for the spec: once an image exists, `twitter:card` should be `summary_large_image` (see
§7 — the live page currently says `summary`). Add `twitter:site` and `twitter:image:alt` only when a
handle actually exists; both `og:image` and `twitter:image` are required to point at the same PNG.

## 6. How to export the PNGs (and why I could not do it here)

My tools in this session are web, docs and files only — no shell, no image rasteriser — so I can write
the SVG sources but **cannot render the PNG**. That is the one unfinished piece, and it is a single
command on any machine that has the fonts or a browser:

```bash
# from the project root; needs one of: chromium/chrome, rsvg-convert, or Inkscape
mkdir -p public/og

# 1. Chromium: honours the @font-face inside the SVG, so the brand font is correct
chromium --headless --disable-gpu --hide-scrollbars \
  --window-size=1200,630 --default-background-color=0e3727ff \
  --screenshot=public/og/chopdesk-default.png "$PWD/assets/og/og-default.svg"

# 2. or rsvg-convert (needs Bricolage Grotesque installed; otherwise it falls back to a system sans)
rsvg-convert -w 1200 -h 630 -b '#0e3727' assets/og/og-default.svg -o public/og/chopdesk-default.png

# icons, same routes
rsvg-convert -w 512 -h 512 -b '#0e3727' assets/brand/icon-512-maskable.svg -o public/icons/icon-512-maskable.png
rsvg-convert -w 512 -h 512 -b '#0e3727' assets/brand/icon-512.svg -o public/icons/icon-512.png
rsvg-convert -w 192 -h 192 -b '#0e3727' assets/brand/icon-512.svg -o public/icons/icon-192.png

# then check the weight
ls -l public/og/*.png   # must be < 300 KB each; if not, pngquant --quality=70-90
```

**Font caveat, worth knowing before someone exports a card in the wrong typeface.** The SVG asks for
Bricolage Grotesque, which only exists as `public/fonts/bricolage-grotesque-latin.woff2`. A browser
renders it correctly; `rsvg-convert` usually does not read woff2, and will silently fall back to a
system sans — a card that is on-brand in colour but off-brand in type. If either export route in the
build box is uncertain, the safest path is to open `assets/og/og-default.svg` in a browser (or
Figma/Inkscape with the font installed), screenshot at exactly 1200 × 630, and check the PNG's pixel
dimensions before committing it.

**Preview before relying on it.** View at 300 px wide, at 600 px, and in a real unfurl: post the URL in
a private WhatsApp chat to yourself, a LinkedIn post preview, and X's card validator. A card that reads
at 1200 px can still be unreadable at the size WhatsApp actually shows.

## 7. Notes for Chidi — the live head is not empty, and the spec needs these corrections

Checked in the source (not fetched live, so these are source facts, not live-page facts):

1. **The 21 Nov "no OG tags" line is wrong.** `public/index.html` already ships `og:type=website`,
   `og:site_name=Chopdesk`, `og:title=Chopdesk: QR code ordering for restaurants` and a real
   `og:description`. What is actually missing is `og:image`, `twitter:image`, `twitter:site` and
   `twitter:card`'s large-image variant.
2. **`twitter:card` is currently `summary`, not `summary_large_image`.** With `summary`, a 1200 × 630
   image is shown as a small square thumbnail — so producing the card and leaving `summary` in place
   wastes it. The spec should require `summary_large_image` wherever the card is used.
3. **Titles: the spec's table uses an em dash; the live pages use a middot.**
   `/terms` is `Terms of Service · Chopdesk`, `/privacy` is `Privacy Policy · Chopdesk`, and the home
   page is `Chopdesk — QR Code Ordering for Restaurants` (em dash, title case) — not
   "Chopdesk — QR table ordering for restaurants". Either the spec changes to match the site or the
   site changes to match the spec; the card copy does not depend on it, but the two must not disagree.
4. **`og:image` needs a size declaration** (`og:image:width=1200`, `og:image:height=630`,
   `og:image:type=image/png`) plus `twitter:image:alt` and `og:image:alt` set to the same sentence as
   the card's own alt text: *"Chopdesk — QR table ordering for restaurants"*.
5. `/signup`, `/login`, `/terms` and `/privacy` carry a `<title>`, `description`, `theme-color` and
   favicon, but **no OG or Twitter tags at all** — so those three cards (default on legal pages, signup
   variant) only start working once the tags are added there too. That is Chidi's card, not this one.

## 8. What still needs the owner

1. Approve the card copy: **"Chopdesk"** + **"QR table ordering for restaurants."** — and confirm
   "restaurants" (generic) rather than "Nigerian restaurants" on the card. The site says "restaurants"
   everywhere; "Nigerian" would be a claim about the whole platform that the source does not make.
2. Approve the PNG export (someone with a shell, or a designer in Figma) and the commit of
   `public/og/` + `public/icons/`.
3. Approve adding `og:image` / `twitter:image` / `twitter:card=summary_large_image` to the page heads —
   the site itself stays untouched until then.
4. Still open from the legal review, unrelated to this card but visible on every page footer: `LEGAL.email`
   in `public/legal.js` is empty, so /terms §Contact and /privacy §Contact still read "the contact
   details published by the platform operator". A social card is fine without it; a live service is not.
