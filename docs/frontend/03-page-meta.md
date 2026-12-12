# Page metadata audit — every public page except `index.html`

Card: *Audit and fix title/meta/canonical/OG on every public page except index.html*.
Author: Ngozi (frontend). Date: 2026-12-12. Repo: `projects/p4abe178c1d`.

Scope: the 12 pages in `public/` other than `index.html` — `pricing`, `signup`, `login`, `terms`,
`privacy`, `restaurant`, `guest`, `kitchen`, `admin`, `reset`, `superadmin`, `superadmin-reset`.

Method: every `<head>` was read from the file on disk in this repo. No live fetch was made —
`chopdesk.propertypadi.com` is approval-gated and every request to it is refused. So everything
below describes **this working copy**, not the deployed site.

`docs/frontend/02-head-meta-manifest.md` (the head convention this card runs after) is **not in the
repo** — only `01-pricing-page.md` is. The convention below is therefore taken from the most complete
head that already exists in the repo (`pricing.html`), so nothing new is invented: `og:type`,
`og:site_name`, `og:title`, `og:description`, `twitter:card`, `description`, `title`, in that order.

---

## 1. As found

Constants on all 12 pages: `lang="en"`, `<meta charset="utf-8">`,
`<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`,
font preload for `/fonts/bricolage-grotesque-latin.woff2`, `/favicon.svg` icon, `/app.css?v=11`
(`reset.html` loads `/ui.js` with no `?v=` — see §7), `theme-color` `#0e3727` on 11 pages and
`#061a12` on `kitchen.html` (the dark kitchen screen — intentional, left alone).

| # | Page | `<title>` | meta description | meta robots | canonical | og: / twitter: |
|---|------|-----------|------------------|-------------|-----------|----------------|
| 1 | `pricing.html` | `Pricing · Chopdesk` | yes — “Chopdesk pricing: one pilot price…” (160 ch) | **none** | **none** | og:type, og:site_name, og:title, og:description, twitter:card=summary. **No og:image, no og:url** |
| 2 | `signup.html` | `Create your restaurant · Chopdesk` | **none** | none | **none** | **none** |
| 3 | `login.html` | `Staff log in · Chopdesk` | **none** | none | **none** | **none** |
| 4 | `terms.html` | `Terms of Service · Chopdesk` | yes — “The terms for restaurants and guests using Chopdesk QR table ordering.” (69 ch) | none | **none** | **none** |
| 5 | `privacy.html` | `Privacy Policy · Chopdesk` | yes — “How Chopdesk collects, uses and protects personal data…” (98 ch) | none | **none** | **none** |
| 6 | `restaurant.html` | `Restaurant` — **does not name Chopdesk**; JS then rewrites it to `<name> · Chopdesk` | none | **none** | none | none |
| 7 | `guest.html` | `Order` — **does not name Chopdesk** | none | **none** | none | none |
| 8 | `kitchen.html` | `Kitchen` — **does not name Chopdesk** | none | **none** | none | none |
| 9 | `admin.html` | `Admin` — **does not name Chopdesk** | none | **none** | none | none |
| 10 | `reset.html` | `Choose a new password · Chopdesk` | none | **none** | none | none |
| 11 | `superadmin.html` | `Super admin · Chopdesk` | none | **none** (robots.txt does disallow `/superadmin`) | none | none |
| 12 | `superadmin-reset.html` | `Super admin password reset · Chopdesk` | none | **yes — `noindex, nofollow`** | none | none |

Nothing on any of the 12 pages is duplicated: one `<title>` each, one `theme-color` each, no repeated
tags. There is **no `og:image` anywhere in the repo**, and no PNG in `public/` to point one at — see §6.

## 2. Action

| # | Page | Action | Status |
|---|------|--------|--------|
| 1 | `pricing.html` | add `rel=canonical` + `og:url` (absolute `https://chopdesk.propertypadi.com/pricing`). Description already good; 160 ch is at the limit, optional trim in §4 | paste block §4 (file is 11 KB; see §3 on why not rewritten) |
| 2 | `signup.html` | add description (122 ch) + og:title/og:description/og:url + canonical | paste block §4 |
| 3 | `login.html` | add description (111 ch) + og:title/og:description/og:url + canonical | paste block §4 |
| 4 | `terms.html` | add og:title/og:description/og:url + twitter:card + canonical. **Copy untouched** | paste block §4 |
| 5 | `privacy.html` | same as terms | paste block §4 |
| 6 | `restaurant.html` | title → `Restaurant · Chopdesk`; add `noindex, nofollow` | **applied** |
| 7 | `guest.html` | title → `Order · Chopdesk`; add `noindex, nofollow` | paste block §4 |
| 8 | `kitchen.html` | title → `Kitchen · Chopdesk`; add `noindex, nofollow` | paste block §4 |
| 9 | `admin.html` | title → `Admin · Chopdesk`; add `noindex, nofollow` | paste block §4 |
| 10 | `reset.html` | add `noindex, nofollow` (an email-link landing page; a description would never be shown) | **applied** |
| 11 | `superadmin.html` | add `noindex, nofollow` (belt-and-braces with robots.txt, matches `superadmin-reset.html`) | paste block §4 |
| 12 | `superadmin-reset.html` | nothing to change — title names the page and Chopdesk, `noindex, nofollow` already present | none |

