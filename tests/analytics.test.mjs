import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";
import { createAnalytics, dayOf, sourceOf, deviceOf } from "../analytics.js";

let srv, req, sa;
const SU = { username: "owner", password: "super-secret-1" };
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const VID = "a1b2c3d4e5f60718293a4b5c";
const beacon = async (body, ua = UA) => ({ status: (await fetch(srv.base + "/api/t", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain", "User-Agent": ua } })).status });

before(async () => {
  srv = await startServer(0, { env: { SUPERADMIN_USER: SU.username, SUPERADMIN_PASSWORD: SU.password, SESSION_SECRET: "test-secret" } });
  req = client(srv.base);
  sa = cookieOf((await req("POST", "/api/superadmin/auth/login", { body: SU })).cookie);
});
after(() => srv?.stop());

test("views and time are counted per page and shown to the super admin only", async () => {
  assert.equal((await beacon({ e: "v", p: "/pricing", vid: VID })).status, 204);
  assert.equal((await beacon({ e: "v", p: "/pricing", vid: "b".repeat(24), utm: "Instagram" })).status, 204);
  assert.equal((await beacon({ e: "t", p: "/pricing", vid: VID, d: 12 })).status, 204);
  assert.equal((await beacon({ e: "v", p: `/r/${REST}/guest?table=3&k=secret`, vid: VID })).status, 204); // query strings are refused
  assert.equal((await beacon({ e: "v", p: `/r/${REST}/guest`, vid: VID })).status, 204);
  const r = await req("GET", "/api/superadmin/analytics?days=7", { cookie: sa });
  assert.equal(r.status, 200);
  const pricing = r.body.pages.find((p) => p.path === "/pricing");
  assert.equal(pricing.views, 2); assert.equal(pricing.visitors, 2); assert.equal(pricing.secs, 12); assert.equal(pricing.avgSecs, 6);
  assert.equal(r.body.pages.find((p) => p.path === `/r/${REST}/guest`).views, 1);
  assert.equal(r.body.pages.some((p) => /secret|\?/.test(p.path)), false);
  assert.equal(r.body.totals.views, 3); assert.equal(r.body.totals.visitors, 2);
  assert.ok(r.body.sources.some((s) => s.source === "utm:instagram"));
  assert.equal(r.body.devices.mobile, 3);
  assert.equal(r.body.totals.activeNow, 2);
  assert.equal((await req("GET", "/api/superadmin/analytics?days=7&path=/pricing", { cookie: sa })).body.totals.views, 2);
  assert.equal((await req("GET", "/api/superadmin/analytics")).status, 401, "not public");
});

test("bots, unknown pages, bad ids and the super admin screen are not counted", async () => {
  await beacon({ e: "v", p: "/pricing", vid: "c".repeat(24) }, "Googlebot/2.1");
  await beacon({ e: "v", p: "/nope", vid: "d".repeat(24) });
  await beacon({ e: "v", p: "/r/not-a-restaurant", vid: "d".repeat(24) });
  await beacon({ e: "v", p: "/superadmin", vid: "d".repeat(24) });
  await beacon({ e: "v", p: "/pricing", vid: "not hex!" });
  const r = await req("GET", "/api/superadmin/analytics?days=1", { cookie: sa });
  assert.equal(r.body.totals.views, 3);
});

test("pages carry the tracking script, the super admin pages do not", async () => {
  const get = async (p) => (await fetch(srv.base + p)).text();
  assert.match(await get("/pricing"), /<script src="\/analytics\.js\?v=1" defer><\/script><\/body>/);
  assert.match(await get("/"), /analytics\.js/);
  assert.doesNotMatch(await get("/superadmin"), /analytics\.js/);
  const js = await fetch(srv.base + "/analytics.js");
  assert.equal(js.status, 200);
});

test("unit: counts survive a save and reload, uniques merge across days, time is clamped", async () => {
  let saved = null, t = Date.parse("2026-12-30T10:00:00Z");
  const mk = () => createAnalytics({ secret: "s", now: () => t, load: async () => saved && JSON.parse(saved), save: async (x) => { saved = x; } });
  const a = mk(); await a.init();
  a.view({ path: "/", vid: "v1".padEnd(16, "0"), source: "direct", device: "desktop", ua: "Mozilla/5.0" });
  a.time({ path: "/", vid: "v1".padEnd(16, "0"), secs: 500, ua: "Mozilla/5.0" }); // clamped to 60
  t += 86400e3;
  a.view({ path: "/", vid: "v1".padEnd(16, "0"), source: "direct", device: "desktop", ua: "Mozilla/5.0" });
  await a.flush();
  const b = mk(); await b.init();
  const r = b.report(7);
  assert.equal(r.totals.views, 2); assert.equal(r.totals.visitors, 1); assert.equal(r.totals.secs, 60);
  assert.equal(r.series.length, 7);
  assert.equal(dayOf(Date.parse("2026-12-30T23:30:00Z")), "2020-12-31".replace("2020", "2026"), "Lagos day rolls at 23:00 UTC");
  assert.equal(sourceOf("", "www.Google.com"), "google.com");
  assert.equal(sourceOf("", "chopcue.com.ng", ["chopcue.com.ng"]), "direct");
  assert.equal(deviceOf("Mozilla/5.0 (iPad; CPU OS 17)"), "tablet");
});
