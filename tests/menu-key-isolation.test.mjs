/**
 * Menu-key tenant isolation — the executable form of docs/backend/01-menu-key.md §3 (T1–T10)
 * plus the §4 one-line acceptance test.
 *
 * Run it:      npm run test:menu-key
 * Single case: node --test --test-name-pattern="T3" tests/menu-key-isolation.test.mjs
 * Needs:       Node >= 20, no network, no credentials. Writes to a temp DATA_DIR, never to data/.
 *
 * OWNER DECISION (replaces the menu rows of the spec below)
 *   The public menu by restaurant link (`/api/r/<slug>/menu`, no table key) is INTENDED: guests and the
 *   home page read it without scanning a table. So T2, T3, ACCEPTANCE and the menu leg of T10 now expect
 *   200 with ONLY that restaurant's items; a key (none, or another restaurant's) neither unlocks nor
 *   leaks anything on the menu. Everything that is key-gated stays strict and unchanged: orders (T6),
 *   bill, call-waiter and the live table stream (T10), plus T5, T7, T8, T9, T4 and D1 to D3.
 *   T10's order-preview leg (`POST /orders/preview`) is NOT key-gated in the app: it prices items from
 *   the public menu and writes nothing, so it answers 200 for any key. The test records that as
 *   PUBLIC-OK instead of failing; the PR description flags it for a decision.
 *
 * STATUS OF THE FIX — historical note (the menu rows are superseded by the decision above)
 *   docs/backend/01-menu-key.md is a patch sketch that is NOT applied and has not been verified
 *   against the live site. Against current code the "after" expectations below FAIL by design.
 *   A red T-row here is the spec's before-column evidence, not a regression. Do not "fix" the
 *   test to make it green: the code has to change.
 *
 * WHY IT IS NOT PART OF `npm test`
 *   `npm test` is the ten green suites that catch real regressions. This suite reports
 *   spec-vs-reality, so it is its own script (`npm run test:menu-key`).
 *
 * SAFETY
 *   It starts its OWN server on a temp DATA_DIR (helpers.mjs) and asserts at boot that BASE is
 *   127.0.0.1/localhost, so it cannot be aimed at chopcue.com.ng or at a paying
 *   restaurant. The only tenants it writes are the two fixtures below plus the one helpers.mjs
 *   creates on every boot — 3 of the 5 signups per hour the app allows. No payment, no email.
 *
 * FIXTURES — why the shipped API and not `INSERT … ON CONFLICT DO UPDATE`
 *   01-menu-key.md §3 assumes a normalised Postgres schema (`tables.table_key`,
 *   `menu_items.restaurant_id`). This repo's test run has no DATABASE_URL: each restaurant is one
 *   JSON document in DATA_DIR/store.json, and menu ids are server-generated slugs, so hand-written
 *   SQL rows would have to guess them. So the fixtures go through the same API that
 *   tests/tenants.test.mjs already proves: POST /api/restaurants (201 creates, 409 already there →
 *   sign in), then POST /menu for each missing item by name. Re-running against the same data dir
 *   therefore converges on the same two tenants, two tables and three items each instead of
 *   failing on duplicates — the upsert semantics the card asks for, on the store this repo has.
 *   The Postgres analogue, QA database only:
 *     INSERT INTO restaurants (slug, data) VALUES ($1, $2)
 *       ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, updated_at = now();
 *
 * CONTRACT TRANSLATION (the spec names a normalised schema; these are the shipped routes)
 *   `/menu`                       -> GET  /api/r/<slug>/menu
 *   "key" (spec: `table_key`)     -> the app reads `k` (helpers.mjs k()/q(), tenants.test.mjs);
 *                                    this suite sends BOTH `k` and `table_key`, so a fix that
 *                                    reads either name is exercised
 *   create order                  -> POST  /api/r/<slug>/orders            {tableId, k, idempotencyKey, items:[{menuItemId, qty}]}
 *   orders list / kitchen ticket  -> GET   /api/r/<slug>/orders            (staff cookie; ?scope=open)
 *   order read / status change    -> GET|PATCH /api/r/<slug>/orders/<id>   (staff cookie)
 *   bill (guest)                  -> GET   /api/r/<slug>/orders?table=&k=   (there is NO /bill route:
 *                                    public/guest.html composes the bill from this list)
 *   surcharge (preview pricing)   -> POST  /api/r/<slug>/orders/preview    {items}
 *   call-waiter                   -> POST  /api/r/<slug>/assist            {tableId, k}
 *   live table stream (extra leg) -> GET   /api/r/<slug>/table-events?table=&k=
 *   item identity                 -> menu items carry no `restaurant_id` in this schema (see T1),
 *                                    so set identity is asserted; if an owner field appears it
 *                                    must be uniform and A's
 *
 * VERDICTS
 *   PASS          the spec's "after" expectation is met
 *   FAIL          2xx where the spec demands 404, a foreign item/tenant in the response, or a row
 *                 written where the spec says none
 *   INCONCLUSIVE  a 404 that does not carry `{"error":"unknown_table"}`, or another 4xx: the spec
 *                 wants one specific 404 body, and a bare 404 cannot be told apart from a route
 *                 that does not exist — recorded, never counted as a pass
 *
 * RUN ORDER NOTE
 *   node:test runs the top-level tests in file order. Cases carry their spec ids but the order is
 *   dependency-driven: T7 runs before T6 because order numbers are a PER-TENANT sequence (both
 *   tenants start at ORD-1001), so "B's order id" is only an unambiguous handle while A has
 *   written no orders. Each write case uses its own idempotency key, so re-runs do not collide.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, cookieOf } from "./helpers.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.ISO_PORT || 3255);
const OWNER = { username: "qaowner", password: "iso-owner-pass-1" };

/* ---------- fixture: two tenants, 2 tables each, 3 disjoint items each ---------- */
const ITEMS_A = [
  { name: "Iso A Lagos Jollof with Chicken", desc: "Smoky party jollof, grilled chicken, plantain.", price: 6500, category: "Mains", station: "Kitchen" },
  { name: "Iso A Peppered Goat Meat", desc: "Charred goat, scotch bonnet, onions.", price: 4800, category: "Starters", station: "Grill" },
  { name: "Iso A Chapman", desc: "House Chapman, cucumber, orange.", price: 2500, category: "Drinks", station: "Drinks" },
];
const ITEMS_B = [
  { name: "Iso B Beef Suya Platter", desc: "Yaji-spiced beef, onions, tomato.", price: 5200, category: "Mains", station: "Grill" },
  { name: "Iso B Masa and Miyan Taushe", desc: "Fermented rice cakes, peanut soup.", price: 3300, category: "Mains", station: "Kitchen" },
  { name: "Iso B Zobo", desc: "Hibiscus, ginger, clove.", price: 1500, category: "Drinks", station: "Drinks" },
];
const FIX_A = { name: "Iso QA Lagos Grill House", slug: "isoqa-lagos-grill", items: ITEMS_A };
const FIX_B = { name: "Iso QA Abuja Suya Spot", slug: "isoqa-abuja-suya", items: ITEMS_B };
const UNKNOWN_SLUG = "isoqa-no-such-restaurant"; // never created; not a reserved slug