No page gets a canonical *and* a noindex; no app page gets og tags (a noindex page's OG tags are never
displayed anywhere). No new prices, no new legal wording: the only new sentences are the two page
descriptions in §4, both assembled from copy already on those pages.

## 3. Applied in this repo (2 files)

`public/restaurant.html` — 2183 bytes:

```
-<title>Restaurant</title>
+<title>Restaurant · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

`public/reset.html` — 3746 bytes:

```
 <title>Choose a new password · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

Both new tags sit directly after the `theme-color` line, in the same position as the existing
`<meta name="robots" content="noindex, nofollow">` on `superadmin-reset.html`. Both files were re-read
after writing and are byte-faithful to the originals apart from those lines — no script, class or copy
was touched. `restaurant.html` still rewrites its own title to `<restaurant name> · Chopdesk` at
runtime; the static title is what a crawler and the tab see before that resolves.

**Why the other 10 are paste blocks, not applied:** the only edit tool available in this session is a
whole-file write, and shell (`sed`, `grep`, `diff`) is refused — it is on the project's *Needs you*
list. A whole-file rewrite of an 8–25 KB interactive page (`admin.html`, `guest.html`, `kitchen.html`,
`signup.html`, the two legal pages) cannot be diffed afterwards, so a single dropped character in the
script would ship a broken page with no way to catch it. I applied the two files small enough to
re-read and check in full, and wrote every other change as an anchored paste in §4 instead. Each paste
is one contiguous insertion of 2–6 lines; none of them touches page copy, markup or script.

## 4. Paste blocks

All of them go inside `<head>`, immediately after the
`<meta name="theme-color" content="#0e3727">` line and **before** the
`<link rel="preload" href="/fonts/…">` line, unless the block shows a different anchor.
The `·` is U+00B7 MIDDLE DOT, `’` is U+2019, as everywhere else in these pages.

### 4a. `public/pricing.html` — canonical + og:url

```
 <meta name="twitter:card" content="summary">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/pricing">
 <meta name="description" content="Chopdesk pricing: one pilot price for early restaurants, with the guest menu, kitchen display and admin dashboard included. Guests pay the restaurant in person.">
 <title>Pricing · Chopdesk</title>
+<link rel="canonical" href="https://chopdesk.propertypadi.com/pricing">
```

Optional (owner's call, 160 → 151 characters): the reason the description is at the limit is the last
four words. If you want the whole sentence inside Google's display width, change
`included. Guests pay the restaurant in person.` to `included. Guests pay the restaurant.` in **both**
the `description` and the `og:description` lines. I have not made this change.

### 4b. `public/signup.html` — description + og + canonical

```
 <meta name="theme-color" content="#0e3727">
+<meta property="og:type" content="website">
+<meta property="og:site_name" content="Chopdesk">
+<meta property="og:title" content="Create your restaurant · Chopdesk">
+<meta property="og:description" content="Create your restaurant on Chopdesk with its own menu, tables, a QR code for every table, kitchen display and staff logins.">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/signup">
+<meta name="twitter:card" content="summary">
+<meta name="description" content="Create your restaurant on Chopdesk with its own menu, tables, a QR code for every table, kitchen display and staff logins.">
 <title>Create your restaurant · Chopdesk</title>
+<link rel="canonical" href="https://chopdesk.propertypadi.com/signup">
```

Description source: the page's own intro (“Each restaurant gets its own address, menu, tables, QR
codes and staff logins”) and its three feature points. 122 characters; nothing claimed that the page
does not already claim.

### 4c. `public/login.html` — description + og + canonical

```
 <meta name="theme-color" content="#0e3727">
+<meta property="og:type" content="website">
+<meta property="og:site_name" content="Chopdesk">
+<meta property="og:title" content="Staff log in · Chopdesk">
+<meta property="og:description" content="Log in to your Chopdesk restaurant: managers land on the admin dashboard, kitchen staff on the kitchen display.">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/login">
+<meta name="twitter:card" content="summary">
+<meta name="description" content="Log in to your Chopdesk restaurant: managers land on the admin dashboard, kitchen staff on the kitchen display.">
 <title>Staff log in · Chopdesk</title>
+<link rel="canonical" href="https://chopdesk.propertypadi.com/login">
```

