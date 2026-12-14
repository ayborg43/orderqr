#!/usr/bin/env node
/* Make the guest menu read depend on the table it was scanned at (docs/backend/01-menu-key.md §2).

   Today `GET /api/r/<slug>/menu` returns the full menu for any key, or none at all
   (server.js:1141, verbatim in docs/backend/06-menu-key-verified.md §2), because the arm never
   calls tableFor(). This script replaces that one line with a guarded block.

   WHY AN ANCHOR, NOT A LINE NUMBER: no session can page server.js, so line numbers here are
   hearsay. The script refuses to write unless the anchor appears exactly once, and if it does not,
   it prints every `/menu` line in the file so the owner can paste the right one back.

   WHY tableFor() AND NOT A BARE 404: tableFor is the app's own resolver
   (server.js:1022, `if (t.key && !safeEq(...)) return null`). Reusing it means
     - a printed QR carrying the table's real key keeps working;
     - a table minted before keys (migrate() gives legacy tables no key) keeps working — the
       README's promise to restaurants that printed cards before keys existed;
     - a key belonging to another restaurant cannot match, because it only searches this
       restaurant's tables;
     - `k` and `table_key` are both accepted, so nothing printed or already written 404s.

   OWNER DECISION FIRST: this makes an unscanned menu link stop working. docs/backend/06 §4 sets out
   A (leave the menu public by slug, record it) vs B (this patch). Do not --write until that is
   answered, and reprint/migration consequences are the owner's to accept.

   Usage
     node scripts/patch-menu-key.mjs            # dry run: prints the replacement, writes nothing
     node scripts/patch-menu-key.mjs --write    # applies it, runs node --check, prints git diff --stat
*/
import { readFile, writeFile, rename } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const FILE = "server.js";
const ANCHOR =
  'if (req.method === "GET" && p === "/menu") return json(res, 200, { restaurant: rest.name, slug, items: rest.menu, settings: rest.settings });';
const REPLACEMENT = `if (req.method === "GET" && p === "/menu") {
  // A menu read is a table-facing call: the key in the table's printed QR must match that table.
  // Both spellings are accepted because the app prints \`k\` and the spec said \`table_key\`.
  // A table minted before keys has none, and tableFor() lets it through (README migration promise).
  const key = url.searchParams.get("k") || url.searchParams.get("table_key");
  if (!tableFor(rest, url.searchParams.get("table"), key))
    return json(res, 404, { error: "unknown_table", code: "UNKNOWN_TABLE" });
  return json(res, 200, { restaurant: rest.name, slug, items: rest.menu, settings: rest.settings });
}`;

const write = process.argv.includes("--write");
const src = await readFile(FILE, "utf8");
const hits = src.split(ANCHOR).length - 1;

if (src.includes('return json(res, 404, { error: "unknown_table"')) {
  console.error("server.js already answers unknown_table somewhere: looks patched already. Nothing done.");
  process.exit(2);
}

if (hits !== 1) {
  console.error(`REFUSING: the anchor appears ${hits} time(s) in ${FILE}, expected exactly 1.`);
  console.error("Nothing was written. Here are the /menu lines that are actually there:\n");
  src.split("\n").forEach((line, i) => {
    if (/=== "\/menu"/.test(line) || /\/menu"\)/.test(line)) console.error(`  ${i + 1}: ${line.trim()}`);
  });
  console.error("\nPaste the right line back and the anchor can be updated. Do not guess a line number.");
  process.exit(2);
}

const out = src.replace(ANCHOR, () => REPLACEMENT); // function form: no $ patterns in the replacement
if (!write) {
  console.log("DRY RUN — nothing written. The single change to server.js:\n");
  console.log("--- server.js (before)\n+++ server.js (after)\n");
  console.log("-" + ANCHOR + "\n+" + REPLACEMENT.split("\n").join("\n+") + "\n");
  console.log(`1 removal, ${REPLACEMENT.split("\n").length} insertions; byte delta ${Buffer.byteLength(out) - Buffer.byteLength(src)}.`);
  console.log("Re-run with --write to apply. Then: npm run test:menu-key");
  process.exit(0);
}

await writeFile(FILE + ".tmp", out);
await rename(FILE + ".tmp", FILE);
try {
  execFileSync("node", ["--check", FILE], { stdio: "inherit" });
  console.log("node --check: ok");
} catch {
  console.error("node --check FAILED. Restoring the original from git: run  git checkout -- server.js");
  process.exit(1);
}
try { execFileSync("git", ["diff", "--stat", "--", FILE], { stdio: "inherit" }); } catch {}
console.log(`
Applied. Next, in the same change:
  1. public/guest.html: the diner's menu fetch must send ?table=<id>&k=<key> (grep -n "/menu" public/guest.html).
  2. tests/tenants.test.mjs: already sends table+k on every guest menu read (this session).
  3. tests/hardening.test.mjs: bare "/menu" reads will now 404 — grep -n 'menu' tests/hardening.test.mjs
     and add ?\${srv.q("N")} to the guest ones. Staff reads need no change.
  4. npm run test:menu-key  (expect T2, T3, T10, ACCEPTANCE to flip to PASS; T4 body must equal T3's).
`);
