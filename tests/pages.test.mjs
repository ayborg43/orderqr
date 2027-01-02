// Regression tests for the marketing pages served off the bare path.
//
// Why: bare paths on the Node server are decided by a hardcoded allow-list in
// serveStatic() (server.js), not by checking that the file exists. Adding a page
// to public/ is not enough; without its arm the path 404s. /pricing was 404 on
// the live site for exactly that reason.
//
// Run:  npm test   (this file is in the main test suite; it is static and needs no database)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startServer } from "./helpers.mjs";

const pub = (f) => new URL(`../public/${f}`, import.meta.url);
let srv;

before(async () => { srv = await startServer(3255); });
after(() => srv?.stop());

test("/pricing is served, and it is public/pricing.html itself", async () => {
  const r = await fetch(`${srv.base}/pricing`, { redirect: "manual" });
  assert.equal(r.status, 200, "/pricing must not 404 (server.js allow-list arm missing?)");
  assert.match(r.headers.get("content-type") || "", /text\/html/);
  const served = (await r.text()).replace('<script src="/analytics.js?v=1" defer></script></body>', "</body>"); // the server adds the visit counter
  const onDisk = readFileSync(pub("pricing.html"), "utf8");
  assert.equal(served, onDisk, "/pricing must serve public/pricing.html (plus only the analytics script)");
});

