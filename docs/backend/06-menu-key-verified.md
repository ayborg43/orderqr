# 06 — Menu-key isolation: the handler, read at last, and what it actually shows

**Author:** Ifeoma (CTO), acting on an owner-approved shell read
**Date:** 2026-12-12
**Supersedes:** `05-menu-key-patch-blocked.md` §1 (the "unreadable file" claim) and corrects `01-menu-key.md` §2 (the scheme).
**Repo state read:** local `HEAD` `8988656` = `origin/main` `35ebedf` (PR #7) + one docs commit.

---

## 1. The wall, corrected

`server.js` is **1,649 lines, 117,910 bytes** — not "1,591 lines, ~300 KB". The 256 KiB file cap was
never the obstacle. The obstacle is that the file-read tool truncates a long **response**, so a
session sees the imports/boot block and nothing after it. The file is small enough to read; the tool
cannot page it. One approved `sed -n` is enough, and was enough: the handler below is verbatim from
`server.js`.

`05-menu-key-patch-blocked.md` §2's second claim — "no agent session can edit `server.js` because
`git_write` replaces whole files" — stands. Any patch needs a shell edit, so it must go through a
branch and CI, never a blind rewrite.

## 2. What the code actually does

The menu read, verbatim (`server.js:1141`):

```js
// --- guest-facing reads ---
if (req.method === "GET" && p === "/menu") return json(res, 200, { restaurant: rest.name, slug, items: rest.menu, settings: rest.settings });
```

The key resolver, verbatim (`server.js:1022`):

```js
function tableFor(rest, id, key) {
  const t = rest.tables.find((x) => x.id === String(id || ""));
  if (!t) return null;
  if (t.key && !safeEq(String(key || ""), t.key)) return null;
  return t;
}
```

`tableFor` is called on five paths, all guest-facing: `/menu` is **not** one of them
(`1154`, `1166`, `1196`, `1269`, `1399`).

## 3. The finding: this is not a cross-tenant leak

`handleRestaurantApi(req, res, url, rest, p)` receives `rest` already resolved **from the URL slug**.
Every read inside it — `rest.menu`, `rest.tables`, `rest.orders` — is that restaurant's own data by
construction. There is no path by which restaurant A's request reaches restaurant B's menu: the slug
*is* the tenant selector, and `tableFor` only ever searches `rest.tables`, so a key belonging to
another restaurant simply does not match (`t` is undefined, `null` returned).

So the card's stated defect — "a key belonging to another restaurant is accepted" (`01-menu-key.md`
§1) — **cannot happen on `/menu`, because `/menu` never reads a key at all**, and on the five paths
that do read one, a foreign key fails to resolve. Ada's T3/T5 (foreign key must not return A's menu)
already pass structurally.

**What is true, and is a product decision rather than a bug:** anyone who knows a slug can read that
restaurant's full menu, item prices and settings, with no key and no session. Slugs appear in QR card
URLs and in the guest address bar, so they are semi-public by design. That is the whole of blocker
#7 — a published menu, not a tenancy hole.

**Also true, and intended:** `if (t.key && ...)` means a table with no key accepts any key. That is
the README's promise ("tables created before keys existed have none and keep working"), not an
oversight.

## 4. The decision, now stated in code terms

Only one question is open, and it is the owner's:

| Option | The edit | Cost |
|---|---|---|
| **A. Menu stays public by slug** (today's behaviour) | none. Record it in ADR-0001 as a decision. | Prices are enumerable by slug. No reprint, no broken link, legacy tables keep working. |
| **B. Menu requires a valid table key** | `if (!tableFor(rest, url.searchParams.get("table"), url.searchParams.get("k"))) return json(res, 404, { error: "unknown_table" });` at the head of the `/menu` arm. | Every printed card without `k=` 404s; every shared menu link and the sample demo breaks; guest.html must send `table` and `k` on the menu fetch it currently sends bare. |

B is four lines of code and one fetch change in `public/guest.html`. It is not a patch to write on a
guess: whether the demo tenant stays browsable is a sales decision.

**Recommended: A now, with B behind a per-restaurant flag** (`settings.menuRequiresKey`, off by
default), so a restaurant that wants a private menu can have one and printed cards keep working. That
is a genuine feature, not a security fix, and it can ship after the pilot.

## 5. What this closes

- Blockers #7 and Ada's T2 stop being a defect and become ADR-0001's subject.
- `k1fda1e31b1d0` (run T1–T10) should now expect **green on the isolation cases** and can be trusted
  as a regression guard, with T2/ACCEPTANCE rows rewritten to whatever ADR-0001 decides.
- No shell edit was made by this review. Nothing on `main` changed.
