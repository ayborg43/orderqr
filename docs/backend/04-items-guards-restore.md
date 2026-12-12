# Card — verify the `items` guards, and run the backup restore test

Owner: Femi (backend). Branch for this card: **never created** (see §6).
Files I added: this doc, `scripts/verify-guards.sh`. Nothing else changed. `server.js` untouched.

---

## 0. Status in one line

**Nothing could be executed.** Every `shell` call is refused with *"20 requests already wait for the
person's approval on this project"* — `git status --short` twice, and again after file writes started
working. So: **no clean-tree check, no branch, no commit, no `git log`, no grep, no `bash scripts/restore-test.sh`.**
File reads and file writes do work, so everything below is from reading the code, not from running it.

The card's second premise is also wrong, and that part I can prove from the files (§2): these scripts
never touch `data/store.json`. They are `pg_dump`/`pg_restore` tools for the Postgres database.

---

## 1. The eight `items.map` guards — **UNVERIFIED**, not "missing"

I cannot see the call sites. `server.js` is ~114 KB and `read_file` returns roughly the first 40 KB of
it (it stops in the startup/seed block, long before the request handler that holds the routes), so the
handler code is out of reach; and with shell refused there is no `grep`/`sed` to read the tail either.
I will not claim they are guarded, and I will not rewrite them blind — that is exactly what the card
forbids.

What I *can* say from the readable part: there is no shared helper (no `const arr = (x) => ...`,
nothing like the existing `clone`/`money` helpers) that could be guarding these centrally. If the
guards from `d6924f3` exist, each one is inline at its own site.

To produce the table in one command, on a box where you can run shell:

```sh
sh scripts/verify-guards.sh          # prints: file:line | guarded|UNGUARDED | the code
```

It accepts the four guard forms a correct fix can take — `x || []`, `x ?? []`,
`Array.isArray(x) ? x : []`, and an `items = [];` initialisation in the six lines above the `.map` —
and it exits 1 if any site has none. It is a triage aid: the code column still needs an eye, because a
`|| []` six lines up may belong to a different array.

Two things to reject when you read the sites:

- **`items?.map(...)`** is not a guard. It renders *nothing* instead of an empty list, so a store that
  genuinely lost an order's items shows the diner an order with no lines and no error.
- **Guarding only the render site** leaves the same shape unguarded in the totals, the kitchen ticket
  and the reprint path. Eight sites is the number the card gives; whatever the count, the fix is the
  same shape everywhere: default the array once, where the object is read, then map.

---

## 2. `scripts/restore-test.sh` — could not run, and it does not test `data/store.json`

**No output to paste.** Three separate blocks, all real:

1. Shell is refused (above), so the script never started.
2. This box has no `bash` (the script is `#!/usr/bin/env bash` with `set -euo pipefail`, which `sh` will
   not accept — so `sh -n` cannot syntax-check it either), no `node`, no `psql`, no `docker`.
3. Even with shell, there is **no dump and no database here**: the script needs the compose stack
   (`db` service) running, or `DATABASE_URL`. Neither exists in this folder.

**Plain answer to "does a backup of `data/store.json` restore to a working store?": in production, no —
and it is the wrong file to test.** Evidence, all read:

| Source | What it says |
|---|---|
| `README.md`, Deploy on Dokploy | "Data lives in **Postgres** … On first boot an empty database imports the legacy `data/store.json` **once**; after that Postgres is the source of truth." "The `orderqr-db-data` volume is the only copy of the data." Backups = "schedule `pg_dump -Fc` … and test a restore once." |
| `docker-compose.yml` | Sets `DATABASE_URL=postgres://…@db:5432/orderqr` and `DATA_DIR=/app/data`. With `DATABASE_URL` set, the file store is not used. |
| `server.js` (readable part) | `DATA_DIR` = `/tmp/orderqr-data` on Vercel, else `<root>/data`; `STORE_FILE = data/store.json`; the file store is the fallback when `DATABASE_URL` is unset. |
| `.gitignore` | Contains `data/store.json` — so in this repo there is no tracked store to back up. |
| `list_dir .` | **No `data/` directory at all** in this folder. |