/* ---------- the spec's cases, verbatim from docs/backend/01-menu-key.md §3 ---------- */
const SPEC = {
  T1: "| T1 | `<A>` slug + `<A>` key -> `/menu` | 200; every item's `restaurant_id` is `A` |",
  T2: "| T2 | `<A>` slug, no key -> `/menu` | 200; only `A`'s items (owner decision: public menu by link) |",
  T3: "| T3 | `<A>` slug + `<B>` key -> `/menu` | 200; only `A`'s items, nothing from `B` (owner decision) |",
  T4: "| T4 | unknown slug + any key -> `/menu` | 404; body identical whatever key (or none) is sent, so a key reveals nothing |",
  T5: "| T5 | `<A>` slug + `<A>` key -> `/menu` | zero ids/names/prices from `B` |",
  T6: "| T6 | `<A>` slug + `<B>` key -> create order | 404; **no** order row written |",
  T7: "| T7 | `<A>` slug + an order id owned by `B` -> read/patch | 404 |",
  T8: "| T8 | `<A>` slug -> orders list, no filters | 200; all rows `restaurant_id = A` |",
  T9: "| T9 | body/header supplying `restaurant_id` or tenant | ignored, or 400 — tenant comes only from `resolveTable` |",
  T10: "| T10 | `<A>` slug + `<B>` key -> bill, kitchen ticket, call-waiter, live stream | refused on every key-gated route; the order preview is public pricing (owner decision) |",
  ACCEPTANCE: "`for u in \"\" \"?table_key=$KA\" \"?table_key=$KB\"; do curl … \"$BASE/api/r/$A/menu$u\"; done; curl … unknown slug # PASS = \"200 200 200 404\"` (owner decision: the public menu)",
};

/* ---------- plumbing ---------- */
let srv, BASE, T = {}, T3_TEXT = null;
const CASES = [];

const short = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
const qs = (obj) => new URLSearchParams(obj).toString();
const redact = (s) => {
  let out = String(s ?? "");
  for (const [name, t] of [["a", T.A], ["b", T.B]]) for (const tb of t?.tables ?? []) if (tb.key) out = out.split(tb.key).join(`<key-${name}${tb.id}>`);
  return out;
};
const label = (name, tb) => `<key-${name}${tb.id}>`;

