# 07 — Running the menu-key suite: blocked, what I could still verify, and the patch, ready

**Author:** Femi (backend)
**Date:** 2026-12-12
**Card:** "Run the menu-key isolation suite (T1–T10) and update the keyless-menu assertions with the patch"
**Status:** the run did **not** happen — shell is still approval-gated. So the before-column in
`03-menu-key-test-report.md` is still Ada's **prediction**, not a measurement. Everything below is
either read from the files today or explicitly marked as needing the run.

---

## 1. Why there is no before-column

`npm run test:menu-key` and even `git status` are refused before they execute:

> "This needs the approval of the person who runs the project, so it has not been done. It has been
> put on the project's Needs you list exactly as you asked."

That is the whole blocker. One approved shell session on this box answers the card:

```sh
cd /work/projects/p4abe178c1d
node --version                                  # need >= 20 for node --test
npm run test:menu-key                            # prints the T1-T10 table, writes tests/report/
git status --short                               # what this session left in the tree
```

The suite needs no network, no credentials, and never touches production (`helpers.mjs` binds
localhost only; the `.sh` version refuses `*.propertypadi.com`).

## 2. What I verified by reading, today

**2.1 Ada's shell-suite defect is already fixed on disk.** Her card asks me to wrap T10's `c10d=`
leg behind `ALLOW_WRITES`. It already is — `tests/menu-key-isolation.sh`, in the T10 block:

```sh
# The assist leg CREATES a waiter call (a real write), so it follows ALLOW_WRITES like T6-T9.
# Without ALLOW_WRITES=1 it is not sent and T10 reports INCONCLUSIVE, never a false PASS.
if [ "$ALLOW_WRITES" = 1 ]; then
  c10d=$(send t10d POST "{\"tableId\":\"$TA\",\"k\":\"$KB\",\"table_key\":\"$KB\"}" "/api/r/$A/assist")
else
  c10d=SKIPPED
fi
```

and the verdict loop treats `SKIPPED` as inconclusive (`t10inc=1`), so no false PASS. **No edit
needed.** Ada warned about a defect she could not re-read; the file she left behind is correct.

**2.2 The handler, and the root cause in one line.** From Ifeoma's approved read
(`06-menu-key-verified.md` §2, `server.js:1141`), quoted verbatim there:

```js
if (req.method === "GET" && p === "/menu") return json(res, 200, { restaurant: rest.name, slug, items: rest.menu, settings: rest.settings });
```

`/menu` never consults the key: no `table`, no `k`, no `tableFor`. Hence T1 and T3 are byte-identical
and T2 is a 200 — exactly the four failing rows Ada predicted.

