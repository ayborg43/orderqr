import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { startServer, client, DEMO } from "./helpers.mjs";

/* Password reset end to end over a real SMTP conversation (not the MAIL_OUTBOX_DIR shortcut): a tiny in-process
   SMTP catcher requires AUTH, records each message, and the test follows the emailed link like a manager would. */
function smtpCatcher({ user, pass }) {
  const messages = [], authFailures = [];
  const server = net.createServer((sock) => {
    let this_user = "", buf = "", data = null, authStep = null, from = "", rcpt = [], authed = false;
    const send = (l) => sock.write(l + "\r\n");
    send("220 catcher ESMTP");
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      for (let i; (i = buf.indexOf("\r\n")) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data !== null) {
          if (line === ".") { messages.push({ from, to: rcpt, raw: data.join("\r\n") }); data = null; send("250 queued"); }
          else data.push(line.startsWith("..") ? line.slice(1) : line);
        } else if (authStep === "user") { authStep = "pass"; send("334 " + Buffer.from("Password:").toString("base64")); this_user = Buffer.from(line, "base64").toString(); }
        else if (authStep === "pass") {
          authStep = null; const ok = this_user === user && Buffer.from(line, "base64").toString() === pass;
          if (ok) { authed = true; send("235 ok"); } else { authFailures.push(this_user); send("535 bad credentials"); }
        } else if (/^EHLO/i.test(line)) { sock.write("250-catcher\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n"); }
        else if (/^HELO/i.test(line)) send("250 catcher");
        else if (/^AUTH PLAIN/i.test(line)) {
          const [, u, p] = Buffer.from(line.split(" ")[2] || "", "base64").toString().split("\0");
          if (u === user && p === pass) { authed = true; send("235 ok"); } else { authFailures.push(u); send("535 bad credentials"); }
        } else if (/^AUTH LOGIN/i.test(line)) { authStep = "user"; send("334 " + Buffer.from("Username:").toString("base64")); }
        else if (/^MAIL FROM:/i.test(line)) { if (!authed) send("530 auth required"); else { from = line.slice(10); rcpt = []; send("250 ok"); } }
        else if (/^RCPT TO:/i.test(line)) { rcpt.push(line.slice(8)); send("250 ok"); }
        else if (/^DATA/i.test(line)) { data = []; send("354 go"); }
        else if (/^QUIT/i.test(line)) { send("221 bye"); sock.end(); }
        else send("250 ok");
      }
    });
    sock.on("error", () => {});
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ port: server.address().port, messages, authFailures, close: () => server.close() })));
}
// Undo MIME quoted-printable soft line breaks and =XX escapes so the emailed link can be read back.
const qp = (s) => s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const bodyOf = (raw) => qp(raw.split(/\r\n\r\n/).slice(1).join("\r\n\r\n"));
const headerOf = (raw, name) => (raw.match(new RegExp(`^${name}:\\s*(.*)$`, "im")) || [])[1] || "";
const notWelcome = (list) => list.filter((m) => !/Welcome to ChopCue/.test(headerOf(m.raw, "Subject"))); // sign-up welcome mails are tested in welcome.test.mjs
const waitFor = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 50)); } };

test("password reset over real SMTP (AUTH, URL-encoded password): link works once, notice follows", async () => {
  const smtp = await smtpCatcher({ user: "mailer@chopcue.test", pass: "p@ss:w/rd$1" });
  const smtpUrl = `smtp://${encodeURIComponent("mailer@chopcue.test")}:${encodeURIComponent("p@ss:w/rd$1")}@127.0.0.1:${smtp.port}`;
  const s = await startServer(3311, { env: { SESSION_SECRET: "smtp-test-secret-smtp-test-secret", SMTP_URL: smtpUrl, PUBLIC_BASE_URL: "https://chopcue.com.ng" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    assert.equal((await api("GET", `${base}/`)).body.passwordReset, true, "SMTP_URL turns the feature on");
    assert.equal((await api("POST", `${base}/auth/forgot`, { body: { identifier: "admin" } })).status, 200);

    const mail = await waitFor(() => notWelcome(smtp.messages)[0]);
    assert.ok(mail, `a message reached the SMTP server (auth failures: ${smtp.authFailures.length})`);
    assert.equal(smtp.authFailures.length, 0, "credentials from SMTP_URL were decoded correctly");
    assert.match(mail.to.join(), /admin@test\.example/);
    assert.match(headerOf(mail.raw, "From"), /ChopCue/);
    assert.match(headerOf(mail.raw, "From"), /no-reply@chopcue\.com\.ng/);
    assert.match(headerOf(mail.raw, "Subject"), /Reset your Test Restaurant password/);
    const link = (bodyOf(mail.raw).match(/https:\/\/chopcue\.com\.ng\/r\/test-restaurant\/reset#t=[\w.%-]+/) || [])[0];
    assert.ok(link, "the email holds a link on the public base URL, token after #");
    const token = decodeURIComponent(link.split("#t=")[1]);

    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token, password: "brand-new-pass-1" } })).status, 200);
    assert.equal((await api("POST", `${base}/auth/reset`, { body: { token, password: "another-pass-22" } })).status, 400, "single use");
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "admin123" } })).status, 401);
    assert.equal((await api("POST", `${base}/auth/login`, { body: { username: "admin", password: "brand-new-pass-1" } })).status, 200);

    const notice = await waitFor(() => notWelcome(smtp.messages)[1]);
    assert.ok(notice, "a 'password was changed' notice was mailed");
    assert.match(headerOf(notice.raw, "Subject"), /password was changed/);
  } finally { s.stop(); smtp.close(); }
});

test("a rejected SMTP login does not leak to the guest and the reply stays the same", async () => {
  const smtp = await smtpCatcher({ user: "right", pass: "right" });
  const s = await startServer(3312, { env: { SESSION_SECRET: "smtp-test-secret-smtp-test-secret", SMTP_URL: `smtp://wrong:wrong@127.0.0.1:${smtp.port}`, PUBLIC_BASE_URL: "https://chopcue.com.ng" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const real = await api("POST", `${base}/auth/forgot`, { body: { identifier: "admin" } });
    const ghost = await api("POST", `${base}/auth/forgot`, { body: { identifier: "nobody" } });
    assert.deepEqual([real.status, real.body], [ghost.status, ghost.body]);
    await waitFor(() => smtp.authFailures.length, 2000);
    assert.equal(smtp.messages.length, 0, "nothing was delivered with bad credentials");
  } finally { s.stop(); smtp.close(); }
});
