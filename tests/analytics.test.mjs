import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

let srv, req, sa;
const SA = { username: "owner", password: "super-secret-1" };
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const id = (c) => c.repeat(12);
const beacon = (body, ua = UA) => fetch(`${srv.base}/api/t`, { method: "POST", headers: { "Content-Type": "text/plain", "User-Agent": ua }, body: JSON.stringify(body) });
const report = async (q = "") => (await req("GET", `/api/superadmin/analytics${q}`, { cookie: sa })).body;

before(async () => {
  srv = await startServer(0, { env: { SUPERADMIN_USER: SA.username, SUPERADMIN_PASSWORD: SA.password, SESSION_SECRET: "test-secret" } });
  req = client(srv.base);
  sa = cookieOf((await req("POST", "/api/superadmin/auth/login", { body: SA })).cookie);
});
after(() => srv?.stop());

test("only the super admin can read the statistics", async () => {
  assert.equal((await req("GET", "/api/superadmin/analytics")).status, 401);
  const staff = await req("POST", `/api/r/${REST}/auth/login`, { body: { username: "admin", password: "admin123" } });
  assert.equal((await req("GET", "/api/superadmin/analytics", { cookie: cookieOf(staff.cookie) })).status, 401);
});

test("visits and time are counted per page, once per page view", async () => {
  const v = id("a"), s = id("b");
  for (const [pid, path] of [[id("c"), "/pricing"], [id("d"), "/pricing?x=1#y"], [id("e"), `/r/${REST}/admin`]]) {
    assert.equal((await beacon({ t: "v", pid, vid: v, sid: s, path, ref: "https://www.google.com/search?q=x", src: pid === id("d") ? "Instagram" : "", ms: 0 })).status, 204);
  }
  await beacon({ t: "v", pid: id("c"), vid: v, sid: s, path: "/pricing", ms: 0 }); // same view again: not double counted
  await beacon({ t: "p", pid: id("c"), vid: v, sid: s, ms: 41000 });
  await beacon({ t: "p", pid: id("c"), vid: v, sid: s, ms: 12000 }); // time never goes backwards
  await beacon({ t: "p", pid: id("d"), vid: v, sid: s, ms: 9999999999 }); // capped at 30 minutes
  const r = await report("?days=30");
  const pr = r.pages.find((p) => p.path === "/pricing");
  assert.equal(pr.views, 2); assert.equal(pr.visitors, 1);
  assert.equal(pr.timeMs, 41000 + 30 * 60 * 1000);
  assert.equal(r.totals.views, 3); assert.equal(r.totals.sessions, 1);
  assert.ok(r.restaurants.some((x) => x.slug === REST && x.views === 1));
  assert.ok(r.referrers.some((x) => x.ref === "google.com") && r.referrers.some((x) => x.ref === "utm:instagram"));
  assert.deepEqual(r.devices.map((d) => d.device), ["mobile"]);
  assert.ok(r.daily.length === 1 && r.daily[0].views === 3);
  const one = await report("?page=/pricing");
  assert.equal(one.totals.views, 2); assert.equal(one.page, "/pricing");
});

test("junk, bots, unknown pages, the super admin and bad ids are not counted", async () => {
  const before_ = (await report()).totals.views;
  const ok = { t: "v", vid: id("f"), sid: id("g") };
  await beacon({ ...ok, pid: id("h"), path: "/nope-not-a-page" });
  await beacon({ ...ok, pid: id("i"), path: "/r/no-such-restaurant/admin" });
  await beacon({ ...ok, pid: id("j"), path: "/superadmin" });
  await beacon({ ...ok, pid: id("k"), path: "/pricing" }, "Googlebot/2.1");
  await beacon({ ...ok, pid: "x", path: "/pricing" });
  await beacon({ ...ok, pid: id("l"), path: "/pricing" }, "");
  assert.equal((await beacon("not json")).status, 204);
  assert.equal((await report()).totals.views, before_);
});

test("pages carry the stats script, the super admin pages do not, and the dashboard page is served", async () => {
  const home = await (await fetch(`${srv.base}/`)).text();
  assert.match(home, /<script src="\/t\.js\?v=1" defer><\/script><\/body>/);
  assert.doesNotMatch(await (await fetch(`${srv.base}/superadmin`)).text(), /t\.js/);
  const dash = await fetch(`${srv.base}/superadmin/analytics`);
  assert.equal(dash.status, 200); assert.doesNotMatch(await dash.text(), /t\.js\?v/);
  assert.equal((await fetch(`${srv.base}/t.js`)).status, 200);
});

test("CSV export lists every page", async () => {
  const r = await fetch(`${srv.base}/api/superadmin/analytics?format=csv&days=7`, { headers: { Cookie: sa } });
  assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /text\/csv/);
  assert.match(await r.text(), /"\/pricing",2,1,/);
});
