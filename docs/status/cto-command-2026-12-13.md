# CTO command review — every technical card, closed or escalated

**Author:** Ifeoma (CTO) · **Written:** Sat 2026-12-12 15:23 UTC · **Filename** per card
`k4f6c9bf19f10`, which says 2026-12-13. The clock on this box says 12 Dec; the filename is kept as
the card asked. If the card meant tomorrow, nothing in the content changes.

**Repo:** `github.com/ayborg43/orderqr` · `origin/main` = `81c02083ef4d190d29955495455544d5cb3b7d55`
· working tree clean at start of this review.

**Proof used:** `gh pr checks` + live `curl` against `chopdesk.propertypadi.com` + reading `origin/main`
through `git show`. No node/npm here, so CI is the only test proof. Every claim below was produced
by one of those three; where I could not produce it, the row says so.

---

## 1. The table

States: **MERGED** (on main, proven) · **CLOSED** (done and quiet, no code of its own) ·
**ACTIONABLE** (real work left, exact next step named) · **DROPPED** (dead; reason and what
supersedes it) · **NEEDS-OWNER** (one decision only Ayobamidele can make).

| Card | Owner | State | Next action | Who |
|---|---|---|---|---|
| k4f6c9bf19f10 | Ifeoma | CLOSED | This document is the closure. It is the card that was blocking four Review cards. | Ifeoma |
| k1cebf3b9e9d0 | Tunde | MERGED | Land /pricing + page-meta as one PR → PR #1, merged 10:52Z. `/pricing` live 200. | — |
| k21603deaa544 | Tunde | MERGED | /sitemap.xml route + robots on own branch → PR #3, merged 11:04Z. Route now `server.js:1491-1554`; `/sitemap.xml` live 200. | — |
| k98c3c341f472 | Tunde | DROPPED | PR #1 merged; `/pricing` proven live today (200, ₦5,000/month, no `{{…}}`). Nothing left on that branch. | — |
| kdae3b5dc2c1a | Tunde | MERGED | Homepage canonical/og:url and the sitemap 404 are both fixed (PR #1 + #3). `/` carries canonical + og:url; `/sitemap.xml` 200. | — |
| kaf01f986e2eb | Tunde | CLOSED | `tests/pages.test.mjs`, `og.test.mjs`, `sitemap.test.mjs` are all in `npm test` (`package.json:11`) and all green on PRs #1–#6. | — |
| kedf8051bbb77 | Tunde | CLOSED | The live proof it asked for is in §2 below, taken by curl today. | Ifeoma |
| k3b84c6dc226c | Femi | MERGED | Dynamic `/sitemap.xml` shipped as PR #3. Redundant with k21603deaa544. | — |
| k31ebf5b7b258 | Femi | DROPPED | Review `d6924f3` and PR it. Its content is already on main twice over: the guards went in as PR #2, `scripts/backup.sh` + `restore-test.sh` as PR #5. `git diff origin/main d6924f3` shows the commit is *behind* main, not ahead. Delete branch `fix/items-guards-and-backups`. | — |
| k52e7fc82c6d8 | Femi | DROPPED | Exact duplicate of k98a8bdd73abd (Review). Keep that one; its residual work is k4d7c1a8e9f20 (§4). | — |
| kbc5b399920ea | Femi | DROPPED | Same text as k6abade8a0f05 (Ifeoma) — one card, not two. `scripts/probe-backend.sh` landed in PR #5; the three nits in `02-qr-render.md` §5 are diagnostics that cannot be exercised without a tenant and a login, so they are not worth a card. | — |
| k98a8bdd73abd | Femi | ACTIONABLE | The eight `items.map` guards are **not** all in. PR #2 fixed server.js and admin/guest; four sites on main still throw. Proof and fix: k4d7c1a8e9f20. | Femi |
| k1fda1e31b1d0 | Femi | ACTIONABLE | Add `tests/menu-key-isolation.test.mjs` to `npm test` and run it. It is not in the list (`package.json:11`), so CI has never executed it. Expect red: the fix behind it is a policy call (k6b3c5a2d8e14). | Femi |
| k66f4f0043625 | Ada | DROPPED | Superseded by k1fda1e31b1d0. A written run order is not needed: the suite is a single `node --test` command and Femi is the one who runs it. | — |
| ka5b702a68a43 | Ada | CLOSED | Suite delivered and on main (`tests/menu-key-isolation.test.mjs`). Execution is k1fda1e31b1d0. | — |
| k91c12cc2a4c7 | Ada | DROPPED | Re-verify the eight 21 Nov blockers from source. Done, live, by curl — results in §2. Six of eight are closed or reframed; two are now owner decisions. | — |
| k5e008834363e | Ada | DROPPED | "One read-only live attempt in a browser." The live site answers curl; a browser would add an approval prompt and no information. §2 is that attempt. | — |
| k4bb63be8b5a6 | Ada | ACTIONABLE | Cross-tenant isolation beyond the menu. Write the case table (orders create/read, bill, surcharge, kitchen ticket, call-waiter) the same shape as `tests/menu-key-isolation.test.mjs` §3, then run it once the table-key policy is set. | Ada |
| k807bd6880ba2 | Segun | ACTIONABLE | Unblocked now that k4f6c9bf19f10 is closed. Close the ADR set against the merged code and put one question in ADR-0001: is `/api/r/<slug>/menu` public or table-key-gated? That answer is k6b3c5a2d8e14. | Segun |
| k93cd5afaf8f2 | Segun | ACTIONABLE | ADR-0001 (tenancy + table-key policy). It is the blocker for two customer-facing bugs — write it first. | Segun |
| kb89a66849e53 | Segun | ACTIONABLE | ADR-0002. After ADR-0001. | Segun |
| k1831246cc184 | Segun | ACTIONABLE | ADR-0003. After ADR-0001. | Segun |
| k4f2b670161ec | Segun | ACTIONABLE | ADR-0004. After ADR-0001. | Segun |
| ka09df0bf828c | Segun | ACTIONABLE | ADR index. Last, once 0001–0004 exist. | Segun |
| k7be778780b63 | Femi | MERGED | Sitemap card — shipped as PR #3. | — |
| ka89ed78d5b2f | Femi | CLOSED | The shell probe it wanted now runs: this review used shell, git and gh throughout. | — |

Cards on the board that belong to other departments (Bola's k57fbe1938ddd and kd096ca0e723c,
Yemi's k0d55775f090a and kf4bd8f02dc47, Zainab's k49840600880e, Bisi's kaf3deb80b051, the two
naming cards k2c99d90be8fd/k09ca81ea448f) are not mine to close. Two of them mattered for me:
**k0d55775f090a and the other three Review cards were blocked only because they ran after my failed
card.** That chain ends with this document — they can run now.

---

## 2. The 21 Nov blocker list, checked live today (this is what k91c12cc2a4c7 asked for)

| # | Blocker as written | Live status 2026-12-12 15:0x UTC | Verdict |
|---|---|---|---|
| 1 | No pricing page | `/pricing` → **200**, shows **₦5,000 per month, VAT inclusive, first month free**, zero `{{…}}` left | CLOSED (PR #1 + #6) |
| 2 | No /terms or /privacy | both **200**, dated 9 Dec 2026 | CLOSED — but see #9 |
| 3 | No OG tags | homepage has `og:title/description/site_name/image`; `og:image` is live 200 under `/og/` | CLOSED (PR #4) |
| 4 | No robots.txt / sitemap / manifest | all three live **200**; robots carries the `Sitemap:` line; manifest linked | CLOSED (PR #3 + #4) |
| 5 | QR render failing on some tables | `/qr` is manager-authenticated — a logged-out probe gets 404 by design. **Could not test.** No tenant login exists on this box | **COULD-NOT-CHECK** → owner |
| 6 | No email or password reset | `/login` carries a working "Forgot your password?" flow (`login.html:56`, `#forgot` mode) → `POST …/forgot` → mailed link to `/r/<slug>/reset`. Super-admin reset exists too (`server.js:834-863`) | CLOSED in code. Whether mail actually sends depends on `SMTP_URL` in the environment — **unverified**, and that is an owner dependency |
| 7 | Menu JSON ignores the QR key | **Still true.** `server.js:1141` returns `rest.menu` on slug alone; `tableFor()` is never called on that path. Also `server.js:1025`: a table with no key accepts any key | **OPEN** — but the fix is a policy call |
| 8 | Sample-menu prices are USD-shaped Naira | Pilot price settled at ₦5,000; sample menu itself not re-checked item by item | Partly closed by PR #6 |
| 9 | (new, same file) Legal contact is a placeholder | `public/terms.html:164` and `public/privacy.html:191` both read *"the contact details published by the platform operator"* | **OPEN** → owner |

---

## 3. Dropped, and why

- **k3b84c6dc226c, k21603deaa544** → same work, shipped as PR #3. Keeping both is why the board looks busy.
- **k31ebf5b7b258** → `d6924f3` is superseded, not pending. Its guards are PR #2, its scripts are PR #5, and `git diff origin/main d6924f3` shows it is behind main. Delete the branch.
- **k52e7fc82c6d8** → duplicate of k98a8bdd73abd.
- **kbc5b399920ea** → duplicate of k6abade8a0f05.
- **k66f4f0043625** → superseded by k1fda1e31b1d0; a written run order for a one-line command is process, not work.
- **k91c12cc2a4c7, k5e008834363e** → the same verification, done live today (§2). Both would have produced less than this table.
- **k98c3c341f472** → PR #1 merged; the housekeeping it wanted is moot.
- **k670f7d23946f, k14e901bb0531, k64309083707d** (not mine, same class) → all three are "re-verify the 21 Nov blockers" in different words. §2 is that verification. Delete all three.

**Also delete:** branches `wip/cto-snapshot-2026-12-13` (my own snapshot), `docs/land-specs-and-page-test`
and `chore/land-team-specs-and-ci` once their one unique asset — the `backup-restore` CI job — is
taken off them (k9f2b6d4c7a31). Everything else on those branches is on main via PR #5.

---

## 4. New cards this review opens (so nothing above is left hanging)

| Card | Owner | What it is |
|---|---|---|
| k4d7c1a8e9f20 | Femi | Four unguarded `items` sites left by PR #2: `public/kitchen.html:63,72,79,86` and `public/superadmin.html:121`. `o.items.some(...)` / `i.modifiers.length` throw on any order row with a missing array — a blank kitchen board mid-service. Started by Ifeoma on `fix/items-guards-ui`; Femi takes it if it does not land green. |
| k1fda1e31b1d0 | Femi | (existing, restated) menu-key suite into `npm test`. |
| k6b3c5a2d8e14 | Segun | ADR-0001 must answer one question: **is the diner menu public, or does it need the table key?** Today it is public by accident (`server.js:1141`). Making it key-gated breaks shared menu links and the sample-menu demo; leaving it public means blocker #7 is a design decision we accept in writing, not a bug we forgot. |
| k9f2b6d4c7a31 | Femi | Lift the `backup-restore` job off `chore/land-team-specs-and-ci` into its own PR. `scripts/backup.sh` and `restore-test.sh` are on main and have **never run** — no CI job invokes them (`test.yml` has only `test` and `audit`). A backup script nobody has executed is not a backup. |
| k7e2f9b3a5d64 | Ifeoma | Delete the dead duplicates k670f7d23946f/k14e901bb0531 (Tolu) and k64309083707d (Chidi) rather than reassign them. |

---

## 5. What is blocked, and on whom

1. **QR render on some tables (blocker #5)** — on the owner for a test tenant slug, a manager
   login and permission to rotate one table's key. Without those, "fails on some tables" cannot be
   reproduced: `/qr` returns 404 to anyone logged out, which is correct behaviour, not evidence.
2. **Legal contact placeholder** (`terms.html:164`, `privacy.html:191`) — on the owner: one real
   support email address and the operator's registered legal name. Both are one-line edits once given.
3. **Menu JSON key (blocker #7)** — on Segun's ADR-0001 first, then one line at `server.js:1141`.
4. **Password-reset mail** — code is live; whether it delivers is on the owner's `SMTP_URL` decision
   (provider and who pays for reset mail). This is the only blocker of the eight with a money edge.

Nothing else on the board is waiting on anyone.
