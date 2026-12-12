# Pricing page: what was done, and the one item still open

Card: *Fix /pricing 404 — allow-list entry, pricing page, and the missing nav link* — Ngozi (Frontend), 12 Dec 2026 (third pass).
Folder worked in: `/work/projects/p4abe178c1d` (the canonical repo; `/work/chopdesk` was not touched).

**Status: 3 of the card's 4 steps are on disk. Step 1 — the `server.js` allow-list entry — is still NOT applied and is still blocked on approval; the read was refused and queued again this pass (see §3 and §4 for the exact queued command and the one-paste fix). The card stays in Review — it does not move to Done. No commit, branch, push or deploy was made.**

---

## 1. Done — `public/pricing.html` (new file, 11,519 bytes)

The house page convention is a flat `.html` file in `public/` next to `index.html`, `signup.html`, `login.html`, `terms.html`; the page follows it exactly, and reuses the existing classes from `app.css` and the markup patterns of `index.html` (nav, `.n-sec`, `.n-in--narrow`, `.n-kicker`, `.n-faq` `<details>`, `.n-cta-band`, `.n-foot`, `data-ic` icon placeholders, `#alert`, `/ui.js?v=11`).

One deliberate difference: `terms.html` / `privacy.html` carry a stripped header (logo + "Get started" only). A pricing page is a marketing page, so it carries the homepage nav instead — with the `Pricing` link marked `aria-current="page"` in both the desktop nav and the mobile menu.

Page content (all Naira, no invented figures):

- Intro: "One pilot price for the whole restaurant", positioned as an early-restaurant pilot.
- The pilot offer card: badge "Early-restaurant pilot", price line, six included items (menu and photos, printable QR card per table, kitchen display split Grill/Kitchen/Drinks/Dessert, admin dashboard with sold-out switches, tables, service charge and receipts, staff logins, guests order in the browser with no app or account), and a `Create your restaurant` button.
- "How paying for Chopdesk works": one price per restaurant; **no card or online payment — a waiter collects in person and staff then confirm it**; price changes are told in advance and a restaurant may stop rather than pay.
- Five pilot FAQs (what's included, no online payment, what to have ready, can I stop, is this final).
- CTA band, then the standard footer (Pricing in the *Explore* column, Privacy and Terms in the base line).

**Placeholders in the price line — these are the only things that must be replaced before publishing:**

| Placeholder | Where | What finance must give |
| --- | --- | --- |
| `{{PILOT_PRICE_PER_MONTH}}` | `.n-plan__price` | the pilot price in Naira, as a whole number (`25,000` → renders `₦25,000`) |
| `{{PILOT_PRICE_PERIOD}}` | `<small>` next to it | how it is billed: `per month`, `per restaurant, per month`, or an annual figure |
| `{{VAT_TREATMENT}}` | same `<small>` | `VAT inclusive`, `VAT exclusive`, or `no VAT` |

If the owner prefers a single figure on the page, delete `{{PILOT_PRICE_PERIOD}} · {{VAT_TREATMENT}}` and the `<small>` element, leaving `₦{{PILOT_PRICE_PER_MONTH}}`.

### The five questions finance must answer before the page can publish

None of these are answered anywhere in the repo, and the page invents no answer to any of them. Nothing new has been added to this list:

1. **Is the pilot price per restaurant, or per table / per branch?** The page says per restaurant; that is the only thing that needs changing if finance says otherwise.
2. **Is there a trial, and is it free? For how many days?**
3. **Is there a setup or onboarding fee?** (The page currently implies setup help is included.)
4. **What happens at the end of the pilot** — new price, notice period, annual discount?
5. **Is VAT charged on the subscription, and at what rate?** (`{{VAT_TREATMENT}}`)

Copy must be reviewed against the Terms: §3 Fees already says "If we charge for any part of Chopdesk, we will tell you the price before it applies, and you may stop using the service rather than pay", and §9 allows a restaurant to stop and ask for deletion. The page quotes those two promises and links to `/terms`, so the page and the Terms currently agree — but the Terms are still an owner-reviewed draft, and **no legal wording on this page is new**: it only restates what `/terms` already says.

---

## 2. Already in the repo — verified by reading today, no edit needed

Both of the other pieces the card asks for were already present in the working tree. I did not edit either file.

**a) `vercel.json` rewrite** (re-read this pass; it is line 5 of the file):

