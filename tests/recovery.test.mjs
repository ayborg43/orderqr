import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer, freePort, client, cookieOf, DEMO } from "./helpers.mjs";

const SECRET = "recovery-test-secret-recovery-test";
const outboxOf = () => mkdtempSync(path.join(tmpdir(), "chopcue-outbox-"));
const mails = (dir) => readdirSync(dir).filter((f) => f.endsWith(".json")).sort().flatMap((f) => { try { return [JSON.parse(readFileSync(path.join(dir, f), "utf8"))]; } catch { return []; } }).filter((m) => !/^Welcome to ChopCue/.test(m.subject)); // sign-up welcome mails are tested in welcome.test.mjs; // the file exists before its bytes do: skip a partial read and let the caller's poll retry
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 50)); } };
// Changing the email mails a notice to the old address (the demo manager signs up with one); drop it so a test sees only its own mail.
const settle = async (dir) => { await new Promise((r) => setTimeout(r, 300)); for (const f of readdirSync(dir)) rmSync(path.join(dir, f)); };
const tokenIn = (mail) => decodeURIComponent((mail.text.match(/#t=([\w.%-]+)/) || [])[1] || "");
const hashSync = (pw) => `scrypt$salt$${crypto.scryptSync(pw, "salt", 32).toString("base64url")}`;

/* ---- account recovery ---- */

test("email reset: request, single-use link, old sessions end, notices are sent", async () => {
  const outbox = outboxOf();
  const s = await startServer(3261, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outbox } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    assert.equal((await api("GET", `${base}/`)).body.passwordReset, true);

    // Email is set by the manager, who must prove the current password.
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "boss@diner.ng", currentPassword: "nope" } })).status, 403);
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "not-an-email", currentPassword: "admin123" } })).status, 400);
    assert.equal((await api("PATCH", `${base}/account`, { body: { email: "boss@diner.ng", currentPassword: "admin123" } })).status, 401, "signed in only");
    const set = await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "Boss@Diner.ng", currentPassword: "admin123" } });
    assert.equal(set.status, 200); assert.equal(set.body.email, "boss@diner.ng");
    assert.equal((await api("GET", `${base}/account`, { cookie: s.cookie })).body.email, "boss@diner.ng");
    await settle(outbox);

    // Unknown names and accounts without email get the same reply and no mail.
    const same = await Promise.all(["ghost", "kitchen", ""].map((id) => api("POST", `${base}/auth/forgot`, { body: { identifier: id } })));
    for (const r of same) { assert.equal(r.status, 200); assert.equal(r.body.ok, true); }
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mails(outbox).length, 0);

    // By username or by email.
    assert.equal((await api("POST", `${base}/auth/forgot`, { body: { identifier: "ADMIN" } })).status, 200);
    const [first] = await waitFor(() => { const m = mails(outbox); return m.length ? m : null; }) || [];
    assert.ok(first, "a reset mail was written");
    assert.equal(first.to, "boss@diner.ng");
    assert.match(first.text, new RegExp(`/r/${DEMO}/reset#t=`), "token is in the fragment, never the query string");
    const token = tokenIn(first);

    // A bad or tampered token, a short password: nothing changes.
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token: token.slice(0, -2) + "xx", password: "fresh-password-1" } })).status, 400);
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token: "", password: "fresh-password-1" } })).status, 400);
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token, password: "short" } })).status, 400);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "admin123" } })).status, 200, "old password still works");

    const reset = await api("POST", `${base}/auth/reset`, { body: { token, password: "fresh-password-1" } });
    assert.equal(reset.status, 200);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "admin123" } })).status, 401);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "fresh-password-1" } })).status, 200);
    assert.equal((await api("GET", `${base}/auth/me`, { cookie: s.cookie })).status, 401, "the session from before the reset is dead");
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token, password: "another-password-2" } })).status, 400, "the link works once");
    const notice = await waitFor(() => mails(outbox).find((m) => /was changed/.test(m.subject)));
    assert.ok(notice, "the owner is told their password changed");
  } finally { s.stop(); }
});