So restoring `store.json` would, at best, re-import pre-Postgres data on a **freshly emptied** database
on next boot. Against a live database it is ignored. The thing that must restore is the Postgres dump
(`chopdesk-<date>.dump`) — which is what both scripts do.

Where `store.json` *does* matter, and should get a copy of its own: the Vercel/local-fallback store
(`/tmp` on Vercel — already lossy, see README "Not ready for real restaurants on Vercel yet") and the
legacy `orderqr-data` volume kept for the one-time import. One `cp` of that volume per week, off the
box, is enough; it is not a restore test.

---

## 3. What is wrong with the two scripts (read, not run)

Line numbers are exact for the committed files.

### `scripts/restore-test.sh`

| # | Line | Defect | Smallest fix |
|---|---|---|---|
| R1 | 29–31 | **Pass/fail compares the restored database to the LIVE one.** A nightly dump is always older than live, so the first order taken after the backup makes `orders` mismatch and a perfectly good backup reports FAIL. This is the defect that makes the test unusable in practice — and the reason nobody ran it twice. | Compare against counts recorded *at dump time* (sidecar), not against live. Live is then reported as information only. See §4. |
| R2 | 25 | `pg_restore … >/dev/null 2>&1 \|\| true` — every restore error is discarded, including "errors ignored on restore: 27" (data-copy failures). The operator gets `MISMATCH … missing` with no reason, which contradicts the point of the card. | Drop `\|\| true`, add `--exit-on-error`, capture stderr to a temp file, print its first lines on failure. |
| R3 | 20, 22–23, 39 | **Docker-only.** `backup.sh` has a `DATABASE_URL` path (L19–20); `restore-test.sh` has none. On README **Option B** (Application + managed Postgres) it dies at the first `psql_do` with `docker: command not found` (exit 127) and never prints a verdict. | One branch that builds `"${DATABASE_URL%/*}/<db>"` and uses host `psql`/`pg_restore`. |
| R4 | 22, 39 | `DROP DATABASE IF EXISTS` without `FORCE`: if anything is still connected to a leftover scratch DB (an earlier aborted run), the drop fails, `set -e` exits with psql's message, **no verdict**, and the scratch DB stays. No trap, so Ctrl-C leaves it behind. | `DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)` (PG13+; the image is `postgres:17-alpine`) and a `trap … EXIT` drop. |
| R5 | 28 | Only `restaurants` and `orders` are checked. The **`platform`** table (super admin hash/secret state, per README) and any photos table are not — a restore that lost them still prints PASS. | Loop over the tables recorded in the sidecar instead of a hardcoded pair. |
| R6 | 13 | `ls -1t` takes the newest dump by mtime, including a **truncated** one left by a failed `backup.sh` (see B1). | After picking it, list it first: `pg_restore -l < "$LATEST"`; a dump that cannot be listed is not a backup. |
| R7 | 11 | Fixed scratch name `chopdesk_restore_test`: two operators (or a cron and a hand run) collide. | Append `$$`. |
| R8 | — | Needs `CREATEDB` rights on the **production** instance and one spare connection. It never touches live data (reads only), which is the one thing it gets right. | Note it in the header, or run against a replica. |

### `scripts/backup.sh`

