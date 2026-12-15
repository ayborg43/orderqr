# ADR 0003: Discovery, indexation and the trust surface

Status: accepted (evidence-checked 2026-12-15) · 2026-12-15 · written by Talaria on the owner's
standing instruction to close the ADR set; amend on Segun's word. · card k807bd6880ba2

## Decision

1. **Exactly six pages are public and indexable**: `/`, `/signup`, `/pricing`, `/login`, `/terms`,
   `/privacy`. The same list is written in three places and they must agree:
   - `SITEMAP_PAGES` (server.js:1500-1508), each with a `file` so a page only appears once deployed;
   - `public/robots.txt` (`Allow:` lines, plus `Sitemap:` absolute URL);
   - the `serveStatic` bare-page allow-list (server.js:1445, `["/signup","/login","/pricing","/superadmin","/privacy","/terms"]`
     — `/superadmin` is served but never listed; it is noindex).
   Everything a diner or staff member sees is excluded on purpose: `/r/*`, `/api/*`, `/superadmin`,
   `/superadmin/reset`, `/qr` get `X-Robots-Tag: noindex, nofollow` from `securityHeaders`
   (server.js:1475), and `robots.txt` disallows `/r/`, `/api/`, `/superadmin`, `/qr`.
2. **Tenant pages never enter the sitemap while they are noindex.** `SITEMAP_INCLUDE_TENANTS = false`
   (server.js:1511) with the comment saying to flip it only if the header is removed. A sitemap that
   lists noindex URLs contradicts itself; the flip is one line plus a header change, in one commit.
3. **Absolute URLs come from config, never `Host`.** `SITEMAP_BASE` (server.js:1494-1498) is
   `PUBLIC_BASE_URL` or `https://chopdesk.propertypadi.com`. The QR target (server.js:1580-1584) does
   the same. A preview-host request can therefore never leak into a sitemap, a canonical tag or a
   printed card. Live check 2026-12-15: all six `<loc>` entries are
   `https://chopdesk.propertypadi.com/...`.
4. **Every indexable page carries the full head: canonical, `og:url` (plain, not `og:url` only),
   title, description, `og:image` with type/width/height/alt, theme-color, manifest link and icons.**
   Shared image `/og/chopdesk-default.png` (1200×630), signup uses `/og/chopdesk-signup.png`; both
   exist under `public/og/`. `tests/og.test.mjs` enforces it: og:image present and of the advertised
   size, plain `og:title`/`og:description`/`og:url` on every indexable page, manifest linked and every
   icon the manifest declares actually deployed. `tests/pages.test.mjs` pins `/pricing` to
   `public/pricing.html`, the homepage nav/footer links, and that every internal homepage link
   resolves. `tests/sitemap.test.mjs` pins the sitemap: 200, valid XML, absolute canonical URLs,
   public pages only, and never a 500 on an empty database. All three files are in `npm test`
   (package.json `test` list) and therefore run in CI on Node 20 and 22.
5. **The trust surface is two static pages plus one shared details file.** `public/terms.html` and
   `public/privacy.html` hold operator name, "last updated" and contact via `[data-legal]` spans
   filled by `public/legal.js` (`operator`, `email`, `updated`). Until `email` is set the spans read
   "the contact details published by the platform operator" — **this is the one placeholder still
   live on 2026-12-15** (/terms:164, /privacy:191). The owner has not yet named the address; it is a
   decision, not a build task. Terms §1 says we are not the restaurant and are not party to the sale;
   §3 promises the price is told before it applies. Both were written for the free-pricing decision
   (docs/status/note-free-pricing-2026-12-12.md).
6. **Every response carries the security headers, including the public pages.** `securityHeaders`
   (server.js:1466-1476): CSP with `script-src 'self' 'unsafe-inline'` (pages use inline scripts),
   `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` (invoice links carry a private
   token), `Permissions-Policy` off for camera/mic/geo/payment/usb, COOP same-origin, HSTS when
   forwarded as https. Live 2026-12-15 on `/pricing`: every one of those headers present.

## Alternatives rejected

- **Listing `/r/<slug>` in the sitemap for SEO.** Contradicts the noindex header the diner pages carry
  for privacy; a restaurant's menu is not ours to publish to search engines.
- **Building sitemap.xml at build time.** It would go stale on the first signup or page addition; it
  is a per-request computation with file-existence guards instead (cheap, always matches deployment).
- **A hand-written legal email in the HTML.** Two pages would drift; the `data-legal` spans mean one
  edit in `public/legal.js` changes both.

## Why

Discovery is the only growth channel the product has that needs no sales call, so it is pinned by
tests rather than by a checklist. The noindex rules are the privacy promise to restaurants and their
diners, and the allow-list means a stray file dropped into `public/` is not published by accident.

## What would change my mind

A restaurant asking to be found by search (then: per-tenant opt-in, header removed only for opted-in
slugs, sitemap gains those slugs); a second public page type (blog, help) — then the list moves into
one exported constant read by both `robots.txt` generation and the sitemap instead of three places.

## What I could not verify

- Whether search engines have actually indexed the six pages: no Search Console access from this box.
- The `og:image` PNGs were confirmed to serve (HTTP 200) but the files were not checked with an
  image tool here (none installed); `tests/og.test.mjs` checks their declared size in CI.