test("a reset link made for one restaurant or one account does not work for another, and email changes kill it", async () => {
  const outbox = outboxOf();
  const s = await startServer(3262, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outbox } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "boss@diner.ng", currentPassword: "admin123" } });
    await api("POST", `${base}/auth/forgot`, { body: { identifier: "boss@diner.ng" } });
    const token = tokenIn((await waitFor(() => mails(outbox)[0])));
    // Another restaurant on the same server refuses it.
    const other = await api("POST", "/api/restaurants", { body: { name: "Other Place", slug: "other-place", username: "owner1", password: "owner-pass-1", email: "other@place.example", tables: 2 } });
    assert.equal(other.status, 201);
    assert.equal((await api("POST", "/api/r/other-place/auth/reset", { body: { token, password: "fresh-password-1" } })).status, 400);
    // Changing the email on the account kills links already sent.
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "new@diner.ng", currentPassword: "admin123" } })).status, 200);
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token, password: "fresh-password-1" } })).status, 400);
    // The old address is told.
    assert.ok(await waitFor(() => mails(outbox).find((m) => m.to === "boss@diner.ng" && /email/i.test(m.subject) && /changed/.test(m.subject))));
  } finally { s.stop(); }
});

test("changing the password in admin needs the current one, re-issues the session and ends the others", async () => {
  const s = await startServer(3263, { env: { SESSION_SECRET: SECRET } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { newPassword: "brand-new-pass-1", currentPassword: "wrong" } })).status, 403);
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { newPassword: "short", currentPassword: "admin123" } })).status, 400);
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { newPassword: "admin123", currentPassword: "admin123" } })).status, 400);
    assert.equal((await api("PATCH", `${base}/account`, { cookie: s.cookie, body: {} })).status, 400);
    const other = (await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "admin123" } })).cookie;
    const r = await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { newPassword: "brand-new-pass-1", currentPassword: "admin123" } });
    assert.equal(r.status, 200);
    assert.match(r.cookie, /qr_staff_test-restaurant=/, "a fresh session comes back");
    assert.equal((await api("GET", `${base}/auth/me`, { cookie: cookieOf(r.cookie) })).status, 200, "this device stays signed in");
    assert.equal((await api("GET", `${base}/auth/me`, { cookie: cookieOf(other) })).status, 401, "other devices are signed out");
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "brand-new-pass-1" } })).status, 200);
    // The reset link would not have been sent: no email on file, and the reply does not say so.
    assert.equal((await api("POST", `${base}/auth/forgot`, { body: { identifier: "admin" } })).status, 200);
  } finally { s.stop(); }
});

