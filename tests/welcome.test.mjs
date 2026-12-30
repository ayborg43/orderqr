// After sign-up: the response carries the public address, and a welcome email goes out.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";

const post = (port, p, body, cookie) => fetch(`http://localhost:${port}${p}`, { method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const mails = async (dir, n = 1) => { for (let i = 0; i < 40; i++) { const f = (await readdir(dir).catch(() => [])).filter((x) => !x.startsWith(".")); if (f.length >= n) return Promise.all(f.map(async (x) => JSON.parse(await readFile(path.join(dir, x), "utf8")))); await new Promise((r) => setTimeout(r, 50)); } return []; };

test("sign-up returns the public address and sends a welcome email; adding a business does too", async () => {
  const outbox = await mkdtemp(path.join(tmpdir(), "welcome-"));
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50", MAIL_OUTBOX_DIR: outbox, PUBLIC_BASE_URL: "https://chopcue.com.ng" } });
  try {
    const r = await post(s.port, "/api/restaurants", { name: "Mama Put", slug: "mama-put", username: "mama", password: "password-1", email: "mama@test.example", tables: 3 });
    assert.equal(r.status, 201);
    const d = await r.json();
    assert.equal(d.publicPath, "/r/mama-put");
    assert.equal(d.publicUrl, "https://chopcue.com.ng/r/mama-put");
    assert.equal(d.adminUrl, "/r/mama-put/admin");
    const m = await mails(outbox, 2); // the test server makes its own default business first
    const mine = m.filter((x) => x.to === "mama@test.example");
    assert.equal(mine.length, 1);
    assert.equal(mine[0].to, "mama@test.example");
    assert.match(mine[0].subject, /Welcome to ChopCue/);
    assert.ok(mine[0].text.includes("https://chopcue.com.ng/r/mama-put\n"));
    assert.ok(mine[0].text.includes("https://chopcue.com.ng/r/mama-put/admin"));
    assert.ok(!mine[0].text.includes("password-1"), "no password in the email");

    const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const r2 = await post(s.port, "/api/r/mama-put/businesses", { name: "Mama Menu", slug: "mama-menu", mode: "shop" }, cookie);
    assert.equal(r2.status, 201);
    assert.equal((await r2.json()).publicUrl, "https://chopcue.com.ng/r/mama-menu");
    const all = await mails(outbox, 3);
    assert.equal(all.filter((x) => x.to === "mama@test.example").length, 2);
    assert.ok(all.some((x) => x.text.includes("/r/mama-menu") && /menu link|menu address/.test(x.text)));
  } finally { s.stop(); }
});