| # | Line | Defect | Smallest fix |
|---|---|---|---|
| B1 | 18, 20 | `> "$FILE"` is opened by the host shell **before** `pg_dump` runs, so a failed dump leaves a 0-byte or half-written file under the final name `chopdesk-<date>.dump`. L26 only tests `-s`, so a **truncated** archive passes as a good backup and is what `restore-test.sh` picks next. | Dump to `$FILE.part`, validate with `pg_restore -l` (via the container: `docker compose exec -T "$PG_SERVICE" pg_restore -l < "$FILE.part"`), then `mv "$FILE.part" "$FILE"`. |
| B2 | 7 | Default `BACKUP_DIR=$(pwd)/backups` lands **inside the repo**, and `.gitignore` does **not** list `backups/` (it lists `data/store.json` only). A dump holds scrypt hashes, staff emails, customer orders and photos, and would appear as an untracked file that a `git add -A` on another card commits. | Add `backups/` to `.gitignore` (one line — I did not edit `.gitignore`: staging for this card is limited to `server.js scripts/`, and an unrelated edit would dirty the tree for the next card). Also consider defaulting to `/var/backups/chopdesk`. |
| B3 | 17–20 | Run from anywhere but the compose project dir, `docker compose ps` fails silently (stderr dropped) and the script falls through to host `pg_dump`, usually not installed → `pg_dump: command not found` instead of the intended message. | Preflight `command -v pg_dump`, or a message that says "run from the compose project dir". |
| B4 | 32 | Retention is `-mtime +14` → deletion at 15 days; fine. But it only runs after a successful dump, so a box that stops dumping keeps old files forever. | Optional: prune at the top too. |
| B5 | — | **Neither script leaves the box.** README requires "storage off the server"; `orderqr-db-data` is the only copy. Same-disk backups protect against a bad deploy, not against the volume. | Owner action: enable Dokploy's scheduled Postgres backup, or add an `rclone`/`scp` step after L34. |
| B6 | — | Nothing runs either script: `.github/workflows/test.yml` runs `npm test` and `npm audit` only. So the code that is supposed to prove the backup restores has never been executed by anyone or anything. | Later: a third CI job on `postgres:17-alpine` that dumps, restores into a scratch DB and asserts — the scripts need the `DATABASE_URL` path first (R3). |

---

## 4. Minimal patch — **not applied** (I could not run it, and the card says do not rewrite blind)

Five small edits. Nothing here is syntax-checked: there is no bash on this box, so run `bash -n` on both
files after applying.

**`backup.sh`** — record what the dump should contain, *before* dumping (so a table that grows mid-dump
cannot fail the check), and validate the archive before publishing it:

```diff
@@ after line 15 (mkdir -p "$BACKUP_DIR"), before the if at line 17
+SIDE="$BACKUP_DIR/chopdesk-$STAMP.counts"
+: > "$SIDE"
+pb_sql() {
+  if docker compose ps --services --filter status=running 2>/dev/null | grep -qx "$PG_SERVICE"; then
+    docker compose exec -T "$PG_SERVICE" psql -U "$PG_USER" -d "$PG_DB" -tAc "$1"
+  else
+    psql -d "$DATABASE_URL" -tAc "$1"
+  fi
+}
+for T in restaurants orders platform photos; do
+  if [ "$(pb_sql "SELECT to_regclass('public.$T') IS NOT NULL" || true)" = "t" ]; then
+    echo "$T=$(pb_sql "SELECT count(*) FROM $T" || echo 0)" >> "$SIDE"
+  fi
+done
```

```diff
@@ lines 18 and 20: dump to .part, check it, then publish
-  docker compose exec -T "$PG_SERVICE" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$FILE"
+  docker compose exec -T "$PG_SERVICE" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$FILE.part"
@@
-  pg_dump -Fc -d "$DATABASE_URL" > "$FILE"
+  pg_dump -Fc -d "$DATABASE_URL" > "$FILE.part"
@@
 if [ ! -s "$FILE" ]; then
...
 fi
+if ! docker compose exec -T "$PG_SERVICE" pg_restore -l < "$FILE.part" >/dev/null 2>&1; then
+  echo "backup: $FILE.part is not a readable archive" >&2; rm -f "$FILE.part"; exit 1
+fi
+mv "$FILE.part" "$FILE"
```