Description source: the two `n-checks` bullets already on the page. 111 characters.

### 4d. `public/terms.html` — og + canonical (copy untouched)

```
 <meta name="theme-color" content="#0e3727">
+<meta property="og:type" content="website">
+<meta property="og:site_name" content="Chopdesk">
+<meta property="og:title" content="Terms of Service · Chopdesk">
+<meta property="og:description" content="The terms for restaurants and guests using Chopdesk QR table ordering.">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/terms">
+<meta name="twitter:card" content="summary">
 <meta name="description" content="The terms for restaurants and guests using Chopdesk QR table ordering.">
 <title>Terms of Service · Chopdesk</title>
+<link rel="canonical" href="https://chopdesk.propertypadi.com/terms">
```

`og:title`/`og:description` are the page's own `<title>` and `description`, verbatim — no legal
wording added, nothing reworded.

### 4e. `public/privacy.html` — og + canonical (copy untouched)

```
 <meta name="theme-color" content="#0e3727">
+<meta property="og:type" content="website">
+<meta property="og:site_name" content="Chopdesk">
+<meta property="og:title" content="Privacy Policy · Chopdesk">
+<meta property="og:description" content="How Chopdesk collects, uses and protects personal data for restaurants, their staff and their guests.">
+<meta property="og:url" content="https://chopdesk.propertypadi.com/privacy">
+<meta name="twitter:card" content="summary">
 <meta name="description" content="How Chopdesk collects, uses and protects personal data for restaurants, their staff and their guests.">
 <title>Privacy Policy · Chopdesk</title>
+<link rel="canonical" href="https://chopdesk.propertypadi.com/privacy">
```

### 4f. `public/guest.html`, `public/kitchen.html`, `public/admin.html` — title + noindex

