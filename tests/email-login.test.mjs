// Manager sign-in by email, without the business address: POST /api/auth/email-login
import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

const post = (port, p, body) => fetch(`http://localhost:${port}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const make = (port, slug, username, email, password) => post(port, "/api/restaurants", { name: slug, slug, username, password, email, tables: 3 });

test("email login: one match signs in, wrong password and unknown email look alike, kitchen cannot use it", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    // startServer already created the default restaurant for admin@test.example / admin123
    const ok = await post(s.port, "/api/auth/email-login", { email: " Admin@Test.example ", password: "admin123" });
    assert.equal(ok.status, 200);
    const d = await ok.json();
    assert.equal(d.role, "manager");
    assert.equal(d.next, `/r/${d.slug}/admin`);
    const cookie = ok.headers.getSetCookie().find((c) => c.startsWith(`qr_staff_${d.slug}=`));
    assert.ok(cookie, "session cookie set");
    const me = await fetch(`http://localhost:${s.port}/api/r/${d.slug}/auth/me`, { headers: { cookie: cookie.split(";")[0] } });
    assert.equal(me.status, 200);

    const bad = await post(s.port, "/api/auth/email-login", { email: "admin@test.example", password: "nope-nope" });
    const none = await post(s.port, "/api/auth/email-login", { email: "nobody@test.example", password: "admin123" });
    assert.equal(bad.status, 401); assert.equal(none.status, 401);
    assert.deepEqual(await bad.json(), await none.json());
    assert.equal((await post(s.port, "/api/auth/email-login", { email: "kitchen", password: "kitchen123" })).status, 401);
    assert.equal((await post(s.port, "/api/auth/email-login", {})).status, 401);
  } finally { s.stop(); }
});

test("email login: same email in two businesses asks which one, and only after the password fits", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    assert.equal((await make(s.port, "two-a", "owner-a", "twin@test.example", "password-aaa")).status, 201);
    assert.equal((await make(s.port, "two-b", "owner-b", "twin@test.example", "password-aaa")).status, 201);
    assert.equal((await make(s.port, "two-c", "owner-c", "twin@test.example", "password-ccc")).status, 201);
    const r = await post(s.port, "/api/auth/email-login", { email: "twin@test.example", password: "password-aaa" });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.deepEqual(d.choose.map((c) => c.slug).sort(), ["two-a", "two-b"]);
    assert.equal(r.headers.getSetCookie().length, 0, "no session until a business is chosen");
    const pick = await post(s.port, "/api/auth/email-login", { email: "twin@test.example", password: "password-aaa", slug: "two-b" });
    assert.equal(pick.status, 200);
    assert.equal((await pick.json()).slug, "two-b");
    // a password that fits only one of them signs straight in
    const one = await (await post(s.port, "/api/auth/email-login", { email: "twin@test.example", password: "password-ccc" })).json();
    assert.equal(one.slug, "two-c");
    // a chosen business must still match the password
    assert.equal((await post(s.port, "/api/auth/email-login", { email: "twin@test.example", password: "password-ccc", slug: "two-a" })).status, 401);
  } finally { s.stop(); }
});

test("email login: repeated wrong passwords are throttled", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    let last;
    for (let i = 0; i < 9; i++) last = await post(s.port, "/api/auth/email-login", { email: "admin@test.example", password: "wrong-pass-" + i });
    assert.equal(last.status, 429);
  } finally { s.stop(); }
});

test("email forgot-password: same quiet answer for known and unknown emails", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const a = await post(s.port, "/api/auth/email-forgot", { email: "admin@test.example" });
    const b = await post(s.port, "/api/auth/email-forgot", { email: "nobody@test.example" });
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    assert.deepEqual(await a.json(), await b.json());
  } finally { s.stop(); }
});