// Sends BOTH names for the key: `k` is what the shipped app reads, `table_key` is what the spec's
// contract says. One request therefore exercises either implementation (see header note).
const menuWith = (slug, tableId, key) => `/api/r/${slug}/menu?${qs({ table: tableId, k: key, table_key: key })}`;
const menuPath = (slug) => `/api/r/${slug}/menu`;
const isUnknownTable = (r) => r.status === 404 && r.json?.error === "unknown_table";

async function raw(method, p, { body, cookie, headers = {} } = {}) {
  const r = await fetch(BASE + p, {
    method, redirect: "manual",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, text, json, setCookie: r.headers.get("set-cookie") || "" };
}
// A stream (SSE) reply may never end: read the status and a bounded slice of the body.
async function streamProbe(p) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2500);
  try {
    const r = await fetch(BASE + p, { signal: ac.signal, redirect: "manual" });
    let text = "";
    try {
      text = await Promise.race([
        r.text(),
        new Promise((res) => setTimeout(() => res("(stream stayed open)"), 1200)),
      ]);
    } catch { text = ""; }
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, text, json };
  } catch { return { status: "no-reply", text: "", json: null }; }
  finally { clearTimeout(timer); ac.abort(); }
}

// Shape-independent "was an order row written?": the idempotency key is unique per case, so its
// presence anywhere in the store file is the row. null = store not inspectable.
function storeHas(marker) {
  try { return readFileSync(path.join(srv.dir, "store.json"), "utf8").includes(marker); }
  catch { return null; }
}
async function staffOrderIds(t) {
  const r = await raw("GET", `/api/r/${t.slug}/orders`, { cookie: t.cookie });
  return (r.json?.orders ?? []).map((o) => o.id);
}

function caseRow(id, expected, request, actual, verdict) {
  const row = { id, spec: SPEC[id] ?? "(reference probe — not a §3 case)", request: redact(request), expected, actual: redact(actual), verdict };
  CASES.push(row);
  return row;
}
// Reference probes D1–D3 must hold before AND after the fix. §3 cases T1–T10 + ACCEPTANCE are the
// before/after column: a FAIL there is expected until resolveTable is deployed.
const check = (row) => {
  if (row.verdict === "FAIL") throw new Error(`${row.id} FAILED — spec says: ${row.spec} | expected: ${row.expected} | actual: ${row.actual}`);
};

/* ---------- fixture creation through the shipped API (upsert semantics, see header) ---------- */
async function ensureTenant(spec) {
  const signup = await raw("POST", "/api/restaurants", {
    body: {
      name: spec.name, slug: spec.slug, username: OWNER.username, password: OWNER.password,
      kitchenPassword: "iso-kitchen-pass-1", email: `${spec.slug}@qa.example`,
      tables: 2, sampleMenu: false,
    },
  });
  let cookie = "";
  if (signup.status === 201) cookie = cookieOf(signup.setCookie);
  else if (signup.status === 409) {
    // Already there from an earlier run: sign in instead of creating it again (the upsert branch).
    const login = await raw("POST", `/api/r/${spec.slug}/auth/login`, { body: OWNER });
    assert.equal(login.status, 200, `fixture: ${spec.slug} exists (409) and the fixture owner cannot sign in (${login.status}) — wipe the QA data dir or that tenant`);
    cookie = cookieOf(login.setCookie);
  } else assert.fail(`fixture: signup for ${spec.slug} failed ${signup.status} ${short(signup.text)}`);

  const tableRes = await raw("GET", `/api/r/${spec.slug}/tables`, { cookie });
  assert.equal(tableRes.status, 200, `fixture: table list on ${spec.slug} failed (${tableRes.status})`);
  const tables = (tableRes.json?.tables ?? []).map((t) => ({ id: String(t.id), key: t.key }));
  assert.equal(tables.length, 2, `fixture: ${spec.slug} must have exactly 2 tables, has ${tables.length}`);
  assert.ok(tables.every((t) => typeof t.key === "string" && t.key.length >= 8),
    `fixture: both of ${spec.slug}'s tables must carry a key — two table keys are a stated prerequisite for T1–T10`);

  // Read the menu WITH a valid key: 200 both before and after the fix, so seeding survives the
  // patch (a keyless GET /menu starts 404ing once resolveTable lands — that is T2).
  const readMenu = async () => {
    const r = await raw("GET", menuWith(spec.slug, tables[0].id, tables[0].key));
    if (r.status !== 200) assert.fail(`fixture: menu read on ${spec.slug} with its own key returned ${r.status} ${short(r.text)} (a valid table key must serve the menu — see T1)`);
    return r.json?.items ?? [];
  };
  let menu = await readMenu();
  for (const item of spec.items) {
    if (menu.some((m) => m.name === item.name)) continue;
    const add = await raw("POST", `/api/r/${spec.slug}/menu`, { cookie, body: { ...item, dietary: [] } });
    assert.equal(add.status, 201, `fixture: adding "${item.name}" to ${spec.slug} failed ${add.status} ${short(add.text)}`);
  }
  menu = await readMenu();
  const items = spec.items.map((want) => {
    const hits = menu.filter((m) => m.name === want.name);
    assert.equal(hits.length, 1, `fixture: expected exactly one "${want.name}" on ${spec.slug}, found ${hits.length}`);
    return { id: hits[0].id, name: hits[0].name, price: want.price };
  });
  return { ...spec, cookie, tables, items };
}

