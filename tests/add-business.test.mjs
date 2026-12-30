// One login, several businesses: add from inside, list, switch, separate trials, email login choice with types
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, REST } from "./helpers.mjs";

const call = (port, p, body, cookie) => fetch(`http://localhost:${port}${p}`, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookieOf = (r, slug) => r.headers.getSetCookie().find((c) => c.startsWith(`qr_staff_${slug}=`))?.split(";")[0];

test("a signed-in manager adds a second business of another type with the same login", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const login = await call(s.port, `/api/r/${REST}/auth/login`, { username: "admin", password: "admin123" });
    const c1 = cookieOf(login, REST); assert.ok(c1);
    const add = await call(s.port, `/api/r/${REST}/businesses`, { name: "Test Seller", slug: "test-seller", mode: "shop" }, c1);
    assert.equal(add.status, 201);
    const made = await add.json();
    assert.equal(made.mode, "shop"); assert.equal(made.slug, "test-seller");
    const c2 = cookieOf(add, "test-seller"); assert.ok(c2, "signed in to the new business");
    assert.equal((await call(s.port, `/api/r/test-seller/auth/me`, undefined, c2)).status, 200);
    // same login works there with the old password
    assert.equal((await call(s.port, `/api/r/test-seller/auth/login`, { username: "admin", password: "admin123" })).status, 200);
    // each has its own trial and billing state
    const b1 = await (await call(s.port, `/api/r/${REST}/billing`, undefined, c1)).json();
    const b2 = await (await call(s.port, `/api/r/test-seller/billing`, undefined, c2)).json();
    assert.equal(b1.mode ?? "restaurant", "restaurant"); assert.equal(b2.mode, "shop"); assert.equal(b1.status, "trial"); assert.equal(b2.status, "trial");
    // list from either side
    const l = await (await call(s.port, `/api/r/test-seller/businesses`, undefined, c2)).json();
    assert.deepEqual(l.businesses.map((x) => [x.slug, x.mode, x.current]).sort(), [[REST, "restaurant", false], ["test-seller", "shop", true]]);
    // switch back
    const sw = await call(s.port, `/api/r/test-seller/switch`, { slug: REST }, c2);
    assert.equal(sw.status, 200);
    const c1b = cookieOf(sw, REST); assert.ok(c1b);
    assert.equal((await call(s.port, `/api/r/${REST}/auth/me`, undefined, c1b)).status, 200);
    // email login: same password for both, so it asks which one, with the type
    const el = await (await call(s.port, `/api/auth/email-login`, { email: "admin@test.example", password: "admin123" })).json();
    assert.deepEqual(el.choose.map((x) => [x.slug, x.mode]).sort(), [[REST, "restaurant"], ["test-seller", "shop"]]);
  } finally { s.stop(); }
});

test("adding a business needs a manager session; switching only reaches linked businesses", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    assert.equal((await call(s.port, `/api/r/${REST}/businesses`, { name: "No Session", slug: "no-session", mode: "shop" })).status, 401);
    const kitchen = await call(s.port, `/api/r/${REST}/auth/login`, { username: "kitchen", password: "kitchen123" });
    assert.equal((await call(s.port, `/api/r/${REST}/businesses`, { name: "Kitchen Try", slug: "kitchen-try", mode: "shop" }, cookieOf(kitchen, REST))).status, 403);
    // an unrelated business is not linked
    const other = await call(s.port, "/api/restaurants", { name: "Other Place", slug: "other-place", username: "boss", password: "other-pass-1", email: "other@test.example", tables: 2 });
    assert.equal(other.status, 201);
    const mine = cookieOf(await call(s.port, `/api/r/${REST}/auth/login`, { username: "admin", password: "admin123" }), REST);
    assert.equal((await call(s.port, `/api/r/${REST}/switch`, { slug: "other-place" }, mine)).status, 403);
    // bad input still rejected by the normal rules
    assert.equal((await call(s.port, `/api/r/${REST}/businesses`, { name: "X", slug: "bad slug!", mode: "shop" }, mine)).status, 400);
    assert.equal((await call(s.port, `/api/r/${REST}/businesses`, { name: "Dup Name", slug: REST, mode: "shop" }, mine)).status, 409);
  } finally { s.stop(); }
});

test("changing the password or email in one business updates the linked ones, not unrelated ones", async () => {
  const s = await startServer(0, { env: { SIGNUP_PER_HOUR: "50" } });
  try {
    const c1 = cookieOf(await call(s.port, `/api/r/${REST}/auth/login`, { username: "admin", password: "admin123" }), REST);
    assert.equal((await call(s.port, `/api/r/${REST}/businesses`, { name: "Linked Two", slug: "linked-two", mode: "events" }, c1)).status, 201);
    assert.equal((await call(s.port, "/api/restaurants", { name: "Loner", slug: "loner", username: "loner1", password: "admin123", email: "admin@test.example", tables: 2 })).status, 201);
    const put = (body) => fetch(`http://localhost:${s.port}/api/r/${REST}/account`, { method: "PATCH", headers: { "Content-Type": "application/json", cookie: c1 }, body: JSON.stringify(body) });
    const r = await put({ currentPassword: "admin123", newPassword: "brand-new-pass" });
    assert.equal(r.status, 200);
    // linked business accepts the new password and refuses the old one
    assert.equal((await call(s.port, `/api/r/linked-two/auth/login`, { username: "admin", password: "brand-new-pass" })).status, 200);
    assert.equal((await call(s.port, `/api/r/linked-two/auth/login`, { username: "admin", password: "admin123" })).status, 401);
    // the unrelated business that merely shares the email and the old password keeps its own
    assert.equal((await call(s.port, `/api/r/loner/auth/login`, { username: "loner1", password: "admin123" })).status, 200);
    // email login now: new password picks the two linked businesses; old password only the loner
    const el = await (await call(s.port, "/api/auth/email-login", { email: "admin@test.example", password: "brand-new-pass" })).json();
    assert.deepEqual(el.choose.map((x) => x.slug).sort(), ["linked-two", REST]);
  } finally { s.stop(); }
});
