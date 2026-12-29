import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, statSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer, client, DEMO } from "./helpers.mjs";

const mode = (f) => statSync(f).mode & 0o777;

test("the local data file and the mail outbox are readable by the owner only", async () => {
  const outbox = mkdtempSync(path.join(tmpdir(), "chopcue-outbox-"));
  const s = await startServer(3396, { env: { SESSION_SECRET: "file-modes-secret-file-modes-secret", MAIL_OUTBOX_DIR: outbox } });
  try {
    const api = client(s.base);
    // An order and an email change make the server write the data file and send a mail.
    assert.equal((await api("PATCH", `/api/r/${DEMO}/account`, { cookie: s.cookie, body: { email: "boss@diner.ng", currentPassword: "admin123" } })).status, 200);
    const store = path.join(s.dir, "store.json");
    for (let i = 0; i < 40 && !(existsSync(store) && readdirSync(outbox).some((f) => f.endsWith(".json"))); i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(mode(store).toString(8), "600", "store.json");
    for (const f of readdirSync(outbox).filter((x) => x.endsWith(".json"))) assert.equal(mode(path.join(outbox, f)).toString(8), "600", `mail ${f}`);
    assert.ok(readdirSync(outbox).some((f) => f.endsWith(".json")), "a mail was written");
  } finally { s.stop(); }
});

test("backup.sh: dumps are owner-only and the database address never appears on a command line", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "chopcue-backup-")), bin = path.join(dir, "bin"), out = path.join(dir, "out"), log = path.join(dir, "args.log");
  spawnSync("mkdir", ["-p", bin]);
  // A fake docker (no compose project running) and a fake pg_dump that records how it was called.
  writeFileSync(path.join(bin, "docker"), "#!/bin/sh\nexit 1\n");
  writeFileSync(path.join(bin, "pg_dump"), `#!/bin/sh\necho "ARGS: $*" >> "${log}"\necho "ENV: $PGHOST|$PGPORT|$PGUSER|$PGPASSWORD|$PGDATABASE|$PGSSLMODE" >> "${log}"\necho dump-bytes\n`);
  chmodSync(path.join(bin, "docker"), 0o755); chmodSync(path.join(bin, "pg_dump"), 0o755);
  const URL = "postgres://orderqr:s3%40cret%20pw@db.example:5433/orderqr?sslmode=require";
  const r = spawnSync("bash", ["scripts/backup.sh"], { env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, BACKUP_DIR: out, DATABASE_URL: URL }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const dump = readdirSync(out).find((f) => f.endsWith(".dump"));
  assert.ok(dump, "a dump was written");
  assert.equal(mode(path.join(out, dump)).toString(8), "600");
  const called = readFileSync(log, "utf8");
  assert.ok(!/ARGS:.*(cret|postgres:\/\/)/.test(called), "the address is not an argument of pg_dump: " + called);
  assert.ok(called.includes("ENV: db.example|5433|orderqr|s3@cret pw|orderqr|require"), "it is passed in the environment instead, decoded: " + called);
});