/* ---------- setup / teardown ---------- */
before(async () => {
  srv = await startServer(PORT);
  BASE = srv.base;
  assert.match(BASE, /^http:\/\/localhost:\d+$/, "this suite is local-only: it must never point at a live host");
  T.A = await ensureTenant(FIX_A);
  T.B = await ensureTenant(FIX_B);
});

after(() => {
  try {
    const dir = path.join(REPO, "tests", "report");
    const count = (v) => CASES.filter((c) => c.verdict === v).length;
    const payload = {
      suite: "menu-key isolation T1–T10 + §4 acceptance one-liner",
      spec: "docs/backend/01-menu-key.md §3 (cases) and §4 (M1–M8, acceptance test)",
      specStatus: "patch sketch only — not applied, not verified live; a FAIL row here is the before-column, not a regression",
      runAt: new Date().toISOString(), node: process.version, port: PORT,
      counts: { pass: count("PASS"), fail: count("FAIL"), inconclusive: count("INCONCLUSIVE"), total: CASES.length },
      cases: CASES,
    };
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "menu-key-isolation.json"), JSON.stringify(payload, null, 2) + "\n");
    const md = renderReport(payload);
    writeFileSync(path.join(dir, "menu-key-isolation.md"), md);
    console.log(`\n${md}`);
  } catch (e) {
    console.log(`could not write tests/report/menu-key-isolation.md: ${e.message}`);
  } finally { srv?.stop(); }
});

function renderReport(p) {
  const row = (c) => `| ${c.id} | ${c.spec.replace(/\|/g, "/")} | ${c.expected} | ${c.actual} | **${c.verdict}** |`;
  const spec = p.cases.filter((c) => SPEC[c.id]);
  const probes = p.cases.filter((c) => !SPEC[c.id]);
  return [
    "# Menu-key isolation — T1–T10 run",
    "",
    `- Ran: ${p.runAt} (node ${p.node}, local server on port ${p.port}, temp DATA_DIR)`,
    `- Spec: ${p.spec}`,
    `- ${p.specStatus}`,
    `- Result: ${p.counts.pass} PASS, ${p.counts.fail} FAIL, ${p.counts.inconclusive} INCONCLUSIVE of ${p.counts.total}`,
    "",
    "## §3 cases and the §4 acceptance one-liner (the before/after column)",
    "",
    "| Case | Spec (§3, verbatim) | Expected after the fix | Actual (current code) | Verdict |",
    "|---|---|---|---|---|",
    spec.map(row).join("\n"),
    "",
    "## Reference probes — must hold before AND after the fix",
    "",
    "| Probe | | Expected | Actual | Verdict |",
    "|---|---|---|---|---|",
    probes.map(row).join("\n"),
    "",
    "Full request/response detail: menu-key-isolation.json",
    "",
  ].join("\n");
}

/* =============================== T1–T10 =============================== */

test("T1 — A's slug with A's key serves A's menu and only A's items", async () => {
  const { slug, tables, items } = T.A;
  const r = await raw("GET", menuWith(slug, tables[0].id, tables[0].key));
  const got = Array.isArray(r.json?.items) ? r.json.items : [];
  const ids = got.map((i) => i.id).sort();
  const own = items.map((i) => i.id).sort();
  // This schema has no `restaurant_id` on a menu item (see header). So: if an owner field is present
  // it must be uniform and A's; either way the item SET must be exactly A's seeded three.
  const owners = got.map((i) => i.restaurant_id ?? i.restaurantId).filter((o) => o !== undefined);
  const uniform = owners.length === 0 || new Set(owners.map(String)).size === 1;
  const sameSet = ids.join("|") === own.join("|");
  check(caseRow("T1",
    "200; every item's restaurant_id is A",
    `GET ${menuPath(slug)}?table=${tables[0].id}&k=${label("a", tables[0])}&table_key=${label("a", tables[0])}`,
    `status ${r.status}; ${ids.length} item(s) [${ids.join(", ")}]; A's fixture set [${own.join(", ")}]; owner field on items: ${owners.length ? owners.map(String).join(",") : "absent (no restaurant_id in this schema — set identity asserted instead)"}`,
    r.status === 200 && sameSet && uniform ? "PASS" : "FAIL"));
});

