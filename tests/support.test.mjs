import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

// H3: a locked-out manager with email reset off.
test("a locked-out manager has a support contact and the operator can reset the password", async () => {
  const SA = { username: "owner", password: "super-secret-1" };
  const s = await startServer(3340, { env: { SUPERADMIN_USER: SA.username, SUPERADMIN_PASSWORD: SA.password, SESSION_SECRET: "test-secret-3340", SUPPORT_EMAIL: "help@chopcue.example", SUPPORT_WHATSAPP: "+234 801 234 5678" } });
  try {
    const api = client(s.base), R = `/api/r/${REST}`;
    const info = await api("GET", `${R}/`);
    assert.equal(info.body.passwordReset, false);
    assert.deepEqual(info.body.support, { email: "help@chopcue.example", whatsapp: "2348012345678" });
    assert.equal((await api("GET", "/api/platform")).body.support.email, "help@chopcue.example");

    const f = await api("POST", `${R}/auth/forgot`, { body: { identifier: "admin" } });
    assert.equal(f.status, 200);
    assert.equal(f.body.enabled, false);
    assert.equal(f.body.support.whatsapp, "2348012345678");

    const sa = cookieOf((await api("POST", "/api/superadmin/auth/login", { body: SA })).cookie);
    const detail = await api("GET", `/api/superadmin/restaurants/${REST}`, { cookie: sa });
    assert.equal(detail.body.recoveryRequests.length, 1);
    assert.equal(detail.body.recoveryRequests[0].who, "admin");
    assert.ok(detail.body.staff.some((a) => a.username === "admin" && a.role === "manager"));

    const rs = await api("POST", `/api/superadmin/restaurants/${REST}/staff/admin/reset-password`, { cookie: sa, body: { password: "brand-new-pass-1" } });
    assert.equal(rs.status, 200);
    assert.equal((await api("POST", `${R}/auth/login`, { body: { username: "admin", password: "admin123" } })).status, 401);
    assert.equal((await api("POST", `${R}/auth/login`, { body: { username: "admin", password: "brand-new-pass-1" } })).status, 200);
  } finally { s.stop(); }
});


// F13: the operator hears about a locked-out owner: unread counter, and an email to SUPPORT_EMAIL when mail works.
test("a help request alerts the operator: unread counter, mark read, and email when mail is on", async () => {
  const SA = { username: "owner", password: "super-secret-1" };
  const outbox = mkdtempSync(path.join(tmpdir(), "chopcue-outbox-"));
  const mails = () => readdirSync(outbox).filter((f) => f.endsWith(".json")).flatMap((f) => { try { return [JSON.parse(readFileSync(path.join(outbox, f), "utf8"))]; } catch { return []; } });
  const s = await startServer(3391, { env: { SUPERADMIN_USER: SA.username, SUPERADMIN_PASSWORD: SA.password, SESSION_SECRET: "test-secret-f13-test-secret-f13", SUPPORT_EMAIL: "help@chopcue.example", MAIL_OUTBOX_DIR: outbox } });
  try {
    const api = client(s.base), R = `/api/r/${REST}`;
    // mail is on and admin has an email: the reset goes to the owner, the operator is not bothered
    await api("POST", `${R}/auth/forgot`, { body: { identifier: "admin" } });
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(!mails().some((m) => m.to === "help@chopcue.example"), "no operator mail when the owner can be emailed");
    // unknown / no-email account: nobody can be mailed, the operator is told
    const f = await api("POST", `${R}/auth/forgot`, { body: { identifier: "ghost" } });
    assert.equal(f.status, 200);
    const sa = cookieOf((await api("POST", "/api/superadmin/auth/login", { body: SA })).cookie);
    let op; for (let i = 0; i < 40 && !op; i++) { op = mails().find((m) => m.to === "help@chopcue.example"); if (!op) await new Promise((r) => setTimeout(r, 50)); }
    assert.ok(op, "operator emailed"); assert.match(op.subject, /password reset/); assert.match(op.text, /ghost/); assert.doesNotMatch(op.text, /#t=/);
    const ov = await api("GET", "/api/superadmin/overview", { cookie: sa });
    assert.equal(ov.body.totals.recoveryUnread, 1);
    assert.equal(ov.body.restaurants.find((r) => r.slug === REST).recoveryUnread, 1);
    assert.equal((await api("POST", `/api/superadmin/restaurants/${REST}/recovery-requests/read`, { cookie: sa })).status, 200);
    assert.equal((await api("GET", "/api/superadmin/overview", { cookie: sa })).body.totals.recoveryUnread, 0);
    assert.equal((await api("POST", `/api/superadmin/restaurants/${REST}/recovery-requests/read`)).status, 401, "super admin only");
  } finally { s.stop(); }
});

test("the support contact reaches /api/platform and the contact lines of Terms and Privacy; unset changes nothing", async () => {
  const on = await startServer(3341, { env: { SUPPORT_EMAIL: "help@chopcue.example", SUPPORT_WHATSAPP: "+234 801 234 5678" } });
  const off = await startServer(3342, {});
  try {
    assert.deepEqual((await client(on.base)("GET", "/api/platform")).body.support, { email: "help@chopcue.example", whatsapp: "2348012345678" });
    for (const page of ["/terms", "/privacy"]) {
      const html = await (await fetch(`${on.base}${page}`)).text();
      assert.match(html, /<a href="mailto:help@chopcue\.example">help@chopcue\.example<\/a>/, page);
      assert.match(html, /https:\/\/wa\.me\/2348012345678/, page);
      assert.doesNotMatch(html, /contact details published by the platform operator/, page);
      const plain = await (await fetch(`${off.base}${page}`)).text();
      assert.match(plain, /contact details published by the platform operator/, `${page} is unchanged when unset`);
      assert.doesNotMatch(plain, /wa\.me|mailto:/, page);
    }
    assert.deepEqual((await client(off.base)("GET", "/api/platform")).body.support, { email: "", whatsapp: "" });
  } finally { on.stop(); off.stop(); }
});