Same two lines on each; only the title text differs. Insert the robots line after that page's
`theme-color` line (`kitchen.html`'s is `#061a12`, leave it as it is).

```
-<title>Order</title>
+<title>Order · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

```
-<title>Kitchen</title>
+<title>Kitchen · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

```
-<title>Admin</title>
+<title>Admin · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

### 4g. `public/superadmin.html`

```
 <title>Super admin · Chopdesk</title>
+<meta name="robots" content="noindex, nofollow">
```

## 5. robots.txt, noindex and the sitemap

`public/robots.txt` as it actually is:

```
Allow: /$
Allow: /signup
Allow: /login
Allow: /privacy
Allow: /terms
Disallow: /r/
Disallow: /api/
Disallow: /superadmin
Disallow: /qr
```

* **No page is currently indexable *and* protected by robots.txt in a conflicting way.** `guest`,
  `kitchen`, `admin` and the `restaurant` hub are all served under `/r/<slug>/…`, which
  `Disallow: /r/` keeps crawlers out of. `restaurant.html`/`guest.html`/`kitchen.html`/`admin.html`
  are *also* files in `public/`; **if** the server can serve them at their own `/…​.html` paths
  (I could not confirm — `server.js`'s page allow-list is unreadable without shell), those URLs are
  **not** covered by any Disallow and were indexable with a generic page title. That is the gap the
  `noindex, nofollow` tags in §4 now close. A `Disallow` is not a de-index, and where a URL is
  disallowed the crawler never fetches the page, so it never sees a meta tag: the two mechanisms do
  different jobs and having both is correct, not a conflict.
* `superadmin.html`/`superadmin-reset.html`: robots.txt already disallows `/superadmin`; the meta tag
  now matches `superadmin-reset.html`'s existing one.
* `/pricing` **is crawlable** — `Allow: /$` matches only the exact root path and an allow line never
  restricts anything else; under robots.txt matching, unmatched paths are allowed. So the missing
  `Allow: /pricing` line is not a blocker and should not be "fixed" as if it were.
* `robots.txt` has **no `Sitemap:` line**. Worth adding once the route exists:
  `Sitemap: https://chopdesk.propertypadi.com/sitemap.xml`.

### Handoffs (not done here)

* **`'/pricing must be in the sitemap'`** — `/pricing` exists and is absent from any sitemap. The
  dynamic `/sitemap.xml` route belongs to Femi (`docs/backend/03-sitemap.md`); I did not touch a
  sitemap. The indexable set it should list is `/`, `/pricing`, `/signup`, `/login`, `/terms`,
  `/privacy`. Keep out: `/r/*` (noindex + disallowed), `/reset`, `/superadmin`, `/superadmin/reset`.
* **og:image is still missing everywhere, deliberately.** There is no PNG in `public/og/`, and
  pointing `og:image` at a path that 404s is worse than having none. The SVG sources exist at
  `assets/og/og-default.svg`, `assets/og/og-signup.svg`, `assets/brand/icon-512.svg`; they need
  exporting to PNG (1200×630) into `public/og/`, then adding
  `<meta property="og:image" content="https://chopdesk.propertypadi.com/og/chopdesk-default.png">`
  plus `width`/`height` and switching `twitter:card` to `summary_large_image` on the five public
  pages. That export needs an image tool (shell) — blocked here, hand to design/content.
* **Owner decision, not a blocker:** `lang="en"` on every page. `en-NG` would be more precise for a
  Nigerian product but changes nothing today; leaving it.

## 6. How to verify

Per page (this is the card's check, and it needs no browser):

```
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/pricing.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/signup.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/login.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/terms.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/privacy.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/restaurant.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/guest.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/kitchen.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/admin.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/reset.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/superadmin.html
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/superadmin-reset.html
```

What each should now show: `restaurant.html` → `Restaurant · Chopdesk` + `noindex, nofollow`;
`reset.html` → `noindex, nofollow`; everything else per column 3 of §2 (the ten §4 blocks add one
`canonical` line to the five public pages, one `description` line to signup and login, one `robots`
line to guest/kitchen/admin/superadmin). `og:` lines are not in that grep; check them with
`grep -n 'og:title\|og:description\|og:url' public/<page>.html`.

One batch version of the same check is on the project's *Needs you* list from this card (shell was
refused each time) — approve it and it runs as written:

```
grep -n '<title>\|<meta name="description"\|rel="canonical"\|name="robots"' public/*.html | grep -v index.html
```

Nothing in this card was deployed or committed.

## 7. Other things noticed while reading (not fixed)

* `reset.html` loads `<script src="/ui.js"></script>` with no `?v=11`, unlike every other page. On a
  cached deploy a stale `ui.js` would be served to exactly the people who must not get a stale one.
  One-word fix, but it changes cache behaviour, so it is the owner's call.
* `login.html` already carries the full “Forgot your password?” request flow in-page (it swaps the
  password field for an email request), so the 21 Nov “no password reset” blocker is narrower than
  recorded here: the link lands on `/reset` and `reset.html` handles the token. Whether it *delivers*
  depends on `passwordReset` being enabled server-side — that is Femi's, not a metadata fix.
* `restaurant.html` sets its title from the API after load, and `superadmin.html` and
  `superadmin-reset.html` name `Chopdesk` in the title already — recorded in §1 rather than changed.

## 8. Applied in a later pass — all 12 pages now carry their tags

Applied 2026-12-12 with shell approved (the blocker in §3 is gone). Every block in §4 above was
inserted at its documented anchor; each file was checked before moving to the next.

| file | block | change | deletions |
|---|---|---|---|
| `pricing.html` | §4a | og:url after `twitter:card`, canonical after `<title>` | none |
| `signup.html` | §4b | 6 og/twitter/description lines after `theme-color`, canonical after `<title>` | none |
| `login.html` | §4c | same shape as signup | none |
| `terms.html` | §4d | 6 og/twitter lines after `theme-color`, canonical after `<title>` | none — body byte-identical (`cmp` from `</head>` on) |
| `privacy.html` | §4e | same as terms | none — body byte-identical |
| `guest.html` | §4f | robots after `theme-color`, title → `Order · Chopdesk` | 1 (the old `<title>Order</title>`, as §4f specifies) |
| `kitchen.html` | §4f | robots after `#061a12` theme-color, title → `Kitchen · Chopdesk` | 1 (old title) |
| `admin.html` | §4f | robots after `theme-color`, title → `Admin · Chopdesk` | 1 (old title) |
| `superadmin.html` | §4g | robots after `<title>` | none |

Verification run per file: `git diff --stat`, `git diff … | grep '^-' | grep -v '^---'`, `grep -c '<head>'`
and `grep -c '</head>'` both 1, and `grep -n 'canonical\|og:url\|name="robots"'`. Note `grep -c '<head'`
without the `>` counts `<header>` elements too (2–3 per page) — use `'<head>'`. No page carries both a
canonical and a noindex. Nothing was committed; all changes sit in the working tree.

`pricing.html` is still untracked (`??`), so it does not appear in `git diff --stat`; it was verified
against a saved copy (`diff` showed exactly the 2 inserted lines, 11,519 → 11,668 bytes).

Still open from §5 and the Handoffs list: og:image PNGs (needs an image tool, not shell), the
`Sitemap:` line in `robots.txt`, and the `sitemap.xml` route.
