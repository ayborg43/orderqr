import { test } from "node:test";
import assert from "node:assert/strict";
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