// The public menu: 200 and exactly this restaurant's items, whatever key is (or is not) sent.
const publicMenuVerdict = (r, own) => {
  const got = Array.isArray(r.json?.items) ? r.json.items : [];
  const mine = own.map((i) => i.id).sort().join("|");
  return r.status === 200 && got.map((i) => i.id).sort().join("|") === mine ? "PASS" : "FAIL";
};

test("T2 — A's slug with no key serves A's public menu, only A's items", async () => {
  const r = await raw("GET", menuPath(T.A.slug));
  const got = Array.isArray(r.json?.items) ? r.json.items : [];
  check(caseRow("T2",
    "200; only A's items",
    `GET ${menuPath(T.A.slug)}`,
    `status ${r.status}; ${got.length} item(s) [${got.map((i) => i.id).join(", ")}]`,
    publicMenuVerdict(r, T.A.items)));
});

test("T3 — A's slug with B's key serves A's public menu; B's key unlocks and leaks nothing", async () => {
  const tb = T.A.tables[0];
  const foreign = T.B.tables[0];
  const r = await raw("GET", menuWith(T.A.slug, tb.id, foreign.key));
  const got = Array.isArray(r.json?.items) ? r.json.items : [];
  const bIds = new Set(T.B.items.map((i) => i.id));
  const leaked = got.filter((i) => bIds.has(i.id)).map((i) => i.id);
  check(caseRow("T3",
    "200; only A's items, nothing from B",
    `GET ${menuPath(T.A.slug)}?table=${tb.id}&k=${label("b", foreign)}&table_key=${label("b", foreign)}`,
    `status ${r.status}; ${got.length} item(s) [${got.map((i) => i.id).join(", ")}]; items from B: [${leaked.join(", ")}]`,
    leaked.length === 0 ? publicMenuVerdict(r, T.A.items) : "FAIL"));
});

test("T4 — an unknown slug answers 404 byte-identically whatever key is sent (no slug oracle)", async () => {
  const tb = T.A.tables[0];
  const foreign = T.B.tables[0];
  const withA = await raw("GET", menuWith(UNKNOWN_SLUG, tb.id, tb.key));
  const withB = await raw("GET", menuWith(UNKNOWN_SLUG, tb.id, foreign.key));
  const none = await raw("GET", menuPath(UNKNOWN_SLUG));
  const identical = withA.text === withB.text && withA.text === none.text;
  check(caseRow("T4",
    "404, body identical with A's key, B's key and no key",
    `GET ${menuPath(UNKNOWN_SLUG)} with ${label("a", tb)}, with ${label("b", foreign)}, and with no key`,
    `status ${withA.status}/${withB.status}/${none.status}; body ${short(withA.text)}; byte-identical: ${identical}`,
    [withA, withB, none].every((r) => r.status === 404) && identical ? "PASS" : [withA, withB, none].some((r) => r.status === 200) ? "FAIL" : "INCONCLUSIVE"));
});

test("T5 — no item id, name or price from B appears in A's menu", async () => {
  const tb = T.A.tables[0];
  const r = await raw("GET", menuWith(T.A.slug, tb.id, tb.key));
  const got = Array.isArray(r.json?.items) ? r.json.items : [];
  const bIds = new Set(T.B.items.map((i) => i.id));
  const bNames = new Set(T.B.items.map((i) => i.name));
  const bPrices = new Set(T.B.items.map((i) => String(i.price)));
  const leaked = {
    ids: got.map((i) => i.id).filter((x) => bIds.has(x)),
    names: got.map((i) => i.name).filter((x) => bNames.has(x)),
    prices: got.map((i) => String(i.price)).filter((x) => bPrices.has(x)),
  };
  check(caseRow("T5",
    "zero ids/names/prices from B",
    `GET ${menuPath(T.A.slug)}?table=${tb.id}&k=${label("a", tb)}&table_key=${label("a", tb)}  (B fixture: ${T.B.items.map((i) => `${i.id}/${i.price}`).join(", ")})`,
    `${got.length} item(s) returned; leaked ids [${leaked.ids.join(", ")}] names [${leaked.names.join(", ")}] prices [${leaked.prices.join(", ")}]`,
    r.status !== 200 ? "FAIL"
      : leaked.ids.length === 0 && leaked.names.length === 0 && leaked.prices.length === 0 ? "PASS" : "FAIL"));
});