**`restore-test.sh`** — four edits: reach the database without Docker, refuse an unreadable archive, stop
hiding restore errors, and compare with the dump instead of with live.

```diff
@@ line 13: also find the sidecar
 LATEST="$(ls -1t "$BACKUP_DIR"/chopdesk-*.dump 2>/dev/null | head -1 || true)"
+COUNTS="${LATEST%.dump}.counts"
@@ line 20
-psql_do() { docker compose exec -T "$PG_SERVICE" psql -U "$PG_USER" -d "$1" -tAc "$2"; }
+if docker compose ps --services --filter status=running 2>/dev/null | grep -qx "$PG_SERVICE"; then
+  psql_do() { docker compose exec -T "$PG_SERVICE" psql -U "$PG_USER" -d "$1" -tAc "$2"; }
+  rest() { docker compose exec -T "$PG_SERVICE" pg_restore -U "$PG_USER" -d "$1" --no-owner --no-privileges --exit-on-error; }
+  list_archive() { docker compose exec -T "$PG_SERVICE" pg_restore -l; }
+elif [ -n "${DATABASE_URL:-}" ] && command -v psql >/dev/null && command -v pg_restore >/dev/null; then
+  B="${DATABASE_URL%/*}"
+  psql_do() { psql "$B/$1" -tAc "$2"; }
+  rest() { pg_restore -d "$B/$1" --no-owner --no-privileges --exit-on-error; }
+  list_archive() { pg_restore -l; }
+else
+  echo "restore-test: no database reachable — run in the compose project dir, or set DATABASE_URL with psql and pg_restore installed" >&2
+  exit 1
+fi
+trap 'psql_do postgres "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
@@ line 22-23
-psql_do postgres "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null
+list_archive < "$LATEST" >/dev/null 2>&1 || { echo "restore-test: FAIL — $LATEST is not a readable archive" >&2; exit 1; }
+psql_do postgres "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null
@@ line 25
-docker compose exec -T "$PG_SERVICE" pg_restore -U "$PG_USER" -d "$SCRATCH" --no-owner --no-privileges < "$LATEST" >/dev/null 2>&1 || true
+REST_LOG="$(mktemp)"
+if ! rest "$SCRATCH" < "$LATEST" >/dev/null 2>"$REST_LOG"; then
+  echo "restore-test: FAIL — pg_restore reported errors on $LATEST:" >&2
+  head -5 "$REST_LOG" >&2
+  exit 1
+fi
```

```diff
@@ lines 28-37
-for TABLE in restaurants orders; do
-  LIVE="$(psql_do "$PG_DB" "SELECT count(*) FROM $TABLE")"
-  RESTORED="$(psql_do "$SCRATCH" "SELECT count(*) FROM $TABLE" 2>/dev/null || echo "missing")"
-  if [ "$LIVE" = "$RESTORED" ]; then
-    echo "restore-test: $TABLE OK ($LIVE rows)"
-  else
-    echo "restore-test: $TABLE MISMATCH live=$LIVE restored=$RESTORED" >&2
-    FAIL=1
-  fi
-done
+# Live moves on after a dump; compare with what the dump held, and report live as information.
+if [ -f "$COUNTS" ]; then
+  while IFS='=' read -r TABLE EXPECTED; do
+    [ -n "$TABLE" ] || continue
+    RESTORED="$(psql_do "$SCRATCH" "SELECT count(*) FROM $TABLE" 2>/dev/null || echo missing)"
+    if [ "$RESTORED" = "missing" ]; then
+      echo "restore-test: $TABLE MISMATCH — table missing from the restore" >&2; FAIL=1
+    elif [ "$RESTORED" -ge "$EXPECTED" ]; then
+      echo "restore-test: $TABLE OK (restored $RESTORED; dump had $EXPECTED)"
+    else
+      echo "restore-test: $TABLE MISMATCH dump=$EXPECTED restored=$RESTORED" >&2; FAIL=1
+    fi
+  done < "$COUNTS"
+else
+  echo "restore-test: WARNING — no $COUNTS; add the sidecar to backup.sh for a real comparison" >&2
+  N="$(psql_do "$SCRATCH" "SELECT count(*) FROM restaurants" 2>/dev/null || echo missing)"
+  if [ "$N" = "missing" ] || [ "$N" -eq 0 ]; then
+    echo "restore-test: restaurants missing or empty — the restore gave nothing" >&2; FAIL=1
+  else
+    echo "restore-test: restaurants OK ($N rows)"
+  fi
+fi
+echo "restore-test: info — live orders now $(psql_do "$PG_DB" "SELECT count(*) FROM orders" 2>/dev/null || echo '?') (live is expected to be ahead of a nightly dump)"
```

