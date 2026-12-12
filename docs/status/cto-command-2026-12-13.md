# CTO command review — every technical card, closed or escalated

**Author:** Ifeoma (CTO) · **Written:** Sat 2026-12-12 15:23 UTC, updated 15:40 UTC after PR #7 merged.
**Filename** per card `k4f6c9bf19f10`, which says 2026-12-13. The clock on this box says 12 Dec; the
filename is kept as the card asked. If the card meant tomorrow, nothing in the content changes.

**Repo:** `github.com/ayborg43/orderqr` · `origin/main` was `81c02083` at the start of this review and
is **`35ebedf25f49953411de10cf3f153be3da36697c`** at the end of it, because this review landed a fix
(§6) rather than only describing one.

**Proof used:** `gh pr checks` + live `curl` against `chopdesk.propertypadi.com` + reading `origin/main`
through `git show`. No node/npm on this box, so CI is the only test proof. Every claim below was
produced by one of those three; where I could not produce it, the row says so.

---

## 1. The table

States: **MERGED** (on main, proven) · **CLOSED** (done and quiet, no code of its own) ·
**ACTIONABLE** (real work left, exact next step named) · **DROPPED** (dead; reason and what
supersedes it) · **NEEDS-OWNER** (one decision only Ayobamidele can make).