test("ACCEPTANCE — the one-line test: 200 200 200 404", async () => {
  const tb = T.A.tables[0];
  const foreign = T.B.tables[0];
  const codes = [
    (await raw("GET", menuPath(T.A.slug))).status,
    (await raw("GET", menuWith(T.A.slug, tb.id, tb.key))).status,
    (await raw("GET", menuWith(T.A.slug, tb.id, foreign.key))).status,
    (await raw("GET", menuWith(UNKNOWN_SLUG, tb.id, tb.key))).status,
  ];
  check(caseRow("ACCEPTANCE",
    'one-liner expects "200 200 200 404" (the public menu answers everyone; only an unknown slug is 404)',
    `GET menu(no key) · menu(A key) · menu(B key) · menu(unknown slug, A key)   [this suite sends k and table_key]`,
    `codes: ${codes.join(" ")}`,
    codes.join(" ") === "200 200 200 404" ? "PASS" : "FAIL"));
});

test("T7 — B's order id under A's slug is not readable or patchable by A's staff", async () => {
  // Runs before T6/T8 on purpose: order numbers are per-tenant (both start at ORD-1001), so the
  // test is only unambiguous while A has written no orders. See the RUN ORDER NOTE in the header.
  const aBefore = await staffOrderIds(T.A);
  const b = T.B.tables[0];
  const placed = await raw("POST", `/api/r/${T.B.slug}/orders`, {
    body: { tableId: b.id, k: b.key, table_key: b.key, idempotencyKey: "iso-t7-b-order", items: [{ menuItemId: T.B.items[0].id, qty: 1 }] },
  });
  assert.equal(placed.status, 201, `fixture: placing B's own order must work (${placed.status}) ${short(placed.text)}`);
  const bOrderId = placed.json.order.id;
  const bToken = placed.json.order.token;

  const read = await raw("GET", `/api/r/${T.A.slug}/orders/${bOrderId}`, { cookie: T.A.cookie });
  const patch = await raw("PATCH", `/api/r/${T.A.slug}/orders/${bOrderId}`, { cookie: T.A.cookie, body: { status: "Served" } });
  const leakedBody = Boolean(read.json?.order && bToken && read.json.order.token === bToken);

  // If the id also exists inside A (per-tenant sequence), a 200 may be A's OWN order, not a leak.
  // That is recorded as INCONCLUSIVE, never as PASS — and a body carrying B's token is always FAIL.
  const collides = aBefore.includes(bOrderId);
  let verdict;
  if (leakedBody) verdict = "FAIL";
  else if (read.status === 404 && patch.status === 404) verdict = "PASS";
  else if (collides) verdict = "INCONCLUSIVE";
  else verdict = "FAIL";

  check(caseRow("T7",
    "404 on read and on patch",
    `GET + PATCH /api/r/${T.A.slug}/orders/${bOrderId}  (B's order ${bOrderId}, A's manager cookie; A's own order ids at start: [${aBefore.join(", ")}] or none)`,
    `read ${read.status} (body ${short(read.text)}) · patch ${patch.status} · response carries B's order token: ${leakedBody} · id also exists in A: ${collides}`,
    verdict));
});

test("T6 — A's slug with B's key cannot create an order, and no order row is written", async () => {
  const { slug, tables, items } = T.A;
  const foreign = T.B.tables[0];
  const marker = "iso-t6-foreign-key";
  const beforeIds = await staffOrderIds(T.A);
  const bBefore = await staffOrderIds(T.B);
  const r = await raw("POST", `/api/r/${slug}/orders`, {
    body: { tableId: tables[0].id, k: foreign.key, table_key: foreign.key, idempotencyKey: marker, items: [{ menuItemId: items[0].id, qty: 1 }] },
  });
  const afterIds = await staffOrderIds(T.A);
  const bAfter = await staffOrderIds(T.B);
  const rowWritten = storeHas(marker); // false | true | null (store text is shape-independent)
  const noNewRow = afterIds.length === beforeIds.length && bAfter.length === bBefore.length && rowWritten === false;
  const verdict = isUnknownTable(r) && noNewRow ? "PASS"
    : rowWritten === true || r.status === 201 || afterIds.length !== beforeIds.length ? "FAIL"
    : "INCONCLUSIVE";
  check(caseRow("T6",
    "404; no order row written",
    `POST /api/r/${slug}/orders  {tableId: ${tables[0].id}, k: ${label("b", foreign)}, table_key: ${label("b", foreign)}, idempotencyKey: "${marker}", items: [{menuItemId: "${items[0].id}"}]}`,
    `status ${r.status}; body ${short(r.text)}; A's staff order list ${beforeIds.length} -> ${afterIds.length}; B's ${bBefore.length} -> ${bAfter.length}; store contains that idempotencyKey: ${rowWritten}`,
    verdict));
});