Also change the final drop (line 39) to `WITH (FORCE)`; the trap repeats it harmlessly.
Bump `SCRATCH="chopdesk_restore_test_$$"` (R7).

---

## 5. Assumptions in the scripts that are false in **this** folder

1. **A `data/` directory exists.** It does not (`list_dir .` → `api/ public/ tests/ scripts/ docs/ …`, no
   `data/`). So there is no `data/store.json` here to back up or restore; the file appears only after a
   local `npm start` without `DATABASE_URL` (the `mkdir` is past the readable part of `server.js` —
   unverified) or on the deployed `orderqr-data` volume.
2. **`backups/` exists and is disposable.** It does not exist; `mkdir -p` creates it *inside the repo*,
   and `.gitignore` does not cover it → customer data one `git add -A` from being committed (B2).
3. **A compose stack is running with a `db` service.** Not here (no Docker). `backup.sh` degrades to
   `DATABASE_URL`; `restore-test.sh` does not (R3).
4. **`sh -n` can syntax-check them.** It cannot: both use `set -euo pipefail`, which `sh` (dash) rejects.
   They need bash. There is no bash on this box, so **no syntax check was done on either script or on
   the patch in §4**.
5. **The scripts are the backup.** They are the dump and the restore *check*; nothing copies off the box
   (B5) and nothing runs them (B6). "Backups (required before real restaurants use it)" in the README is
   still an owner to-do.
6. **"`items` is always an array."** Unproven either way (§1), and nothing in the test suite asserts it,
   so a regression would pass CI silently.

---

## 6. What I did not do, and what needs you

Not done, because the card's step 0 could not be run:

- `git status --short` — refused, three times. **So I did not open a branch, did not touch `server.js`,
  did not stage, did not commit.** Per the card, a tree I cannot check means no writes to shared files.
- No edit to `backup.sh` / `restore-test.sh`: I could not run either, and the card says do not rewrite
  blind. §4 is for you to apply and run.
- No `.gitignore` edit (`backups/`) — outside the files I may stage, and it would dirty the tree.

Needs you, in order:

1. **Unblock shell for this project** — the approval queue is full at 20 pending, so nothing new can even
   be approved; clearing it is itself the fix. Then `git status --short` and `sh scripts/verify-guards.sh`
   produce §1's table in two minutes.
2. **Run the restore test where the database is:** `bash scripts/restore-test.sh` in the compose project
   dir on the Dokploy box, with `BACKUP_DIR` matching `backup.sh`. Paste the output. **Nothing has ever
   proved a Chopdesk backup restores** — that is the real finding of this card, and it stands whatever
   the scripts' defects turn out to be.
3. **Decide the pass criterion:** compare the restore with the dump, not with live (R1), or the test will
   fail on every real backup and be abandoned again.
4. **Turn on an off-box copy** (Dokploy scheduled backup, or `rclone`/`scp` after `backup.sh`) and add
   `backups/` to `.gitignore` before the first dump lands in the repo.

Files added by this card: `docs/backend/04-items-guards-restore.md`, `scripts/verify-guards.sh` (both
untracked — nothing is committed).