```json
{ "source": "/pricing", "destination": "/pricing.html" },
```

The Vercel/serverless path serves `public/` statically, so this rewrite is what routes the bare path there.

**b) `public/index.html` nav** — the Pricing link exists in three places:

- desktop nav, between Features and Screens: `<a href="/pricing">Pricing</a>`
- mobile menu panel, same position
- footer *Explore* column, between "Staff log in" and "How it works"

So on the Vercel deployment the live 404 should be entirely explained by `public/pricing.html` not existing: the rewrite pointed at a file that was not there. The file now exists, so that path is closed — once someone deploys.

On the Node path (`npm start` → `node server.js`, which is what `Dockerfile` / `docker-compose.yml` run) the page still depends on the entry in §4.

---

## 3. Not done, and why it still is not guessable

**The `/pricing` entry does not exist in `server.js` yet.** I have not written one, and I will not write a speculative edit into the file — a wrong arm in `serveStatic` is a 404, or worse, a page served under the wrong path.

What is known, including the approved read from earlier today:

| Fact | How it was established |
| --- | --- |
| `read_file server.js` truncates the 114 KB file immediately after the `Refusing to start in production` block, far before the routing section | re-tried this pass, same cut |
| The routing block is a chain of `} else if (p === "/path") { file = "x.html"; }` tests inside `async function serveStatic(req, res, url)` | approved read, earlier pass |
| `MIME`, `COMPRESSIBLE` and `CACHE` sit **immediately above** `serveStatic`, at lines **1410, 1411, 1414** | approved read today |
| Line **1437** is ``file = `${rm[2] || "restaurant"}.html`;`` — the `/r/<slug>` arm, so the `p === "..."` arms run from about line 1438 onwards | approved read today |
| `/favicon.ico` and `/superadmin/reset` are served from this same chain | approved read, earlier pass |
| The **`/privacy` and `/terms` arms themselves are still unseen** — the approved output was cut off at line 1437 in the chat | approved reads today and earlier |
| The `grep` for `privacy\|terms\|\.html` shows its matches starting at line 1410 (the `MIME` map) and was cut off after 1437, so this block is very likely the last place a `.html` file name appears | approved grep today |

So the construct to match is certain; the exact neighbouring lines are not. That is the whole reason for §4.

**The command refused and queued for approval this pass** — it is on the project's *Needs you* list exactly as sent:

```sh
cd /work/projects/p4abe178c1d && sed -n '1380,1500p' server.js && grep -n 'privacy\|terms\|\.html' server.js | tail -40
```

This is the same wide window that **was allowed** earlier today but whose output reached the chat cut off at line 1437 — so allowing it again may cut at the same place. **If you are allowing one thing, allow this narrower replacement instead**; a 70-line window arrives intact:

```sh
cd /work/projects/p4abe178c1d && sed -n '1400,1470p' server.js
```

Also confirmed from the readable top of the file: `PUBLIC_DIR` is `path.join(ROOT, "public")`, and `RESERVED_SLUGS` contains `login`, `signup`, `admin`, `kitchen`, `guest`, `superadmin`, `health`… but **not** `pricing`, `privacy` or `terms`. That set is about restaurant addresses, not page routes, so it is unrelated to this 404.

---

## 4. The owner instruction (self-contained, 3 lines, 5 minutes)

This is the only remaining step for the Node/Docker path.

1. Open `server.js` and search for **`/terms`** (the path string, not `terms.html`). You land in `serveStatic`, in the `else if` chain just after line 1437.
2. Add **one line** in exactly the same shape as the `/terms` entry beside it, changing nothing else:

   ```js
   } else if (p === "/pricing") { file = "pricing.html"; }
   ```

   If the `/terms` line does anything extra (a `?v=` suffix, a redirect to the extensionless form, a template render), copy *that* instead — match the neighbour, not the example above.