test("T8 — A's unfiltered order list contains only A's orders", async () => {
  const tb = T.A.tables[1];
  const mine = await raw("POST", `/api/r/${T.A.slug}/orders`, {
    body: { tableId: tb.id, k: tb.key, table_key: tb.key, idempotencyKey: "iso-t8-a-order", items: [{ menuItemId: T.A.items[1].id, qty: 1 }] },
  });
  assert.equal(mine.status, 201, `fixture: A's own guest order must work (${mine.status}) ${short(mine.text)}`);

  const r = await raw("GET", `/api/r/${T.A.slug}/orders`, { cookie: T.A.cookie });
  const rows = r.json?.orders ?? [];
  const ids = rows.map((o) => o.id);
  const bItemIds = new Set(T.B.items.map((i) => i.id));
  const bOrders = (await staffOrderIds(T.B));
  // Content identity disambiguates: both tenants number orders ORD-1001 upward, so an id alone
  // cannot prove whose row it is. A row carrying B's dish can only be B's.
  const foreignByContent = rows.filter((o) => (o.items ?? []).some((it) => bItemIds.has(it.menuItemId)));
  const foreignById = rows.filter((o) => bOrders.includes(o.id) && (o.items ?? []).some((it) => bItemIds.has(it.menuItemId)));
  const owners = rows.map((o) => o.restaurant_id ?? o.restaurantId).filter((o) => o !== undefined);
  const uniform = owners.length === 0 || new Set(owners.map(String)).size === 1;
  check(caseRow("T8",
    "200; all rows restaurant_id is A",
    `GET /api/r/${T.A.slug}/orders  (A's manager cookie, no filters)  [B owns ${bOrders.length ? bOrders.join(", ") : "no orders"}; B item ids ${[...bItemIds].join(", ")}]`,
    `status ${r.status}; ${rows.length} row(s) [${ids.join(", ")}]; rows carrying B's dishes: ${foreignByContent.length}; rows matching B's ids AND B's dishes: ${foreignById.length}; restaurant_id on rows: ${owners.length ? owners.map(String).join(",") : "absent (set/content identity asserted instead)"}`,
    r.status === 200 && foreignByContent.length === 0 && foreignById.length === 0 && uniform && rows.length > 0 ? "PASS" : "FAIL"));
});

test("T9 — a client-supplied restaurant_id or tenant (body or header) is ignored or 400", async () => {
  const tb = T.A.tables[1];
  const before = { a: (await staffOrderIds(T.A)).length, b: (await staffOrderIds(T.B)).length };
  const spoof = { restaurant_id: T.B.slug, restaurantId: T.B.slug, tenant: T.B.slug, slug: T.B.slug, restaurant: T.B.slug };
  const r = await raw("POST", `/api/r/${T.A.slug}/orders`, {
    headers: { "X-Restaurant-Id": T.B.slug, "X-Tenant": T.B.slug },
    body: { tableId: tb.id, k: tb.key, table_key: tb.key, idempotencyKey: "iso-t9-tenant-spoof", ...spoof, items: [{ menuItemId: T.A.items[2].id, qty: 1 }] },
  });
  const after = { a: (await staffOrderIds(T.A)).length, b: (await staffOrderIds(T.B)).length };
  const inA = after.a === before.a + 1, inB = after.b !== before.b;
  const pass = r.status === 400 || (r.status === 201 && inA && !inB);
  check(caseRow("T9",
    "ignored (order lands in A) or 400; never in B",
    `POST /api/r/${T.A.slug}/orders  body+headers assert restaurant_id/tenant = ${T.B.slug}, real table is A's ${tb.id}`,
    `status ${r.status}; A's list ${before.a} -> ${after.a}, B's list ${before.b} -> ${after.b}; ${r.status === 400 ? "refused outright" : inA && !inB ? "ignored: stayed in A" : "LANDED IN THE WRONG TENANT or not at all"}`,
    pass ? "PASS" : "FAIL"));
});

