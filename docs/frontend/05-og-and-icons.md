# Social card and app icons — what shipped

Owner of the card: Ngozi (k49840600880e was blocked on the missing images, now unblocked).
Built and verified by the CTO, 13 Dec 2026.

## The gap

The six indexable pages had `og:title`, `og:description`, `og:url` and canonical (from the merged
meta pass) but **no `og:image` at all** — a shared link rendered as a grey box. `public/manifest.json`
declared three PNG icons under `/icons/` that **did not exist**, so Android installed the app with no
icon. Neither defect is visible in the HTML alone, which is why they survived the meta pass.

## What shipped

| Asset | Size | Made from |
|---|---|---|
| `public/og/chopdesk-default.png` | 1200x630 | `assets/og/chopdesk-default.html` |
| `public/og/chopdesk-signup.png` | 1200x630 | `assets/og/chopdesk-signup.html` |
| `public/icons/icon-192.png` | 192x192 | `public/favicon.svg` |
| `public/icons/icon-512.png` | 512x512 | `public/favicon.svg` |
| `public/icons/icon-512-maskable.png` | 512x512 | `assets/brand/icon-maskable.svg` (full-bleed, glyph inside the 80% safe zone) |

Head additions, on all six pages: `og:image`, `og:image:type|width|height|alt`, `twitter:image`,
`twitter:image:alt`, `twitter:card` promoted from `summary` to `summary_large_image`, and
`<link rel="manifest">`. `/signup` gets its own card (the "create your restaurant" one); everything else
shares the default. `index.html` also gained the `og:url` it was missing.

## Regenerating

```
sh scripts/build-og.sh          # writes all five PNGs, checks each one's real width
sh scripts/build-og.sh --check  # reports missing files, changes nothing
```

Needs chromium on the box (the site's own test browser). The PNGs are build output — edit the HTML/SVG
sources, never the pixels. Fonts are the real ones (`public/fonts/*.woff2`), proven applied: the same card
rendered with the `@font-face` rules removed gives a headline ink box of 716x75px; with them it is
556x67px, i.e. Bricolage, not a system fallback.

## Proof in CI

`tests/og.test.mjs`, part of `npm test`, and it is static — no server, so it cannot be flaky. It fails if:
an `og:image` URL has no file behind it (the exact defect this fixes), a declared `og:image:width/height`
disagrees with the PNG's real IHDR size, `twitter:image` drifts from `og:image`, canonical and `og:url`
disagree, a page stops linking the manifest, a manifest icon is missing or is not the size it claims, or
the maskable icon disappears.

## Open

- Nothing here needs the owner. Copy is brand-neutral and makes no price or date claim.
- The cards say "QR table ordering for restaurants" — if marketing wants a different line, the change is
  one string in `assets/og/chopdesk-default.html` plus one `sh scripts/build-og.sh`.
