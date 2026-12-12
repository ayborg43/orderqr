# Delivery plan — first paying restaurant, Chopdesk

GM: Bola · owner: Ayobamidele Oke · written Sat 12 Dec 2026 · baseline corrected against shell · pilot-ready date: **Sat 26 Dec 2026**
Board read today (card k57fbe1938ddd, Running): 1 Running, 7 Review, ~50 Backlog, and **not one Review card carries a live proof**.
Baseline, verified today: `origin/main` = **37c0aaa** ("Merge pull request #3 from ayborg43/seo/sitemap-route"), behind it f60c87c (PR #2 items guards) and e0165d5 (sitemap). Local HEAD = **548623d** on a70d9b2 (Merge PR #1); `git rev-list --left-right --count origin/main...HEAD` = **4 behind, 1 ahead**. Working tree clean except untracked `docs/status/`.
Not claimed, because nothing proves it live: og:image PNGs, the manifest link, /sitemap.xml loading, the items guards at runtime.
Critical path in one line: **owner answers 5 questions → 548623d is rebased onto 37c0aaa and lands as one PR → a real Naira price and a real legal contact load live → menu-key and backup/restore are proven → QR and ordering are proven on real tables and one real phone → one restaurant is live and invoiced.**

## 1. Critical path — dated, one named owner, one proof each

| # | Date | Milestone | Owner | The only accepted proof |
|---|---|---|---|---|
| M0 | Sat 12 Dec | This plan, baseline corrected; board read; nothing already carded is re-planned | Bola | this file, `docs/status/00-delivery-plan-2026-12-12.md` |
| M1 | Mon 14 Dec | The five decisions only the owner can make: price, period, VAT line, contact email + registered operator name, who pays reset mail | Ayobamidele (Tolu asks, k5f32cbdb5b1c) | the five answers in writing, committed in `docs/status/00-owner-answers.md` (does not exist yet) |
| M2 | Tue 15 Dec, hard stop Wed 16 Dec | 548623d **rebased onto 37c0aaa first** (4 behind, 1 ahead — not a fast-forward), then ONE merged PR: /pricing serve arm, page meta, manifest link, robots `Sitemap:`, sitemap route, backup-restore CI job | Femi rebases, Ifeoma cuts it (kc5b041bf7c26), Tunde lands it (k1cebf3b9e9d0) | a merged PR number whose base is 37c0aaa |
| M3 | Wed 16 Dec | The three `{{PLACEHOLDER}}` prices become real Naira, and the page's claims are checked against /terms | Bisi kaf3deb80b051, Zainab k8770e7734ba4 | `public/pricing.html` committed with zero `{{` left in it |
| M4 | Thu 17 Dec | Real contact and registered operator on /terms + /privacy | Ngozi edits, owner supplies the values | `public/legal.js` committed with a non-empty email |
| M5 | Fri 18 Dec | Menu-key isolation patch with T1–T10 green; backup/restore green in CI | Femi k1fda1e31b1d0 + k52e7fc82c6d8, Ada signs off k66f4f0043625 | merged PR + the green CI job log |
| M6 | Mon 21 Dec | Production deploy, then live proof of /pricing, /terms and /sitemap.xml | Ifeoma deploys, Tunde files proof kedf8051bbb77 | live URLs that load, with a ₦ figure and a `mailto:` visible |
| M7 | Tue 22 Dec | QR decodes and a real order reaches the kitchen from a real phone, table by table | Ada (QA), Yemi (floor script) | a per-table PASS table with decoded URLs, committed |
| M8 | Wed 23 Dec | One restaurant live on its own slug, price agreed in writing, collection path ready (Paystack link, receipt text, paid-until sheet) | Yemi k466308abe843 + k3d9f6893505a; the owner sends it, not us | live `/r/<slug>` for a real restaurant + the signed pilot sheet |
| M9 | Thu 24 Dec | Freeze: pilot-ready, nothing merges except a pilot blocker | Bola | the main SHA written at the foot of this file |

25–26 Dec are Nigerian public holidays, so **Thu 24 Dec is the last working day**. M2 is the only milestone this correction changes: the rebase is new work and its hard stop is Wed 16 Dec. **24 Dec survives only if the rebase is on main by then**; there is no slack after 23 Dec, so a rebase slip is called on 21 Dec, not on 26 Dec.

## 2. On the critical path, and what is not

**On it:** the ten rows above and nothing else. The product only has to do four things well — take an order from a table, land it in the kitchen, print an honest receipt, survive a restore.
**Not on it — after the pilot, keeping their card ids:** re-verification k64309083707d, k19b5cc73dc43, kc4c20e9b93c0, k91c12cc2a4c7, k5e008834363e; renaming k2c99d90be8fd, k09ca81ea448f; the ADR set k93cd5afaf8f2, kb89a66849e53, k1831246cc184, k4f2b670161ec, ka09df0bf828c; social k16109a0eec73, k217505b7316e, k5c944f6fb50f, k396c88bc9ca0; growth k85a511b4f163, k480f5a1cd3d5, kbb1d1c4d2e07, k3ecd28d9d1a5; copy/SEO polish k57cfcd70b9ca, k30b5cbb7119a, k4bb63be8b5a6; revenue ladder k5dce92388538.
**Deferred, not cancelled** — sitemap cards k3b84c6dc226c and k21603deaa544 stay off: the route is merged on main (e0165d5), only its live load is unproven.

## 3. Blockers, plainly, and who clears each

1. **/pricing still shows three `{{PLACEHOLDER}}` prices.** Verified on disk: `public/pricing.html` line 93 is `₦{{PILOT_PRICE_PER_MONTH}}<small>{{PILOT_PRICE_PERIOD}} · {{VAT_TREATMENT}}</small>` — all three on one line. Bisi has no numbers because nobody has set a price. Clears: **owner** — my recommendation: ₦15,000/month, 3-month pilot, VAT inclusive, cancel any time; Bisi checks the floor (k8d9d15981a87, k4afc2451baa5) and writes the exact string (kaf3deb80b051). Needed Mon 14 Dec.
2. **No real contact on /terms and /privacy.** Verified: `public/legal.js` line 6 is `email: ''`, so both pages render "the contact details published by the platform operator", and `operator: 'Chopdesk'` is a trading name, not a registered entity. Clears: **owner only** — one email address and the registered operator name; then a one-line edit, not a page rewrite. Needed Mon 14 Dec.
3. **Backup/restore is unproven.** `scripts/backup.sh` and `restore-test.sh` are Postgres `pg_dump`/`pg_restore` tools, have never been executed, and there is no Postgres on this machine; the backup-restore CI job exists only on 548623d, which is not on main. Clears: **Femi** (k52e7fc82c6d8) after the M2 rebase, **owner** to approve the run. A green job log is the proof; a script on disk is not.
4. **The menu endpoint never reads the QR key at all.** Verified in `server.js`: **zero** occurrences of `table_key`. This is not a sketch awaiting application — there is no key handling in the code to patch, so `docs/backend/01-menu-key.md` specifies behaviour that must be written, and I have no live evidence either way. Clears: **Femi** (k1fda1e31b1d0), **Ada** signs the run off (k66f4f0043625), merged by me.
5. **`548623d` is local only and cannot merge as it stands.** It sits on a70d9b2, **4 behind and 1 ahead** of origin/main, so it must be rebased before it can be one PR. Clears: **Femi/Ifeoma** rebase onto 37c0aaa (M2), **owner** approves pushing the branch. Until it is on main it is not shipped and I do not count it.
6. **Nobody owns deploy, and production's shape is unconfirmed.** If prod runs the Dockerfile, `vercel.json`'s /pricing rewrite is dead; whether `server.js` has a /pricing serve arm at all is unverified (Ifeoma's k62bfffc89d6a). Clears: **Ifeoma** (answer + one-line fix), **Tunde** lands it, **owner** approves the deploy.
7. **Six cards sit in Review and one never ran.** k4f6c9bf19f10 failed after 100 steps; k98c3c341f472, k807bd6880ba2, k0d55775f090a, kdae3b5dc2c1a were queued behind it and never started; k49840600880e and ka5b702a68a43 are text with no live proof. Clears: **me** — each is rewritten or dropped, and none goes back to Ready as it stands.

## 4. This week — seven items, in this order

1. **Mon 14 Dec** — owner answers the five questions (k5f32cbdb5b1c). Items 3 and 4 cannot start without it. Owner.
2. **Tue 15 Dec, hard stop Wed 16 Dec** — 548623d rebased onto 37c0aaa, then the one PR opened and its CI read (Femi rebases, Ifeoma kc5b041bf7c26, Tunde k1cebf3b9e9d0). If the rebase conflicts in `server.js`/`tests/`, Wed 16 Dec is used and only M2 moves.
3. **Wed 16 Dec** — Bisi writes the three exact price strings (kaf3deb80b051); Zainab signs the page copy (k8770e7734ba4). Bisi, Zainab.
4. **Thu 17 Dec** — Ngozi applies the contact address and operator name to `public/legal.js`. Ngozi.
5. **Fri 18 Dec** — Femi: menu-key patch and T1–T10 (k1fda1e31b1d0), plus backup/restore green in CI (k52e7fc82c6d8). Femi.
6. **Mon 21 Dec** — deploy, then file live proof of /pricing, /terms, /sitemap.xml (kedf8051bbb77). Ifeoma, Tunde.
7. **Tue 22 Dec** — QR decode per table and one full order from a real phone (Ada, Yemi). Ada, Yemi.

## 5. What I am doing to the board now

- k670f7d23946f and k14e901bb0531 are the same card: k670f7d23946f stays, the duplicate goes.
- Duplicates to collapse: kbc5b399920ea / k6abade8a0f05 (one probe-gap card), k5f32cbdb5b1c / kfdae5fad0820 (one owner ask sheet).
- k31ebf5b7b258 (review of a commit 4 behind main) is folded into M2: it reviews 548623d after the rebase, not before.
- No item above needs a live fetch; M2 needs git for the rebase only. Every refusal this team has hit was the same approval gate, so the plan runs on files, git and CI.