// Owner decision: each business shows its own plans, so the homepage has no link to /pricing.
test("the homepage has no /pricing link and points to each business's own plans", () => {
  const html = readFileSync(pub("index.html"), "utf8");
  assert.doesNotMatch(html, /href="\/pricing/);
  for (const page of ["restaurants", "share-a-menu", "events"]) {
    assert.ok(html.includes(`href="/${page}#plans"`), `homepage must link to /${page}#plans`);
    assert.match(readFileSync(pub(`${page}.html`), "utf8"), /<section id="plans"/);
  }
});

test("every internal page link on the homepage resolves", async () => {
  const html = readFileSync(pub("index.html"), "utf8");
  const paths = [...new Set([...html.matchAll(/href="(\/[a-z0-9][a-z0-9/-]*)"/g)].map((m) => m[1]))];
  assert.ok(paths.length > 0, "no internal links found in index.html");
  const bad = [];
  for (const p of paths) {
    const r = await fetch(srv.base + p, { redirect: "manual" });
    if (r.status >= 400) bad.push(`${p} -> ${r.status}`);
  }
  assert.deepEqual(bad, [], "dead internal links on the homepage");
});

// Load the marketing config (public/site.js) in a sandbox so the tests see the real object.
const loadSite = () => {
  const src = readFileSync(pub("site.js"), "utf8");
  const win = {};
  const doc = { readyState: "complete", getElementById: () => null, querySelectorAll: () => [], addEventListener() {} };
  new Function("window", "document", src)(win, doc);
  return win.CHOPCUE;
};

test("site.js is the single source of plans: Free, Starter, Standard and Large, in Naira", () => {
  const site = loadSite();
  assert.equal(site.brand, "ChopCue");
  assert.equal(site.domain, "chopcue.com.ng");
  assert.equal(site.currency, "₦");
  assert.deepEqual(site.plans.map((p) => p.id), ["free", "starter", "standard", "large"]);
  for (const p of site.plans) {
    // a positive whole Naira amount, and a yearly price of 10 months
    assert.ok(Number.isInteger(p.price) && p.price >= 0 && (p.id === "free" || p.price > 0), `${p.id}: price must be a whole Naira amount (0 only for free)`);
    assert.equal(p.yearly, p.price * 10, `${p.id}: yearly is 10 months`);
  }
  assert.ok(/^\d{0,15}$/.test(site.whatsapp.number), "whatsapp.number must be digits only (no +, spaces or dashes)");
});

test("pricing and landing pages load site.js and have a #plans mount; pricing has the demo and WhatsApp buttons", () => {
  for (const f of ["pricing.html"]) {
    const html = readFileSync(pub(f), "utf8");
    assert.match(html, /<script src="\/site\.js\?v=\d+" defer><\/script>/, `${f}: site.js not loaded`);
    assert.match(html, /id="plans"/, `${f}: no #plans mount`);
    assert.match(html, f === "index.html" ? /data-demo/ : /data-wa="demo"/, `${f}: no Book a demo button`);
    assert.match(html, /data-wa="help"/, `${f}: no WhatsApp button`);
  }
  const home = readFileSync(pub("restaurants.html"), "utf8");
  assert.match(home, /Book a demo/);
  assert.match(readFileSync(pub("index.html"), "utf8"), /<script src="\/site\.js\?v=\d+" defer><\/script>/);
});

test("site.js is served as JavaScript", async () => {
  const r = await fetch(`${srv.base}/site.js`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") || "", /javascript/);
});

test("no page mentions the old names or hosts", () => {
  for (const f of ["index", "pricing", "signup", "login", "terms", "privacy", "guest", "admin", "kitchen", "restaurant", "reset", "superadmin", "superadmin-reset"]) {
    const html = readFileSync(pub(`${f}.html`), "utf8");
    assert.doesNotMatch(html, /chopdesk|orderqr|propertypadi|azelacloud/i, `${f}.html still has an old name or host`);
  }
});

// F5: one place for contact details. A value set in site.js (or /api/platform support) must show on every "contact ChopCue" spot.
function fakeEl(attrs) {
  const el = { dataset: attrs, hidden: false, textContent: "", href: "", children: [], replaceChildren(...c) { this.children = c; }, setAttribute() {} };
  return el;
}
const runSiteWith = (patch) => {
  let src = readFileSync(pub("site.js"), "utf8");
  src = src.replace(/email: '[^']*'/, `email: '${patch.email || ""}'`).replace(/number: '[^']*'/, `number: '${patch.number || ""}'`);
  const legal = fakeEl({ legal: "email" }), wa = fakeEl({ wa: "help" }), demo = fakeEl({ demo: "" });
  const doc = {
    readyState: "complete", getElementById: () => null, addEventListener() {}, createElement: () => fakeEl({}),
    querySelectorAll: (q) => (q === "[data-legal]" ? [legal] : q === "[data-wa]" ? [wa] : q === "[data-demo]" ? [demo] : []),
  };
  new Function("window", "document", "fetch", src)({}, doc, undefined);
  return { legal, wa, demo };
};

test("contact details: empty values hide the WhatsApp link and never invent a contact", () => {
  const { legal, wa, demo } = runSiteWith({});
  assert.equal(wa.hidden, true);
  assert.equal(demo.href, "/demo.html");
  assert.match(legal.textContent, /contact details shown on chopcue\.com\.ng/);
});

test("contact details: a value set in site.js appears in the legal pages and WhatsApp links", () => {
  const a = runSiteWith({ email: "help@example.test" });
  assert.equal(a.legal.children[0].href, "mailto:help@example.test");
  const b = runSiteWith({ number: "2348000000000" });
  assert.equal(b.wa.hidden, false);
  assert.match(b.wa.href, /^https:\/\/wa\.me\/2348000000000\?text=/);
  assert.match(b.demo.href, /^https:\/\/wa\.me\/2348000000000/);
});

test("contact details: pages that say 'contact ChopCue' load site.js and use UI.supportHtml", () => {
  const billing = readFileSync(pub("billing.html"), "utf8");
  assert.match(billing, /<script src="\/site\.js"><\/script>/);
  assert.match(billing, /UI\.supportHtml/);
  assert.doesNotMatch(billing, /fail\('Online payment is not switched on yet\. Please contact ChopCue to pay\.'\)/);
  for (const f of ["login.html", "signup.html"]) assert.match(readFileSync(pub(f), "utf8"), /supportHtml/, f);
  const ui = readFileSync(pub("ui.js"), "utf8");
  assert.match(ui, /cfg\.email/); assert.match(ui, /cfg\.whatsapp/);
  const site = readFileSync(pub("site.js"), "utf8");
  assert.match(site, /\/api\/platform/);
});

// Brand: every logo/icon file a page or the manifest points at must exist, and the logo img has alt text and a size.
test("brand files referenced by pages and the manifest exist; logo images have alt and size", async () => {
  const { existsSync, readdirSync } = await import("node:fs");
  const files = new Set(["manifest.json", ...readdirSync(new URL("../public", import.meta.url)).filter((f) => f.endsWith(".html"))]);
  const missing = [];
  for (const f of files) {
    const src = readFileSync(pub(f), "utf8");
    for (const m of src.matchAll(/(?:src|href)="(\/(?:brand|icons)\/[^"?#]+|\/apple-touch-icon\.png|\/favicon\.svg)/g)) if (!existsSync(pub(m[1].slice(1)))) missing.push(`${f}: ${m[1]}`);
    for (const m of src.matchAll(/"src":\s*"(\/icons\/[^"]+)"/g)) if (!existsSync(pub(m[1].slice(1)))) missing.push(`${f}: ${m[1]}`);
    for (const m of src.matchAll(/<img class="n-logo__img"[^>]*>/g)) assert.match(m[0], /alt="ChopCue" width="\d+" height="\d+"/, f);
  }
  assert.deepEqual(missing, []);
});

// F11/S1: page text per billing status. Never tell the owner to "pick a plan" while online payment is closed.
const grabFn = (file, name) => {
  const src = readFileSync(pub(file), "utf8");
  const i = src.indexOf(`function ${name}(`);
  let d = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) { if (src[k] === "{") d++; else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1); }
  throw new Error(name + " not found");
};
test("billing page: pilot status has its own text, and no 'pick a plan' while payments are closed", () => {
  const days = (n) => n + " days", day = (x) => String(x);
  const view = new Function("days", "day", `${grabFn("billing.html", "view")}; return view;`)(days, day);
  const pilot = view({ status: "pilot", paymentsOpen: false });
  assert.match(pilot.h, /free trial has ended/i);
  assert.match(pilot.p, /Guest ordering stays on while online payment is being set up/);
  assert.equal(pilot.contact, true);
  const closed = view({ status: "trial", daysLeft: 5, endsAt: "x", tableLimit: 30, paymentsOpen: false });
  assert.doesNotMatch(closed.p, /Pick a plan/);
  const open = view({ status: "trial", daysLeft: 5, endsAt: "x", tableLimit: 30, paymentsOpen: true });
  assert.match(open.p, /Pick a plan/);
  assert.match(readFileSync(pub("billing.html"), "utf8"), /pilot: \['Free trial ended'/);
});
test("admin banner: pilot and closed-payment trial texts", () => {
  const banner = new Function("esc", "icon", "UI", "dayWord", "dayLong", `${grabFn("admin.html", "billBanner")}; return billBanner;`)((s) => s, () => "", { rid: "r" }, (n) => n + " days", (x) => x);
  assert.match(banner({ status: "pilot", paymentsOpen: false }), /free trial has ended.*Guest ordering stays on/s);
  const t = banner({ status: "trial", daysLeft: 3, paymentsOpen: false });
  assert.doesNotMatch(t, /Pick a plan|Choose a plan/);
  assert.match(banner({ status: "trial", daysLeft: 3, paymentsOpen: true }), /Pick a plan/);
});

test("billing wording with payments open: ordering is only 'paused' when the account is really locked", () => {
  const days = (n) => n + " days", day = (x) => String(x);
  const view = new Function("days", "day", `${grabFn("billing.html", "view")}; return view;`)(days, day);
  const banner = new Function("esc", "icon", "UI", "dayWord", "dayLong", `${grabFn("admin.html", "billBanner")}; return billBanner;`)((s) => s, () => "", { rid: "r" }, (n) => n + " days", (x) => x);
  const base = { paymentsOpen: true, endsAt: "e", graceEndsAt: "g", dataKeptUntil: "k", tableLimit: 30 };
  // trial just ended, grace running: still ordering, told what to do
  const grace = view({ ...base, status: "grace" });
  assert.doesNotMatch(grace.h + grace.p, /paused/i); assert.match(grace.p, /Pick a plan/);
  assert.doesNotMatch(banner({ ...base, status: "grace" }), /ordering is paused/i);
  // a notice period is not a lock
  const notice = view({ ...base, status: "notice", daysLeft: 4 });
  assert.doesNotMatch(notice.h + notice.p, /paused/i); assert.match(notice.p, /Pick a plan/);
  assert.doesNotMatch(banner({ ...base, status: "notice", daysLeft: 4 }), /paused/i);
  // locked in name only (ordering still on): not "paused"
  assert.doesNotMatch(view({ ...base, status: "locked", ordering: true }).h, /paused/i);
  assert.doesNotMatch(banner({ ...base, status: "locked", ordering: true }), /ordering is paused/i);
  // really locked: paused, and says what to do
  const locked = view({ ...base, status: "locked", ordering: false });
  assert.match(locked.h, /Guest ordering is paused/); assert.match(locked.p, /Pick a plan/);
  assert.match(banner({ ...base, status: "locked", ordering: false }), /Guest ordering is paused[\s\S]*Pick a plan/);
});

// The restaurant (#tables) and Share a menu / Events (#share) print rules live in the same stylesheet. When each one
// hid every section but its own, together they hid all of them, and every print came out blank.
test("print rules never cancel each other: each keeps both the #tables and #share sections", () => {
  const css = readFileSync(pub("app.css"), "utf8");
  const hiding = css.match(/\.a-sec(?::not\(#[a-z]+\))+/g) || [];
  assert.equal(hiding.length, 2, "expected the two print rules");
  for (const rule of hiding) assert.ok(rule.includes(":not(#tables)") && rule.includes(":not(#share)"), rule);
});