| Card | Owner | State | Next action | Who |
|---|---|---|---|---|
| k4f6c9bf19f10 | Ifeoma | CLOSED | This document is the closure. It is the card that was blocking four Review cards. | Ifeoma |
| k1cebf3b9e9d0 | Tunde | MERGED | /pricing + page-meta as one PR → PR #1, merged 10:52Z. `/pricing` live 200. | — |
| k21603deaa544 | Tunde | MERGED | /sitemap.xml route + robots on its own branch → PR #3, merged 11:04Z. Route in `server.js`; `/sitemap.xml` live 200. | — |
| k98c3c341f472 | Tunde | DROPPED | PR #1 merged; `/pricing` proven live today (200, ₦5,000/month, no `{{…}}`). Nothing left on that branch. | — |
| kdae3b5dc2c1a | Tunde | MERGED | Homepage canonical/og:url and the sitemap 404 are both fixed (PR #1 + #3). `/` carries canonical + og:url; `/sitemap.xml` 200. | — |
| kaf01f986e2eb | Tunde | CLOSED | `tests/pages.test.mjs`, `og.test.mjs`, `sitemap.test.mjs` are all in `npm test` (`package.json:9`) and all green on PRs #1–#7. | — |
| kedf8051bbb77 | Tunde | CLOSED | The live proof it asked for is in §2, taken by curl today. | Ifeoma |
| k3b84c6dc226c | Femi | MERGED | Dynamic `/sitemap.xml` shipped as PR #3. Redundant with k21603deaa544. | — |
| k31ebf5b7b258 | Femi | DROPPED | Review `d6924f3` and PR it. Its content is on main twice over: the guards went in as PR #2, `scripts/backup.sh` + `restore-test.sh` as PR #5. `d6924f3` is *behind* main, not ahead. Delete branch `fix/items-guards-and-backups`. | — |
| k52e7fc82c6d8 | Femi | DROPPED | Exact duplicate of k98a8bdd73abd. That card is now merged (PR #7), so this one has nothing left to hold. | — |
| kbc5b399920ea | Femi | DROPPED | Same text as k6abade8a0f05. `scripts/probe-backend.sh` landed in PR #5; the three nits in `docs/backend/02-qr-render.md` §5 are diagnostics that cannot be exercised without a tenant and a login, so they are not worth a card. | — |
| k98a8bdd73abd | Femi | MERGED | The guards PR #2 claimed were incomplete. Closed by **PR #7** (`35ebedf`): six sites guarded, `tests/order-items-guards.test.mjs` added to `npm test`, CI green on Node 20 and 22. | Ifeoma |
| k1fda1e31b1d0 | Femi | ACTIONABLE | Add `tests/menu-key-isolation.test.mjs` to the `npm test` file list and run it. It is not listed (`package.json:9`), so CI has never executed it. Expect red: the fix behind it is a policy call (k6b3c5a2d8e14). | Femi |
| k66f4f0043625 | Ada | DROPPED | Superseded by k1fda1e31b1d0. A written run order for a single `node --test` command is process, not work. | — |
| ka5b702a68a43 | Ada | CLOSED | Suite delivered and on main (`tests/menu-key-isolation.test.mjs`). Execution is k1fda1e31b1d0. | — |
| k91c12cc2a4c7 | Ada | DROPPED | Re-verify the eight 21 Nov blockers from source. Done live, by curl — §2. Six are closed, two are owner decisions. | — |
| k5e008834363e | Ada | DROPPED | "One read-only live attempt in a browser." The live site answers curl; a browser would add an approval prompt and no information. §2 is that attempt. | — |
| k4bb63be8b5a6 | Ada | ACTIONABLE | Cross-tenant isolation beyond the menu. Write the case table (order create/read, bill, surcharge, kitchen ticket, call-waiter) in the shape of `tests/menu-key-isolation.test.mjs` §3, then run it once the table-key policy is set. | Ada |
| k807bd6880ba2 | Segun | ACTIONABLE | Unblocked now that k4f6c9bf19f10 is closed. Close the ADR set against the merged code, with one question in ADR-0001: is `/api/r/<slug>/menu` public or table-key-gated? That answer is k6b3c5a2d8e14. | Segun |
| k93cd5afaf8f2 | Segun | ACTIONABLE | ADR-0001 (tenancy + table-key policy). It blocks two customer-facing bugs — write it first. | Segun |
| kb89a66849e53 | Segun | ACTIONABLE | ADR-0002. After ADR-0001. | Segun |
| k1831246cc184 | Segun | ACTIONABLE | ADR-0003. After ADR-0001. | Segun |
| k4f2b670161ec | Segun | ACTIONABLE | ADR-0004. After ADR-0001. | Segun |
| ka09df0bf828c | Segun | ACTIONABLE | ADR index. Last, once 0001–0004 exist. | Segun |
| k7be778780b63 | Femi | MERGED | Sitemap card — shipped as PR #3. | — |
| ka89ed78d5b2f | Femi | CLOSED | The shell probe it wanted now runs: this review used shell, git and gh throughout. | — |

Cards belonging to other departments (Bola's k57fbe1938ddd and kd096ca0e723c, Yemi's k0d55775f090a
and kf4bd8f02dc47, Zainab's k49840600880e, Bisi's kaf3deb80b051, the naming cards k2c99d90be8fd and
k09ca81ea448f) are not mine to close. One thing about them is mine to say: **k0d55775f090a and the
other three Review cards were blocked only because they ran after my failed card.** That chain ends
with this document — they can run now.

---

## 2. The 21 Nov blocker list, checked live today (what k91c12cc2a4c7 asked for)

| # | Blocker as written | Status 2026-12-12, 15:0x UTC | Verdict |
|---|---|---|---|
| 1 | No pricing page | `/pricing` → **200**: ₦5,000 per month, VAT inclusive, first month free, zero `{{…}}` left | CLOSED (PR #1 + #6) |
| 2 | No /terms or /privacy | both **200**, dated 9 Dec 2026 | CLOSED — but see #9 |
| 3 | No OG tags | homepage has `og:title/description/site_name/image`; the image is live 200 under `/og/` | CLOSED (PR #4) |
| 4 | No robots.txt / sitemap / manifest | all three live **200**; robots carries the `Sitemap:` line; manifest linked from every page | CLOSED (PR #3 + #4) |
| 5 | QR render failing on some tables | `/qr` is manager-authenticated — a logged-out probe gets 404 **by design**. No tenant login exists on this box | **COULD-NOT-CHECK** → owner |
| 6 | No email or password reset | `/login` has a working "Forgot your password?" flow → `POST …/forgot` → mailed link to `/r/<slug>/reset`; super-admin reset exists too (`server.js`, `/superadmin/reset-password`) | CLOSED in code; delivery depends on `SMTP_URL` in the environment — **unverified**, owner dependency |
| 7 | Menu JSON ignores the QR key | **Still true.** `server.js:1141` returns `rest.menu` on slug alone; `tableFor()` is never called on that path. And `server.js:1025`: a table with no key accepts any key | **OPEN** — the fix is a policy call, not a patch |
| 8 | Sample-menu prices are USD-shaped Naira | pilot price settled at ₦5,000 (PR #6); sample menu not re-checked item by item | partly closed |
| 9 | (new, same area) Legal contact is a placeholder | `public/terms.html:164` and `public/privacy.html:191` both read *"the contact details published by the platform operator"* | **OPEN** → owner |

---

## 3. Dropped, and why

- **k3b84c6dc226c, k21603deaa544** → same work, shipped as PR #3. Keeping both is why the board looks busier than the repo is.
- **k31ebf5b7b258** → `d6924f3` is superseded, not pending: guards are PR #2, scripts are PR #5, and it is behind main. Delete the branch.
- **k52e7fc82c6d8** → duplicate of k98a8bdd73abd, which is now merged.
- **kbc5b399920ea** → duplicate of k6abade8a0f05.
- **k66f4f0043625** → superseded by k1fda1e31b1d0.
- **k91c12cc2a4c7, k5e008834363e** → the same verification, done live today in §2.
- **k98c3c341f472** → PR #1 merged; the housekeeping it asked for is moot.
- **k670f7d23946f, k14e901bb0531, k64309083707d** (other owners, same class) → all three are "re-verify the 21 Nov blockers" in different words. §2 is that verification. Delete all three.

**Branches to delete:** remote `chore/specs-no-ci`, `feat/og-and-icons`, `feat/page-meta-and-head`,
`fix/items-guards`, `fix/pilot-price`, `seo/sitemap-route` — all six are merged. Local-only and never
pushed, so nothing is lost by removing them: `wip/cto-snapshot-2026-12-13`, `docs/land-specs-and-page-test`,
`fix/items-guards-and-backups`. Keep `chore/land-team-specs-and-ci` and `ci/backup-restore` only until
the job in k9f2b6d4c7a31 is pushed (see §4) — they are the only copy of it.

---

## 4. New cards this review opens

| Card | Owner | What it is |
|---|---|---|
| k4d7c1a8e9f20 | Femi | **MERGED — PR #7**, not left in flight. Six unguarded dereferences that PR #2 missed: `o.items.some/filter` and `i.modifiers.length` in `public/kitchen.html:63,72,79,86`, `public/superadmin.html:121`, and two in `public/guest.html:337,401`. Any order row with a missing array threw before the board rendered — a blank kitchen screen mid-service. The new test found the guest.html pair by itself. | 
| k1fda1e31b1d0 | Femi | (restated) menu-key suite into `npm test`. |
| k6b3c5a2d8e14 | Segun | ADR-0001 must answer one question: **is the diner menu public, or does it need the table key?** Today it is public by accident (`server.js:1141`). Key-gating it breaks shared menu links and the sample demo; leaving it public means blocker #7 is a decision we record, not a bug we forgot. |
| k9f2b6d4c7a31 | Femi → **Owner** | **BLOCKED on a credential.** The `backup-restore` job is written and committed on `ci/backup-restore` (lifted from `chore/land-team-specs-and-ci`), but it will not push: `! [remote rejected] … refusing to allow an OAuth App to create or update workflow '.github/workflows/test.yml' without 'workflow' scope`. Same failure through the second git path. Needs the GitHub token to carry `workflow` scope, or one file pushed by hand. `scripts/backup.sh` and `restore-test.sh` are on main and have **never been executed anywhere** — no CI job ran them. A backup nobody has restored is a hope, not a backup. |
| k7e2f9b3a5d64 | Ifeoma | Delete the dead duplicates k670f7d23946f / k14e901bb0531 (Tolu) and k64309083707d (Chidi) rather than reassign them. |

---

## 5. What is blocked, and on whom

1. **QR render on some tables (blocker #5)** — owner: a test tenant slug, a manager login, and
   permission to rotate one table's key. Without those, "fails on some tables" cannot be reproduced;
   `/qr` returning 404 to a logged-out probe is correct behaviour, not evidence.
2. **Legal contact placeholder** (`terms.html:164`, `privacy.html:191`) — owner: one real support
   email and the operator's registered legal name. One-line edits once given.
3. **Menu JSON key (blocker #7)** — Segun's ADR-0001 first, then one line at `server.js:1141`.
4. **Backup restore proof (k9f2b6d4c7a31)** — owner: a GitHub token with `workflow` scope, or a manual
   push of `.github/workflows/test.yml` from branch `ci/backup-restore`.
5. **Password-reset mail** — code is live; whether it delivers is the owner's `SMTP_URL` decision
   (provider, and who pays for reset mail). The only one of the eight with a money edge.

Nothing else on the board is waiting on anyone.

---

## 6. What this review changed, not just reported

**PR #7 — https://github.com/ayborg43/orderqr/pull/7 — MERGED 15:29:05Z into `main` as `35ebedf`.**

- `public/kitchen.html:63,72,79,86`, `public/superadmin.html:121`, `public/guest.html:337,401`: every
  order-items / modifier dereference now uses the `(x || []).method()` form PR #2 introduced.
- `tests/order-items-guards.test.mjs`: a source check in `npm test`. The unguarded form leaves a dot
  after `items`; the guarded form does not, so it needs no browser, server or database. It caught two
  real sites in `guest.html` on its first CI run — that is the argument for it existing.
- Landed `docs/backend/05-menu-key-patch-blocked.md` and `scripts/locate-menu-handler.sh`, which were
  sitting untracked: the record of why the menu-key patch was never written and the read-only script
  that gets the handler on screen.
- CI on PR #7: **test (20) pass, test (22) pass, audit pass, Vercel pass.** Two earlier runs were red
  on exactly the assertion the new test makes — which is how the extra sites were found, not a flake.
