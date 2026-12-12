# Fix `/pricing` 404 — what is done, and the one line I could not apply

Card: *Fix /pricing 404: allow-list entry, pricing page, and the missing nav link* — Ngozi (Frontend), 12 Dec 2026, fourth pass.
Worked only in `/work/projects/p4abe178c1d` (confirmed with `pwd` in the owner's own shell run). `/work/chopdesk` was not touched, nothing was deployed, nothing was committed.

**Status: 3 of the card's 4 steps are in the working tree. Step 1/3 — the `server.js` allow-list arm — is still not applied**, because every `sh` call and this pass's `web_fetch` were refused (approval-gated: *"put on the project's Needs you list"*). `read_file server.js` returns only a prefix of the 114 KB file, so I cannot see the code I am supposed to edit and will not guess at it.

| Part of the card | State |
| --- | --- |
| 2. `public/pricing.html` | **done** — 11,519 bytes, built with the homepage's own classes |
| 4. Pricing link in the nav | **already satisfied in the repo** — 3 links, read today |
| 1 + 3. `/pricing` arm in `server.js` | **NOT applied** — `scripts/add-pricing-route.sh` applies it in one reviewed command |
| verification | `tests/pages.test.mjs` (new, `npm run test:pages`) — the failing test *is* the bug |

---

## 1. The bug is in `server.js`, and `vercel.json` does not save us

The repo carries a Vercel rewrite:

```json
{ "source": "/pricing", "destination": "/pricing.html" }
```

It **is not in play in production.** `Dockerfile` is the deploy path (its comment: *"production image for Dokploy (or any Docker host)"*) and it copies exactly four things:

```dockerfile
COPY server.js ./
COPY public ./public
COPY api ./api
COPY scripts ./scripts
```

`vercel.json` is not copied, and `CMD ["node", "server.js"]` is what serves the site. `api/[...path].js` only forwards `/api/*`. So the live 404 is the Node path's hardcoded page allow-list inside `serveStatic()` in `server.js`, exactly as the card says — deploying `public/pricing.html` alone will **not** make `/pricing` work.

(If the live host ever turns out to be Vercel rather than the Docker image, `curl -sI https://chopdesk.propertypadi.com/ | grep -i x-vercel-id` settles it in one line: with a header, the rewrite would already serve `/pricing`; without one, it is the Node path below.)

## 2. What I have actually seen of that code — and the correction

**Do not search by line number.** The card says "around line 1445" and my earlier notes pinned 1437 from a pre-growth read. The owner's approved reads on 12 Dec (10:09–10:10) of `server.js` 1400–1500 and of the GitHub mirror both stop at the same place: the region shown is the end of the per-table SSE stream (`tableClients`, `openStream`, `"Too many open connections for this table"`), then

```js
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", …
```

and the output is cut **inside that `MIME` line** (~1410). So:

- confirmed: `server.js` is 1,591 lines / 114,428 bytes, `serveStatic()` and its MIME map live in the last ~180 lines, and the page decision is explicit code, not an exists-check;
- still unseen: every page arm, including `/terms` and `/privacy`;
- the read is cut by the tool's output cap, not by the file — which is why no amount of re-reading gets me the arms, and why the fix is a script rather than a hand edit.

The arm needed is one line in the same shape as its neighbour:

```js
    } else if (p === "/pricing") { file = "pricing.html"; }
```

Match the `/terms` arm's shape and indentation — not my example — because the same file may use a lookup object or a `switch`.

## 3. `scripts/add-pricing-route.sh` — the arm, applied for you (rewritten this pass)

First version assumed the variable is called `p` and grepped `p === "/terms"`. That assumption is exactly the kind of thing that breaks silently on an unseen file, so the script now **renames the `/terms` arm instead of re-typing it**: it takes the single line containing both `/terms` and `terms.html`, and makes the pricing arm out of it verbatim.

```sh
cd /work/projects/p4abe178c1d
sh scripts/add-pricing-route.sh            # dry run: plan, 6 lines of context, diff. Changes nothing.
sh scripts/add-pricing-route.sh --write    # applies it, keeps server.js.bak, runs node --check
```

Safety, in order:

1. exits 0 if `server.js` already names `/pricing` **and** `pricing.html` on one line (safe to run twice; a stray `/pricing` mention elsewhere does not fool it);
2. needs exactly one line with `/terms` + `terms.html`; zero or several → stops and lists every `terms.html` line so the owner can patch by hand;
3. builds the arm by `terms.html → pricing.html` and `/terms → /pricing`, then refuses unless the result contains both;
4. refuses if that line does not end in `}` `,` `;` or `)` — a split arm cannot be duplicated safely;
5. writes via a temp file and refuses unless the result is **exactly** the original + the new line + 1 byte (no truncation, no BusyBox-cp surprise);
6. runs `node --check` on the patched copy first; `--write` re-checks the backup's size and the final file, and tells you the restore command if anything is off.

Handles all three plausible shapes it may find: `} else if (<v> === "/terms") { file = "terms.html"; }`, `"/terms": "terms.html",` in a lookup object, and `case "/terms": file = "terms.html"; break;`.

**Read the dry run before `--write`.** If the printed context is not a chain of arms (e.g. it is a ternary expression), stop and edit by hand — the shape check cannot tell a ternary from a statement chain, though `node --check` would catch the resulting break.

**Not run**: no shell here. Dry run first, always.

Then restart the server and check:

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/pricing   # expect 200 (404 before the patch)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/terms     # control, expect 200
```

## 4. `tests/pages.test.mjs` — the regression test this bug deserved

```sh
node --test tests/pages.test.mjs      # or: npm run test:pages   (npm test is unchanged)
```

1. **`/pricing` is served, and it is `public/pricing.html` itself** — 200, `text/html`, body equal to the file byte for byte. Fails today; that failure *is* the bug.
2. **the homepage links to `/pricing` in the desktop nav, the mobile menu and the footer** — at least three `href="/pricing"`. Passes today.
3. **every internal page link on the homepage resolves** — follows each `/path` in `public/index.html` and fails listing any with status ≥ 400. This is the general guard: a new marketing page without its allow-list arm now fails a test instead of shipping a 404.
4. **the price line is still a labelled placeholder, not an invented figure** — `{{PILOT_PRICE_PER_MONTH}}` must still be there or, once finance fills it in, a `₦` figure must be.

Not run: no Node here. Predicted 1 fail (test 1), 3 pass; if test 3 fails, it is naming a second linked page that is missing its arm — read the reported path.

## 5. The nav link (card step 4): nothing to do

Read `public/index.html` again this pass. The Pricing link is already in all three places:

- desktop `nav.n-links`, between **Features** and **Screens** — `<a href="/pricing">Pricing</a>`;
- the mobile menu panel (`nav.n-menu__panel`), same position;
- footer **Explore** column, third item.

`public/pricing.html` sets `aria-current="page"` on both nav surfaces. So the live nav the card describes ("no pricing link anywhere") will be fixed by shipping the current `index.html` — no edit from me; adding a fourth link would duplicate.

## 6. Figures still needed before the page can publish

`public/pricing.html` renders `₦{{PILOT_PRICE_PER_MONTH}}` with `{{PILOT_PRICE_PERIOD}} · {{VAT_TREATMENT}}` beneath it. No price, period, trial or VAT text exists in `docs/`, `SPEC.md` or the code — I looked, and invented nothing. Finance must answer:

1. the pilot price in Naira, whole number (`25000` → renders `₦25000`);
2. the period: `per month`, `per restaurant, per month`, or an annual figure;
3. VAT: `VAT inclusive`, `VAT exclusive`, or `no VAT`;
4. per restaurant, or per table / per branch? (the page says per restaurant);
5. is there a trial, and is it free?
6. a setup or onboarding fee?
7. what happens at the end of the pilot?

## 7. How the owner verifies all of it

```sh
cd /work/projects/p4abe178c1d
git status --short                                   # pricing.html + docs/frontend/01,04 + scripts/add-pricing-route.sh + tests/pages.test.mjs
ls -l public/pricing.html                            # 11519
grep -c 'href="/pricing"' public/index.html          # 3
grep -n '{{' public/pricing.html                     # the 3 price placeholders only
sh scripts/add-pricing-route.sh                      # dry run: read the context it prints
sh scripts/add-pricing-route.sh --write && npm run test:pages
```

`npm test` should still be green — nothing in it was touched.

## 8. What I could not do

- **Apply the arm to `server.js`.** Shell refused; the file tool returns only a prefix of it. The script is the substitute.
- **Confirm the live 404 is fixed.** No deploy, nothing published; `web_fetch https://chopdesk.propertypadi.com/pricing` was refused again this pass and is on the Needs-you list.
- **Run the script or the test.** No shell, no Node.
- **Commit or branch.** `git` needs the shell that was refused; the card's identity one-liner (`git config user.name "$(git log -1 --format=%an)"` …) is still needed by whoever commits.
- **Edit `app.css`.** 78 KB and truncated by the file tool; the `aria-current` rule stays in `pricing.html`'s `<style>` (see `01-pricing-page.md` §4a for the one-paste move).

Option I did not take, for the owner to weigh: replacing the hardcoded chain with "serve `public/<name>.html` if it exists" kills this whole bug class. It needs the file in front of whoever does it — the chain is where page-level differences live (`/r/…` mapping, template renders) — and a blanket exists-check could expose pages that are deliberately not linked. Not worth doing blind.