test("a manager can set the kitchen password, and kitchen staff cannot", async () => {
  const s = await startServer(3264, { env: { SESSION_SECRET: SECRET } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const kitchen = (await api("POST", `${base}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } })).cookie;
    assert.equal((await api("PUT", `${base}/kitchen-password`, { cookie: cookieOf(kitchen), body: { password: "kitchen-new-1" } })).status, 403);
    assert.equal((await api("PUT", `${base}/kitchen-password`, { cookie: s.cookie, body: { password: "short" } })).status, 400);
    assert.equal((await api("PUT", `${base}/kitchen-password`, { cookie: s.cookie, body: { password: "admin123" } })).status, 400, "not the manager's own password");
    assert.equal((await api("PUT", `${base}/kitchen-password`, { cookie: s.cookie, body: { password: "kitchen-new-1" } })).status, 200);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "kitchen", password: "kitchen123" } })).status, 401);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "kitchen", password: "kitchen-new-1" } })).status, 200);
    assert.equal((await api("GET", `${base}/auth/me`, { cookie: cookieOf(kitchen) })).status, 401, "the old kitchen session ended");
  } finally { s.stop(); }
});

test("without mail configured the feature reports itself off and sends nothing", async () => {
  const s = await startServer(3265, { env: { SESSION_SECRET: SECRET } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    assert.equal((await api("GET", `${base}/`)).body.passwordReset, false);
    const r = await api("POST", `${base}/auth/forgot`, { body: { identifier: "admin" } });
    assert.equal(r.status, 200); assert.equal(r.body.enabled, false);
  } finally { s.stop(); }
});

test("signup requires a valid email", async () => {
  const outbox = outboxOf();
  const s = await startServer(3266, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outbox } });
  try {
    const api = client(s.base);
    const body = (o) => ({ name: "Mail Cafe", slug: "mail-cafe", username: "mailer", password: "mailer-pass-1", tables: 2, ...o });
    const bad = await api("POST", "/api/restaurants", { body: body({ email: "nope" }) });
    assert.equal(bad.status, 400); assert.equal(bad.body.field, "email");
    assert.equal((await api("POST", "/api/restaurants", { body: body({ email: "owner@cafe.example" }) })).status, 201);
    await api("POST", "/api/r/mail-cafe/auth/forgot", { body: { identifier: "owner@cafe.example" } });
    assert.equal((await waitFor(() => mails(outbox)[0])).to, "owner@cafe.example");
    for (const email of ["", "   ", undefined]) {
      const none = await api("POST", "/api/restaurants", { body: body({ slug: "no-mail-cafe", username: "nomailer", email }) });
      assert.equal(none.status, 400, "email is required"); assert.equal(none.body.field, "email");
    }
  } finally { s.stop(); }
});

test("reset requests are rate limited per address", async () => {
  const s = await startServer(3267, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outboxOf() } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await api("POST", `${base}/auth/forgot`, { body: { identifier: "u" + i } })).status);
    assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429, 429]);
  } finally { s.stop(); }
});

test("the reset page is served for every restaurant", async () => {
  const s = await startServer(3268, { env: { SESSION_SECRET: SECRET } });
  try {
    const r = await fetch(`${s.base}/r/${DEMO}/reset`);
    assert.equal(r.status, 200); assert.match(await r.text(), /Choose a new password/);
    assert.equal((await fetch(`${s.base}/r/nowhere/reset`)).status, 404);
  } finally { s.stop(); }
});

/* ---- super admin: hashed password and authenticator code ---- */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32 = (buf) => { let bits = "", out = ""; for (const b of buf) bits += b.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
const totp = (key, step) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac("sha1", key).update(m).digest(), o = h[19] & 15; return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0"); };
const stepNow = () => Math.floor(Date.now() / 30e3);

test("super admin signs in with a password hash and an authenticator code", async () => {
  const key = crypto.randomBytes(20);
  const s = await startServer(3271, { env: { SESSION_SECRET: SECRET, SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD_HASH: hashSync("a-long-platform-pass"), SUPERADMIN_TOTP_SECRET: b32(key) } });
  try {
    const api = client(s.base), login = (body) => api("POST", "/api/superadmin/auth/login", { body });
    const base = { username: "owner", password: "a-long-platform-pass" };
    assert.equal((await login({ ...base, password: "wrong" })).status, 401);
    const ask = await login(base);
    assert.equal(ask.status, 401); assert.equal(ask.body.code, "TOTP_REQUIRED", "right password, so the code is asked for");
    assert.equal((await login({ username: "owner", password: "wrong" })).body.code, undefined, "a wrong password never reveals the code step");
    assert.equal((await login({ ...base, code: "000000" })).status, 401);
    assert.equal((await login({ ...base, code: "abcdef" })).status, 401);
    const code = totp(key, stepNow());
    const ok = await login({ ...base, code });
    assert.equal(ok.status, 200);
    assert.equal((await api("GET", "/api/superadmin/auth/me", { cookie: cookieOf(ok.cookie) })).body.role, "superadmin");
    assert.equal((await login({ ...base, code })).status, 401, "a code works once");
    const ov = await api("GET", "/api/superadmin/overview", { cookie: cookieOf(ok.cookie) });
    assert.equal(ov.status, 200);
    assert.equal(typeof ov.body.system.rssMb, "number", "the overview carries memory figures");
  } finally { s.stop(); }
});

test("super admin with only a hash (no second factor) and with the old plaintext variable both still work", async () => {
  const a = await startServer(3272, { env: { SESSION_SECRET: SECRET, SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD_HASH: hashSync("a-long-platform-pass") } });
  try {
    const api = client(a.base);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "nope" } })).status, 401);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "a-long-platform-pass" } })).status, 200);
  } finally { a.stop(); }
  const b = await startServer(3273, { env: { SESSION_SECRET: SECRET, SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD: "plain-platform-pass" } });
  try { assert.equal((await client(b.base)("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "plain-platform-pass" } })).status, 200); }
  finally { b.stop(); }
});

test("a malformed second-factor secret or password hash stops the server instead of weakening sign-in", async () => {
  for (const env of [{ SUPERADMIN_TOTP_SECRET: "not base32!" }, { SUPERADMIN_PASSWORD_HASH: "plaintext" }]) {
    const port = await freePort();
    const proc = spawn("node", ["server.js"], { env: { ...process.env, PORT: String(port), DATA_DIR: mkdtempSync(path.join(tmpdir(), "chopcue-bad-")), SUPERADMIN_USER: "owner", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; proc.stderr.on("data", (d) => { out += d; }); proc.stdout.on("data", (d) => { out += d; });
    const code = await new Promise((r) => { proc.on("exit", r); setTimeout(() => { proc.kill(); r("still running"); }, 8000); });
    assert.equal(code, 1, out); assert.match(out, /Refusing to start/);
  }
});

test("scripts/superadmin-setup.mjs makes a hash and a secret the server accepts", () => {
  const run = spawnSync("node", ["scripts/superadmin-setup.mjs"], { input: "a-long-platform-pass\n", encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const hash = run.stdout.match(/^SUPERADMIN_PASSWORD_HASH=(\S+)$/m)?.[1], secret = run.stdout.match(/^SUPERADMIN_TOTP_SECRET=([A-Z2-7]+)$/m)?.[1];
  assert.match(hash, /^scrypt\.[\w-]+\.[\w-]+$/, "no dollar sign in it, so Docker Compose cannot mangle it"); assert.equal(secret.length, 32);
  assert.equal(spawnSync("node", ["scripts/superadmin-setup.mjs"], { input: "short\n", encoding: "utf8" }).status, 1, "short passwords are refused");
  return (async () => {
    const s = await startServer(3276, { env: { SESSION_SECRET: SECRET, SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD_HASH: hash, SUPERADMIN_TOTP_SECRET: secret } });
    try {
      const key = Buffer.from(secret.split("").reduce((b, c) => b + B32.indexOf(c).toString(2).padStart(5, "0"), "").match(/.{8}/g).map((x) => parseInt(x, 2)));
      const r = await client(s.base)("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: "a-long-platform-pass", code: totp(key, stepNow()) } });
      assert.equal(r.status, 200);
    } finally { s.stop(); }
  })();
});

/* ---- super admin: password reset by email ---- */

const OLD_PW = "a-long-platform-pass", NEW_PW = "a-brand-new-platform-pass";
const saEnv = (outbox, extra = {}) => ({ SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outbox, SUPERADMIN_USER: "owner", SUPERADMIN_EMAIL: "ops@chopcue.example", SUPERADMIN_PASSWORD_HASH: hashSync(OLD_PW), ...extra });
const saLink = (mail) => tokenIn(mail);

test("super admin reset: off without SUPERADMIN_EMAIL, silent for a wrong username, rate limited for the right one", async () => {
  const off = await startServer(3293, { env: { SESSION_SECRET: SECRET, MAIL_OUTBOX_DIR: outboxOf(), SUPERADMIN_USER: "owner", SUPERADMIN_PASSWORD_HASH: hashSync(OLD_PW) } });
  try {
    const api = client(off.base);
    assert.equal((await api("GET", "/api/superadmin/auth/info")).body.passwordReset, false);
    const r = await api("POST", "/api/superadmin/auth/forgot", { body: { username: "owner" } });
    assert.equal(r.status, 200); assert.equal(r.body.enabled, false);
  } finally { off.stop(); }
  const outbox = outboxOf();
  const s = await startServer(3294, { env: saEnv(outbox) });
  try {
    const api = client(s.base), forgot = (username) => api("POST", "/api/superadmin/auth/forgot", { body: { username } });
    assert.equal((await api("GET", "/api/superadmin/auth/info")).body.passwordReset, true);
    assert.equal((await forgot("someone-else")).status, 200);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mails(outbox).length, 0, "a wrong username sends nothing");
    for (let i = 0; i < 3; i++) assert.equal((await forgot("owner")).status, 200);
    await waitFor(() => mails(outbox).length >= 3);
    assert.equal((await forgot("owner")).status, 200); // still the same reply
    await new Promise((r) => setTimeout(r, 300));
    const sent = mails(outbox);
    assert.equal(sent.length, 3, "three links an hour, no more");
    assert.equal(sent[0].to, "ops@chopcue.example");
    assert.match(sent[0].text, /\/superadmin\/reset#t=/);
    assert.equal(await (await fetch(`${s.base}/superadmin/reset`)).status, 200);
    assert.match(await (await fetch(`${s.base}/superadmin/reset`)).text(), /Choose a new password/);
  } finally { s.stop(); }
});

test("super admin reset with an authenticator: link plus code, single use, ends sessions, survives a restart, environment still wins", async () => {
  const key = crypto.randomBytes(20), outbox = outboxOf();
  const env = saEnv(outbox, { SUPERADMIN_TOTP_SECRET: b32(key) });
  const s = await startServer(3295, { env });
  try {
    const api = client(s.base), login = (password, code) => api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password, code } });
    await api("POST", "/api/superadmin/auth/forgot", { body: { username: "owner" } });
    const token = saLink(await waitFor(() => mails(outbox)[0]));
    assert.ok(token);
    const signedIn = await login(OLD_PW, totp(key, stepNow() - 1));
    assert.equal(signedIn.status, 200);
    const oldCookie = cookieOf(signedIn.cookie);
    const reset = (body) => api("POST", "/api/superadmin/auth/reset", { body: { token, ...body } });
    assert.equal((await api("POST", "/api/superadmin/auth/reset", { body: { token: "x.y", password: NEW_PW } })).body.code, "BAD_TOKEN");
    assert.equal((await reset({ password: "too-short" })).status, 400);
    assert.equal((await reset({ password: NEW_PW })).body.code, "TOTP_REQUIRED", "the link alone is not enough");
    assert.equal((await reset({ password: NEW_PW, code: "000000" })).body.code, "BAD_CODE");
    assert.equal((await reset({ password: NEW_PW, code: totp(key, stepNow()) })).status, 200);
    assert.equal((await reset({ password: "another-long-password", code: totp(key, stepNow() + 1) })).body.code, "BAD_TOKEN", "a link works once");
    assert.equal((await api("GET", "/api/superadmin/auth/me", { cookie: oldCookie })).status, 401, "the old session ended");
    assert.equal((await login(OLD_PW, totp(key, stepNow() + 1))).status, 401, "the old password is dead");
    const fresh = await login(NEW_PW, totp(key, stepNow() + 1));
    assert.equal(fresh.status, 200);
    assert.equal((await api("GET", "/api/superadmin/overview", { cookie: cookieOf(fresh.cookie) })).status, 200);
    const notice = await waitFor(() => mails(outbox).find((m) => /was changed/.test(m.subject)));
    assert.equal(notice.to, "ops@chopcue.example");
    const stored = readFileSync(path.join(s.dir, "platform.json"), "utf8");
    assert.ok(!stored.includes(NEW_PW), "only a hash is stored");
  } finally { s.stop(); }
  // Restart on the same data: the new password is still the one.
  const again = await startServer(3296, { env, dir: s.dir });
  try {
    const api = client(again.base);
    const body = (password) => ({ username: "owner", password, code: totp(key, stepNow()) }); // a new process: no code has been used yet
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: body(OLD_PW) })).status, 401);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: body(NEW_PW) })).status, 200);
  } finally { again.stop(); }
  // Putting a new hash in the environment is the way back in: it beats the stored one.
  const rotated = await startServer(3297, { env: { ...env, SUPERADMIN_PASSWORD_HASH: hashSync("operator-rotated-pass") }, dir: s.dir });
  try {
    const api = client(rotated.base);
    const body = (password) => ({ username: "owner", password, code: totp(key, stepNow()) });
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: body(NEW_PW) })).status, 401);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: body("operator-rotated-pass") })).status, 200);
  } finally { rotated.stop(); }
});

test("super admin reset without a second factor needs only the link", async () => {
  const outbox = outboxOf();
  const s = await startServer(3298, { env: saEnv(outbox) });
  try {
    const api = client(s.base);
    await api("POST", "/api/superadmin/auth/forgot", { body: { username: "owner" } });
    const token = saLink(await waitFor(() => mails(outbox)[0]));
    assert.equal((await api("POST", "/api/superadmin/auth/reset", { body: { token, password: NEW_PW } })).status, 200);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: OLD_PW } })).status, 401);
    assert.equal((await api("POST", "/api/superadmin/auth/login", { body: { username: "owner", password: NEW_PW } })).status, 200);
  } finally { s.stop(); }
});

test("a staff reset link does not work as a super admin link, or the other way round", async () => {
  const outbox = outboxOf();
  const s = await startServer(3299, { env: saEnv(outbox) });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    await api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email: "boss@diner.ng", currentPassword: "admin123" } });
    await settle(outbox);
    await api("POST", `${base}/auth/forgot`, { body: { identifier: "boss@diner.ng" } });
    const staffToken = tokenIn(await waitFor(() => mails(outbox)[0]));
    assert.equal((await api("POST", "/api/superadmin/auth/reset", { body: { token: staffToken, password: NEW_PW } })).body.code, "BAD_TOKEN");
    await api("POST", "/api/superadmin/auth/forgot", { body: { username: "owner" } });
    const saToken = tokenIn(await waitFor(() => mails(outbox)[1]));
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token: saToken, password: "fresh-password-1" } })).body.code, "BAD_TOKEN");
  } finally { s.stop(); }
});
