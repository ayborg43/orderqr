import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, DEMO } from "./helpers.mjs";

/* Addresses that can never receive mail are refused at sign-up and when a manager changes their email, so the server
   does not send mail that is certain to bounce (bounces damage the domain's reputation with mail providers). */
const BAD = ["a@example.com", "A@Example.COM", "a@mail.example.com", "a@example.net", "a@example.org", "a@shop.example.org", "a@host.invalid", "a@box.localhost", "a@printer.local"];
const GOOD = ["a@myexample.com", "a@example.com.ng", "a@gmail.com", "a@notexample.org", "a@cafe.ng"];

test("sign-up refuses made-up email addresses and accepts real-looking ones", async () => {
  const s = await startServer(3345, { env: { SESSION_SECRET: "made-up-email-test-secret-made-up", SIGNUP_PER_HOUR: "50" } });
  try {
    const api = client(s.base);
    const signup = (n, email) => api("POST", "/api/restaurants", { body: { name: `Place ${n}`, slug: `place-${n}`, username: `mgr${n}`, password: "password123", email, tables: 3 } });
    for (const [i, e] of BAD.entries()) {
      const r = await signup(`b${i}`, e);
      assert.equal(r.status, 400, e); assert.equal(r.body.field, "email", e); assert.match(r.body.error, /real email address/, e);
    }
    for (const [i, e] of GOOD.entries()) assert.equal((await signup(`g${i}`, e)).status, 201, e);
    assert.equal((await api("GET", "/api/r/place-b0/")).status, 404, "a refused sign-up creates nothing");
  } finally { s.stop(); }
});

test("a manager cannot change their account email to a made-up address", async () => {
  const s = await startServer(3346, { env: { SESSION_SECRET: "made-up-email-test-secret-made-up" } });
  try {
    const api = client(s.base), base = `/api/r/${DEMO}`;
    const patch = (email) => api("PATCH", `${base}/account`, { cookie: s.cookie, body: { email, currentPassword: "admin123" } });
    for (const e of ["x@example.com", "x@sub.example.net"]) { const r = await patch(e); assert.equal(r.status, 400, e); assert.equal(r.body.field, "email"); }
    assert.equal((await patch("real@cafe.ng")).status, 200);
    assert.equal((await api("GET", `${base}/account`, { cookie: s.cookie })).body.email, "real@cafe.ng", "a refused change leaves the saved email alone");
  } finally { s.stop(); }
});