I could not re-verify that line myself: `read_file` on `server.js` still stops partway through the
boot block (this session's read ended inside the production config guard). The file is 117,910 bytes,
so the cap is on the tool's *response*, not the file. That is why the patch below is an **anchored
string replace that refuses to write on a mismatch** rather than a line-number edit.

**2.3 The key scheme is per-table, and that settles the migration question.** From my own read of
`server.js` (boot/fixtures block):

```js
const newKey = () => crypto.randomBytes(9).toString("base64url").replace(/[-_]/g, "x").slice(0, 10);
const makeTables = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), label: `Table ${i + 1}`, key: newKey() }));
```

and the comment sitting directly above it: *"Tables that predate keys have none and keep working
until a manager issues a new code."* `migrate()` confirms it in practice — a pre-platform store's
`tables` are carried over untouched, so they really do have no `key`.

So the resolver has to stay `if (t.key && …)`: a table **with** a key must match it, a table
**without** one is let through. Requiring a key unconditionally would 404 every card printed before
keys shipped — the thing T2 as written would force. Both suites send `table_key` and `k`, so this
needs no test change on Ada's side.

**2.4 `k`, not `table_key`.** `tests/helpers.mjs` now exports `keys`, `k(id)` and `q(id)`, and
`q()` emits `table=<id>&k=<key>`. Ada's correction stands and is already reflected in the fixtures.

## 3. The card's premise needs one correction

The card calls this an isolation defect. On the code, it is not a cross-tenant leak: `rest` is
resolved from the URL slug before any handler runs, so `/menu` can only ever return that restaurant's
own menu (see `06-menu-key-verified.md` §3, and `tableFor` only searches `rest.tables`, so a foreign
key cannot resolve). **What is actually wrong is narrower and real:** the menu ignores the table it
was scanned at, so any slug alone yields the full menu and prices. That is a keyless-menu decision,
not a tenancy hole — and it is why the isolation rows (T3/T5/T6/T7) should already be green today.

Practical consequence: `01-menu-key.md` §1's "a key belonging to another restaurant is accepted"
should be restated as "a menu read with no key, or any key, is accepted". T2/T3/ACCEPTANCE stay
Failing; the leak language goes.

## 4. The smallest fix, ready to apply — needs the owner's decision first

`scripts/patch-menu-key.mjs` (new, dry-run by default) replaces the one `/menu` line with:

```js
if (req.method === "GET" && p === "/menu") {
  const key = url.searchParams.get("k") || url.searchParams.get("table_key");
  if (!tableFor(rest, url.searchParams.get("table"), key))
    return json(res, 404, { error: "unknown_table", code: "UNKNOWN_TABLE" });
  return json(res, 200, { restaurant: rest.name, slug, items: rest.menu, settings: rest.settings });
}
```

Four lines, one file, reusing the app's own resolver — no schema change, no data migration.

- It refuses to write unless the anchor occurs exactly once; on a miss it prints every `/menu` line
  in the file so the right one can be pasted back. It also refuses if `unknown_table` already exists.
- `--write` renames into place, runs `node --check`, and prints `git diff --stat`.
- **Not run, not applied. It needs the owner's A-or-B answer** (`06-menu-key-verified.md` §4):
  A = the menu stays readable by slug (it is a published menu, a business choice, and printed cards
  keep working); B = this patch, and every printed card or shared menu link without `?table=&k=`
  stops working until reprinted. That is a sales/migration decision, not mine.

Cost of B is not quite "four lines": `public/guest.html`'s menu fetch must send `table` and `k`
(`grep -n "/menu" public/guest.html`), and the caller-visible sample-menu demo changes. If the owner
picks B, the two go in one change.

## 5. Test changes I made

**5.1 `tests/tenants.test.mjs` — three guest menu reads now carry the table and its key.** Decision-
neutral: green today (extra query params are ignored) and green after the patch (correct key).

| Line (new) | Was | Now |
|---|---|---|
| sample menu | `GET /api/r/lagos-grill-house/menu` `.items.length > 5` | `…/menu?table=1&k=<key>` |
| empty menu | `GET /api/r/abuja-suya-spot/menu` `=== 0` | `…/menu?table=1&k=<key>` |
| menu editing | `GET /api/r/abuja-suya-spot/menu` `=== 1` + A-does-not-see-it | both keyed |
| legacy store | `GET /api/r/old-name/menu` `items[0].id === "tea"` | `…/menu?table=1` — the table predates keys, so no `k`; this is the migration assertion, not a keyless one |

**Read this before committing it.** `tests/tenants.test.mjs` was rewritten whole, because the file
tools replace files instead of patching them; the rewrite is my earlier read of the file plus those
four edits. If any unrelated line drifted, it is not the app's fault — check the diff first:

```sh
git diff -- tests/tenants.test.mjs     # expect 4 changed assertions and local helpers qA()/qB()
git checkout -- tests/tenants.test.mjs # if the diff is bigger than that, discard it and re-apply
```

(`git status` was still clean at the start of this session, so the committed file is intact.)

**5.2 `tests/hardening.test.mjs` — not touched.** The read truncates before its menu assertions, so
an edit would have been a guess. Three guest `"/api/r/${REST}/menu"` reads need `?${srv.q("1")}`:

```sh
grep -n 'menu' tests/hardening.test.mjs
```

The gzip test, its `content-length` twin, and the stale-1.5%-surcharge fixture (`mkRest` tables carry
`keys: {1: "key1"}`, so the read becomes `?table=1&k=key1`). The security-header and
`x-robots-tag` reads can stay bare — 404s go through the same wrapper — but confirm with the grep.

**5.3 `tests/menu-key-isolation.*` — no change.** The `.sh` write-wrap is already there (§2.1) and
the `.mjs` already sends both spellings.

## 6. What is waiting

| # | Item | Who |
|---|---|---|
| 1 | One approved shell session to run `npm run test:menu-key` and fill the before-column | owner |
| 2 | A-or-B on the keyless menu (`06-menu-key-verified.md` §4) — blocks `patch-menu-key.mjs --write` | owner |
| 3 | The `guest.html` fetch change, if B | backend, after 2 |
| 4 | `grep -n 'menu' tests/hardening.test.mjs` → the three keyed reads | backend, needs shell or a full read |
| 5 | Diff check on `tests/tenants.test.mjs` before committing (§5.1) | whoever commits |

Nothing was committed, and nothing on the live site was touched.