3. From the repo folder, start the server and check both paths:

   ```sh
   node server.js
   curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/pricing
   ```

   Expect **`200`**, and `200` on `http://localhost:3000/terms` as a control. Before the edit, the first curl returns `404` — that is the reproduction.

I have not touched `server.js`; nothing is half-applied. If you would rather I make the edit, allow the narrower read in §3 and the next pass will apply it and record the diff here.

---

## 4a. The `[aria-current="page"]` rule — applied, but not in `app.css`

The card asks for the current-page rule to go into `public/app.css`. **It is still not there**, and this pass did not change that. `app.css` is 78 KB; `read_file` truncates it part-way through the admin section, and `write_file` replaces a whole file — so writing `app.css` from what I can see would **cut the tail off it**. That is worse than a missing rule, and `shell` (sed/diff) is approval-gated, so the rule cannot be appended safely yet.

Instead the rule lives in `public/pricing.html`'s own `<style>` block, which styles the nav on this page — the only page carrying the marker today. Two rules, both using `app.css`'s own tokens (`--brand` `#0e3727`, `--brand-deep` `#0a2e20`, `--ground` `#faf7e9`, `--line` `#dce2da`):

```css
/* desktop nav */
.n-links a[aria-current="page"]{color:#0e3727;font-weight:700;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:6px}
.n-links a[aria-current="page"]:hover{color:#0a2e20}
/* mobile menu panel: same marker as a quiet pill. box-shadow, not border,
   so the marker costs no layout height on a small screen. */
.n-menu__panel a[aria-current="page"]{color:#0e3727;font-weight:700;background:#faf7e9;box-shadow:inset 0 0 0 1px #dce2da;border-radius:10px}
```

Underline and inset shadow rather than a background or border on the desktop nav, so the marker cannot shift the nav layout. If the nav reads better as colour-only, delete the `text-decoration` properties.

**To move it into `app.css` properly** (one paste, any time): open `public/app.css`, jump to the marketing-nav section (search `n-links`), paste the lines just below the `.n-links a` rules before the next section, keeping the file's one-line-per-rule style; then delete them from `pricing.html`'s `<style>`.

---

## 5. How the owner verifies this work

Nothing was deployed, nothing was published, no live data was touched, and no branch or commit was made (`git` needs shell, which is approval-gated — the files are uncommitted in the working tree).

```sh
cd /work/projects/p4abe178c1d
git status --short                     # expect: public/pricing.html (new), docs/frontend/01-pricing-page.md (new)
ls -l public/pricing.html              # expect 11,519 bytes
grep -c 'href="/pricing"' public/index.html        # expect 3 (desktop nav, mobile menu, footer)
grep -c 'aria-current="page"' public/pricing.html  # expect 5 (2 nav links + 3 CSS selectors)
grep -n '"/pricing"' vercel.json       # expect the rewrite line
grep -n '{{' public/pricing.html       # expect only the 3 price placeholders
grep -n '"pricing.html"' server.js     # expect NO match until §4 is done
npm test                               # no test covers these pages; this is a regression check
```

To look at the page before any commit: open `http://localhost:3000/pricing.html` while `node server.js` runs (the `.html` form needs no allow-list entry) — the bare `/pricing` returns 404 on the Node path until §4 is applied.

**I cannot confirm the live 404 is fixed.** Deploying is out of scope for this card, and the Node-path entry is still missing.

---

## 6. Left out on purpose

- Inner-page headers (`terms.html`, `privacy.html`, `login.html`, `signup.html`) still have no Pricing link. The card asked for the homepage nav; say the word and it is a one-line insert per page.
- `/pricing` is not in any sitemap. Per the project notes `/sitemap.xml` is itself still a 404, so that belongs to the SEO card.
- The `aria-current="page"` styling lives in `pricing.html`, not `app.css` — see §4a for why and for the one-paste move.
- No price, billing period or VAT wording is on the page: those are the three placeholders in §1 and belong to finance. No legal sentence was invented; the page only restates `/terms`.