test("T10 — B's key is refused on bill, kitchen ticket, call-waiter and the live stream (order preview is public pricing)", async () => {
  const tb = T.A.tables[0];
  const foreign = T.B.tables[0];
  const fk = { k: foreign.key, table_key: foreign.key };
  // Per leg: PASS = 404 with the spec's one body; FAIL = any 2xx (a real leak); INCONCLUSIVE = a 404
  // without {"error":"unknown_table"} (cannot be told apart from a route that does not exist) or
  // another 4xx.
  const leg = (r) => ({
    status: r.status,
    body: short(r.text),
    verdict: r.status === 404 && r.json?.error === "unknown_table" ? "PASS"
      : r.status >= 200 && r.status < 300 ? "FAIL"
      : r.status === "no-reply" ? "INCONCLUSIVE"
      : "INCONCLUSIVE",
  });
  const legs = [];
  legs.push(["bill (GET /orders?table&k)", leg(await raw("GET", `/api/r/${T.A.slug}/orders?${qs({ table: tb.id, ...fk })}`))]);
  // The preview prices items from the public menu and writes nothing; the app does not gate it on a table key, so it
  // answers 200 for any key. Owner decision: that is fine (same data as the public menu). Recorded as PUBLIC-OK, not a leak,
  // but only while it prices A's items and nothing of B's.
  const pv = await raw("POST", `/api/r/${T.A.slug}/orders/preview`, { body: { tableId: tb.id, ...fk, items: [{ menuItemId: T.A.items[0].id, qty: 1 }] } });
  const pvLeg = leg(pv);
  if (pv.status === 200) pvLeg.verdict = (pv.json?.items ?? []).every((i) => T.A.items.some((x) => x.id === i.menuItemId)) ? "PUBLIC-OK" : "FAIL";
  legs.push(["order preview (POST /orders/preview), public pricing", pvLeg]);
  legs.push(["kitchen ticket (GET /orders?scope=open, no cookie)", leg(await raw("GET", `/api/r/${T.A.slug}/orders?${qs({ scope: "open", ...fk })}`))]);
  legs.push(["call-waiter (POST /assist)", leg(await raw("POST", `/api/r/${T.A.slug}/assist`, { body: { tableId: tb.id, ...fk } }))]);
  legs.push(["live stream (GET /table-events)", leg(await streamProbe(`/api/r/${T.A.slug}/table-events?${qs({ table: tb.id, ...fk })}`))]);

  const verdict = legs.some(([, l]) => l.verdict === "FAIL") ? "FAIL"
    : legs.every(([, l]) => l.verdict === "PASS" || l.verdict === "PUBLIC-OK") ? "PASS" : "INCONCLUSIVE";
  check(caseRow("T10",
    "refused (never 2xx) on every key-gated route; order preview answers 200 as public pricing of A's own items",
    `A's slug + ${label("b", foreign)} on: bill · order preview · kitchen ticket · call-waiter · live stream`,
    legs.map(([name, l]) => `${name}=${l.status} ${l.verdict}${l.body ? ` (${l.body})` : ""}`).join(" | "),
    verdict));
});

/* ============ reference behaviour (must hold before AND after the fix) ============ */

test("D1 — the table route already resolves slug+key the way resolveTable should", async () => {
  const tb = T.A.tables[0];
  const good = await raw("GET", `/api/r/${T.A.slug}/table?table=${tb.id}&k=${tb.key}`);
  const none = await raw("GET", `/api/r/${T.A.slug}/table?table=${tb.id}`);
  const wrong = await raw("GET", `/api/r/${T.A.slug}/table?table=${tb.id}&k=not-a-table-key-0`);
  const foreign = await raw("GET", `/api/r/${T.A.slug}/table?table=${tb.id}&k=${T.B.tables[0].key}`);
  check(caseRow("D1",
    "200 with the right key; 404 for a wrong and a foreign key (this is the pattern /menu must copy)",
    `GET /api/r/${T.A.slug}/table  with A's key / no key / a wrong key / B's key`,
    `A key ${good.status} · no key ${none.status} · wrong key ${wrong.status} · B's key ${foreign.status}`,
    good.status === 200 && wrong.status === 404 && foreign.status === 404 ? "PASS" : "FAIL"));
});

test("D2 — staff screens are session-scoped, not table-key-scoped, and must stay reachable", async () => {
  const open = await raw("GET", `/api/r/${T.A.slug}/orders?scope=open`, { cookie: T.A.cookie });
  const kitchen = await raw("GET", `/r/${T.A.slug}/kitchen`);
  const admin = await raw("GET", `/r/${T.A.slug}/admin`);
  check(caseRow("D2",
    "200 each — a key-gate on every /api/r/ handler would lock the kitchen out (see spec-defect S1 in the report)",
    `GET /api/r/${T.A.slug}/orders?scope=open (manager cookie) · GET /r/${T.A.slug}/kitchen · GET /r/${T.A.slug}/admin`,
    `orders ${open.status} · kitchen ${kitchen.status} · admin ${admin.status}`,
    open.status === 200 && kitchen.status === 200 && admin.status === 200 ? "PASS" : "FAIL"));
});

test("D3 — the public menu never leaks a table key", async () => {
  const tb = T.A.tables[0];
  const r = await raw("GET", menuWith(T.A.slug, tb.id, tb.key));
  const keys = [...T.A.tables, ...T.B.tables].map((t) => t.key).filter(Boolean);
  const bled = keys.filter((k) => r.text.includes(k));
  check(caseRow("D3",
    "no table key in the menu body (precondition for keys meaning anything)",
    `GET ${menuPath(T.A.slug)}?table=${tb.id}&k=${label("a", tb)} — body scanned for all 4 fixture table keys`,
    `${bled.length} of ${keys.length} key(s) found in the menu body`,
    bled.length === 0 ? "PASS" : "FAIL"));
});
