import http from "node:http";
import { readFile, writeFile, mkdir, rename, stat, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import * as BILL from "./billing.js";
import * as MODE from "./modes.js";
import * as ANA from "./analytics.js";
const gzipAsync = promisify(zlib.gzip), brotliAsync = promisify(zlib.brotliCompress);

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === "production" || !!process.env.VERCEL;
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? "/tmp/orderqr-data" : path.join(ROOT, "data"));
const STORE_FILE = path.join(DATA_DIR, "store.json");
// Plans, trial, grace and Paystack settings come from the environment (see billing.js); a bad value stops the app at boot.
const BCFG = BILL.loadConfig(process.env, { isProd: IS_PROD });
if (BCFG.paystack.blockedLive) console.error("PAYSTACK_SECRET_KEY is a live key but PAYSTACK_ALLOW_LIVE is not 1: payments stay off (test keys only for now).");

/* Multi-restaurant platform. Every restaurant ("tenant") lives under its own
   slug and owns its menu, tables, orders, settings and staff logins. The
   platform starts empty: the first restaurant is created via /signup. */
const LEGACY_DEMO_SLUG = "the-corner-table"; // pre-production demo tenant, removed on boot
const STATIONS = ["Grill", "Kitchen", "Drinks", "Dessert"];
const DIETARY = ["vegan", "vegetarian", "gluten-free", "spicy"];
const RESERVED_SLUGS = new Set(["api", "r", "signup", "guest", "kitchen", "admin", "qr", "fonts", "app", "ui", "index", "www", "static", "assets", "login", "superadmin", "restaurant", "restaurants", "health", "status", "help", "support"]);
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const seedMenu = [
  { id: "smash-burger", name: "Smash Burger", desc: "Double smashed patty, pickles, house sauce, brioche bun.", price: 8500, category: "Mains", station: "Grill", dietary: [], available: true,
    modifierGroups: [
      { id: "cook", name: "Cooking preference", required: true, options: [{ id: "rare", name: "Rare", delta: 0 }, { id: "medium", name: "Medium", delta: 0 }, { id: "well", name: "Well done", delta: 0 }] },
      { id: "extras", name: "Extras", required: false, options: [{ id: "cheese", name: "Extra cheese", delta: 1000 }, { id: "bacon", name: "Beef bacon", delta: 1500 }, { id: "egg", name: "Fried egg", delta: 500 }] }] },
  { id: "grilled-salmon", name: "Grilled Salmon", desc: "Charred lemon, herb oil, seasonal greens.", price: 14000, category: "Mains", station: "Grill", dietary: ["gluten-free"], available: true,
    modifierGroups: [{ id: "cook", name: "Cooking preference", required: true, options: [{ id: "medium", name: "Medium", delta: 0 }, { id: "well", name: "Well done", delta: 0 }] }] },
  { id: "mushroom-risotto", name: "Mushroom Risotto", desc: "Arborio rice, wild mushrooms, parmesan, truffle oil.", price: 9500, category: "Mains", station: "Kitchen", dietary: ["vegetarian", "gluten-free"], available: true, modifierGroups: [] },
  { id: "green-bowl", name: "Green Goddess Bowl", desc: "Quinoa, avocado, edamame, tahini dressing.", price: 7500, category: "Mains", station: "Kitchen", dietary: ["vegan", "gluten-free"], available: true,
    modifierGroups: [{ id: "extras", name: "Extras", required: false, options: [{ id: "halloumi", name: "Grilled halloumi", delta: 2000 }, { id: "tofu", name: "Extra tofu", delta: 1500 }] }] },
  { id: "tomato-soup", name: "Roasted Tomato Soup", desc: "Slow-roasted tomatoes, basil, sourdough crisp.", price: 4500, category: "Starters", station: "Kitchen", dietary: ["vegan"], available: true, modifierGroups: [] },
  { id: "burrata", name: "Burrata & Heirloom Tomato", desc: "Creamy burrata, basil oil, aged balsamic.", price: 7000, category: "Starters", station: "Kitchen", dietary: ["vegetarian", "gluten-free"], available: true, modifierGroups: [] },
  { id: "spicy-wings", name: "Spicy Chicken Wings", desc: "Chilli glaze, sesame, spring onion. Serves 2.", price: 6500, category: "Starters", station: "Grill", dietary: ["spicy"], available: true,
    modifierGroups: [{ id: "heat", name: "Heat level", required: true, options: [{ id: "mild", name: "Mild", delta: 0 }, { id: "hot", name: "Hot", delta: 0 }, { id: "extra", name: "Extra hot", delta: 0 }] }] },
  { id: "fries", name: "Hand-Cut Fries", desc: "Sea salt, rosemary, aioli.", price: 3000, category: "Sides", station: "Kitchen", dietary: ["vegan"], available: true, modifierGroups: [] },
  { id: "fresh-lemonade", name: "Fresh Lemonade", desc: "Pressed lemons, mint, lightly sweetened.", price: 2500, category: "Drinks", station: "Drinks", dietary: ["vegan", "gluten-free"], available: true,
    modifierGroups: [{ id: "size", name: "Size", required: true, options: [{ id: "regular", name: "Regular", delta: 0 }, { id: "large", name: "Large", delta: 1000 }] }] },
  { id: "iced-tea", name: "Peach Iced Tea", desc: "Cold-brew black tea, peach, lemon.", price: 2500, category: "Drinks", station: "Drinks", dietary: ["vegan", "gluten-free"], available: true, modifierGroups: [] },
  { id: "flat-white", name: "Flat White", desc: "Double shot, velvety steamed milk.", price: 3000, category: "Drinks", station: "Drinks", dietary: ["vegetarian", "gluten-free"], available: true, modifierGroups: [] },
  { id: "choc-fondant", name: "Chocolate Fondant", desc: "Warm fondant, vanilla bean ice cream.", price: 5000, category: "Desserts", station: "Dessert", dietary: ["vegetarian"], available: true, modifierGroups: [] },
  { id: "fruit-sorbet", name: "Seasonal Fruit Sorbet", desc: "Ask staff for today's flavour.", price: 3500, category: "Desserts", station: "Dessert", dietary: ["vegan", "gluten-free"], available: false, modifierGroups: [] },
];

const clone = (x) => JSON.parse(JSON.stringify(x));
const money = (n) => Math.round(n * 100) / 100;
// Each table has a secret key that is printed inside its QR code, so only someone
// who has scanned that table can order, call staff, or see its bill. Tables that
// predate keys have none and keep working until a manager issues a new code.
const newKey = () => crypto.randomBytes(9).toString("base64url").replace(/[-_]/g, "x").slice(0, 10);
const makeTables = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), label: `Table ${i + 1}`, key: newKey() }));
// `cardSurchargePct` is the optional service charge (the app takes no card payments).
// It starts at 0: restaurants opt in. `v: 2` marks settings that use this default.
const defaultSettings = () => ({ cardSurchargePct: 0, holidaySurchargePct: 10, holidayMode: false, v: 2 });
function newRestaurant({ slug, name, tables = 10, sampleMenu = true, mode = "restaurant" }) {
  const rest = {
    slug, name, ...(mode === "restaurant" ? {} : { mode }), createdAt: new Date().toISOString(),
    tables: makeTables(tables), menu: sampleMenu ? clone(seedMenu) : [],
    orders: [], assistRequests: [], settings: defaultSettings(), seq: 1000, staff: [], sessions: {},
  };
  BILL.ensureBilling(BCFG, rest); // the free trial starts at signup
  return rest;
}

/* --- Passwords: scrypt with a per-account salt --- */
const b64url = (s) => Buffer.from(s).toString("base64url");
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Hashing runs off the main thread, so a burst of logins cannot stall every other request.
const scrypt = (pw, salt) => new Promise((resolve, reject) => crypto.scrypt(String(pw), salt, 32, (e, key) => (e ? reject(e) : resolve(key.toString("base64url")))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("base64url");
  return `scrypt$${salt}$${await scrypt(pw, salt)}`;
}
async function checkPassword(pw, stored) {
  const [alg, salt, hash] = String(stored || "").split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  return safeEq(await scrypt(pw, salt), hash);
}
const DUMMY_HASH = await hashPassword("not-a-real-password"); // keeps unknown-user logins as slow as real ones

/* --- Store: one JSON document { restaurants: { [slug]: restaurant } } --- */
function migrate(raw) {
  if (raw && raw.restaurants) return raw;
  // v1 stored a single restaurant at the top level; it keeps its own name/slug.
  const { restaurantName, ...settings } = raw?.settings || {};
  const name = restaurantName || "Restaurant";
  const slug = slugify(name) || "restaurant";
  return { restaurants: { [slug]: {
    slug, name, createdAt: new Date().toISOString(),
    tables: raw?.tables || makeTables(12), menu: raw?.menu || clone(seedMenu), orders: raw?.orders || [],
    assistRequests: raw?.assistRequests || [], settings: { ...defaultSettings(), ...settings }, seq: raw?.seq || 1000, staff: [],
  } } };
}

/* Persistence. Postgres when DATABASE_URL is set (Dokploy), otherwise a JSON file
   (local dev, tests, Vercel).

   Postgres layout: a restaurant's settings, menu, tables, staff and so on are one
   small JSONB row, and every order is its own row, so a new order is one tiny
   upsert however much data exists. Only what changed is written, and rows are
   never deleted just because this process does not know about them. A Postgres
   advisory lock keeps a second instance from running on the same database at the
   same time (it waits until the first one stops), so two processes can never
   overwrite each other. A failed write is reported to the caller (503) and kept
   dirty, then retried every few seconds. */
const DATABASE_URL = process.env.DATABASE_URL || "";
const DB_LOCK_KEY = 727274;
let pool = null, lockClient = null;
class StorageError extends Error {}
let dirtySeq = 0, fileDirty = false;
const dirty = { rests: new Map(), orders: new Map(), deleted: new Map() };
const orderSeq = (o) => parseInt(String(o.id).replace(/\D/g, ""), 10) || 0;
/* Archiving. With Postgres, every order is its own row, so memory only needs the orders still in play. A finished
   order (served or cancelled) that is paid or cancelled and untouched for ARCHIVE_AFTER_DAYS (default 14) is dropped
   from memory but stays in the database: staff can still page back to it, open it, and guests can still open its
   receipt. Archived orders are read-only. Unpaid orders are never archived, so nothing awaiting collection
   disappears. Per-restaurant counts and collected totals of archived orders are kept so the super admin totals do
   not change. ARCHIVE_AFTER_DAYS=0 turns this off; the JSON file store never archives (it has nothing to read back from). */
const ARCHIVE_DAYS = process.env.ARCHIVE_AFTER_DAYS === "0" ? 0 : Math.max(1, parseFloat(process.env.ARCHIVE_AFTER_DAYS) || 14);
const ARCHIVE_ON = !!DATABASE_URL && ARCHIVE_DAYS > 0;
const ARCHIVE_MS = ARCHIVE_DAYS * 86400e3;
const archived = new Map(); // slug -> { orders, collected, lastAt } for orders that live only in the database
const archivedOf = (slug) => archived.get(slug) || { orders: 0, collected: 0, lastAt: null };
const lastActivity = (o) => Math.max(Date.parse(o.createdAt) || 0, Date.parse(o.history?.at?.(-1)?.at) || 0, Date.parse(o.payment?.confirmedAt) || 0);
const archivable = (o) => (o.status === "Served" || o.status === "Cancelled") && (o.status === "Cancelled" || o.payment?.state === "paid") && Date.now() - lastActivity(o) > ARCHIVE_MS;
// Same rule in SQL for boot, so archived orders are never loaded: $1 is the age in seconds.
const ARCHIVED_SQL = `(data->>'status' IN ('Served','Cancelled') AND (data->>'status' = 'Cancelled' OR data->'payment'->>'state' = 'paid') AND updated_at < now() - make_interval(secs => $1))`;
function archiveSweep() {
  if (!ARCHIVE_ON || !store) return 0;
  let moved = 0;
  for (const rest of Object.values(store.restaurants)) {
    const keep = [];
    for (const o of rest.orders) {
      if (archivable(o) && !dirty.orders.has(`${rest.slug}|${o.id}`)) { // never drop an order whose last write has not landed
        const a = archived.get(rest.slug) || { orders: 0, collected: 0, lastAt: null };
        a.orders++; if (o.payment?.state === "paid") a.collected += Number(o.total) || 0;
        if (!a.lastAt || o.createdAt > a.lastAt) a.lastAt = o.createdAt;
        archived.set(rest.slug, a); moved++;
      } else keep.push(o);
    }
    if (keep.length !== rest.orders.length) rest.orders = keep;
  }
  if (moved) console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", msg: "archived orders out of memory", moved }));
  return moved;
}
async function archivedOrder(rest, id) {
  if (!pool || !archivedOf(rest.slug).orders) return null;
  const { rows } = await pool.query("SELECT data FROM orders WHERE slug = $1 AND id = $2", [rest.slug, id]);
  return rows[0]?.data || null;
}
// Memory and load figures for the super admin screen and the periodic log line.
function systemStats() {
  const m = process.memoryUsage();
  let ordersInMemory = 0, ordersArchived = 0, streams = 0;
  for (const rest of Object.values(store.restaurants)) { ordersInMemory += rest.orders.length; ordersArchived += archivedOf(rest.slug).orders; }
  for (const set of clients.values()) streams += set.size;
  for (const set of tableClients.values()) streams += set.size;
  return { rssMb: Math.round(m.rss / 1048576), heapMb: Math.round(m.heapUsed / 1048576), restaurants: Object.keys(store.restaurants).length, ordersInMemory, ordersArchived, streams, uptimeSec: Math.round(process.uptime()), archiveAfterDays: ARCHIVE_ON ? ARCHIVE_DAYS : 0 };
}
// A write to an order that is not in memory: archived orders are read-only (409), anything else does not exist (404).
async function orderGone(res, rest, id) {
  return (await archivedOrder(rest, id))
    ? json(res, 409, { error: "This order is archived and can no longer be changed.", code: "ARCHIVED" })
    : json(res, 404, { error: "Order not found" });
}
const markRest = (rest) => { fileDirty = true; dirty.rests.set(rest.slug, ++dirtySeq); };
const markOrder = (rest, o) => { fileDirty = true; dirty.orders.set(`${rest.slug}|${o.id}`, { slug: rest.slug, o, v: ++dirtySeq }); };
const markDeleted = (slug) => {
  fileDirty = true; dirty.deleted.set(slug, ++dirtySeq); dirty.rests.delete(slug);
  for (const k of [...dirty.orders.keys()]) if (k.startsWith(slug + "|")) dirty.orders.delete(k);
};
const hasDirty = () => (pool ? dirty.rests.size + dirty.orders.size + dirty.deleted.size > 0 : fileDirty);
const markAllDirty = () => { for (const rest of Object.values(store.restaurants)) { markRest(rest); for (const o of rest.orders || []) markOrder(rest, o); } };
const persist = (rest, order) => { if (rest) markRest(rest); if (order) markOrder(rest, order); return saveStore(); };

/* Dish photos. Kept out of the restaurant document (which is rewritten on every change): one row per dish in
   the photos table with Postgres, otherwise one file per dish under DATA_DIR/photos/<slug>/. The admin page
   shrinks a photo to at most 960px before uploading, so each is roughly 50–200 KB. A dish's `photo` field holds
   a short version token; the photo URL carries it, so browsers can cache a photo for good. */
const PHOTO_MAX = 700_000;
const THUMB_MAX = 120_000; // the admin page also uploads a ~320px copy for the menu list; the full photo is for the dish sheet
const thumbId = (id) => id + ".t";
const PHOTO_DIR = path.join(DATA_DIR, "photos");
function photoType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b.length > 8 && b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return "image/png";
  return null;
}
const photoFile = (slug, id) => path.join(PHOTO_DIR, slug, id);
async function putPhoto(slug, id, mime, buf) {
  if (pool) await pool.query("INSERT INTO photos (slug, id, mime, data, updated_at) VALUES ($1, $2, $3, $4, now()) ON CONFLICT (slug, id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()", [slug, id, mime, buf]);
  else { await mkdir(path.join(PHOTO_DIR, slug), { recursive: true }); await writeFile(photoFile(slug, id) + ".tmp", buf); await rename(photoFile(slug, id) + ".tmp", photoFile(slug, id)); }
}
async function getPhoto(slug, id) {
  if (pool) { const { rows } = await pool.query("SELECT mime, data FROM photos WHERE slug = $1 AND id = $2", [slug, id]); return rows[0] ? { mime: rows[0].mime, buf: rows[0].data } : null; }
  try { const buf = await readFile(photoFile(slug, id)); return { mime: photoType(buf) || "application/octet-stream", buf }; } catch { return null; }
}
// id omitted: every photo of the restaurant. Best effort: a leftover photo is never shown, as no dish points at it.
async function dropPhotos(slug, id, keepThumb = false) {
  if (id && !keepThumb) await dropPhotos(slug, thumbId(id), true);
  try {
    if (pool) await (id ? pool.query("DELETE FROM photos WHERE slug = $1 AND id = $2", [slug, id]) : pool.query("DELETE FROM photos WHERE slug = $1", [slug]));
    else await rm(id ? photoFile(slug, id) : path.join(PHOTO_DIR, slug), { recursive: true, force: true });
  } catch (e) { console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", msg: "could not remove photo", slug, id, error: e.message })); }
}
// Stopping halfway through a body would reset the connection, and the browser would never see the 413. So a body
// declared too large is refused before it is read (Node discards the rest), and an undeclared one is read to the
// end and dropped, unless it runs far past the limit.
async function bodyRaw(req, max) {
  const tooLarge = () => Object.assign(new Error("Request too large"), { status: 413 });
  if (Number(req.headers["content-length"]) > max) throw tooLarge();
  const parts = []; let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max * 4) { req.destroy(); throw tooLarge(); }
    if (n <= max) parts.push(c);
  }
  if (n > max) throw tooLarge();
  return Buffer.concat(parts);
}

async function initDb() {
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: DATABASE_URL, max: 6 });
  // An idle client dropping (database restart, network blip) must not crash the process.
  pool.on("error", (e) => console.error("Postgres pool error:", e.message));
  await pool.query(`CREATE TABLE IF NOT EXISTS restaurants (
    slug TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS orders (
    slug TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (slug, id))`);
  await pool.query("CREATE INDEX IF NOT EXISTS orders_slug_seq ON orders (slug, seq)");
  await pool.query(`CREATE TABLE IF NOT EXISTS platform (
    key TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS photos (
    slug TEXT NOT NULL, id TEXT NOT NULL, mime TEXT NOT NULL, data BYTEA NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (slug, id))`);
  // Single writer: hold this lock for the life of the process.
  lockClient = await pool.connect();
  lockClient.on("error", (e) => { console.error("Lost the database lock connection:", e.message); process.exit(1); });
  const got = (await lockClient.query("SELECT pg_try_advisory_lock($1) AS ok", [DB_LOCK_KEY])).rows[0].ok;
  if (!got) {
    console.log("Another instance holds the database lock; waiting for it to stop...");
    await lockClient.query("SELECT pg_advisory_lock($1)", [DB_LOCK_KEY]);
    console.log("Database lock acquired.");
  }
}
let importedFromFile = false;
async function loadFromDb() {
  const { rows } = await pool.query("SELECT data FROM restaurants");
  if (!rows.length) {
    // First boot on an empty DB: import the legacy JSON store once, if present.
    if (existsSync(STORE_FILE)) {
      try {
        const raw = migrate(JSON.parse(await readFile(STORE_FILE, "utf8")));
        console.log(`Imported ${Object.keys(raw.restaurants).length} restaurant(s) from ${STORE_FILE} into Postgres`);
        importedFromFile = true;
        return raw;
      } catch (e) { console.error(`Could not import ${STORE_FILE} (${e.message}); starting fresh`); }
    }
    return { restaurants: {} };
  }
  const restaurants = {}, embedded = [];
  for (const r of rows) {
    const rest = r.data;
    // Older rows kept every order inside the restaurant document; move them to the orders table.
    if (Array.isArray(rest.orders) && rest.orders.length) embedded.push(rest);
    const legacy = Array.isArray(rest.orders) ? rest.orders : [];
    rest.orders = []; rest._legacyOrders = legacy;
    restaurants[rest.slug] = rest;
  }
  // Archived orders (old, finished, paid or cancelled) stay in the database and are not loaded; their counts are.
  const { rows: orderRows } = ARCHIVE_ON
    ? await pool.query(`SELECT slug, data FROM orders WHERE NOT ${ARCHIVED_SQL} ORDER BY slug, seq`, [ARCHIVE_MS / 1000])
    : await pool.query("SELECT slug, data FROM orders ORDER BY slug, seq");
  for (const r of orderRows) restaurants[r.slug]?.orders.push(r.data);
  if (ARCHIVE_ON) {
    const { rows: agg } = await pool.query(
      `SELECT slug, count(*)::int AS n, COALESCE(sum(CASE WHEN data->'payment'->>'state' = 'paid' THEN (data->>'total')::numeric ELSE 0 END), 0)::float8 AS collected, max(data->>'createdAt') AS last
         FROM orders WHERE ${ARCHIVED_SQL} GROUP BY slug`, [ARCHIVE_MS / 1000]);
    for (const a of agg) if (restaurants[a.slug]) archived.set(a.slug, { orders: a.n, collected: a.collected, lastAt: a.last });
  }
  for (const rest of Object.values(restaurants)) {
    const have = new Set(rest.orders.map((o) => o.id));
    for (const o of rest._legacyOrders) if (!have.has(o.id)) { rest.orders.push(o); markOrder(rest, o); }
    if (rest._legacyOrders.length) { rest.orders.sort((x, y) => orderSeq(x) - orderSeq(y)); markRest(rest); }
    delete rest._legacyOrders;
  }
  if (embedded.length) console.log(`Moved embedded orders of ${embedded.length} restaurant(s) into the orders table`);
  return { restaurants };
}
async function flushDb() {
  if (!hasDirty()) return;
  const snap = { rests: new Map(dirty.rests), orders: new Map(dirty.orders), deleted: new Map(dirty.deleted) };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const slug of snap.deleted.keys()) {
      await client.query("DELETE FROM orders WHERE slug = $1", [slug]);
      await client.query("DELETE FROM restaurants WHERE slug = $1", [slug]);
    }
    for (const slug of snap.rests.keys()) {
      const rest = store.restaurants[slug]; if (!rest) continue;
      const { orders, ...doc } = rest;
      await client.query(
        "INSERT INTO restaurants (slug, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
        [slug, JSON.stringify(doc)]);
    }
    for (const { slug, o } of snap.orders.values()) {
      await client.query(
        "INSERT INTO orders (slug, id, seq, data, updated_at) VALUES ($1, $2, $3, $4, now()) ON CONFLICT (slug, id) DO UPDATE SET data = EXCLUDED.data, seq = EXCLUDED.seq, updated_at = now()",
        [slug, o.id, orderSeq(o), JSON.stringify(o)]);
    }
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
  finally { client.release(); }
  // Clear only what was written: anything changed again during the write stays dirty.
  for (const [k, v] of snap.rests) if (dirty.rests.get(k) === v) dirty.rests.delete(k);
  for (const [k, v] of snap.orders) if (dirty.orders.get(k)?.v === v.v) dirty.orders.delete(k);
  for (const [k, v] of snap.deleted) if (dirty.deleted.get(k) === v) dirty.deleted.delete(k);
}
async function flushFile() {
  fileDirty = false;
  dirty.rests.clear(); dirty.orders.clear(); dirty.deleted.clear(); // the whole file is rewritten, so nothing needs tracking
  try {
    const tmp = `${STORE_FILE}.tmp`;
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(tmp, JSON.stringify(store), { mode: 0o600 }); // password hashes and customer data: owner-only
    await rename(tmp, STORE_FILE);
  } catch (e) { fileDirty = true; throw e; }
}

let store;
async function loadStore() {
  if (DATABASE_URL) {
    await initDb();
    store = await loadFromDb();
  } else {
    await mkdir(DATA_DIR, { recursive: true });
    if (existsSync(STORE_FILE)) {
      try { store = migrate(JSON.parse(await readFile(STORE_FILE, "utf8"))); }
      catch (e) {
        // Never silently discard data: keep the unreadable file next to the new one.
        const backup = `${STORE_FILE}.corrupt-${Date.now()}`;
        try { await rename(STORE_FILE, backup); console.error(`store.json unreadable (${e.message}); moved to ${backup}`); } catch {}
      }
    }
    fileDirty = true;
  }
  if (!store) store = { restaurants: {} };
  superOverride = await loadSuperOverride();
  await loadPlatformSettings();
  await ANALYTICS.init();
  if (importedFromFile) markAllDirty();
  // Production cleanup: the pre-launch demo tenant is deleted, never recreated.
  if (store.restaurants[LEGACY_DEMO_SLUG]) {
    delete store.restaurants[LEGACY_DEMO_SLUG]; markDeleted(LEGACY_DEMO_SLUG);
    console.log(`Removed legacy demo restaurant (${LEGACY_DEMO_SLUG})`);
  }
  for (const rest of Object.values(store.restaurants)) {
    rest.sessions ||= {};
    if (BILL.ensureBilling(BCFG, rest) | BILL.onPaymentsOpen(BCFG, rest)) markRest(rest); // restaurants from before billing get a fresh trial from this boot
    // The old default silently added a 1.5% "card surcharge" to every order, but the app takes no
    // card payments. Restaurants that still have exactly that default are reset to no charge once.
    if (rest.settings && rest.settings.v !== 2) {
      if (rest.settings.cardSurchargePct === 1.5) rest.settings.cardSurchargePct = 0;
      rest.settings.v = 2; markRest(rest);
    }
    // A WhatsApp number saved as typed (08012345678) gives a dead wa.me link: rewrite it to 234 format once.
    if (rest.settings?.whatsapp) { const w = MODE.cleanWhatsapp(rest.settings.whatsapp); if (w && w !== rest.settings.whatsapp) { rest.settings.whatsapp = w; markRest(rest); } }
    // Normalise older payment states to the manual-collection flow.
    for (const o of rest.orders || []) {
      if (o.payment?.state === "pay-at-counter") { o.payment.state = "awaiting-collection"; markOrder(rest, o); }
      if (o.payment?.state === "paid-demo") { o.payment = { state: "paid", method: "manual", confirmedAt: o.createdAt }; markOrder(rest, o); }
    }
  }
  await saveStore();
  // Writes that failed (database hiccup) are retried in the background until they land.
  setInterval(() => { if (hasDirty()) saveStore().catch(() => {}); }, 5000).unref();
  // Old finished orders leave memory every half hour (see "Archiving" above).
  if (ARCHIVE_ON) setInterval(archiveSweep, parseInt(process.env.ARCHIVE_SWEEP_MS, 10) || 30 * 60e3).unref();
}
let saveChain = Promise.resolve();
function saveStore() {
  // Serialized writes, awaited by every request that changes data (serverless
  // functions may freeze right after responding). Rejects with StorageError so
  // callers never report success for data that was not stored.
  const run = saveChain.then(async () => {
    try { if (pool) await flushDb(); else await flushFile(); }
    catch (e) { console.error("store write failed:", e.message); throw new StorageError(e.message); }
  });
  saveChain = run.catch(() => {});
  return run;
}

// --- live events (SSE), kept apart per restaurant ---
const clients = new Map(); // slug -> Set<res>  (staff screens)
const tableClients = new Map(); // "slug|tableId" -> Set<res>  (guests watching their own table)
function broadcast(slug, event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const set = clients.get(slug);
  if (set) for (const res of set) { try { res.write(msg); } catch { set.delete(res); } }
  // Guests only learn that one of their table's orders changed; they re-fetch it themselves.
  if (event === "order" && data?.tableId) {
    const tset = tableClients.get(`${slug}|${data.tableId}`);
    if (tset) { const m = `event: order\ndata: ${JSON.stringify({ id: data.id, status: data.status })}\n\n`; for (const res of tset) { try { res.write(m); } catch { tset.delete(res); } } }
  }
}
// Open an event stream. Pings keep idle connections alive through proxies (Traefik, nginx). Streams are
// capped per address, per address and restaurant (a restaurant's guests share one Wi-Fi address, so that cap is
// generous), and overall, so one client cannot hold the server's memory and sockets hostage.
const STREAM_CAPS = { perIp: parseInt(process.env.STREAMS_PER_IP, 10) || 600, perIpRest: parseInt(process.env.STREAMS_PER_IP_RESTAURANT, 10) || 300, total: parseInt(process.env.MAX_STREAMS, 10) || 5000 };
const streamCount = { total: 0, ip: new Map(), ipRest: new Map() };
const bump = (m, k, d) => { const n = (m.get(k) || 0) + d; if (n <= 0) m.delete(k); else m.set(k, n); };
// `stillAllowed` (staff streams) is re-checked on every ping, so a session that expired or was revoked loses its feed
// within 20 seconds even if nobody closes it explicitly. endAll() closes a group of streams at once.
const endAll = (set) => { if (set) for (const r of [...set]) { try { r.end(); } catch {} } };
function openStream(req, res, set, slug, stillAllowed) {
  const ip = clientIp(req), k2 = `${ip}|${slug}`;
  if (streamCount.total >= STREAM_CAPS.total || (streamCount.ip.get(ip) || 0) >= STREAM_CAPS.perIp || (streamCount.ipRest.get(k2) || 0) >= STREAM_CAPS.perIpRest)
    return tooMany(res, "Too many live connections from this address. Close some tabs and try again.", 30);
  streamCount.total++; bump(streamCount.ip, ip, 1); bump(streamCount.ipRest, k2, 1);
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write(`retry: 3000\nevent: ready\ndata: {}\n\n`);
  set.add(res);
  const ping = setInterval(() => {
    try { if (stillAllowed && !stillAllowed()) return res.end(); res.write(": ping\n\n"); } catch {}
  }, 20000);
  let closed = false;
  req.on("close", () => {
    if (closed) return; closed = true;
    clearInterval(ping); set.delete(res);
    streamCount.total--; bump(streamCount.ip, ip, -1); bump(streamCount.ipRest, k2, -1);
  });
}

const STATUSES = ["Received", "Preparing", "Ready", "Served", "Cancelled"];

function priceOrder(rest, rawItems) {
  const items = [];
  if (!Array.isArray(rawItems)) return { error: "Basket is empty" };
  if (rawItems.length > 40) return { error: "That order is too large. Please split it into smaller orders." };
  if (rawItems.reduce((n, r) => n + (Math.max(1, parseInt(r?.qty, 10) || 1)), 0) > 200) return { error: "That order is too large. Please split it into smaller orders." };
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") return { error: "Invalid basket item" };
    const menuItem = rest.menu.find((m) => m.id === raw.menuItemId);
    if (!menuItem) return { error: "That dish is no longer on the menu", unknownItem: String(raw.menuItemId).slice(0, 60) };
    if (!menuItem.available) return { error: `Sold out: ${menuItem.name}`, soldOut: menuItem.id };
    const qty = Math.max(1, Math.min(20, parseInt(raw.qty, 10) || 1));
    let unit = menuItem.price;
    const chosen = [];
    const wanted = new Set(Array.isArray(raw.modifiers) ? raw.modifiers.map(String) : []);
    for (const group of menuItem.modifierGroups || []) {
      const picked = group.options.filter((o) => wanted.has(o.id));
      if (group.required && picked.length !== 1) return { error: `Choose ${group.name} for ${menuItem.name}` };
      for (const opt of picked) { unit += opt.delta; chosen.push({ group: group.name, name: opt.name, delta: opt.delta }); }
    }
    items.push({ menuItemId: menuItem.id, name: menuItem.name, station: menuItem.station, qty, unitPrice: money(unit), modifiers: chosen, note: String(raw.note || "").slice(0, 200), lineTotal: money(unit * qty) });
  }
  if (!items.length) return { error: "Basket is empty" };
  const subtotal = money(items.reduce((s, i) => s + i.lineTotal, 0));
  const st = rest.settings, surcharges = [];
  if (st.cardSurchargePct) surcharges.push({ name: `Service charge (${st.cardSurchargePct}%)`, amount: money(subtotal * st.cardSurchargePct / 100) });
  if (st.holidayMode && st.holidaySurchargePct) surcharges.push({ name: `Public holiday surcharge (${st.holidaySurchargePct}%)`, amount: money(subtotal * st.holidaySurchargePct / 100) });
  const total = money(subtotal + surcharges.reduce((s, x) => s + x.amount, 0));
  return { items, subtotal, surcharges, total };
}

/* No payment in the app at all: a waiter collects the money in person, staff
   confirm collection on the site, and only then can the guest open that
   order's invoice and receipt. New orders start "awaiting-collection". */

/* --- Staff authentication ---------------------------------------------------
   Signed, stateless session cookie (HMAC) per restaurant, so it works on
   serverless too and a login for one restaurant never opens another. In
   production without SESSION_SECRET a random secret is generated at boot, so
   cookies cannot be forged (they just expire on restart). */
/* Fail fast on weak production config (long-lived servers; Vercel keeps the
   boot-time random secret fallback since it is configured per deployment). */
if (IS_PROD && !process.env.VERCEL) {
  const missing = [];
  if (!process.env.SESSION_SECRET) missing.push("SESSION_SECRET");
  if (!process.env.PUBLIC_BASE_URL) missing.push("PUBLIC_BASE_URL");
  if (missing.length) { console.error(`Refusing to start in production: missing ${missing.join(", ")}`); process.exit(1); }
}
const SESSION_SECRET = process.env.SESSION_SECRET || (IS_PROD ? crypto.randomBytes(32).toString("hex") : "dev-only-change-me-in-production");
if (IS_PROD && !process.env.SESSION_SECRET) console.warn("SESSION_SECRET is not set: staff sessions will not survive restarts or span instances.");
const SESSION_MS = 12 * 60 * 60 * 1000;
const signPayload = (payload) => crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
const cookieName = (slug) => `qr_staff_${slug}`;
// A session is bound to the account it was issued for: the fingerprint covers the restaurant's
// creation time, the username and the password hash. Resetting the password, removing the account,
// or deleting and re-registering the address therefore ends every old session at once.
const fingerprint = (rest, acct) => crypto.createHash("sha256").update(`${rest.createdAt}|${String(acct.username).toLowerCase()}|${acct.hash}`).digest("base64url").slice(0, 22);
function makeSession(acct, rest) {
  const payload = b64url(JSON.stringify({ u: acct.username, r: acct.role, s: rest.slug, f: fingerprint(rest, acct), exp: Date.now() + SESSION_MS }));
  return `${payload}.${signPayload(payload)}`;
}
function staffFromReq(req, rest) {
  const prefix = cookieName(rest.slug) + "=";
  const raw = String(req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix));
  if (!raw) return null;
  const [payload, sig] = raw.slice(prefix.length).split(".");
  if (!payload || !sig || !safeEq(sig, signPayload(payload))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!(s.u && s.r && s.s === rest.slug && s.exp > Date.now())) return null;
    const acct = rest.staff.find((a) => a.username.toLowerCase() === String(s.u).toLowerCase());
    if (!acct || acct.role !== s.r || !safeEq(s.f || "", fingerprint(rest, acct))) return null;
    return { username: acct.username, role: acct.role };
  } catch { return null; }
}
function sessionCookie(req, slug, value, maxAgeSec) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `${cookieName(slug)}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}
function requireStaff(req, res, rest, roles) {
  const staff = staffFromReq(req, rest);
  if (!staff) { json(res, 401, { error: "Staff sign-in required", code: "AUTH_REQUIRED" }); return null; }
  if (roles && !roles.includes(staff.role)) { json(res, 403, { error: "Your staff role cannot do this", code: "FORBIDDEN" }); return null; }
  return staff;
}
// Client address. X-Forwarded-For is only believed when a proxy we run sets it: TRUST_PROXY is the
// number of proxy hops in front of the app (1 for Traefik/nginx, 2 for Cloudflare + Traefik; "true" = 1;
// Vercel counts as 1). A proxy appends the address it saw to the END of the header, so the entry that many
// places from the right is the real client; anything a visitor put in front of it is ignored. (The first
// entry is attacker-controlled, which would let anyone dodge the login and signup limits by rotating it.)
const TRUST_HOPS = process.env.VERCEL ? 1 : /^\d+$/.test(process.env.TRUST_PROXY || "") ? parseInt(process.env.TRUST_PROXY, 10) : /^(true|yes)$/i.test(process.env.TRUST_PROXY || "") ? 1 : 0;
function clientIp(req) {
  if (TRUST_HOPS > 0) {
    const chain = String(req.headers["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (chain.length >= TRUST_HOPS) return chain[chain.length - TRUST_HOPS];
  }
  return req.socket?.remoteAddress || "?";
}
// Login throttle: 8 failures per IP and restaurant per 5 minutes.
const loginFails = new Map();
const failKey = (ip, slug) => `${slug}|${ip}`;
function loginThrottled(ip, slug) { const rec = loginFails.get(failKey(ip, slug)); return rec && rec.count >= 8 && rec.until > Date.now(); }
function noteLoginFail(ip, slug) {
  if (loginFails.size > 5000) loginFails.clear();
  const k = failKey(ip, slug), rec = loginFails.get(k) || { count: 0, until: 0 };
  rec.count += 1; rec.until = Date.now() + 5 * 60 * 1000; loginFails.set(k, rec);
}
// Account lockout. The per-address limit above stops one machine; this stops many machines guessing one account.
// After LOGIN_MAX_FAILS wrong passwords (any addresses) inside the window the account refuses every attempt, even the
// right password, until LOGIN_LOCK_MS passes. Unknown usernames are counted the same way, so a locked reply does not
// reveal whether an account exists.
const LOGIN_MAX_FAILS = parseInt(process.env.LOGIN_MAX_FAILS, 10) || 10, LOGIN_LOCK_MS = parseInt(process.env.LOGIN_LOCK_MS, 10) || 15 * 60e3;
const acctFails = new Map(); // "scope|username" -> { n, first, lockedUntil }
const acctKey = (scope, username) => `${scope}|${String(username || "").trim().toLowerCase().slice(0, 64)}`;
const accountLocked = (scope, username) => { const r = acctFails.get(acctKey(scope, username)); return !!r && r.lockedUntil > Date.now(); };
function noteAccountFail(scope, username) {
  if (acctFails.size > 5000) acctFails.clear();
  const k = acctKey(scope, username), now = Date.now();
  let r = acctFails.get(k);
  if (!r || (r.lockedUntil && r.lockedUntil <= now) || now - r.first > LOGIN_LOCK_MS) r = { n: 0, first: now, lockedUntil: 0 };
  if (++r.n >= LOGIN_MAX_FAILS) r.lockedUntil = now + LOGIN_LOCK_MS;
  acctFails.set(k, r);
}
const clearAccountFails = (scope, username) => acctFails.delete(acctKey(scope, username));
// A browser that has signed in to an account before carries a signed "known device" cookie for it. The lockout does not
// apply to that browser (the password is still required, and the per-address limit still applies), so someone who merely
// knows a username cannot shut the real user out by guessing against it.
const DEVICE_MS = 90 * 86400e3;
const deviceCookieName = (scope) => `qr_dev_${scope}`;
function knownDevice(req, scope, username) {
  const prefix = deviceCookieName(scope) + "=";
  const raw = String(req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix));
  if (!raw) return false;
  const [payload, sig] = raw.slice(prefix.length).split(".");
  if (!payload || !sig || !safeEq(sig, signPayload(payload))) return false;
  try {
    const d = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return d.s === scope && d.u === String(username || "").trim().toLowerCase() && d.exp > Date.now();
  } catch { return false; }
}
function deviceCookie(req, scope, username) {
  const payload = b64url(JSON.stringify({ u: String(username).toLowerCase(), s: scope, exp: Date.now() + DEVICE_MS }));
  return `${deviceCookieName(scope)}=${payload}.${signPayload(payload)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${DEVICE_MS / 1000}${req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""}`;
}
const LOCKED_MSG = "Too many failed sign-ins for this account. Try again in a few minutes.";
// Signup throttle: 5 new restaurants per IP per hour.
const signups = new Map();
const recentSignups = (ip) => (signups.get(ip) || []).filter((t) => Date.now() - t < 3600e3);
const SIGNUP_LIMIT = parseInt(process.env.SIGNUP_PER_HOUR, 10) || 5; // per address per hour
const signupThrottled = (ip) => recentSignups(ip).length >= SIGNUP_LIMIT;
const signupWait = (ip) => Math.max(1, Math.ceil((Math.min(...recentSignups(ip)) + 3600e3 - Date.now()) / 1000));
function noteSignup(ip) { if (signups.size > 5000) signups.clear(); signups.set(ip, [...recentSignups(ip), Date.now()]); }

// Sliding-window style counters for anonymous (guest) endpoints. true = limit exceeded.
const buckets = new Map();
function rateHit(key, limit, windowMs) {
  const now = Date.now();
  if (buckets.size > 20000) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.reset <= now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  return ++b.n > limit;
}
/* Seconds until a rate-limit bucket empties, and a plain-words version for messages ("about 20 minutes"). */
const rateWait = (key, fallback = 60) => { const b = buckets.get(key); return b ? Math.max(1, Math.ceil((b.reset - Date.now()) / 1000)) : fallback; };
const waitWords = (sec) => sec < 90 ? `${sec} seconds` : sec < 5400 ? `about ${Math.round(sec / 60)} minutes` : `about ${Math.round(sec / 3600)} hours`;
// JSON replies over 1 KB are gzipped for clients that accept it (a busy admin list is ~130 KB of repetitive JSON).
const json = (res, code, body, headers) => {
  const buf = Buffer.from(JSON.stringify(body));
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Accept-Encoding", ...headers };
  if (buf.length > 1024 && res.acceptsGzip) {
    zlib.gzip(buf, (err, z) => {
      if (res.writableEnded || res.headersSent) return;
      if (err) { res.writeHead(code, { ...h, "Content-Length": buf.length }); return res.end(buf); }
      res.writeHead(code, { ...h, "Content-Encoding": "gzip", "Content-Length": z.length }); res.end(z);
    });
    return;
  }
  res.writeHead(code, { ...h, "Content-Length": buf.length }); res.end(buf);
};
// State-changing API calls must come from our own pages. Browsers label every request: a call made by another
// site (or another subdomain of the same domain, which SameSite cookies still treat as "same site") says so in
// Sec-Fetch-Site and Origin, and is refused. Plain tools such as curl send neither header and are unaffected,
// and they cannot ride on a victim's cookies anyway.
const OWN_HOSTS = new Set([String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "").replace(/^https?:\/\//, "")].filter(Boolean));
function fromOwnPage(req) {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  if (origin) {
    try { const host = new URL(origin).host; if (host !== req.headers.host && !OWN_HOSTS.has(host)) return false; } catch { return false; }
  }
  return true;
}
const tooMany = (res, msg, retry = 60) => json(res, 429, { error: msg }, { "Retry-After": String(retry) });
async function bodyJson(req) {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 100_000) { const e = new Error("Request too large"); e.status = 413; throw e; } }
  try { const v = JSON.parse(s || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/* --- Validation helpers --- */
const slugify = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
function slugProblem(slug) {
  if (typeof slug !== "string" || slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) return "Use 3–40 letters, numbers and single hyphens.";
  if (RESERVED_SLUGS.has(slug)) return "That address is reserved. Try another.";
  if (store.restaurants[slug]) return "That address is already taken.";
  return null;
}
function cleanDish(b, partial, strictStation = true) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (!partial || has("name")) { const v = String(b.name ?? "").trim(); if (!v || v.length > 80) return { error: "Dish name is required (up to 80 characters)." }; out.name = v; }
  if (!partial || has("desc")) out.desc = String(b.desc ?? "").trim().slice(0, 200);
  if (!partial || has("price")) {
    const v = parseAmount(b.price);
    if (v === null) return { error: `Price must be a number. ${NUM_HINT}`, field: "price" };
    if (v <= 0 || v > 1e7) return { error: "Enter a price above 0 and up to 10,000,000.", field: "price" };
    out.price = money(v);
  }
  if (!partial || has("category")) { const v = String(b.category ?? "").trim(); if (!v || v.length > 30) return { error: "Category is required (up to 30 characters)." }; out.category = v; }
  if (!partial || has("station")) { if (!STATIONS.includes(b.station) && !(b.station === undefined && !strictStation)) return { error: `Station must be one of: ${STATIONS.join(", ")}.` }; out.station = b.station ?? "Kitchen"; }
  if (!partial || has("dietary")) out.dietary = (Array.isArray(b.dietary) ? b.dietary : []).filter((d) => DIETARY.includes(d)).filter((d, i, a) => a.indexOf(d) === i);
  if (has("available")) out.available = !!b.available;
  if (has("lowStockAt")) { const c = MODE.cleanStockFields({ lowStockAt: b.lowStockAt }); if (c.error) return c; out.lowStockAt = c.value.lowStockAt; }
  if (has("ingredients")) { const c = MODE.cleanIngredients(b.ingredients); if (c.error) return c; out.ingredients = c.value; }
  return { value: out };
}
// COLLECT_MANAGER_ONLY=1: only managers may mark an order as collected/paid (default: kitchen staff can too).
const COLLECT_MANAGER_ONLY = /^(1|true|yes)$/i.test(String(process.env.COLLECT_MANAGER_ONLY || ""));
const pct = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
/* Strict number from a form box. Accepts a finite number, or text like 2500, 2,500.50 or 4,500 (commas only as thousands
   separators). Anything else ("N2500", "₦2000", "abc", "7,5", "10%", empty) is refused instead of quietly becoming 0. */
const NUM_TEXT = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
function parseAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  return NUM_TEXT.test(t) ? Number(t.replace(/,/g, "")) : null;
}
const NUM_HINT = "Enter numbers only, for example 2500 or 4,500.";
// Percent boxes (service charge, holiday surcharge, VAT): a comma is never valid, so "7,5" is refused instead of read as 75.
const parsePct = (v) => (typeof v === "string" && v.includes(",") ? null : parseAmount(v));
const PCT_HINT = "Use a dot for decimals, for example 7.5 (not 7,5).";

/* A key up to 80 characters is kept as sent; a longer one is hashed to a fixed 46-character form, so it still de-duplicates. */
const idemKeyOf = (k) => { const t = String(k); return t.length <= 80 ? t : "h:" + crypto.createHash("sha256").update(t).digest("base64url"); };

/* Manager sign-in by email, without the business address. The email is looked up across businesses; the password is checked
   against each manager account with that email (at most EMAIL_LOGIN_MAX distinct passwords, so one attempt cannot make the server hash for
   everyone). Exactly one match signs in. If the password fits several businesses, nothing is signed in and the person
   chooses one (the same call again with "slug"), so no one lands in the wrong business. Unknown email, wrong password and
   locked look alike; the usual per-address and per-account limits apply, under the scope "@email". */
const EMAIL_LOGIN_MAX = 5, MAX_LINKED_BUSINESSES = 10;
async function emailLogin(req, res) {
  const ip = clientIp(req), b = await bodyJson(req), email = cleanEmail(b.email), SCOPE = "@email";
  const fail = () => { noteLoginFail(ip, SCOPE); noteAccountFail(SCOPE, email || "?"); return json(res, 401, { error: "Wrong email or password" }); };
  if (loginThrottled(ip, SCOPE) || (email && accountLocked(SCOPE, email) && !knownDevice(req, SCOPE, email))) return tooMany(res, LOCKED_MSG, Math.ceil(LOGIN_LOCK_MS / 1000));
  const password = String(b.password || "");
  if (!email || !password || password.length > 200) return fail();
  const matches = [];
  for (const rest of Object.values(store.restaurants)) {
    const acct = rest.staff.find((a) => a.role === "manager" && a.email === email);
    if (acct) matches.push({ rest, acct });
  }
  // Businesses added from inside share one password hash, so each distinct hash is checked once (at most EMAIL_LOGIN_MAX).
  const verdict = new Map();
  let passed = [];
  if (!matches.length) await checkPassword(password, DUMMY_HASH);
  for (const m of matches) {
    if (!verdict.has(m.acct.hash)) { if (verdict.size >= EMAIL_LOGIN_MAX) continue; verdict.set(m.acct.hash, await checkPassword(password, m.acct.hash)); }
    if (verdict.get(m.acct.hash)) passed.push(m);
  }
  if (b.slug) passed = passed.filter((m) => m.rest.slug === String(b.slug).trim().toLowerCase());
  if (!passed.length) return fail();
  if (passed.length > 1) return json(res, 200, { choose: passed.map((m) => ({ slug: m.rest.slug, name: m.rest.name, mode: MODE.modeOf(m.rest) })) });
  const { rest, acct } = passed[0];
  loginFails.delete(failKey(ip, SCOPE)); clearAccountFails(SCOPE, email);
  res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": [sessionCookie(req, rest.slug, makeSession(acct, rest), SESSION_MS / 1000), deviceCookie(req, SCOPE, email), deviceCookie(req, rest.slug, acct.username)] });
  return res.end(JSON.stringify({ slug: rest.slug, user: acct.username, role: acct.role, next: `/r/${rest.slug}/admin` }));
}

/* "Forgot password" from the email-only login page: one reset link per manager account with that email. The reply is the same
   whether or not anything exists or was sent. Limits per address and per email, as on the per-business reset. */
async function emailForgot(req, res) {
  const ip = clientIp(req), b = await bodyJson(req), email = cleanEmail(b.email);
  if (rateHit(`fgt:ip:${ip}`, 6, 3600e3)) return tooMany(res, `Too many reset requests from this address. Try again in ${waitWords(rateWait(`fgt:ip:${ip}`, 3600))}.`, rateWait(`fgt:ip:${ip}`, 3600));
  const enabled = MAIL_ON && !!resetBase(req);
  if (email && enabled && !rateHit(`fgt:@email:${email}`, 3, 3600e3)) {
    let n = 0;
    for (const rest of Object.values(store.restaurants)) {
      const acct = rest.staff.find((a) => a.role === "manager" && a.email === email);
      if (!acct) continue;
      mailLater(acct.email, `Reset your ${oneLine(rest.name)} password`,
        `Hello ${acct.username},\n\nSomeone asked to reset the password for "${acct.username}" at ${oneLine(rest.name)} on ChopCue.\nTo choose a new password, open this link within 1 hour:\n\n${resetBase(req)}/r/${rest.slug}/reset#t=${makeResetToken(rest, acct)}\n\nIf you did not ask for this, ignore this email: your password has not changed.\n`);
      if (++n >= EMAIL_LOGIN_MAX) break;
    }
  }
  return json(res, 200, { ok: true, enabled, support: SUPPORT });
}

/* `inherit` ({ username, hash, email }) is set when a signed-in manager adds another business: the new business reuses that
   manager's login, so the same email and password open both, and nothing about the password is asked or checked again. */
/* One login, one password: when a manager changes the password (or the email) in one business, every other business tied to
   the same login (same email and same password hash, see "one login, several businesses") gets the same change. Removing the
   email only unties this business. Sessions in the other businesses end with the old hash; "switch" issues a fresh one. */
async function syncLinked(rest, oldEmail, oldHash, newHash, newEmail) {
  if (!oldEmail) return;
  for (const r of Object.values(store.restaurants)) {
    if (r === rest) continue;
    const a = r.staff.find((x) => x.role === "manager" && x.email === oldEmail && x.hash === oldHash);
    if (!a) continue;
    a.hash = newHash; if (newEmail) a.email = newEmail;
    await persist(r); endAll(clients.get(r.slug));
  }
}

async function createRestaurant(req, res, inherit = null) {
  const ip = clientIp(req);
  if (signupThrottled(ip)) { const w = signupWait(ip); return tooMany(res, `Too many restaurants created from this address. Try again in ${waitWords(w)}.`, w); }
  const b = await bodyJson(req);
  const name = String(b.name || "").trim();
  if (name.length < 2 || name.length > 60) return json(res, 400, { error: "Restaurant name must be 2–60 characters.", field: "name" });
  const slug = String(b.slug || slugify(name)).trim().toLowerCase();
  const problem = slugProblem(slug);
  if (problem) return json(res, store.restaurants[slug] ? 409 : 400, { error: problem, field: "slug" });
  // Usernames are taken exactly as typed: no silent trimming, and no whitespace at all.
  const username = inherit ? inherit.username : String(b.username || "");
  if (!inherit && /\s/.test(username)) return json(res, 400, { error: "Username can’t contain spaces.", field: "username" });
  if (!inherit && !/^[A-Za-z0-9._-]{3,32}$/.test(username)) return json(res, 400, { error: "Use 3–32 letters, numbers, dots, dashes or underscores.", field: "username" });
  if (!inherit && /^kitchen(-screen)?$/i.test(username)) return json(res, 400, { error: "That username is kept for the kitchen screen.", field: "username" });
  const password = inherit ? "" : String(b.password || "");
  if (!inherit && password.length < 8 || password.length > 200) return json(res, 400, { error: "Password must be at least 8 characters.", field: "password" });
  const kitchenPassword = String(b.kitchenPassword || "");
  if (kitchenPassword && (kitchenPassword.length < 8 || kitchenPassword.length > 200)) return json(res, 400, { error: "Kitchen password must be at least 8 characters.", field: "kitchenPassword" });
  if (kitchenPassword && !inherit && kitchenPassword === password) return json(res, 400, { error: "Use a different password from your own.", field: "kitchenPassword" });
  // Required: it is how the manager gets a link to reset a forgotten password.
  if (!inherit && String(b.email ?? "").trim() === "") return json(res, 400, { error: "Enter your email address.", field: "email" });
  const email = inherit ? inherit.email : cleanEmail(b.email);
  if (!email) return json(res, 400, { error: "Enter a valid email address.", field: "email" });
  if (!inherit && madeUpEmail(email)) return json(res, 400, { error: MADE_UP_MSG, field: "email" });
  const mode = b.mode === undefined || b.mode === "" ? "restaurant" : b.mode;
  if (!MODE.MODES.includes(mode)) return json(res, 400, { error: `Mode must be one of: ${MODE.MODES.join(", ")}.`, field: "mode" });
  let tables = 10; // default when left blank
  if (mode !== "restaurant") tables = 0; // a shop or events account has no tables and no kitchen screen
  else if (b.tables !== undefined && b.tables !== null && b.tables !== "") {
    tables = Number(b.tables);
    if (!Number.isInteger(tables) || tables < 1 || tables > 60) return json(res, 400, { error: "Enter a whole number from 1 to 60.", field: "tables" });
  }
  const trialCap = BILL.planById(BCFG, BCFG.trialPlan).tables;
  if (BCFG.enforce && tables > trialCap) return json(res, 400, { error: `The free trial includes up to ${trialCap} tables. Start with ${trialCap} or fewer; you can add more on a bigger plan.`, field: "tables" });
  const rest = newRestaurant({ slug, name, tables, sampleMenu: b.sampleMenu === true, mode }); // new restaurants start with an empty menu; the sample menu is opt-in via the API only
  rest.staff.push({ username, role: "manager", hash: inherit ? inherit.hash : await hashPassword(password), email });
  if (kitchenPassword && mode === "restaurant") rest.staff.push({ username: "kitchen", role: "kitchen", hash: await hashPassword(kitchenPassword) });
  if (store.restaurants[slug]) return json(res, 409, { error: "That address is already taken.", field: "slug" }); // lost a race while hashing
  store.restaurants[slug] = rest; noteSignup(ip);
  try { await persist(rest); }
  catch (e) { delete store.restaurants[slug]; markDeleted(slug); throw e; } // never keep a restaurant that was not stored
  res.writeHead(201, { "Content-Type": "application/json", "Set-Cookie": [sessionCookie(req, slug, makeSession(rest.staff[0], rest), SESSION_MS / 1000), deviceCookie(req, slug, username)] });
  const base = resetBase(req), pagePath = `/r/${slug}`;
  welcomeMail(email, rest, mode, base);
  res.end(JSON.stringify({ slug, name, adminUrl: `${pagePath}/admin`, publicPath: pagePath, publicUrl: base ? base + pagePath : null, kitchenUser: kitchenPassword && mode === "restaurant" ? "kitchen" : null, mode }));
}

/* Welcome email after a business is created: its public address to share, and the admin address. Sent in the background. */
const WELCOME = {
  restaurant: { what: "restaurant", share: "Print your table QR codes from the admin screen and put them on your tables. Guests scan, order and you see it on your kitchen screen." },
  shop: { what: "menu", share: "Send your menu link to customers on WhatsApp, Instagram or anywhere. They pick items and the order opens in your WhatsApp." },
  events: { what: "events page", share: "Send your events link to people planning an event. They see your packages and send you an enquiry." },
};
function welcomeMail(to, rest, mode, base) {
  const w = WELCOME[mode] || WELCOME.restaurant, name = oneLine(rest.name);
  const pub = base ? `${base}/r/${rest.slug}` : "", adm = base ? `${base}/r/${rest.slug}/admin` : "";
  mailLater(to, `Welcome to ChopCue: ${name} is ready`,
    `Hello,\n\nWelcome to ChopCue. "${name}" is set up, and your free trial has started.\n\n` +
    (pub ? `Your ${w.what} address (share this):\n${pub}\n\nYour admin screen (for you only):\n${adm}\n\n` : "") +
    `${w.share}\n\nTo log in later, go to ${base ? base + "/login" : "the ChopCue login page"} and use your email and password.\n\nIf you did not create this, reply to this email or ignore it.\n`);
}

/* --- Printable invoice / receipt (guest opens after payment is confirmed) --- */
const htmlEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Receipts are printed on the server, so format times in the restaurant's own zone, not the server's (UTC in Docker).
const APP_TZ = process.env.APP_TIMEZONE || "Africa/Lagos";
const docTime = (iso) => new Date(iso).toLocaleString("en-NG", { timeZone: APP_TZ, year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
const CURRENCY = "NGN"; // every amount in the product is Nigerian naira
const docMoney = (n) => Number(n).toLocaleString("en-NG", { style: "currency", currency: CURRENCY, minimumFractionDigits: 2, maximumFractionDigits: 2 });
function docLocked(res, msg) {
  res.writeHead(403, { "Content-Type": "text/html" });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt or invoice not available</title><style>body{margin:0;background:#faf7e9;color:#1a221d;font:16px/1.5 system-ui,sans-serif}main{max-width:32rem;margin:14vh auto;padding:0 1.25rem}h1{letter-spacing:-.02em}</style><main><h1>Not available</h1><p>${htmlEsc(msg)}</p></main>`);
}
function docPage(rest, o, kind) {
  const isReceipt = kind === "receipt", void_ = o.payment?.state === "void";
  const contact = [rest.settings?.address, rest.settings?.phone, rest.settings?.taxNumber && `Tax no. ${rest.settings.taxNumber}`].filter(Boolean).map(htmlEsc).join(" · ");
  // Menu prices already include VAT, so the line shows how much of the total is VAT; it never changes the total.
  const vatRate = Number(rest.settings?.vatPct) || 0;
  const vatRow = vatRate > 0 ? `<tr><td colspan="2"><small>Includes VAT (${vatRate}%)</small></td><td class="n"><small>${docMoney(money(o.total * vatRate / (100 + vatRate)))}</small></td></tr>` : "";
  const rows = (o.items || []).map((i) => `<tr><td>${i.qty} × ${htmlEsc(i.name)}${i.modifiers?.length ? `<br><small>${i.modifiers.map((m) => htmlEsc(m.name)).join(", ")}</small>` : ""}</td><td class="n">${docMoney(i.unitPrice)}</td><td class="n">${docMoney(i.lineTotal)}</td></tr>`).join("");
  const sur = (o.surcharges || []).map((s) => `<tr><td colspan="2">${htmlEsc(s.name)}</td><td class="n">${docMoney(s.amount)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${void_ ? "VOID " : ""}${isReceipt ? "RECEIPT" : "INVOICE"} ${htmlEsc(o.id)} — ${htmlEsc(rest.name)}</title>
<style>body{margin:0;background:#fff;color:#1a221d;font:15px/1.5 system-ui,sans-serif}main{max-width:36rem;margin:2rem auto;padding:0 1.25rem}h1{letter-spacing:.08em;margin:.2rem 0}.void{border-color:#a32020;color:#a32020}.paid{display:inline-block;border:2px solid #0e3727;color:#0e3727;font-weight:800;letter-spacing:.1em;padding:.15rem .6rem;border-radius:.4rem;transform:rotate(-3deg)}table{width:100%;border-collapse:collapse;margin:1rem 0}td,th{padding:.4rem .2rem;border-bottom:1px solid #e5e0cf;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap}.tot td{font-weight:800;font-size:1.05rem;border-top:2px solid #1a221d}button{padding:.6rem 1.2rem;border-radius:999px;border:0;background:#0e3727;color:#fff;font-weight:700;cursor:pointer}@media print{button{display:none}}</style>
<main><p>${htmlEsc(rest.name)}${contact ? `<br><small>${contact}</small>` : ""}</p><h1>${isReceipt ? "RECEIPT" : "INVOICE"}</h1>
<p>Order <b>${htmlEsc(o.id)}</b> · ${htmlEsc(o.tableLabel)}<br>Ordered ${docTime(o.createdAt)}<br>${void_ ? `<span class="paid void">VOID</span>` : `<span class="paid">PAID</span>`}</p>
<table><tr><th>Item</th><th class="n">Each</th><th class="n">Total</th></tr>${rows}
<tr><td colspan="2">Subtotal</td><td class="n">${docMoney(o.subtotal)}</td></tr>${sur}
<tr class="tot"><td colspan="2">Total ${void_ ? "(void)" : isReceipt ? "paid" : ""} (${CURRENCY})</td><td class="n">${docMoney(o.total)}</td></tr>${vatRow}</table>
${void_ ? `<p><b>This order was cancelled${o.payment.voidedAt ? " on " + docTime(o.payment.voidedAt) : ""} after payment, and the payment is void. Nothing is owed on this document.</b></p>` : isReceipt ? `<p>Payment collected in person by your waiter and confirmed ${o.payment.confirmedAt ? "on " + docTime(o.payment.confirmedAt) : ""}. Thank you.</p>` : `<p>Payment for this order has been collected in person and confirmed. This invoice records the amount paid.</p>`}
<button onclick="window.print()">Print / save as PDF</button></main>`;
}

/* --- Super admin: one platform operator, env credentials, own cookie --------
   Sees and moderates every restaurant, but is not a restaurant session and
   no restaurant session opens it. Unconfigured (no env) means disabled. */
/* Credentials. SUPERADMIN_PASSWORD_HASH (a scrypt hash made by `node scripts/superadmin-setup.mjs`) is preferred, so no
   plaintext password sits in the environment; SUPERADMIN_PASSWORD still works. SUPERADMIN_TOTP_SECRET (base32) adds a
   second factor: a 6-digit code from an authenticator app, accepted once per 30-second step. */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(str) {
  let bits = "";
  for (const c of String(str).toUpperCase().replace(/[\s=-]/g, "")) { const v = B32.indexOf(c); if (v < 0) return null; bits += v.toString(2).padStart(5, "0"); }
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totpAt(key, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", key).update(msg).digest(), o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
let lastTotpStep = 0; // a code is good once: replaying one that was just used is refused
function totpCheck(key, code) {
  const now = Math.floor(Date.now() / 30e3);
  for (const step of [now - 1, now, now + 1]) { // one step either side for clock drift
    if (step > lastTotpStep && safeEq(totpAt(key, step), code)) { lastTotpStep = step; return true; }
  }
  return false;
}
// The setup script prints the hash as scrypt.<salt>.<hash>: a dollar sign in an environment value is treated as a variable
// by Docker Compose and shells and would silently mangle it. The staff-style scrypt$<salt>$<hash> form is accepted too.
const superHash = String(process.env.SUPERADMIN_PASSWORD_HASH || "").trim().replace(/^scrypt\.([^.$]+)\.([^.$]+)$/, (_, salt, h) => "scrypt" + String.fromCharCode(36) + salt + String.fromCharCode(36) + h);
const SUPERADMIN = { username: process.env.SUPERADMIN_USER || "", password: process.env.SUPERADMIN_PASSWORD || "", hash: superHash, totp: null };
if (process.env.SUPERADMIN_TOTP_SECRET) {
  SUPERADMIN.totp = b32decode(process.env.SUPERADMIN_TOTP_SECRET);
  // Never fall back to password-only when a second factor was asked for.
  if (!SUPERADMIN.totp || SUPERADMIN.totp.length < 10) { console.error("Refusing to start: SUPERADMIN_TOTP_SECRET is not a valid base32 secret. Make one with: node scripts/superadmin-setup.mjs"); process.exit(1); }
}
if (SUPERADMIN.hash && !/^scrypt\$[^$]+\$[^$]+$/.test(SUPERADMIN.hash)) { console.error("Refusing to start: SUPERADMIN_PASSWORD_HASH is not a valid hash. Make one with: node scripts/superadmin-setup.mjs"); process.exit(1); }
const superConfigured = () => !!SUPERADMIN.username && !!(SUPERADMIN.hash || SUPERADMIN.password);
if (IS_PROD && superConfigured()) {
  if (!SUPERADMIN.hash) console.warn("Super admin: SUPERADMIN_PASSWORD is plaintext in the environment. Use SUPERADMIN_PASSWORD_HASH (node scripts/superadmin-setup.mjs).");
  if (!SUPERADMIN.totp) console.warn("Super admin: no second factor. Set SUPERADMIN_TOTP_SECRET (node scripts/superadmin-setup.mjs).");
}
/* A password chosen through the email reset ("Forgot password" on /superadmin) cannot live in the environment, so its hash is
   stored beside the data (the `platform` table, or DATA_DIR/platform.json without Postgres). It only counts while the
   environment's own credential is the one it was made against: put a new SUPERADMIN_PASSWORD_HASH in the environment and
   that wins again. The environment is always the way back in if the email or the stored value is ever in doubt. */
const PLATFORM_FILE = path.join(DATA_DIR, "platform.json");
let superOverride = null; // { hash, base, at } or null
const envCredId = () => crypto.createHash("sha256").update(`${SUPERADMIN.hash || SUPERADMIN.password}`).digest("base64url").slice(0, 22);
const superCred = () => (superOverride && SUPERADMIN.username && safeEq(superOverride.base, envCredId()) ? { hash: superOverride.hash, password: "" } : { hash: SUPERADMIN.hash, password: SUPERADMIN.password });
async function loadSuperOverride() {
  let o = null;
  if (pool) o = (await pool.query("SELECT data FROM platform WHERE key = 'superadmin'")).rows[0]?.data || null;
  else if (existsSync(PLATFORM_FILE)) {
    try { o = JSON.parse(await readFile(PLATFORM_FILE, "utf8")); } catch (e) { console.error(`platform.json unreadable (${e.message}); using the environment's super admin password`); }
  }
  return o && typeof o.hash === "string" && /^scrypt\$[^$]+\$[^$]+$/.test(o.hash) && typeof o.base === "string" ? o : null;
}
async function saveSuperOverride(o) {
  try {
    if (pool) await pool.query("INSERT INTO platform (key, data, updated_at) VALUES ('superadmin', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [JSON.stringify(o)]);
    else { await mkdir(DATA_DIR, { recursive: true }); await writeFile(`${PLATFORM_FILE}.tmp`, JSON.stringify(o), { mode: 0o600 }); await rename(`${PLATFORM_FILE}.tmp`, PLATFORM_FILE); }
  } catch (e) { console.error("platform write failed:", e.message); throw new StorageError(e.message); }
  superOverride = o;
}
/* Settings the super admin can change from the dashboard without a redeploy. Today: the default free-trial length for NEW
   sign-ups. The environment's TRIAL_DAYS is the starting value; a saved value wins until the super admin clears it. */
const SETTINGS_FILE = path.join(DATA_DIR, "platform-billing.json");
const ENV_TRIAL_DAYS = BCFG.trialDays;
let PSET = {}; // everything saved so far, so saving one setting never erases another
async function loadPlatformSettings() {
  let o = null;
  if (pool) o = (await pool.query("SELECT data FROM platform WHERE key = 'billing-settings'")).rows[0]?.data || null;
  else if (existsSync(SETTINGS_FILE)) {
    try { o = JSON.parse(await readFile(SETTINGS_FILE, "utf8")); } catch (e) { console.error(`platform-billing.json unreadable (${e.message}); using TRIAL_DAYS from the environment`); }
  }
  PSET = o && typeof o === "object" ? o : {};
  if (o && Number.isInteger(o.trialDays) && o.trialDays >= 0 && o.trialDays <= 365) BCFG.trialDays = o.trialDays;
  if (o?.modePlans) { const c = BILL.cleanModeSettings(BILL.DEFAULT_MODE_SETTINGS, o.modePlans); if (c.value) BILL.applyModeSettings(BCFG, c.value); }
}
async function savePlatformSettings(patch) {
  const o = { ...PSET, ...patch };
  try {
    if (pool) await pool.query("INSERT INTO platform (key, data, updated_at) VALUES ('billing-settings', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [JSON.stringify(o)]);
    else { await mkdir(DATA_DIR, { recursive: true }); await writeFile(`${SETTINGS_FILE}.tmp`, JSON.stringify(o), { mode: 0o600 }); await rename(`${SETTINGS_FILE}.tmp`, SETTINGS_FILE); }
  } catch (e) { console.error("platform settings write failed:", e.message); throw new StorageError(e.message); }
  PSET = o;
}
const platformSettings = () => ({ trialDays: BCFG.trialDays, envTrialDays: ENV_TRIAL_DAYS, customTrialDays: BCFG.trialDays !== ENV_TRIAL_DAYS, modePlans: BCFG.modeSettings, defaultModePlans: BILL.DEFAULT_MODE_SETTINGS });
/* Visit analytics (see analytics.js): counters saved as one document, in the platform table or DATA_DIR/analytics.json. */
const ANALYTICS_FILE = path.join(DATA_DIR, "analytics.json");
const ANALYTICS = ANA.createAnalytics({
  secret: SESSION_SECRET,
  load: async () => {
    try {
      if (pool) return (await pool.query("SELECT data FROM platform WHERE key = 'analytics'")).rows[0]?.data || null;
      return existsSync(ANALYTICS_FILE) ? JSON.parse(await readFile(ANALYTICS_FILE, "utf8")) : null;
    } catch (e) { console.error(`analytics unreadable (${e.message}); starting with no history`); return null; }
  },
  save: async (text) => {
    if (pool) await pool.query("INSERT INTO platform (key, data, updated_at) VALUES ('analytics', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [text]);
    else { await mkdir(DATA_DIR, { recursive: true }); await writeFile(`${ANALYTICS_FILE}.tmp`, text, { mode: 0o600 }); await rename(`${ANALYTICS_FILE}.tmp`, ANALYTICS_FILE); }
  },
});
if (!process.env.VERCEL) setInterval(() => { ANALYTICS.flush(); }, parseInt(process.env.ANALYTICS_FLUSH_MS, 10) || 20e3).unref();
// The pages that may be counted: the public site, and a restaurant's own screens. Anything else is ignored, so junk cannot grow the tables.
const TOP_PAGES = new Set(["/signup", "/login", "/pricing", "/privacy", "/terms", "/restaurants", "/share-a-menu", "/events"]);
function analyticsPath(raw) {
  let p = String(raw || "");
  if (p.length > 120 || !p.startsWith("/") || /[?#\\\s]/.test(p)) return null;
  p = p.toLowerCase().replace(/\/index\.html$/, "/").replace(/(.)\/+$/, "$1");
  if (p === "/" || TOP_PAGES.has(p)) return p;
  if (/^\/[a-z0-9-]+\.html$/.test(p) && existsSync(path.join(PUBLIC_DIR, p.slice(1))) && !p.startsWith("/superadmin")) return p;
  const m = p.match(/^\/r\/([a-z0-9-]+)(\/(?:guest|kitchen|admin|reset|billing))?$/);
  if (m && Object.prototype.hasOwnProperty.call(store.restaurants, m[1])) return p;
  return null;
}
async function collectAnalytics(req, res) {
  if (!fromOwnPage(req)) return json(res, 403, { error: "Not allowed" });
  if (rateHit(`ana:${clientIp(req)}`, 240, 60e3)) return tooMany(res, "Slow down.");
  const b = await bodyJson(req), ua = req.headers["user-agent"], p = analyticsPath(b.p), vid = String(b.vid || "");
  if (p && /^[a-f0-9]{16,64}$/.test(vid)) {
    if (b.e === "v") ANALYTICS.view({ path: p, vid, ua, device: ANA.deviceOf(ua), source: ANA.sourceOf(b.utm, b.ref, [String(req.headers.host || "").split(":")[0]]) });
    else if (b.e === "t") ANALYTICS.time({ path: p, vid, ua, secs: b.d });
  }
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}
const SA_COOKIE = "qr_superadmin";
// Bound to the current super admin password: rotating it in the environment, or resetting it by email, ends every session.
const superFingerprint = () => { const c = superCred(); return crypto.createHmac("sha256", SESSION_SECRET).update(`superadmin|${c.hash || c.password}|${process.env.SUPERADMIN_TOTP_SECRET || ""}`).digest("base64url").slice(0, 22); };
function superFromReq(req) {
  if (!superConfigured()) return null;
  const raw = String(req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(SA_COOKIE + "="));
  if (!raw) return null;
  const [payload, sig] = raw.slice(SA_COOKIE.length + 1).split(".");
  if (!payload || !sig || !safeEq(sig, signPayload(payload))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return s.u === SUPERADMIN.username && s.r === "superadmin" && s.exp > Date.now() && safeEq(s.f || "", superFingerprint()) ? { username: s.u, role: "superadmin" } : null;
  } catch { return null; }
}
const superCookie = (req, value, maxAgeSec) => `${SA_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""}`;
function requireSuper(req, res) {
  const sa = superFromReq(req);
  if (!sa) { json(res, 401, { error: "Super admin sign-in required", code: "AUTH_REQUIRED" }); return null; }
  return sa;
}
const billingBrief = (rest) => { const { mode, plan, planName, tables, tableLimit, limit, items, itemLimit, eventsThisMonth, eventLimit, poweredBy, interval, status, exempt, paymentsOpen, canAddTable, trialEndsAt, noticeEndsAt, paidUntil, endsAt, graceEndsAt, daysLeft, ordering } = BILL.stateOf(BCFG, rest); return { mode, plan, planName, tables, tableLimit, limit, items, itemLimit, eventsThisMonth, eventLimit, poweredBy, interval, status, exempt, paymentsOpen, canAddTable, trialEndsAt, noticeEndsAt, paidUntil, endsAt, graceEndsAt, daysLeft, ordering }; };
const restSummary = (rest) => {
  const paid = rest.orders.filter((o) => o.payment?.state === "paid");
  return {
    slug: rest.slug, name: rest.name, createdAt: rest.createdAt,
    tables: rest.tables.length, menuItems: rest.menu.length, staff: rest.staff.map((a) => ({ username: a.username, role: a.role })),
    orders: rest.orders.length + archivedOf(rest.slug).orders, awaitingCollection: rest.orders.filter((o) => o.payment?.state === "awaiting-collection" && o.status !== "Cancelled").length,
    collected: money(paid.reduce((s, o) => s + o.total, 0) + archivedOf(rest.slug).collected), openAssists: rest.assistRequests.filter((r) => !r.done).length,
    billing: billingBrief(rest),
    lastOrderAt: rest.orders.length ? rest.orders[rest.orders.length - 1].createdAt : archivedOf(rest.slug).lastAt,
    recoveryRequests: (rest.recoveryRequests || []).length, recoveryUnread: (rest.recoveryRequests || []).filter((r) => !r.readAt).length,
  };
};
async function handleSuperadmin(req, res, url) {
  const p = url.pathname;
  if (req.method === "POST" && p === "/api/superadmin/auth/login") {
    if (!superConfigured()) return json(res, 503, { error: "Super admin is not configured. Set SUPERADMIN_USER and SUPERADMIN_PASSWORD_HASH (or SUPERADMIN_PASSWORD)." });
    const ip = clientIp(req);
    const b = await bodyJson(req);
    if (loginThrottled(ip, "__platform__") || (accountLocked("__platform__", SUPERADMIN.username) && !knownDevice(req, "__platform__", SUPERADMIN.username))) return tooMany(res, LOCKED_MSG, Math.ceil(LOGIN_LOCK_MS / 1000));
    const userOk = safeEq(String(b.username || ""), SUPERADMIN.username);
    const cred = superCred();
    const passOk = cred.hash ? await checkPassword(String(b.password || ""), cred.hash) : safeEq(String(b.password || ""), cred.password);
    const failed = (msg) => { noteLoginFail(ip, "__platform__"); noteAccountFail("__platform__", SUPERADMIN.username); return json(res, 401, { error: msg }); };
    if (!(userOk && passOk)) return failed("Wrong username or password");
    if (SUPERADMIN.totp) {
      const code = String(b.code || "").replace(/\s/g, "");
      // The password was right, so ask for the code (not counted as a failure); a wrong code is.
      if (!code) return json(res, 401, { error: "Enter the 6-digit code from your authenticator app.", code: "TOTP_REQUIRED" });
      if (!/^\d{6}$/.test(code) || !totpCheck(SUPERADMIN.totp, code)) return failed("That code is wrong or has expired. Try the next one.");
    }
    loginFails.delete(failKey(ip, "__platform__")); clearAccountFails("__platform__", SUPERADMIN.username);
    const payload = b64url(JSON.stringify({ u: SUPERADMIN.username, r: "superadmin", f: superFingerprint(), exp: Date.now() + SESSION_MS }));
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": [superCookie(req, `${payload}.${signPayload(payload)}`, SESSION_MS / 1000), deviceCookie(req, "__platform__", SUPERADMIN.username)] });
    return res.end(JSON.stringify({ user: SUPERADMIN.username, role: "superadmin" }));
  }
  // --- password reset by email (see "Super admin password reset" below); open to anyone, so it is rate limited and never says whether anything was sent ---
  if (req.method === "GET" && p === "/api/superadmin/auth/info") return json(res, 200, { passwordReset: superResetOn(req) });
  if (req.method === "POST" && p === "/api/superadmin/auth/forgot") {
    const ip = clientIp(req), b = await bodyJson(req);
    if (rateHit(`fgt:sa:ip:${ip}`, 6, 3600e3)) return tooMany(res, `Too many reset requests from this address. Try again in ${waitWords(rateWait(`fgt:sa:ip:${ip}`, 3600))}.`, rateWait(`fgt:sa:ip:${ip}`, 3600));
    // Only a request naming the real username counts against the hourly budget, so strangers cannot use it up.
    if (superResetOn(req) && safeEq(oneLine(b.username), SUPERADMIN.username) && !rateHit("fgt:sa", 3, 3600e3)) {
      mailLater(SUPER_EMAIL, "Reset your ChopCue super admin password",
        `Hello,\n\nSomeone asked to reset the super admin password for ChopCue.\nTo choose a new one, open this link within 1 hour${SUPERADMIN.totp ? " (you will need a code from your authenticator app)" : ""}:\n\n${resetBase(req)}/superadmin/reset#t=${makeSuperResetToken()}\n\nIf you did not ask for this, ignore this email: the password has not changed.\n`);
    }
    return json(res, 200, { ok: true, enabled: superResetOn(req) });
  }
  if (req.method === "POST" && p === "/api/superadmin/auth/reset") {
    const ip = clientIp(req);
    if (rateHit(`rst:sa:ip:${ip}`, 10, 3600e3)) return tooMany(res, `Too many attempts. Try again in ${waitWords(rateWait(`rst:sa:ip:${ip}`, 3600))}.`, rateWait(`rst:sa:ip:${ip}`, 3600));
    const b = await bodyJson(req), bad = () => json(res, 400, { error: "This reset link is invalid or has expired. Ask for a new one.", code: "BAD_TOKEN" });
    if (!superResetOn(req) || !superResetValid(b.token)) return bad();
    const pw = typeof b.password === "string" ? b.password : "";
    if (pw.length < 12 || pw.length > 200) return json(res, 400, { error: "Password must be at least 12 characters.", field: "password" });
    // The password stays the first factor and the code the second: a link alone, from a hijacked inbox, is not enough to take over.
    if (SUPERADMIN.totp) {
      const code = String(b.code || "").replace(/\s/g, "");
      if (!code) return json(res, 400, { error: "Enter the 6-digit code from your authenticator app.", code: "TOTP_REQUIRED" });
      if (!/^\d{6}$/.test(code) || !totpCheck(SUPERADMIN.totp, code)) return json(res, 400, { error: "That code is wrong or has expired. Try the next one.", code: "BAD_CODE" });
    }
    const hash = await hashPassword(pw);
    if (!superResetValid(b.token)) return bad(); // the link was used while this one was hashing
    await saveSuperOverride({ hash, base: envCredId(), at: new Date().toISOString() });
    clearAccountFails("__platform__", SUPERADMIN.username); loginFails.delete(failKey(ip, "__platform__"));
    mailLater(SUPER_EMAIL, "Your ChopCue super admin password was changed", "Hello,\n\nThe super admin password for ChopCue was just changed using a reset link, and every super admin session was signed out.\nIf that was not you, set a new SUPERADMIN_PASSWORD_HASH in the server environment (node scripts/superadmin-setup.mjs) and redeploy: that overrides it.\n");
    return json(res, 200, { ok: true, totp: !!SUPERADMIN.totp });
  }
  if (req.method === "POST" && p === "/api/superadmin/auth/logout") {
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": superCookie(req, "", 0) });
    return res.end(JSON.stringify({ ok: true }));
  }
  const sa = requireSuper(req, res); if (!sa) return;
  if (req.method === "GET" && p === "/api/superadmin/auth/me") return json(res, 200, { user: sa.username, role: sa.role });
  if (p === "/api/superadmin/settings") {
    if (req.method === "GET") return json(res, 200, platformSettings());
    if (req.method === "PUT" || req.method === "PATCH") {
      const b = await bodyJson(req), has = (k) => Object.prototype.hasOwnProperty.call(b, k);
      let mp = null;
      if (has("modePlans")) { mp = BILL.cleanModeSettings(BCFG.modeSettings, b.modePlans); if (mp.error) return json(res, 400, { error: mp.error, field: mp.field }); }
      if (has("trialDays") || !mp) {
        if (b.trialDays === null) { await savePlatformSettings({ trialDays: null }); BCFG.trialDays = ENV_TRIAL_DAYS; }
        else {
          const days = typeof b.trialDays === "number" ? b.trialDays : /^\d{1,3}$/.test(String(b.trialDays ?? "").trim()) ? Number(b.trialDays) : NaN;
          if (!Number.isInteger(days) || days < 0 || days > 365) return json(res, 400, { error: "Trial days must be a whole number from 0 to 365.", field: "trialDays" });
          await savePlatformSettings({ trialDays: days, by: sa.username, at: new Date().toISOString() }); BCFG.trialDays = days;
        }
        console.log(`super admin ${sa.username} set the default trial to ${BCFG.trialDays} days`);
      }
      if (mp) { await savePlatformSettings({ modePlans: mp.value, by: sa.username, at: new Date().toISOString() }); BILL.applyModeSettings(BCFG, mp.value); console.log(`super admin ${sa.username} changed the Share-a-menu / Events plan settings`); }
      return json(res, 200, platformSettings());
    }
  }
  if (req.method === "GET" && p === "/api/superadmin/analytics") {
    const days = url.searchParams.get("days"), only = url.searchParams.get("path") || "";
    return json(res, 200, ANALYTICS.report(days, only.length <= 120 ? only : ""));
  }
  if (req.method === "GET" && p === "/api/superadmin/overview") {
    const restaurants = Object.values(store.restaurants).map(restSummary).sort((a, b) => a.name.localeCompare(b.name));
    return json(res, 200, {
      restaurants,
      totals: {
        restaurants: restaurants.length, orders: restaurants.reduce((s, r) => s + r.orders, 0),
        collected: money(restaurants.reduce((s, r) => s + r.collected, 0)),
        awaitingCollection: restaurants.reduce((s, r) => s + r.awaitingCollection, 0),
        openAssists: restaurants.reduce((s, r) => s + r.openAssists, 0),
        recoveryUnread: restaurants.reduce((s, r) => s + r.recoveryUnread, 0),
        billing: restaurants.reduce((m, r) => { m[r.billing.status] = (m[r.billing.status] || 0) + 1; return m; }, {}),
      },
      system: systemStats(),
    });
  }
  const rm = p.match(/^\/api\/superadmin\/restaurants\/([a-z0-9-]+)(\/.*)?$/);
  if (!rm) return json(res, 404, { error: "Not found" });
  const rest = Object.prototype.hasOwnProperty.call(store.restaurants, rm[1]) ? store.restaurants[rm[1]] : null;
  if (!rest) return json(res, 404, { error: "Restaurant not found", code: "NO_RESTAURANT" });
  const sub = rm[2] || "/";
  if (req.method === "GET" && sub === "/") {
    return json(res, 200, {
      ...restSummary(rest), settings: rest.settings, orders: rest.orders.slice().reverse().slice(0, 50), tablesList: rest.tables,
      // For a locked-out manager: who can sign in, and who asked for a reset (reset with POST .../staff/<username>/reset-password).
      staff: rest.staff.map((a) => ({ username: a.username, role: a.role, hasEmail: !!a.email })), recoveryRequests: rest.recoveryRequests || [],
    });
  }
  if (req.method === "DELETE" && sub === "/") {
    const b = await bodyJson(req);
    if (b.confirm !== rest.slug) return json(res, 400, { error: `Type the restaurant address (${rest.slug}) to confirm deletion.` });
    delete store.restaurants[rest.slug]; archived.delete(rest.slug); endAll(clients.get(rest.slug)); clients.delete(rest.slug); markDeleted(rest.slug); dropPhotos(rest.slug);
    for (const k of [...tableClients.keys()]) if (k.startsWith(rest.slug + "|")) { endAll(tableClients.get(k)); tableClients.delete(k); }
    await saveStore();
    return json(res, 200, { ok: true, deleted: rest.slug });
  }
  if (sub === "/billing") {
    if (req.method === "GET") return json(res, 200, { billing: billingBrief(rest), payments: rest.billing.payments.slice(-20).reverse(), log: rest.billing.log.slice(-20).reverse(), plans: BILL.publicPlans(BCFG, BILL.modeOfRest(rest)), paystack: BCFG.paystack.mode });
    if (req.method === "POST") {
      const r = BILL.adminAction(BCFG, rest, await bodyJson(req), `superadmin:${sa.username}`);
      if (r.error) return json(res, 400, { error: r.error, field: r.field });
      await persist(rest);
      return json(res, 200, { ok: true, billing: billingBrief(rest) });
    }
  }
  if (req.method === "POST" && sub === "/recovery-requests/read") {
    const at = new Date().toISOString();
    for (const r of rest.recoveryRequests || []) r.readAt ||= at;
    await persist(rest);
    return json(res, 200, { ok: true, recoveryUnread: 0 });
  }
  const reset = sub.match(/^\/staff\/([^/]+)\/reset-password$/);
  if (req.method === "POST" && reset) {
    const acct = rest.staff.find((a) => a.username.toLowerCase() === decodeURIComponent(reset[1]).toLowerCase());
    if (!acct) return json(res, 404, { error: "Staff account not found" });
    const b = await bodyJson(req);
    if (String(b.password || "").length < 8 || String(b.password).length > 200) return json(res, 400, { error: "Password must be at least 8 characters." });
    for (const r of rest.recoveryRequests || []) if (String(r.who).toLowerCase() === acct.username.toLowerCase()) r.readAt ||= new Date().toISOString(); // handled
    const was = { email: acct.email, hash: acct.hash };
    acct.hash = await hashPassword(b.password); // also ends that account's existing sessions
    await persist(rest);
    if (acct.role === "manager") await syncLinked(rest, was.email, was.hash, acct.hash, acct.email);
    endAll(clients.get(rest.slug)); // ...and closes the staff screens' live feeds; they reconnect only if still signed in
    return json(res, 200, { ok: true, username: acct.username, role: acct.role });
  }
  const confirm = sub.match(/^\/orders\/([\w-]+)\/confirm-payment$/);
  if (req.method === "POST" && confirm) {
    const o = rest.orders.find((x) => x.id === confirm[1]);
    if (!o) return orderGone(res, rest, confirm[1]);
    if (o.status === "Cancelled") return json(res, 400, { error: "This order was cancelled, so there is nothing to collect.", code: "ORDER_CANCELLED" });
    if (o.payment.state !== "paid") {
      o.payment = { state: "paid", method: "manual", confirmedAt: new Date().toISOString(), confirmedBy: `superadmin:${sa.username}` };
      await persist(rest, o); broadcast(rest.slug, "order", o);
    }
    return json(res, 200, { order: o });
  }
  return json(res, 404, { error: "Not found" });
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  if (p.startsWith("/api/superadmin/")) return handleSuperadmin(req, res, url);
  // Public platform facts the sign-up and login pages need (is email reset on, who to contact).
  if (req.method === "POST" && p === "/api/t") return collectAnalytics(req, res);
  if (req.method === "GET" && p === "/api/platform") return json(res, 200, { passwordReset: MAIL_ON && !!resetBase(req), support: SUPPORT });
  if (req.method === "POST" && p === "/api/restaurants") return createRestaurant(req, res);
  if (req.method === "POST" && p === "/api/auth/email-login") return emailLogin(req, res);
  if (req.method === "POST" && p === "/api/auth/email-forgot") return emailForgot(req, res);
  if (req.method === "GET" && p === "/api/billing/plans") return json(res, 200, { currency: BILL.CURRENCY, paymentsOpen: BCFG.paymentsOpen, trialDays: BCFG.trialDays, trialPlan: BCFG.trialPlan, graceDays: BCFG.graceDays, plans: BILL.publicPlans(BCFG, ["shop", "events"].includes(new URL(req.url, "http://x").searchParams.get("mode")) ? new URL(req.url, "http://x").searchParams.get("mode") : "restaurant") });
  if (req.method === "POST" && p === "/api/paystack/webhook") return paystackWebhook(req, res);
  if (req.method === "GET" && p === "/api/restaurants/check") {
    const slug = String(url.searchParams.get("slug") || "").toLowerCase();
    const problem = slugProblem(slug);
    return json(res, 200, { slug, available: !problem, reason: problem });
  }
  const m = p.match(/^\/api\/r\/([a-z0-9-]+)(\/.*)?$/);
  if (!m) return json(res, 404, { error: "Not found" });
  const rest = Object.prototype.hasOwnProperty.call(store.restaurants, m[1]) ? store.restaurants[m[1]] : null;
  if (!rest) return json(res, 404, { error: "Restaurant not found", code: "NO_RESTAURANT" });
  return handleRestaurantApi(req, res, url, rest, m[2] || "/");
}

/* --- Account recovery: an email on file, single-use reset links, password changes ---
   A manager can add an email to their account (at signup or in admin). "Forgot password" then mails a link that is
   good for 1 hour and for one use (it is bound to the current password hash, so using it, or any other password
   change, kills it; changing the email kills it too). Reset links are built from PUBLIC_BASE_URL, never from the
   request's Host header, so a forged Host cannot point a victim's link at another site. Without SMTP_URL the feature
   is off and the screens say who to ask instead. Kitchen accounts have no email: their manager sets a new password. */
const MAIL_OUTBOX = !IS_PROD ? process.env.MAIL_OUTBOX_DIR || "" : ""; // tests: write mails to files instead of sending
const MAIL_ON = !!process.env.SMTP_URL || !!MAIL_OUTBOX;
const PUBLIC_BASE = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
const resetBase = (req) => PUBLIC_BASE || (IS_PROD ? "" : `http://${req.headers.host || "localhost"}`);
const MAIL_FROM = process.env.MAIL_FROM || `ChopCue <no-reply@${(() => { try { return new URL(PUBLIC_BASE).hostname; } catch { return "localhost"; } })()}>`;
/* Who a locked-out manager can contact while email reset is off. Both are optional and public (shown on the login page). */
const SUPPORT = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(process.env.SUPPORT_EMAIL || "").trim()) ? String(process.env.SUPPORT_EMAIL).trim() : "",
  whatsapp: String(process.env.SUPPORT_WHATSAPP || "").replace(/\D/g, "").slice(0, 15),
};
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const cleanEmail = (v) => { const e = String(v ?? "").trim().toLowerCase(); return e.length <= 120 && EMAIL_RE.test(e) ? e : null; };
/* Addresses that can never receive mail (example.com, .net, .org and the .invalid, .localhost and .local names, reserved by RFC 2606 and 6761). A sign-up or an account
   change to one of these would only bounce, and bounces damage the sender's reputation with Gmail and others. */
const MADE_UP_EMAIL = /@(?:[^@]*\.)?(?:example\.(?:com|net|org)|invalid|localhost|local)$/;
const madeUpEmail = (e) => MADE_UP_EMAIL.test(e);
const MADE_UP_MSG = "Please use your real email address. Addresses like name@example.com can’t receive mail.";
const oneLine = (v) => String(v ?? "").replace(/[\r\n\u0000-\u001f]+/g, " ").trim();
let mailTransport;
async function sendMail(to, subject, text) {
  if (MAIL_OUTBOX) {
    await mkdir(MAIL_OUTBOX, { recursive: true });
    // Write to a hidden temp name and rename, so a reader never sees a half-written mail.
    const name = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}.json`, tmp = path.join(MAIL_OUTBOX, `.${name}.tmp`);
    await writeFile(tmp, JSON.stringify({ from: MAIL_FROM, to, subject, text }), { mode: 0o600 }); // mails carry reset links: owner-only
    return rename(tmp, path.join(MAIL_OUTBOX, name));
  }
  mailTransport ||= (await import("nodemailer")).default.createTransport(process.env.SMTP_URL);
  await mailTransport.sendMail({ from: MAIL_FROM, to, subject: oneLine(subject), text });
}
// Never awaited by a request: how long a send takes must not show whether an account exists.
const mailLater = (to, subject, text) => { if (MAIL_ON) sendMail(to, subject, text).catch((e) => console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", msg: "mail failed", error: e.message }))); };
const RESET_MS = 60 * 60e3;
const resetSig = (payload) => crypto.createHmac("sha256", SESSION_SECRET).update("pw-reset|" + payload).digest("base64url");
function makeResetToken(rest, acct) {
  const payload = b64url(JSON.stringify({ s: rest.slug, u: acct.username, e: acct.email, f: fingerprint(rest, acct), exp: Date.now() + RESET_MS }));
  return `${payload}.${resetSig(payload)}`;
}
function accountForReset(rest, token) {
  const [payload, sig] = String(token || "").split(".");
  if (!payload || !sig || !safeEq(sig, resetSig(payload))) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (t.s !== rest.slug || !(t.exp > Date.now())) return null;
    const acct = rest.staff.find((a) => a.username === t.u);
    return acct && acct.email && acct.email === t.e && safeEq(t.f || "", fingerprint(rest, acct)) ? acct : null;
  } catch { return null; }
}
/* --- Super admin password reset: SUPERADMIN_EMAIL + SMTP_URL turn on "Forgot password" on /superadmin ---
   Same rules as staff links (1 hour, one use, built from PUBLIC_BASE_URL), plus: when an authenticator code is set up the
   reset needs it too. The new password is stored (see saveSuperOverride); it ends every super admin session. */
const SUPER_EMAIL = process.env.SUPERADMIN_EMAIL ? cleanEmail(process.env.SUPERADMIN_EMAIL) : null;
if (process.env.SUPERADMIN_EMAIL && !SUPER_EMAIL) console.error("SUPERADMIN_EMAIL is not a valid address: super admin password reset by email is off.");
if (IS_PROD && SUPER_EMAIL && !SUPERADMIN.totp) console.warn("Super admin: password reset by email is on without a second factor, so whoever controls that inbox controls the platform. Set SUPERADMIN_TOTP_SECRET (node scripts/superadmin-setup.mjs).");
const superResetOn = (req) => !!SUPER_EMAIL && MAIL_ON && !!resetBase(req) && superConfigured();
const superResetSig = (payload) => crypto.createHmac("sha256", SESSION_SECRET).update("sa-pw-reset|" + payload).digest("base64url");
function makeSuperResetToken() {
  const payload = b64url(JSON.stringify({ u: SUPERADMIN.username, e: SUPER_EMAIL, f: superFingerprint(), exp: Date.now() + RESET_MS }));
  return `${payload}.${superResetSig(payload)}`;
}
function superResetValid(token) {
  const [payload, sig] = String(token || "").split(".");
  if (!payload || !sig || !safeEq(sig, superResetSig(payload))) return false;
  try {
    const t = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return t.u === SUPERADMIN.username && t.e === SUPER_EMAIL && t.exp > Date.now() && safeEq(t.f || "", superFingerprint());
  } catch { return false; }
}
const passwordProblem = (pw) => (typeof pw !== "string" || pw.length < 8 || pw.length > 200 ? "Password must be at least 8 characters." : null);

/* --- Billing: plan, trial, grace, lock; Paystack checkout and webhook (rules live in billing.js) ---
   Each restaurant has `rest.billing`. A restaurant pays per period through Paystack's hosted page (card or bank
   transfer); only a signature-verified webhook, or a verified return visit, can extend the period, and only for a
   checkout this server started, at the price it asked. A lapsed restaurant keeps a 7-day grace, then guests cannot place
   orders; the manager can still sign in, see data and pay. Nothing is deleted. */
const restByHook = (slug) => (Object.prototype.hasOwnProperty.call(store.restaurants, slug) ? store.restaurants[slug] : null);
const managerEmails = (rest) => rest.staff.filter((a) => a.role === "manager" && a.email).map((a) => a.email);
const billingUrl = (rest) => (PUBLIC_BASE ? `${PUBLIC_BASE}/r/${rest.slug}/billing` : "");
const naira = (kobo) => (kobo / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtDay = (isoStr) => new Date(isoStr).toLocaleDateString("en-NG", { timeZone: APP_TZ, day: "numeric", month: "short", year: "numeric" });

/* Turn a successful Paystack charge into a paid period, once. Returns "applied", "duplicate" or "ignored". */
async function settleCharge(rest, data, by) {
  const ref = data?.reference;
  if (!ref) return "ignored";
  if (rest.billing.payments.some((x) => x.reference === ref)) return "duplicate";
  const pend = BILL.matchesPending(rest, data);
  if (!pend) return "ignored"; // not a checkout we started, a wrong amount or currency, or not successful
  const r = BILL.applyPayment(BCFG, rest, { reference: ref, plan: pend.plan, interval: pend.interval, amountKobo: pend.amountKobo, by });
  if (r.duplicate) return "duplicate";
  if (r.error) return "ignored";
  await persist(rest);
  const to = pend.email || managerEmails(rest)[0];
  if (to) mailLater(to, `Payment received for ${oneLine(rest.name)}`, `Hello,\n\nWe received ${naira(pend.amountKobo)} for the ${BILL.planById(BCFG, pend.plan)?.name || pend.plan} plan (${pend.interval}) on ChopCue. Your restaurant is covered until ${fmtDay(r.paidUntil)}.\n\nReference: ${ref}\n`);
  return "applied";
}
async function paystackWebhook(req, res) {
  if (!BCFG.paymentsOpen) return json(res, 503, { error: "Payments are not set up." });
  const ip = clientIp(req);
  const raw = await bodyRaw(req, 256 * 1024); // the signature covers the exact bytes, so the body is read raw
  if (!BILL.verifyWebhook(BCFG.paystack.secret, raw, req.headers["x-paystack-signature"])) { if (rateHit(`hookbad:${ip}`, 60, 60e3)) return tooMany(res, "Too many bad requests."); return json(res, 401, { error: "Bad signature" }); }
  let ev; try { ev = JSON.parse(raw.toString("utf8")); } catch { return json(res, 400, { error: "Bad JSON" }); }
  // Anything but a successful charge is acknowledged and ignored: Paystack retries on non-2xx, so never 4xx a valid signed event.
  let result = "ignored";
  if (ev?.event === "charge.success") {
    const rest = restByHook(String(ev.data?.metadata?.slug || ""));
    if (rest) result = await settleCharge(rest, ev.data, "paystack-webhook");
    console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", msg: "paystack charge.success", ref: ev.data?.reference, result }));
  }
  return json(res, 200, { ok: true, result });
}
/* Every mail that warns about a deadline also says what the Free plan is, so a restaurant knows it can switch instead of locking. */
const MODE_WORDS = {
  restaurant: { who: "restaurant", act: "guests can keep ordering", pause: "Guest ordering" },
  shop: { who: "shop", act: "customers can keep ordering from your menu link", pause: "Ordering from your menu link" },
  events: { who: "events business", act: "clients can keep sending enquiries", pause: "Taking new enquiries" },
};
const wordsOf = (r) => MODE_WORDS[MODE.modeOf(r)];
const freeLine = (r) => {
  const free = BILL.freePlanFor(BCFG, BILL.modeOfRest(r));
  if (!free) return "";
  const lim = BILL.limitOf(free).label, mode = MODE.modeOf(r);
  if (mode === "events") return ` Or switch to the ${free.name} plan: up to ${lim}, free forever. You can switch in Billing right now.`;
  const n = mode === "shop" ? BILL.countItems(r) : (r.tables || []).length, cap = mode === "shop" ? free.items : free.tables, noun = mode === "shop" ? "items" : "tables";
  return n <= cap
    ? ` Or switch to the ${free.name} plan: up to ${lim}, free forever. You have ${n}, so you can switch in Billing right now.`
    : ` Or switch to the ${free.name} plan: up to ${lim}, free forever. You have ${n} ${noun}, so remove ${noun} down to ${cap} first, then switch in Billing.`;
};
const limitFor = (r) => { const f = BILL.freePlanFor(BCFG, BILL.modeOfRest(r)); return f ? BILL.limitOf(f).label : ""; };
const REMINDER_TEXT = {
  "trial-7d": (r, st) => ["Your ChopCue trial ends in a week", `Your free trial for ${oneLine(r.name)} ends on ${fmtDay(st.endsAt)}. Pick a plan any time before then so ${wordsOf(r).act}.${freeLine(r)}`],
  "trial-2d": (r, st) => ["Your ChopCue trial ends in 2 days", `Your free trial for ${oneLine(r.name)} ends on ${fmtDay(st.endsAt)}. Pick a plan so ${wordsOf(r).act}.${freeLine(r)}`],
  "renew-3d": (r, st) => ["Your ChopCue plan renews in 3 days", `${oneLine(r.name)} is paid until ${fmtDay(st.endsAt)}. Renew before then so ${wordsOf(r).act}.`],
  notice: (r, st) => [`Notice: ChopCue plan change for your ${wordsOf(r).who}`, `${oneLine(r.name)} has been using ChopCue without a paid plan, and it is bigger than the Free plan allows. Nothing changes until ${fmtDay(st.endsAt)}: ${wordsOf(r).act.replace(" can keep", " keep")} and nothing is locked. After that date, please either reduce to ${limitFor(r)} or pick a paid plan.${freeLine(r)}`],
  "notice-7d": (r, st) => ["Reminder: your ChopCue notice ends in a week", `The notice period for ${oneLine(r.name)} ends on ${fmtDay(st.endsAt)}. After that, please either reduce to ${limitFor(r)} or pick a paid plan so ${wordsOf(r).act}.${freeLine(r)}`],
  grace: (r, st) => ["Action needed: ChopCue ordering will pause", `The plan for ${oneLine(r.name)} ended. ${wordsOf(r).act[0].toUpperCase() + wordsOf(r).act.slice(1)} until ${fmtDay(st.graceEndsAt)}; after that ${wordsOf(r).pause.toLowerCase()} is paused (you can still sign in, and nothing is deleted). Pick a plan to continue.${freeLine(r)}`],
  locked: (r, st) => ["ChopCue ordering is paused", `${wordsOf(r).pause} for ${oneLine(r.name)} is paused because no plan is active. Your menu, orders and settings are kept until ${fmtDay(st.dataKeptUntil)}. Sign in and pick a plan to turn it back on.${freeLine(r)}`],
};
async function billingSweep() {
  let changed = false;
  for (const rest of Object.values(store.restaurants)) {
    if (!rest.billing) continue;
    const st = BILL.stateOf(BCFG, rest);
    for (const kind of BILL.dueReminders(BCFG, rest)) {
      rest.billing.notified[kind] = new Date().toISOString(); changed = true; markRest(rest);
      const [subject, body] = REMINDER_TEXT[kind](rest, st), link = billingUrl(rest);
      for (const to of managerEmails(rest)) mailLater(to, subject, `Hello,\n\n${body}\n${link ? `\nPlans and payment: ${link}\n` : ""}`);
    }
  }
  if (changed) await saveStore().catch(() => {});
}
if (!process.env.VERCEL) setInterval(() => { billingSweep().catch(() => {}); }, parseInt(process.env.BILLING_SWEEP_MS, 10) || 3600e3).unref();

/* --- Guests: sessions, secret table keys, public order view --- */
const SESSION_IDLE_MS = 2 * 3600e3, SESSION_MAX_MS = 12 * 3600e3;
const FINAL = new Set(["Served", "Cancelled"]);
const orderToken = () => crypto.randomBytes(12).toString("hex");
// A table's "visit": orders belong to it until the table sits idle for 2 hours, the visit passes
// 12 hours, or staff clear the table. A new diner therefore never sees the previous diner's orders or bill.
// A visit whose orders are all finished and settled (served or cancelled, and paid or void or cancelled) ends after
// 20 quiet minutes, so the next party is not shown the last party's bill even if nobody pressed "Clear table".
const SETTLED_IDLE_MS = 20 * 60e3;
const settled = (o) => FINAL.has(o.status) && (o.status === "Cancelled" || o.payment?.state === "paid" || o.payment?.state === "void");
function currentSession(rest, tableId) {
  const s = rest.sessions?.[tableId], now = Date.now();
  if (!s || now - s.lastAt > SESSION_IDLE_MS || now - s.startedAt > SESSION_MAX_MS) return null;
  if (now - s.lastAt > SETTLED_IDLE_MS && rest.orders.every((o) => o.sessionId !== s.id || settled(o))) return null;
  return s;
}
function openSession(rest, tableId) {
  rest.sessions ||= {};
  const now = Date.now();
  const s = currentSession(rest, tableId) || (rest.sessions[tableId] = { id: crypto.randomBytes(6).toString("hex"), startedAt: now, lastAt: now });
  s.lastAt = now; return s;
}
function touchSession(rest, o) { const s = rest.sessions?.[o.tableId]; if (s && s.id === o.sessionId) s.lastAt = Date.now(); }
function tableFor(rest, id, key) {
  const t = rest.tables.find((x) => x.id === String(id || ""));
  if (!t) return null;
  if (t.key && !safeEq(String(key || ""), t.key)) return null;
  return t;
}
// What a guest may see about an order: no staff names, idempotency keys or history.
const publicOrder = (o) => ({
  id: o.id, tableId: o.tableId, tableLabel: o.tableLabel, status: o.status, createdAt: o.createdAt,
  items: (o.items || []).map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unitPrice, lineTotal: i.lineTotal, note: i.note, modifiers: (i.modifiers || []).map((m) => ({ group: m.group, name: m.name })) })),
  subtotal: o.subtotal, surcharges: o.surcharges, total: o.total,
  payment: { state: o.payment?.state, confirmedAt: o.payment?.confirmedAt }, cancelled: o.status === "Cancelled", token: o.token,
});
function guestOrders(rest, tableId) {
  const s = currentSession(rest, tableId);
  return s ? rest.orders.filter((o) => o.tableId === tableId && o.sessionId === s.id).reverse().map(publicOrder) : [];
}
function notifyTable(slug, tableId) {
  const set = tableClients.get(`${slug}|${tableId}`);
  if (set) for (const res of set) { try { res.write(`event: order\ndata: {}\n\n`); } catch { set.delete(res); } }
}

async function handleRestaurantApi(req, res, url, rest, p) {
  const slug = rest.slug, staffOnly = (roles) => requireStaff(req, res, rest, roles), ip = clientIp(req);
  if (req.method === "GET" && p === "/") return json(res, 200, { slug, name: rest.name, mode: MODE.modeOf(rest), poweredBy: BILL.stateOf(BCFG, rest).poweredBy, passwordReset: MAIL_ON && !!resetBase(req), support: SUPPORT, collectManagerOnly: COLLECT_MANAGER_ONLY, ordering: BILL.stateOf(BCFG, rest).ordering });

  // --- auth ---
  if (req.method === "POST" && p === "/auth/login") {
    const b = await bodyJson(req);
    if (loginThrottled(ip, slug) || (accountLocked(slug, b.username) && !knownDevice(req, slug, b.username))) return tooMany(res, LOCKED_MSG, Math.ceil(LOGIN_LOCK_MS / 1000));
    const acct = rest.staff.find((a) => a.username.toLowerCase() === String(b.username || "").trim().toLowerCase());
    const ok = (await checkPassword(b.password || "", acct ? acct.hash : DUMMY_HASH)) && !!acct;
    if (!ok) { noteLoginFail(ip, slug); noteAccountFail(slug, b.username); return json(res, 401, { error: "Wrong username or password" }); }
    loginFails.delete(failKey(ip, slug)); clearAccountFails(slug, b.username);
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": [sessionCookie(req, slug, makeSession(acct, rest), SESSION_MS / 1000), deviceCookie(req, slug, acct.username)] });
    return res.end(JSON.stringify({ user: acct.username, role: acct.role }));
  }
  if (req.method === "POST" && p === "/auth/logout") {
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": sessionCookie(req, slug, "", 0) });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (req.method === "GET" && p === "/auth/me") {
    const staff = staffFromReq(req, rest);
    return staff ? json(res, 200, { user: staff.username, role: staff.role }) : json(res, 401, { error: "Staff sign-in required", code: "AUTH_REQUIRED" });
  }


  // --- one login, several businesses (separate trial, plan and billing each) ---
  // Businesses count as the same person's when a manager account there has the same email AND the same password hash.
  // Add-business copies both, so the same login opens each; changing the password in one business ends the link
  // (the email login still finds it).
  if (p === "/businesses" || p === "/switch") {
    const me = staffOnly(["manager"]); if (!me) return;
    const acct = rest.staff.find((a) => a.username === me.username && a.role === "manager");
    if (!acct) return json(res, 403, { error: "Your staff role cannot do this", code: "FORBIDDEN" });
    const linked = !acct.email ? [] : Object.values(store.restaurants).filter((r) => r.staff.some((a) => a.role === "manager" && a.email === acct.email && a.hash === acct.hash));
    if (req.method === "GET" && p === "/businesses") return json(res, 200, { businesses: linked.map((r) => ({ slug: r.slug, name: r.name, mode: MODE.modeOf(r), current: r.slug === slug })) });
    if (req.method === "POST" && p === "/businesses") {
      if (!acct.email) return json(res, 400, { error: "Add your email in Account first; it links your businesses.", code: "EMAIL_NEEDED" });
      if (linked.length >= MAX_LINKED_BUSINESSES) return json(res, 400, { error: `One login can run up to ${MAX_LINKED_BUSINESSES} businesses.`, code: "TOO_MANY" });
      return createRestaurant(req, res, { username: acct.username, hash: acct.hash, email: acct.email });
    }
    if (req.method === "POST" && p === "/switch") {
      const b = await bodyJson(req), target = linked.find((r) => r.slug === String(b.slug || "").trim().toLowerCase());
      if (!target) return json(res, 403, { error: "That business is not linked to this login.", code: "NOT_LINKED" });
      const ta = target.staff.find((a) => a.role === "manager" && a.email === acct.email && a.hash === acct.hash);
      res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": [sessionCookie(req, target.slug, makeSession(ta, target), SESSION_MS / 1000), deviceCookie(req, target.slug, ta.username)] });
      return res.end(JSON.stringify({ slug: target.slug, next: `/r/${target.slug}/admin` }));
    }
  }

  // --- account recovery and self-service (see "Account recovery" above) ---
  if (req.method === "POST" && p === "/auth/forgot") {
    const b = await bodyJson(req);
    if (rateHit(`fgt:ip:${ip}`, 6, 3600e3)) return tooMany(res, `Too many reset requests from this address. Try again in ${waitWords(rateWait(`fgt:ip:${ip}`, 3600))}.`, rateWait(`fgt:ip:${ip}`, 3600));
    const id = oneLine(b.identifier ?? b.username).toLowerCase().slice(0, 120);
    // The reply is the same whether or not the account exists, has an email, or the mail was sent.
    const acct = id ? rest.staff.find((a) => a.email && (a.username.toLowerCase() === id || a.email === id)) : null;
    if (id && MAIL_ON && resetBase(req) && !rateHit(`fgt:${slug}:${id}`, 3, 3600e3)) {
      if (acct) mailLater(acct.email, `Reset your ${oneLine(rest.name)} password`,
        `Hello ${acct.username},\n\nSomeone asked to reset the password for "${acct.username}" at ${oneLine(rest.name)} on ChopCue.\nTo choose a new password, open this link within 1 hour:\n\n${resetBase(req)}/r/${slug}/reset#t=${makeResetToken(rest, acct)}\n\nIf you did not ask for this, ignore this email: your password has not changed.\n`);
    }
    const enabled = MAIL_ON && !!resetBase(req);
    if ((!enabled || !acct) && id && !rateHit(`fgtreq:${slug}`, 3, 3600e3)) {
      // Nobody can be emailed (no mail on this platform, or the account has no email on file): leave a note the platform
      // operator sees (unread counter on the super admin screen) and, when mail works, an email to SUPPORT_EMAIL.
      const list = rest.recoveryRequests ||= [];
      const who = id.slice(0, 60);
      list.push({ at: new Date().toISOString(), who });
      if (list.length > 10) list.splice(0, list.length - 10);
      await persist(rest);
      if (SUPPORT.email) mailLater(SUPPORT.email, `ChopCue: ${oneLine(rest.name).slice(0, 60)} needs a password reset`,
        `A locked-out user asked for help at "${oneLine(rest.name)}" (${slug}).\nThey typed: ${oneLine(who)}\nReset it from the Super admin screen, then contact them.\n`);
    }
    return json(res, 200, { ok: true, enabled, support: SUPPORT, noted: !enabled });
  }
  if (req.method === "POST" && p === "/auth/reset") {
    if (rateHit(`rst:ip:${ip}`, 20, 3600e3)) return tooMany(res, `Too many attempts. Try again in ${waitWords(rateWait(`rst:ip:${ip}`, 3600))}.`, rateWait(`rst:ip:${ip}`, 3600));
    const b = await bodyJson(req), bad = () => json(res, 400, { error: "This reset link is invalid or has expired. Ask for a new one.", code: "BAD_TOKEN" });
    let acct = accountForReset(rest, b.token); if (!acct) return bad();
    const problem = passwordProblem(b.password); if (problem) return json(res, 400, { error: problem, field: "password" });
    const hash = await hashPassword(b.password);
    acct = accountForReset(rest, b.token); if (!acct) return bad(); // the link was used while this one was hashing
    const was = { email: acct.email, hash: acct.hash };
    acct.hash = hash; clearAccountFails(slug, acct.username);
    await persist(rest);
    if (acct.role === "manager") await syncLinked(rest, was.email, was.hash, hash, acct.email);
    endAll(clients.get(slug)); // existing sessions end with the old hash; their live feeds close too
    mailLater(acct.email, `Your ${oneLine(rest.name)} password was changed`, `Hello ${acct.username},\n\nThe password for "${acct.username}" at ${oneLine(rest.name)} on ChopCue was just changed using a reset link.\nIf that was not you, ask the platform operator for help straight away.\n`);
    return json(res, 200, { ok: true, username: acct.username });
  }
  if (p === "/account" || p === "/kitchen-password") {
    const staff = staffOnly(["manager"]); if (!staff) return;
    const acct = rest.staff.find((a) => a.username === staff.username);
    if (req.method === "GET" && p === "/account") return json(res, 200, { username: acct.username, email: acct.email || "", mail: MAIL_ON && !!resetBase(req), kitchen: rest.staff.some((a) => a.username === "kitchen" && a.role === "kitchen") });
    if (req.method === "PATCH" && p === "/account") {
      const b = await bodyJson(req);
      const wantsEmail = Object.prototype.hasOwnProperty.call(b, "email"), wantsPw = b.newPassword !== undefined && b.newPassword !== "";
      if (!wantsEmail && !wantsPw) return json(res, 400, { error: "Nothing to change." });
      // Changing the email or password needs the current password, so a borrowed signed-in screen cannot take the account over.
      if (accountLocked(slug, acct.username)) return tooMany(res, LOCKED_MSG, Math.ceil(LOGIN_LOCK_MS / 1000));
      if (!(await checkPassword(String(b.currentPassword || ""), acct.hash))) { noteAccountFail(slug, acct.username); return json(res, 403, { error: "Your current password is wrong.", field: "currentPassword" }); }
      let email = acct.email;
      if (wantsEmail) {
        if (String(b.email ?? "").trim() === "") email = undefined;
        else { email = cleanEmail(b.email); if (!email) return json(res, 400, { error: "Enter a valid email address.", field: "email" }); if (madeUpEmail(email)) return json(res, 400, { error: MADE_UP_MSG, field: "email" }); }
      }
      let hash = acct.hash;
      if (wantsPw) {
        const problem = passwordProblem(b.newPassword); if (problem) return json(res, 400, { error: problem, field: "newPassword" });
        if (b.newPassword === b.currentPassword) return json(res, 400, { error: "Choose a password different from the current one.", field: "newPassword" });
        hash = await hashPassword(b.newPassword);
      }
      const oldEmail = acct.email, oldHash = acct.hash;
      acct.hash = hash; if (email) acct.email = email; else delete acct.email;
      await persist(rest);
      if (acct.role === "manager" && (wantsPw || (wantsEmail && email))) await syncLinked(rest, oldEmail, oldHash, hash, email);
      if (wantsEmail && oldEmail && oldEmail !== email) mailLater(oldEmail, `The email on your ${oneLine(rest.name)} account was changed`, `The email address for "${acct.username}" at ${oneLine(rest.name)} on ChopCue was changed. If that was not you, ask the platform operator for help straight away.\n`);
      if (wantsPw) {
        endAll(clients.get(slug));
        if (acct.email) mailLater(acct.email, `Your ${oneLine(rest.name)} password was changed`, `The password for "${acct.username}" at ${oneLine(rest.name)} on ChopCue was just changed. If that was not you, ask the platform operator for help straight away.\n`);
      }
      // A new password ends every session for this account, including this one, so issue a fresh one.
      return json(res, 200, { ok: true, email: acct.email || "" }, wantsPw ? { "Set-Cookie": sessionCookie(req, slug, makeSession(acct, rest), SESSION_MS / 1000) } : undefined);
    }
    if (req.method === "PUT" && p === "/kitchen-password") {
      const b = await bodyJson(req), problem = passwordProblem(b.password);
      if (problem) return json(res, 400, { error: problem, field: "password" });
      if (await checkPassword(b.password, acct.hash)) return json(res, 400, { error: "Use a different password from your own.", field: "password" });
      let k = rest.staff.find((a) => a.username === "kitchen" && a.role === "kitchen");
      if (!k) { k = { username: "kitchen", role: "kitchen", hash: "" }; rest.staff.push(k); }
      k.hash = await hashPassword(b.password); clearAccountFails(slug, k.username);
      await persist(rest); endAll(clients.get(slug));
      return json(res, 200, { ok: true, username: k.username });
    }
  }

  // --- guest-facing reads ---
  // --- billing (manager): plan, status, checkout ---
  if (p === "/billing" || p.startsWith("/billing/")) {
    const staff = staffOnly(["manager"]); if (!staff) return;
    const bill = () => ({ ...BILL.stateOf(BCFG, rest), currency: BILL.CURRENCY, trialDays: BCFG.trialDays, graceDays: BCFG.graceDays, plans: BILL.publicPlans(BCFG, BILL.modeOfRest(rest)), paystack: BCFG.paystack.mode, payments: rest.billing.payments.slice(-10).reverse().map(({ reference, plan, interval, amountKobo, at, until, source }) => ({ reference, plan, interval, amountKobo, at, until, source })) });
    if (req.method === "GET" && p === "/billing") return json(res, 200, bill());
    if (req.method === "POST" && p === "/billing/checkout") {
      const b = await bodyJson(req), q = BILL.quote(BCFG, rest, b.plan, b.interval);
      if (q.error) return json(res, 400, { error: q.error, field: q.field, code: q.code });
      if (!BCFG.paymentsOpen) return json(res, 503, { error: "Online payment is not switched on yet. Contact support to pay by bank transfer.", code: "PAYMENTS_OFF" });
      if (rateHit(`chk:${slug}`, 10, 3600e3)) return tooMany(res, "Too many payment attempts. Try again later.", 3600);
      const acct = rest.staff.find((a) => a.username === staff.username);
      if (!acct?.email) return json(res, 400, { error: "Add your email under “Your account” first: Paystack sends the receipt there.", code: "NO_EMAIL" });
      const reference = BILL.addPending(rest, q, acct.email);
      await persist(rest);
      try {
        const init = await BILL.paystackInit(BCFG, { email: acct.email, amountKobo: q.amountKobo, reference, callbackUrl: `${resetBase(req)}/r/${slug}/billing`, metadata: { slug, plan: q.plan.id, interval: q.interval } });
        return json(res, 200, { authorizationUrl: init.authorization_url, reference });
      } catch (e) {
        delete rest.billing.pending[reference]; await persist(rest);
        console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", msg: "paystack initialize failed", slug, error: e.message }));
        return json(res, 502, { error: "Could not start the payment. Please try again in a moment.", code: "PAYSTACK" });
      }
    }
    if (req.method === "POST" && p === "/billing/free") {
      const r = BILL.chooseFree(BCFG, rest, `manager:${staff.username}`);
      if (r.error) return json(res, r.code === "NO_FREE_PLAN" ? 404 : 400, { error: r.error, field: r.field, code: r.code });
      await persist(rest);
      return json(res, 200, bill());
    }
    // The page Paystack sends the manager back to calls this, so the plan turns on at once even if the webhook is late.
    if (req.method === "GET" && p === "/billing/verify") {
      const ref = String(url.searchParams.get("reference") || "").slice(0, 120);
      if (!rest.billing.payments.some((x) => x.reference === ref)) {
        if (!rest.billing.pending[ref]) return json(res, 404, { error: "We don’t know that payment." });
        let data; try { data = await BILL.paystackVerify(BCFG, ref); } catch { return json(res, 502, { error: "Could not check the payment just now. It will apply automatically once Paystack confirms it.", code: "PAYSTACK" }); }
        const r = await settleCharge(rest, data, `verify:${staff.username}`);
        if (r === "ignored" && data?.status !== "success") return json(res, 200, { ...bill(), result: data?.status || "pending" });
      }
      return json(res, 200, { ...bill(), result: "paid" });
    }
    return json(res, 404, { error: "Not found" });
  }
  if (req.method === "GET" && p === "/menu") {
    const st = BILL.stateOf(BCFG, rest), staff = staffFromReq(req, rest); // guests never see stock counts or recipes
    return json(res, 200, { restaurant: rest.name, slug, mode: MODE.modeOf(rest), items: staff ? rest.menu : rest.menu.map(MODE.publicItem), settings: rest.settings, ordering: st.ordering, poweredBy: st.poweredBy });
  }
  // The public seller page for Share-a-menu: one call gives the page everything it needs.
  if (req.method === "GET" && p === "/shop") {
    if (MODE.modeOf(rest) !== "shop") return json(res, 404, { error: "This page has no shop menu." });
    const st = BILL.stateOf(BCFG, rest), cats = [...new Set(rest.menu.map((m) => m.category))];
    return json(res, 200, { slug, name: rest.name, whatsapp: MODE.cleanWhatsapp(rest.settings?.whatsapp), ordering: st.ordering, poweredBy: st.poweredBy, categories: cats,
      items: rest.menu.map(MODE.publicItem).map((m) => ({ id: m.id, name: m.name, desc: m.desc, price: m.price, category: m.category, photo: m.photo || null, soldOut: m.available === false })) });
  }
  // Dish photos are public like the menu. The URL carries the photo's version, so a match is cached for good.
  const photoGet = p.match(/^\/photos\/([\w-]+)$/);
  if (photoGet && (req.method === "GET" || req.method === "HEAD")) {
    const item = rest.menu.find((m) => m.id === photoGet[1]);
    // ?size=thumb is the small list picture; a dish with no thumbnail yet falls back to the full photo.
    let ph = null;
    if (item?.photo && url.searchParams.get("size") === "thumb") ph = await getPhoto(slug, thumbId(item.id));
    ph ||= item?.photo ? await getPhoto(slug, item.id) : null;
    if (!ph) { res.writeHead(404, { "Content-Type": "text/plain", "Cache-Control": "no-store" }); return res.end("No photo"); }
    const current = url.searchParams.get("v") === item.photo;
    res.writeHead(200, { "Content-Type": ph.mime, "Content-Length": ph.buf.length, "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-cache" });
    return res.end(req.method === "HEAD" ? undefined : ph.buf);
  }
  // A guest proves they scanned the table by presenting its key; only id and label come back.
  if (req.method === "GET" && p === "/table") {
    const t = tableFor(rest, url.searchParams.get("table"), url.searchParams.get("k"));
    return t ? json(res, 200, { table: { id: t.id, label: t.label } }) : json(res, 404, { error: "This QR code doesn’t match a table.", code: "TABLE_KEY_INVALID" });
  }

  if (req.method === "POST" && p === "/orders/preview") {
    if (rateHit(`prev:${ip}`, 120, 60e3)) return tooMany(res, "Slow down a little and try again.");
    const b = await bodyJson(req); const priced = priceOrder(rest, b.items);
    return priced.error ? json(res, 400, priced) : json(res, 200, priced);
  }

  if (req.method === "POST" && p === "/orders") {
    const b = await bodyJson(req);
    const table = tableFor(rest, b.tableId, b.k);
    if (!table) return json(res, 400, { error: "Invalid table. Please scan the QR code on your table again.", code: "TABLE_KEY_INVALID" });
    if (!BILL.stateOf(BCFG, rest).ordering) return json(res, 403, { error: "Ordering is temporarily unavailable here. Please ask a waiter.", code: "ORDERING_PAUSED" });
    const idemKey = b.idempotencyKey ? idemKeyOf(b.idempotencyKey) : null;
    if (idemKey) {
      const dup = rest.orders.find((o) => o.idempotencyKey === idemKey && o.tableId === table.id);
      if (dup) return json(res, 200, { order: publicOrder(dup), duplicate: true });
    }
    const priced = priceOrder(rest, b.items);
    if (priced.error) return json(res, 400, priced);
    const short = MODE.checkStock(rest, priced.items);
    if (short) return json(res, 409, { error: short.error, soldOut: short.soldOut, code: short.code, left: short.left });
    // Anonymous endpoint: keep one table or one address from burying the kitchen.
    const cur = currentSession(rest, table.id);
    if (cur && rest.orders.filter((o) => o.sessionId === cur.id && !FINAL.has(o.status)).length >= 15) return tooMany(res, "This table already has many open orders. Please ask your waiter.", 120);
    if (rateHit(`ord:${slug}:${table.id}`, 6, 10 * 60e3) || rateHit(`ordip:${slug}:${ip}`, 30, 3600e3)) return tooMany(res, "You’re ordering very quickly. Please wait a few minutes, or ask your waiter.", 300);
    const sess = openSession(rest, table.id);
    const order = {
      id: `ORD-${++rest.seq}`, tableId: table.id, tableLabel: table.label, sessionId: sess.id, token: orderToken(),
      items: priced.items, subtotal: priced.subtotal, surcharges: priced.surcharges, total: priced.total,
      status: "Received", payment: { state: "awaiting-collection" },
      idempotencyKey: idemKey, createdAt: new Date().toISOString(),
      history: [{ status: "Received", at: new Date().toISOString() }],
    };
    rest.orders.push(order);
    const used = MODE.takeStock(rest, order.items, order.id); // counted dishes go down; at zero they show as sold out
    if (used.length) order.stockTaken = true; // so a cancel knows to put it back
    await persist(rest, order);
    broadcast(slug, "order", order); for (const m of used) broadcast(slug, "menu", m);
    return json(res, 201, { order: publicOrder(order) });
  }

  const orderMatch = p.match(/^\/orders\/([\w-]+)$/);
  if (req.method === "GET" && p === "/orders") {
    const tableId = url.searchParams.get("table");
    if (tableId) {
      // Guest view: only this table's current visit, and only after proving the QR was scanned.
      const t = tableFor(rest, tableId, url.searchParams.get("k"));
      if (!t) return json(res, 400, { error: "Invalid table", code: "TABLE_KEY_INVALID" });
      return json(res, 200, { orders: guestOrders(rest, t.id) });
    }
    // Staff view, paged so the screens never download every order ever placed:
    //   scope=open   unfinished orders (kitchen)
    //   scope=recent open orders plus the last 24 hours (admin default)
    //   before=N     orders older than ORD-N, newest first (admin "load older")
    if (!staffOnly()) return;
    const scope = url.searchParams.get("scope") || "recent";
    const before = parseInt(url.searchParams.get("before"), 10) || 0;
    const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get("limit"), 10) || 200));
    const open = (o) => !FINAL.has(o.status);
    let list, hasMore = false;
    if (scope === "open") list = rest.orders.filter(open).reverse();
    else if (before) {
      // Orders still in memory, plus archived ones read from the database (newest first, no duplicates).
      let older = rest.orders.filter((o) => orderSeq(o) < before);
      if (archivedOf(slug).orders) {
        const have = new Set(older.map((o) => o.id));
        const { rows } = await pool.query("SELECT data FROM orders WHERE slug = $1 AND seq < $2 ORDER BY seq DESC LIMIT $3", [slug, before, limit + 1 + older.length]);
        older = older.concat(rows.map((r) => r.data).filter((o) => !have.has(o.id))).sort((x, y) => orderSeq(y) - orderSeq(x));
      } else older = older.reverse();
      hasMore = older.length > limit; list = older.slice(0, limit);
    } else {
      const cutoff = Date.now() - 24 * 3600e3;
      const recent = rest.orders.filter((o) => open(o) || Date.parse(o.createdAt) >= cutoff).reverse();
      list = recent.slice(0, limit); hasMore = recent.length > limit || rest.orders.length > recent.length || archivedOf(slug).orders > 0;
    }
    // C6: an open ticket holding a dish that has been switched off since is marked, so the kitchen sees it before cooking.
    const off = new Set(rest.menu.filter((m) => !m.available).map((m) => m.id));
    if (off.size) list = list.map((o) => {
      if (FINAL.has(o.status)) return o;
      const gone = [...new Set((o.items || []).filter((i) => off.has(i.menuItemId)).map((i) => i.name))];
      return gone.length ? { ...o, soldOutItems: gone } : o;
    });
    return json(res, 200, { orders: list, hasMore, total: rest.orders.length + archivedOf(slug).orders });
  }
  if (req.method === "GET" && orderMatch) {
    if (!staffOnly()) return;
    const o = rest.orders.find((x) => x.id === orderMatch[1]) || await archivedOrder(rest, orderMatch[1]);
    return o ? json(res, 200, { order: o }) : json(res, 404, { error: "Order not found" });
  }
  if (req.method === "PATCH" && orderMatch) {
    const staff = staffOnly(); if (!staff) return;
    const o = rest.orders.find((x) => x.id === orderMatch[1]);
    if (!o) return orderGone(res, rest, orderMatch[1]);
    const b = await bodyJson(req);
    if (!STATUSES.includes(b.status)) return json(res, 400, { error: "Invalid status" });
    if (o.payment?.state === "void") return json(res, 409, { error: "This order was voided and cannot be reopened.", code: "ORDER_VOID" });
    if (b.status === "Cancelled" && o.payment?.state === "paid") {
      // Money was already collected. Cancelling it silently would leave the receipt saying PAID, so a manager must void it on purpose.
      if (staff.role !== "manager") return json(res, 403, { error: "This order is already paid. Ask a manager to void it (refund the guest first).", code: "PAID_ORDER" });
      if (b.voidPaid !== true) return json(res, 409, { error: "This order is already paid. Cancel it only if you have refunded the guest: confirm to void it.", code: "PAID_ORDER", needs: "voidPaid" });
      o.payment = { ...o.payment, state: "void", voidedAt: new Date().toISOString(), voidedBy: staff.username };
    }
    if (o.status === b.status) return json(res, 200, { order: o }); // same status again: nothing to record
    const wasCancelled = o.status === "Cancelled";
    o.status = b.status; o.history.push({ status: b.status, at: new Date().toISOString(), by: staff.username }); touchSession(rest, o);
    // A cancelled order gives its counted dishes back; reopening it takes them again.
    let moved = [];
    if (o.stockTaken && b.status === "Cancelled" && !o.stockReturned) { moved = MODE.returnStock(rest, o.items, `${o.id} cancelled`); o.stockReturned = true; }
    else if (o.stockTaken && wasCancelled && o.stockReturned) { moved = MODE.takeStock(rest, o.items, `${o.id} reopened`); o.stockReturned = false; }
    await persist(rest, o); broadcast(slug, "order", o); for (const m of moved) broadcast(slug, "menu", m);
    return json(res, 200, { order: o });
  }

  // --- manual payment collection (waiter collects in person) ---
  const confirmMatch = p.match(/^\/orders\/([\w-]+)\/confirm-payment$/);
  if (req.method === "POST" && confirmMatch) {
    const staff = staffOnly(); if (!staff) return;
    if (COLLECT_MANAGER_ONLY && staff.role !== "manager") return json(res, 403, { error: "Only a manager can mark an order as collected here.", code: "MANAGER_ONLY" });
    const o = rest.orders.find((x) => x.id === confirmMatch[1]);
    if (!o) return orderGone(res, rest, confirmMatch[1]);
    if (o.status === "Cancelled") return json(res, 400, { error: "This order was cancelled, so there is nothing to collect.", code: "ORDER_CANCELLED" });
    if (o.payment.state !== "paid") {
      o.payment = { state: "paid", method: "manual", confirmedAt: new Date().toISOString(), confirmedBy: staff.username }; touchSession(rest, o);
      await persist(rest, o); broadcast(slug, "order", o);
    }
    return json(res, 200, { order: o });
  }
  // A wrong "Confirm collected" can be taken back by a manager, without cancelling the order. The old confirmation stays in paymentLog.
  const undoMatch = p.match(/^\/orders\/([\w-]+)\/undo-payment$/);
  if (req.method === "POST" && undoMatch) {
    const staff = staffOnly(["manager"]); if (!staff) return;
    const o = rest.orders.find((x) => x.id === undoMatch[1]);
    if (!o) return orderGone(res, rest, undoMatch[1]);
    if (o.payment.state === "void") return json(res, 409, { error: "This order was voided and cannot be changed.", code: "ORDER_VOID" });
    if (o.payment.state !== "paid") return json(res, 409, { error: "This order is not marked as collected.", code: "NOT_PAID" });
    (o.paymentLog ||= []).push({ action: "undo", at: new Date().toISOString(), by: staff.username, wasConfirmedAt: o.payment.confirmedAt, wasConfirmedBy: o.payment.confirmedBy });
    o.payment = { state: "awaiting-collection" }; touchSession(rest, o);
    await persist(rest, o); broadcast(slug, "order", o);
    return json(res, 200, { order: o });
  }
  // Invoice / receipt: opened from the guest's own order card via its private token, once collection is confirmed.
  const docMatch = p.match(/^\/orders\/([\w-]+)\/(invoice|receipt)$/);
  if (req.method === "GET" && docMatch) {
    const o = rest.orders.find((x) => x.id === docMatch[1]) || await archivedOrder(rest, docMatch[1]);
    if (!o || !o.token || !safeEq(String(url.searchParams.get("t") || ""), o.token)) return docLocked(res, "This link isn’t valid. Open it from your order on the menu page.");
    if (o.payment.state !== "paid" && o.payment.state !== "void") return docLocked(res, "Available once your waiter has collected payment and staff confirm it here.");
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "private, no-store" });
    return res.end(docPage(rest, o, docMatch[2]));
  }

  // --- assistance requests ---
  if (req.method === "POST" && p === "/assist") {
    const b = await bodyJson(req);
    const table = tableFor(rest, b.tableId, b.k);
    if (!table) return json(res, 400, { error: "Invalid table", code: "TABLE_KEY_INVALID" });
    const openReq = rest.assistRequests.find((r) => r.tableId === table.id && !r.done);
    if (openReq) return json(res, 200, { request: openReq, already: true }); // one open call per table
    if (rateHit(`as:${slug}:${ip}`, 20, 3600e3)) return tooMany(res, "Staff have been called several times already. Please wave to a team member.", 300);
    const day = Date.now() - 24 * 3600e3;
    rest.assistRequests = rest.assistRequests.filter((r) => !r.done || Date.parse(r.at) > day).slice(-300);
    const reqObj = { id: crypto.randomUUID(), tableId: table.id, tableLabel: table.label, at: new Date().toISOString(), done: false };
    rest.assistRequests.push(reqObj); await persist(rest); broadcast(slug, "assist", reqObj);
    return json(res, 201, { request: reqObj });
  }
  if (req.method === "GET" && p === "/assist") { if (!staffOnly()) return; return json(res, 200, { requests: rest.assistRequests.filter((r) => !r.done).slice().reverse() }); }
  const assistDone = p.match(/^\/assist\/([\w-]+)\/done$/);
  if (req.method === "POST" && assistDone) {
    if (!staffOnly()) return;
    const r = rest.assistRequests.find((x) => x.id === assistDone[1]);
    if (!r) return json(res, 404, { error: "Request not found" });
    r.done = true; await persist(rest); broadcast(slug, "assist", r); return json(res, 200, { ok: true });
  }

  // --- Share-a-menu and Events modes (see modes.js). Neither takes money through ChopCue. ---
  const mode = MODE.modeOf(rest);
  if (req.method === "POST" && p === "/shop-order") {
    if (mode !== "shop") return json(res, 404, { error: "This page has no shop menu." });
    if (rateHit(`shop:${slug}:${ip}`, 40, 3600e3)) return tooMany(res, "Too many orders from this phone. Try again later.", 300);
    if (!BILL.stateOf(BCFG, rest).ordering) return json(res, 403, { error: "This menu is paused right now.", code: "PAUSED" });
    const r = MODE.buildShopOrder(rest, await bodyJson(req));
    if (r.error) return json(res, r.status, { error: r.error, field: r.field, code: r.code, soldOut: r.soldOut });
    const short = MODE.checkStock(rest, r.lines);
    if (short) return json(res, 409, { error: short.error, soldOut: short.soldOut, code: short.code, left: short.left });
    const id = crypto.randomUUID().slice(0, 8), used = MODE.takeStock(rest, r.lines, `menu order ${id}`);
    // Keep the last 200 so the seller can cancel one and get the stock back.
    const list = (rest.shopOrders ||= []); list.push({ id, at: new Date().toISOString(), lines: r.lines, total: r.total, name: r.name, phone: r.phone, note: r.note, status: "sent", stockTaken: used.length > 0 }); if (list.length > 200) list.splice(0, list.length - 200);
    await persist(rest); for (const m of used) broadcast(slug, "menu", m);
    return json(res, 200, { id, lines: r.lines, total: r.total, message: r.message, whatsappUrl: r.whatsappUrl });
  }
  if (req.method === "GET" && p === "/shop-orders") {
    if (mode !== "shop") return json(res, 404, { error: "This page has no shop menu." });
    if (!staffOnly(["manager", "kitchen"])) return;
    return json(res, 200, { orders: (rest.shopOrders || []).slice().reverse() });
  }
  const shopCancel = p.match(/^\/shop-orders\/([\w-]+)\/cancel$/);
  if (req.method === "POST" && shopCancel) {
    if (mode !== "shop") return json(res, 404, { error: "This page has no shop menu." });
    if (!staffOnly(["manager", "kitchen"])) return;
    const o = (rest.shopOrders || []).find((x) => x.id === shopCancel[1]);
    if (!o) return json(res, 404, { error: "Order not found" });
    if (o.status === "cancelled") return json(res, 409, { error: "This order was already cancelled.", code: "ALREADY_CANCELLED" });
    const back = o.stockTaken ? MODE.returnStock(rest, o.lines, `menu order ${o.id} cancelled`) : [];
    o.status = "cancelled"; o.cancelledAt = new Date().toISOString(); await persist(rest);
    for (const m of back) broadcast(slug, "menu", m);
    return json(res, 200, { order: o, restocked: back.map((m) => ({ id: m.id, name: m.name, stock: m.stock })) });
  }
  if (req.method === "GET" && p === "/packages") {
    if (mode !== "events") return json(res, 404, { error: "This page has no packages." });
    const staff = staffFromReq(req, rest);
    return json(res, 200, { packages: (rest.packages || []).filter((x) => staff || x.active !== false) });
  }
  if (req.method === "POST" && p === "/packages") {
    if (mode !== "events") return json(res, 404, { error: "This page has no packages." });
    if (!staffOnly(["manager"])) return;
    if ((rest.packages || []).length >= 50) return json(res, 400, { error: "You can have up to 50 packages." });
    const c = MODE.cleanPackage(await bodyJson(req)); if (c.error) return json(res, 400, c);
    if (c.value.minGuests > c.value.maxGuests) return json(res, 400, { error: "Minimum guests can't be more than the maximum.", field: "minGuests" });
    const pkg = { id: crypto.randomUUID().slice(0, 8), active: true, ...c.value };
    (rest.packages ||= []).push(pkg); await persist(rest); return json(res, 201, { package: pkg });
  }
  const pkgId = p.match(/^\/packages\/([\w-]+)$/);
  if (pkgId && (req.method === "PATCH" || req.method === "DELETE")) {
    if (mode !== "events") return json(res, 404, { error: "This page has no packages." });
    if (!staffOnly(["manager"])) return;
    const pkg = (rest.packages || []).find((x) => x.id === pkgId[1]);
    if (!pkg) return json(res, 404, { error: "Package not found" });
    if (req.method === "DELETE") { rest.packages = rest.packages.filter((x) => x !== pkg); await persist(rest); return json(res, 200, { ok: true }); }
    const c = MODE.cleanPackage(await bodyJson(req), true); if (c.error) return json(res, 400, c);
    const next = { ...pkg, ...c.value };
    if (next.minGuests > next.maxGuests) return json(res, 400, { error: "Minimum guests can't be more than the maximum.", field: "minGuests" });
    Object.assign(pkg, next); await persist(rest); return json(res, 200, { package: pkg });
  }
  if (req.method === "POST" && p === "/enquiries") {
    if (mode !== "events") return json(res, 404, { error: "This page takes no enquiries." });
    if ((rest.enquiries || []).length >= 2000) return json(res, 503, { error: "This caterer can't take new enquiries right now." });
    const todayIso = new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // Lagos is UTC+1
    const c = MODE.cleanEnquiry(rest, await bodyJson(req), todayIso); if (c.error) return json(res, 400, c); // a typo does not use up the hourly limit
    if (rateHit(`enq:${slug}:${ip}`, 5, 3600e3)) return tooMany(res, "You have sent several enquiries already. Please wait, or call directly.", 600);
    const e = { id: crypto.randomUUID().slice(0, 8), at: new Date().toISOString(), status: "new", quoteAmount: 0, depositAmount: 0, depositPaid: 0, balancePaid: 0, note: "", ...c.value };
    (rest.enquiries ||= []).push(e); await persist(rest); broadcast(slug, "enquiry", { id: e.id });
    for (const to of managerEmails(rest)) mailLater(to, `New event enquiry for ${oneLine(rest.name)}`, `Hello,\n\n${oneLine(e.name)} asked about an event on ${e.date} for ${e.guests} guests${e.budget ? ` (budget about ₦${Number(e.budget).toLocaleString("en-NG")})` : ""}.\nPhone: ${oneLine(e.phone)}\n${PUBLIC_BASE ? `\nOpen your enquiries: ${PUBLIC_BASE}/r/${slug}/admin\n` : ""}`);
    return json(res, 201, { ok: true, id: e.id }); // the customer never sees other people's enquiries or the caterer's notes
  }
  if (req.method === "GET" && p === "/enquiries") {
    if (mode !== "events") return json(res, 404, { error: "This page takes no enquiries." });
    if (!staffOnly(["manager"])) return;
    const st = url.searchParams.get("status");
    const list = (rest.enquiries || []).filter((e) => !st || e.status === st).sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ ...e, owing: MODE.owing(e) }));
    return json(res, 200, { enquiries: list });
  }
  const enqId = p.match(/^\/enquiries\/([\w-]+)$/);
  if (enqId && req.method === "PATCH") {
    if (mode !== "events") return json(res, 404, { error: "This page takes no enquiries." });
    if (!staffOnly(["manager"])) return;
    const e = (rest.enquiries || []).find((x) => x.id === enqId[1]);
    if (!e) return json(res, 404, { error: "Enquiry not found" });
    const c = MODE.cleanEnquiryUpdate(e, await bodyJson(req)); if (c.error) return json(res, 400, c);
    if (c.value.status === "confirmed" && e.status !== "confirmed") {
      const st = BILL.stateOf(BCFG, rest), used = BILL.eventsInMonth(rest, e.date.slice(0, 7));
      if (BCFG.enforce && !st.exempt && st.eventLimit != null && used >= st.eventLimit)
        return json(res, 402, { error: `Your ${st.planName} plan includes up to ${st.eventLimit} confirmed events a month, and ${e.date.slice(0, 7)} already has ${used}. ${BCFG.paymentsOpen ? "Choose a bigger plan in Billing." : "Ask support for a bigger plan."}`, code: "EVENT_LIMIT", limit: st.eventLimit, used });
    }
    Object.assign(e, c.value); await persist(rest); return json(res, 200, { enquiry: { ...e, owing: MODE.owing(e) } });
  }
  // --- events: one enquiry's checklist, menu choices, team and shopping list (manager) ---
  const enqSub = p.match(/^\/enquiries\/([\w-]+)\/(checklist|menu|team|shopping-list)(?:\/([\w-]+))?$/);
  if (enqSub) {
    if (mode !== "events") return json(res, 404, { error: "This page takes no enquiries." });
    if (!staffOnly(["manager"])) return;
    const e = (rest.enquiries || []).find((x) => x.id === enqSub[1]);
    if (!e) return json(res, 404, { error: "Enquiry not found" });
    const [, , what, sub] = enqSub, m = req.method;
    if (what === "checklist") {
      e.checklist ||= [];
      if (m === "GET" && !sub) return json(res, 200, { checklist: e.checklist });
      if (m === "POST" && !sub) {
        if (e.checklist.length >= 50) return json(res, 400, { error: "A checklist can have up to 50 tasks." });
        const c = MODE.cleanChecklistItem(await bodyJson(req)); if (c.error) return json(res, 400, c);
        const task = { id: crypto.randomUUID().slice(0, 8), done: false, due: null, ...c.value }; e.checklist.push(task); await persist(rest); return json(res, 201, { task });
      }
      const task = sub && e.checklist.find((t) => t.id === sub);
      if (sub && !task) return json(res, 404, { error: "Task not found" });
      if (m === "PATCH" && task) { const c = MODE.cleanChecklistItem(await bodyJson(req), true); if (c.error) return json(res, 400, c); Object.assign(task, c.value); await persist(rest); return json(res, 200, { task }); }
      if (m === "DELETE" && task) { e.checklist = e.checklist.filter((t) => t !== task); await persist(rest); return json(res, 200, { ok: true }); }
    }
    if (what === "menu" && !sub) {
      if (m === "GET") return json(res, 200, { menu: e.menu || [] });
      if (m === "PUT") { const c = MODE.cleanEventMenu(rest, e, await bodyJson(req)); if (c.error) return json(res, 400, c); e.menu = c.value; await persist(rest); return json(res, 200, { menu: e.menu }); }
    }
    if (what === "team" && !sub) {
      if (m === "GET") return json(res, 200, { contactIds: e.team || [], team: (e.team || []).map((id) => (rest.contacts || []).find((c) => c.id === id)).filter(Boolean) });
      if (m === "PUT") { const c = MODE.cleanTeam(rest, await bodyJson(req)); if (c.error) return json(res, 400, c); e.team = c.value; await persist(rest); return json(res, 200, { contactIds: e.team }); }
    }
    if (what === "shopping-list" && !sub && m === "GET") return json(res, 200, { event: { id: e.id, name: e.name, date: e.date, guests: e.guests }, ...MODE.shoppingList(rest, e) });
    return json(res, 405, { error: "Not allowed" });
  }
  // The caterer's calendar for one month (?month=2026-12; default this month in Lagos).
  if (req.method === "GET" && p === "/calendar") {
    if (mode !== "events") return json(res, 404, { error: "This page has no event calendar." });
    if (!staffOnly(["manager"])) return;
    const ym = url.searchParams.get("month") || new Date(Date.now() + 3600e3).toISOString().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return json(res, 400, { error: "Month must look like 2026-12.", field: "month" });
    const st = BILL.stateOf(BCFG, rest);
    return json(res, 200, { ...MODE.calendar(rest, ym), confirmed: BILL.eventsInMonth(rest, ym), limit: st.eventLimit });
  }
  // Staff and suppliers the caterer works with (a phone book, not logins).
  if (p === "/contacts" || p.startsWith("/contacts/")) {
    if (mode !== "events") return json(res, 404, { error: "This page has no staff and supplier list." });
    if (!staffOnly(["manager"])) return;
    if (req.method === "GET" && p === "/contacts") { const k = url.searchParams.get("kind"); return json(res, 200, { contacts: (rest.contacts || []).filter((c) => !k || c.kind === k) }); }
    if (req.method === "POST" && p === "/contacts") {
      if ((rest.contacts || []).length >= 200) return json(res, 400, { error: "The list is full (200 people)." });
      const c = MODE.cleanContact(await bodyJson(req)); if (c.error) return json(res, 400, c);
      const contact = { id: crypto.randomUUID().slice(0, 8), ...c.value }; (rest.contacts ||= []).push(contact); await persist(rest); return json(res, 201, { contact });
    }
    const cid = p.match(/^\/contacts\/([\w-]+)$/), contact = cid && (rest.contacts || []).find((c) => c.id === cid[1]);
    if (!cid || !contact) return json(res, 404, { error: "Contact not found" });
    if (req.method === "DELETE") {
      rest.contacts = rest.contacts.filter((c) => c !== contact); for (const e of rest.enquiries || []) if (e.team) e.team = e.team.filter((id) => id !== contact.id);
      await persist(rest); return json(res, 200, { ok: true });
    }
    if (req.method === "PATCH") { const c = MODE.cleanContact(await bodyJson(req), true); if (c.error) return json(res, 400, c); Object.assign(contact, c.value); await persist(rest); return json(res, 200, { contact }); }
  }

  // --- menu management (manager) ---
  if (req.method === "POST" && p === "/menu") {
    const staffUser = staffOnly(["manager"]); if (!staffUser) return;
    if (rest.menu.length >= 300) return json(res, 400, { error: "Menu is full (300 dishes)." });
    const ist = BILL.stateOf(BCFG, rest);
    if (!ist.canAddItem) return json(res, 402, { error: `Your ${ist.planName} plan includes up to ${ist.itemLimit} items. ${BCFG.paymentsOpen ? "Choose a bigger plan in Billing to add more." : "Ask support for a bigger plan to add more."}`, code: "ITEM_LIMIT", limit: ist.itemLimit });
    const body = await bodyJson(req);
    const c = cleanDish(body, false, mode === "restaurant"); if (c.error) return json(res, 400, c);
    const sf = MODE.cleanStockFields(body); if (sf.error) return json(res, 400, sf);
    const base = slugify(c.value.name) || "dish"; let id = base, n = 2;
    while (rest.menu.some((m) => m.id === id)) id = `${base}-${n++}`;
    const item = { id, available: true, modifierGroups: [], ...c.value };
    if (Number.isInteger(sf.value.stock)) MODE.adjustStock(rest, item, { type: "set", qty: sf.value.stock, note: "starting count" }, staffUser.username);
    rest.menu.push(item); await persist(rest); broadcast(slug, "menu", item);
    return json(res, 201, { item });
  }
  const menuPhoto = p.match(/^\/menu\/([\w-]+)\/photo$/);
  if (menuPhoto && (req.method === "PUT" || req.method === "DELETE")) {
    if (!staffOnly(["manager"])) return;
    const item = rest.menu.find((m) => m.id === menuPhoto[1]);
    if (!item) return json(res, 404, { error: "Item not found" });
    if (req.method === "DELETE") {
      if (item.photo) { delete item.photo; await persist(rest); await dropPhotos(slug, item.id); broadcast(slug, "menu", item); }
      return json(res, 200, { item });
    }
    let buf;
    if (url.searchParams.get("size") === "thumb") {
      if (!item.photo) return json(res, 409, { error: "Upload the photo first." });
      try { buf = await bodyRaw(req, THUMB_MAX); } catch (e) { if (e.status === 413) return json(res, 413, { error: "That thumbnail is too large. Keep it under 120 KB." }); throw e; }
      const tm = photoType(buf);
      if (!tm) return json(res, 400, { error: "Upload a JPEG, PNG or WebP photo." });
      await putPhoto(slug, thumbId(item.id), tm, buf);
      return json(res, 200, { item });
    }
    try { buf = await bodyRaw(req, PHOTO_MAX); } catch (e) { if (e.status === 413) return json(res, 413, { error: "That photo is too large. Use one under 700 KB." }); throw e; }
    const mime = photoType(buf);
    if (!mime) return json(res, 400, { error: "Upload a JPEG, PNG or WebP photo." });
    await putPhoto(slug, item.id, mime, buf);
    await dropPhotos(slug, thumbId(item.id), true); // an old thumbnail would show the previous picture
    item.photo = crypto.randomBytes(6).toString("base64url");
    await persist(rest); broadcast(slug, "menu", item);
    return json(res, 200, { item });
  }
  const menuItem = p.match(/^\/menu\/([\w-]+)$/);
  if (menuItem && (req.method === "PATCH" || req.method === "DELETE")) {
    const staffUser = staffOnly(["manager"]); if (!staffUser) return;
    const item = rest.menu.find((m) => m.id === menuItem[1]);
    if (!item) return json(res, 404, { error: "Item not found" });
    if (req.method === "DELETE") { rest.menu = rest.menu.filter((m) => m !== item); await persist(rest); if (item.photo) await dropPhotos(slug, item.id); broadcast(slug, "menu", { id: item.id, deleted: true }); return json(res, 200, { ok: true }); }
    const body = await bodyJson(req);
    const c = cleanDish(body, true); if (c.error) return json(res, 400, c);
    const sf = MODE.cleanStockFields(body); if (sf.error) return json(res, 400, sf);
    Object.assign(item, c.value);
    if (sf.value.stock === null) { delete item.stock; if (item.autoSoldOut) { item.available = true; delete item.autoSoldOut; } } // stop counting this dish
    else if (sf.value.stock !== undefined) MODE.adjustStock(rest, item, { type: "set", qty: sf.value.stock, note: "edited" }, staffUser.username);
    await persist(rest); broadcast(slug, "menu", item);
    return json(res, 200, { item });
  }
  // The kitchen can mark a dish sold out (and back) without a manager. Editing the menu stays manager-only.
  const menuSold = p.match(/^\/menu\/([\w-]+)\/sold-out$/);
  if (req.method === "PATCH" && menuSold) {
    if (!staffOnly()) return;
    const item = rest.menu.find((m) => m.id === menuSold[1]);
    if (!item) return json(res, 404, { error: "Item not found" });
    const b = await bodyJson(req); if (typeof b.soldOut !== "boolean") return json(res, 400, { error: "Send soldOut: true or false.", field: "soldOut" });
    item.available = !b.soldOut; delete item.autoSoldOut; // a person decided, so stock counts no longer flip it
    await persist(rest); broadcast(slug, "menu", item); return json(res, 200, { item });
  }
  const menuAvail = p.match(/^\/menu\/([\w-]+)\/availability$/);
  if (req.method === "PATCH" && menuAvail) {
    if (!staffOnly(["manager"])) return;
    const item = rest.menu.find((m) => m.id === menuAvail[1]);
    if (!item) return json(res, 404, { error: "Item not found" });
    const b = await bodyJson(req); item.available = !!b.available;
    await persist(rest); broadcast(slug, "menu", item); return json(res, 200, { item });
  }

  // --- inventory (all modes): stock counts, low-stock list, adjustments with a log ---
  if (req.method === "GET" && p === "/inventory") {
    if (!staffOnly(["manager", "kitchen"])) return;
    const items = MODE.inventoryView(rest);
    return json(res, 200, { items, lowCount: items.filter((i) => i.low || i.out).length, untracked: rest.menu.filter((m) => !MODE.isTracked(m)).map((m) => ({ id: m.id, name: m.name, category: m.category })) });
  }
  if (req.method === "GET" && p === "/inventory/log") {
    if (!staffOnly(["manager", "kitchen"])) return;
    const id = url.searchParams.get("itemId"), lim = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit"), 10) || 50));
    return json(res, 200, { log: (rest.stockLog || []).filter((l) => !id || l.itemId === id).slice(-lim).reverse() });
  }
  const stockAdj = p.match(/^\/menu\/([\w-]+)\/stock$/);
  if (req.method === "POST" && stockAdj) {
    const staffUser = staffOnly(["manager", "kitchen"]); if (!staffUser) return;
    const item = rest.menu.find((m) => m.id === stockAdj[1]);
    if (!item) return json(res, 404, { error: "Item not found" });
    const r = MODE.adjustStock(rest, item, await bodyJson(req), staffUser.username);
    if (r.error) return json(res, r.status, { error: r.error, field: r.field, code: r.code });
    await persist(rest); broadcast(slug, "menu", item);
    return json(res, 200, { item, low: MODE.isLow(item) });
  }

  // --- named staff logins (manager): one login per person, so changes show who made them ---
  if (p === "/staff" || p.startsWith("/staff/")) {
    if (!staffOnly(["manager"])) return;
    const list = () => rest.staff.map((a) => ({ username: a.username, role: a.role }));
    if (req.method === "GET" && p === "/staff") return json(res, 200, { staff: list() });
    if (req.method === "POST" && p === "/staff") {
      const b = await bodyJson(req), username = String(b.username ?? "").trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,23}$/.test(username)) return json(res, 400, { error: "Username: 3 to 24 letters, digits, dot, dash or underscore.", field: "username" });
      if (b.role !== "waiter" && b.role !== "kitchen") return json(res, 400, { error: "Role must be waiter or kitchen.", field: "role" });
      const problem = passwordProblem(b.password); if (problem) return json(res, 400, { error: problem, field: "password" });
      if (rest.staff.some((a) => a.username.toLowerCase() === username.toLowerCase())) return json(res, 409, { error: "That username is already taken here.", field: "username" });
      if (rest.staff.length >= 20) return json(res, 400, { error: "A restaurant can have up to 20 staff logins." });
      rest.staff.push({ username, role: b.role, hash: await hashPassword(b.password) });
      await persist(rest);
      return json(res, 201, { staff: list() });
    }
    const one = p.match(/^\/staff\/([^/]+)$/);
    if (req.method === "DELETE" && one) {
      const name = decodeURIComponent(one[1]).toLowerCase(), acct = rest.staff.find((a) => a.username.toLowerCase() === name);
      if (!acct) return json(res, 404, { error: "Staff login not found" });
      if (acct.role === "manager") return json(res, 400, { error: "A manager login cannot be removed here.", code: "MANAGER_LOGIN" });
      rest.staff = rest.staff.filter((a) => a !== acct);
      await persist(rest); endAll(clients.get(slug)); // their open screens drop at once
      return json(res, 200, { staff: list() });
    }
    return json(res, 404, { error: "Not found" });
  }

  // --- tables (manager) ---
  if (req.method === "GET" && p === "/tables") { if (!staffOnly(["manager"])) return; return json(res, 200, { tables: rest.tables }); }
  if (req.method === "POST" && p === "/tables") {
    if (!staffOnly(["manager"])) return;
    { const st = BILL.stateOf(BCFG, rest); if (!st.canAddTable) return json(res, 402, { error: `Your ${st.planName} plan includes up to ${st.tableLimit} tables. ${BCFG.paymentsOpen ? "Choose a bigger plan to add more." : "Contact support to add more."}`, code: "PLAN_LIMIT", tableLimit: st.tableLimit }); }
    const maxTables = Math.max(...BCFG.plans.map((x) => x.tables)); // the biggest plan sets the hard ceiling
    if (rest.tables.length >= maxTables) return json(res, 400, { error: `A restaurant can have up to ${maxTables} tables.` });
    const b = await bodyJson(req);
    const nextId = String(rest.tables.reduce((mx, t) => Math.max(mx, parseInt(t.id, 10) || 0), 0) + 1);
    const label = String(b.label || "").trim().slice(0, 30) || `Table ${nextId}`;
    const table = { id: nextId, label, key: newKey() }; rest.tables.push(table); await persist(rest);
    return json(res, 201, { table });
  }
  const tableMatch = p.match(/^\/tables\/([\w-]+)$/);
  if (tableMatch && req.method === "DELETE") {
    if (!staffOnly(["manager"])) return;
    const before = rest.tables.length; rest.tables = rest.tables.filter((t) => t.id !== tableMatch[1]);
    if (rest.tables.length === before) return json(res, 404, { error: "Table not found" });
    delete rest.sessions?.[tableMatch[1]];
    await persist(rest); endAll(tableClients.get(`${slug}|${tableMatch[1]}`));
    return json(res, 200, { ok: true });
  }
  // New secret for a table's QR code (also upgrades older keyless tables). The old printed code stops working.
  const rotate = p.match(/^\/tables\/([\w-]+)\/rotate-key$/);
  if (req.method === "POST" && rotate) {
    if (!staffOnly(["manager"])) return;
    const t = rest.tables.find((x) => x.id === rotate[1]); if (!t) return json(res, 404, { error: "Table not found" });
    t.key = newKey(); delete rest.sessions?.[t.id]; await persist(rest);
    endAll(tableClients.get(`${slug}|${t.id}`)); // guests holding the old printed code lose the live feed
    return json(res, 200, { table: t });
  }
  // End the current visit: the next diner starts with an empty order list and bill.
  const closeTable = p.match(/^\/tables\/([\w-]+)\/close$/);
  if (req.method === "POST" && closeTable) {
    if (!staffOnly()) return;
    const t = rest.tables.find((x) => x.id === closeTable[1]); if (!t) return json(res, 404, { error: "Table not found" });
    delete rest.sessions?.[t.id]; await persist(rest); notifyTable(slug, t.id);
    return json(res, 200, { ok: true });
  }

  // --- end-of-day report (manager): one day of orders and money, as JSON or CSV ---
  if (req.method === "GET" && p === "/report") {
    if (!staffOnly(["manager"])) return;
    const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: APP_TZ }) : "");
    const date = String(url.searchParams.get("date") || day(new Date().toISOString()));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return json(res, 400, { error: "Use a date like 2026-12-28.", field: "date" });
    let pool_ = rest.orders;
    if (archivedOf(slug).orders && pool) { // finished orders older than the archive window live only in the database
      const lo = new Date(Date.parse(date) - 2 * 86400e3).toISOString(), hi = new Date(Date.parse(date) + 3 * 86400e3).toISOString();
      const { rows } = await pool.query("SELECT data FROM orders WHERE slug = $1 AND data->>'createdAt' >= $2 AND data->>'createdAt' < $3", [slug, lo, hi]);
      const have = new Set(pool_.map((o) => o.id));
      pool_ = pool_.concat(rows.map((r) => r.data).filter((o) => !have.has(o.id)));
    }
    const made = pool_.filter((o) => day(o.createdAt) === date);
    const collectedToday = pool_.filter((o) => o.payment?.state === "paid" && day(o.payment.confirmedAt) === date);
    const sum = (l) => money(l.reduce((t, o) => t + (Number(o.total) || 0), 0));
    const live = made.filter((o) => o.status !== "Cancelled");
    const awaiting = live.filter((o) => o.payment?.state === "awaiting-collection");
    const voided = made.filter((o) => o.payment?.state === "void");
    if (url.searchParams.get("format") === "csv") {
      const cell = (v) => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
      const rows = [["Order", "Time", "Table", "Status", "Payment", "Total (NGN)", "Collected by", "Collected at"]];
      for (const o of made.sort((a, b) => orderSeq(a) - orderSeq(b))) rows.push([o.id, docTime(o.createdAt), o.tableLabel, o.status, o.payment?.state, o.total, o.payment?.confirmedBy || "", o.payment?.confirmedAt ? docTime(o.payment.confirmedAt) : ""]);
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${date}.csv"`, "Cache-Control": "private, no-store" });
      return res.end(rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n");
    }
    const byStaff = {}, items = {};
    for (const o of collectedToday) { const k = o.payment.confirmedBy || "unknown"; const e = (byStaff[k] ||= { by: k, count: 0, total: 0 }); e.count++; e.total = money(e.total + (Number(o.total) || 0)); }
    for (const o of live) for (const i of o.items || []) { const e = (items[i.name] ||= { name: i.name, qty: 0, revenue: 0 }); e.qty += i.qty; e.revenue = money(e.revenue + (Number(i.lineTotal) || 0)); }
    return json(res, 200, {
      date, timezone: APP_TZ,
      orders: { placed: made.length, cancelled: made.filter((o) => o.status === "Cancelled").length, voided: voided.length, stillOpen: live.filter((o) => !FINAL.has(o.status)).length },
      collected: { count: collectedToday.length, total: sum(collectedToday), byStaff: Object.values(byStaff) },
      awaitingCollection: { count: awaiting.length, total: sum(awaiting) },
      topItems: Object.values(items).sort((a, b) => b.qty - a.qty).slice(0, 10),
    });
  }

  // --- sales report over a date range (manager): per day, best dishes, busiest hours, staff; JSON or CSV ---
  if (req.method === "GET" && p === "/report/range") {
    if (!staffOnly(["manager"])) return;
    const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: APP_TZ }) : "");
    const today = day(new Date().toISOString());
    const bad = (m, field) => json(res, 400, { error: m, field });
    const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    const to = String(url.searchParams.get("to") || today);
    if (!okDate(to)) return bad("Use an end date like 2026-12-28.", "to");
    const from = String(url.searchParams.get("from") || day(new Date(Date.parse(to) - 29 * 86400e3).toISOString()));
    if (!okDate(from)) return bad("Use a start date like 2026-12-01.", "from");
    if (from > to) return bad("The start date must not be after the end date.", "from");
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3) + 1;
    if (span > 92) return bad("Pick up to 92 days at a time.", "to");
    let pool_ = rest.orders;
    if (archivedOf(slug).orders && pool) {
      const lo = new Date(Date.parse(from) - 2 * 86400e3).toISOString(), hi = new Date(Date.parse(to) + 3 * 86400e3).toISOString();
      const { rows } = await pool.query("SELECT data FROM orders WHERE slug = $1 AND data->>'createdAt' >= $2 AND data->>'createdAt' < $3", [slug, lo, hi]);
      const have = new Set(pool_.map((o) => o.id));
      pool_ = pool_.concat(rows.map((r) => r.data).filter((o) => !have.has(o.id)));
    }
    const inRange = (d) => d >= from && d <= to;
    const days = {};
    for (let i = 0; i < span; i++) days[day(new Date(Date.parse(from) + i * 86400e3).toISOString())] = { date: "", placed: 0, cancelled: 0, collectedCount: 0, collectedTotal: 0 };
    for (const [d, e] of Object.entries(days)) e.date = d;
    const items = {}, hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0 })), staff = {};
    for (const o of pool_) {
      const d = day(o.createdAt);
      if (inRange(d) && days[d]) {
        days[d].placed++;
        if (o.status === "Cancelled") days[d].cancelled++;
        else {
          hours[Number(new Date(o.createdAt).toLocaleString("en-GB", { timeZone: APP_TZ, hour: "2-digit", hour12: false })) % 24].orders++;
          for (const i of o.items || []) { const e = (items[i.name] ||= { name: i.name, qty: 0, revenue: 0 }); e.qty += i.qty; e.revenue = money(e.revenue + (Number(i.lineTotal) || 0)); }
        }
      }
      if (o.payment?.state === "paid") {
        const c = day(o.payment.confirmedAt);
        if (inRange(c) && days[c]) {
          days[c].collectedCount++; days[c].collectedTotal = money(days[c].collectedTotal + (Number(o.total) || 0));
          const k = o.payment.confirmedBy || "unknown"; const e = (staff[k] ||= { by: k, count: 0, total: 0 }); e.count++; e.total = money(e.total + (Number(o.total) || 0));
        }
      }
    }
    const daily = Object.values(days);
    const totals = { placed: daily.reduce((t, e) => t + e.placed, 0), cancelled: daily.reduce((t, e) => t + e.cancelled, 0), collectedCount: daily.reduce((t, e) => t + e.collectedCount, 0), collectedTotal: money(daily.reduce((t, e) => t + e.collectedTotal, 0)) };
    if (url.searchParams.get("format") === "csv") {
      const cell = (v) => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
      const rows = [["Date", "Orders placed", "Cancelled", "Payments collected", "Collected (NGN)"], ...daily.map((e) => [e.date, e.placed, e.cancelled, e.collectedCount, e.collectedTotal]), ["Total", totals.placed, totals.cancelled, totals.collectedCount, totals.collectedTotal]];
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sales-${from}-to-${to}.csv"`, "Cache-Control": "private, no-store" });
      return res.end(rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n");
    }
    const ranked = Object.values(items).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
    return json(res, 200, { from, to, timezone: APP_TZ, days: span, totals, daily, topItems: ranked.slice(0, 20), busiestHours: hours.filter((h) => h.orders).sort((a, b) => b.orders - a.orders || a.hour - b.hour).slice(0, 5), byStaff: Object.values(staff).sort((a, b) => b.total - a.total) });
  }

  // --- settings (manager) ---
  if (req.method === "PATCH" && p === "/settings") {
    if (!staffOnly(["manager"])) return;
    const b = await bodyJson(req), st = rest.settings;
    if (b.restaurantName !== undefined) {
      const n = String(b.restaurantName).trim();
      if (n.length < 2 || n.length > 60) return json(res, 400, { error: "Restaurant name must be 2–60 characters." });
      rest.name = n;
    }
    const svc = b.cardSurchargePct === undefined ? undefined : parsePct(b.cardSurchargePct);
    const hol = b.holidaySurchargePct === undefined ? undefined : parsePct(b.holidaySurchargePct);
    if (b.cardSurchargePct !== undefined && svc === null) return json(res, 400, { error: `Service charge must be a number. ${PCT_HINT}`, field: "cardSurchargePct" });
    if (b.holidaySurchargePct !== undefined && hol === null) return json(res, 400, { error: `Holiday surcharge must be a number. ${PCT_HINT}`, field: "holidaySurchargePct" });
    if (svc !== undefined && !pct(svc)) return json(res, 400, { error: "Service charge must be between 0 and 100.", field: "cardSurchargePct" });
    if (hol !== undefined && !pct(hol)) return json(res, 400, { error: "Holiday surcharge must be between 0 and 100.", field: "holidaySurchargePct" });
    if (b.vatPct !== undefined) {
      const vat = b.vatPct === "" || b.vatPct === null ? 0 : parsePct(b.vatPct);
      if (vat === null || !pct(vat)) return json(res, 400, { error: `VAT rate must be a number from 0 to 100. ${PCT_HINT}`, field: "vatPct" });
      st.vatPct = vat;
    }
    if (b.taxNumber !== undefined) {
      const tn = String(b.taxNumber).replace(/\s+/g, " ").trim();
      if (tn.length > 30 || (tn && !/^[\w][\w .\/-]*$/.test(tn))) return json(res, 400, { error: "Tax number can have letters, digits, spaces, - and / (up to 30 characters).", field: "taxNumber" });
      st.taxNumber = tn;
    }
    if (b.whatsapp !== undefined) {
      if (b.whatsapp === "" || b.whatsapp === null) delete st.whatsapp;
      else { const w = MODE.cleanWhatsapp(b.whatsapp); if (!w) return json(res, 400, { error: "WhatsApp number: a Nigerian number like 08012345678 or one with the country code like 2348012345678.", field: "whatsapp" }); st.whatsapp = w; }
    }
    for (const [key, max, label] of [["address", 160, "Address"], ["phone", 30, "Phone"]]) {
      if (b[key] === undefined) continue;
      const v = String(b[key]).replace(/\s+/g, " ").trim();
      if (v.length > max) return json(res, 400, { error: `${label} can be up to ${max} characters.`, field: key });
      if (key === "phone" && v && !/^[+\d][\d\s().-]{3,}$/.test(v)) return json(res, 400, { error: "Phone can only have digits, spaces, + ( ) - and .", field: key });
      st[key] = v;
    }
    if (typeof b.holidayMode === "boolean") st.holidayMode = b.holidayMode;
    if (svc !== undefined) st.cardSurchargePct = svc;
    if (hol !== undefined) st.holidaySurchargePct = hol;
    await persist(rest); broadcast(slug, "settings", st); return json(res, 200, { settings: st, restaurant: rest.name });
  }

  if (req.method === "GET" && p === "/events") {
    if (!staffOnly()) return;
    if (!clients.has(slug)) clients.set(slug, new Set());
    return openStream(req, res, clients.get(slug), slug, () => !!staffFromReq(req, store.restaurants[slug] || { slug, staff: [], createdAt: "" }));
  }
  // Guest live feed for one table: pushes {id,status} whenever one of its orders changes.
  if (req.method === "GET" && p === "/table-events") {
    const table = tableFor(rest, url.searchParams.get("table"), url.searchParams.get("k"));
    if (!table) return json(res, 400, { error: "Invalid table", code: "TABLE_KEY_INVALID" });
    const key = `${slug}|${table.id}`;
    if (!tableClients.has(key)) tableClients.set(key, new Set());
    const set = tableClients.get(key);
    if (set.size >= 30) return json(res, 429, { error: "Too many open connections for this table" });
    return openStream(req, res, set, slug);
  }
  return json(res, 404, { error: "Not found" });
}

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon" };
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".svg", ".txt"]);
// Cache policy: pages revalidate every time (a cheap 304 via ETag) so deploys show up at once; CSS and JS may be
// reused for 10 minutes; fonts never change under the same name.
const CACHE = { ".html": "no-cache", ".css": "public, max-age=600", ".js": "public, max-age=600", ".woff2": "public, max-age=2592000, immutable", ".svg": "public, max-age=86400", ".txt": "public, max-age=3600", ".png": "public, max-age=86400", ".jpg": "public, max-age=86400", ".jpeg": "public, max-age=86400", ".webp": "public, max-age=86400", ".ico": "public, max-age=86400" };
/* Terms (section 12) and Privacy (section 11) name a contact. When SUPPORT_EMAIL / SUPPORT_WHATSAPP are set the server writes them
   into the page itself (no script needed, search engines and people with scripts off see them). Unset: the page is served as is. */
const escHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function fillLegalContact(html) {
  const { email, whatsapp } = SUPPORT;
  if (!email && !whatsapp) return html;
  const wa = whatsapp ? `<a href="https://wa.me/${whatsapp}">WhatsApp +${whatsapp}</a>` : "";
  return html.replace(/<span data-legal="email">[^<]*<\/span>/g, email
    ? `<span data-legal="email"><a href="mailto:${escHtml(email)}">${escHtml(email)}</a></span>${wa ? ` or ${wa}` : ""}`
    : `<span data-legal="email">${wa}</span>`);
}
const staticCache = new Map(); // path -> { mtimeMs, buf, etag, gz?, br? }
async function loadStatic(full) {
  const st = await stat(full);
  let e = staticCache.get(full);
  if (!e || e.mtimeMs !== st.mtimeMs) {
    let buf = await readFile(full);
    if (/[\\/](terms|privacy)\.html$/.test(full)) buf = Buffer.from(fillLegalContact(buf.toString("utf8")));
    if (full.endsWith(".html") && !/[\\/]superadmin[^\\/]*\.html$/.test(full)) buf = Buffer.from(buf.toString("utf8").replace(/<\/body>/i, '<script src="/analytics.js?v=1" defer></script></body>'));
    e = { mtimeMs: st.mtimeMs, buf, etag: `"${crypto.createHash("sha1").update(buf).digest("base64url").slice(0, 20)}"` };
    staticCache.set(full, e);
  }
  return e;
}
const notFoundPage = (res, what = "Page") => {
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><style>body{margin:0;background:#faf7e9;color:#1a221d;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:32rem;margin:14vh auto;padding:0 1.25rem}h1{font-size:2.25rem;letter-spacing:-.03em;line-height:1.1;margin:0 0 .75rem}p{color:#5b665f;margin:0 0 1.5rem}a.b{display:inline-flex;align-items:center;min-height:46px;padding:0 22px;border-radius:999px;background:#0e3727;color:#fff;font-weight:700;text-decoration:none}</style><main><h1>${what} not found</h1><p>Check the address, or head back to the home page.</p><a class="b" href="/">Go to the home page</a></main>`);
};
async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }); return res.end(); }
  const p = url.pathname;
  // Per-screen web app manifest: a home-screen shortcut for the kitchen or admin screen opens that screen, not the marketing site.
  const mm = p.match(/^\/r\/([a-z0-9-]+)\/(kitchen|admin)\/manifest\.webmanifest$/);
  if (mm) {
    if (!Object.prototype.hasOwnProperty.call(store.restaurants, mm[1])) return notFoundPage(res, "Restaurant");
    const base = JSON.parse(await readFile(path.join(PUBLIC_DIR, "manifest.json"), "utf8")), r = store.restaurants[mm[1]];
    const name = mm[2] === "kitchen" ? `${r.name} Kitchen` : `${r.name} Admin`;
    const body = JSON.stringify({ ...base, id: `/r/${mm[1]}/${mm[2]}`, name: name.slice(0, 45), short_name: (mm[2] === "kitchen" ? "Kitchen" : "Admin"), start_url: `/r/${mm[1]}/${mm[2]}`, scope: `/r/${mm[1]}/` });
    res.writeHead(200, { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(req.method === "HEAD" ? undefined : body);
  }
  let file;
  const rm = p.match(/^\/r\/([a-z0-9-]+)(?:\/(guest|kitchen|admin|reset|billing))?\/?$/);
  if (rm) {
    if (!Object.prototype.hasOwnProperty.call(store.restaurants, rm[1])) return notFoundPage(res, "Restaurant");
    file = `${rm[2] || "restaurant"}.html`;
  } else if (p === "/favicon.ico") {
    file = "favicon.svg";
  } else if (p === "/superadmin/reset") {
    file = "superadmin-reset.html";
  } else if (p === "/superadmin/billing") {
    file = "superadmin-billing.html";
  } else {
    file = p === "/" ? "index.html" : p.slice(1);
    // Only these are bare top-level pages (no .html); /guest etc. are gone.
    if (!path.extname(file)) { if (!["/signup", "/login", "/pricing", "/superadmin", "/privacy", "/terms", "/restaurants", "/share-a-menu", "/events"].includes(p)) return notFoundPage(res); file += ".html"; }
  }
  const full = path.join(PUBLIC_DIR, path.normalize(file));
  if (!full.startsWith(PUBLIC_DIR + path.sep) || !existsSync(full)) return notFoundPage(res);
  const ext = path.extname(full), e = await loadStatic(full);
  const headers = { "Content-Type": MIME[ext] || "application/octet-stream", ETag: e.etag, "Cache-Control": CACHE[ext] || "no-cache", Vary: "Accept-Encoding" };
  if (req.headers["if-none-match"] === e.etag) { res.writeHead(304, headers); return res.end(); }
  let body = e.buf;
  if (COMPRESSIBLE.has(ext) && body.length > 512) {
    const accept = String(req.headers["accept-encoding"] || "");
    if (/\bbr\b/.test(accept)) { e.br ||= await brotliAsync(e.buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }); body = e.br; headers["Content-Encoding"] = "br"; }
    else if (/\bgzip\b/.test(accept)) { e.gz ||= await gzipAsync(e.buf, { level: 9 }); body = e.gz; headers["Content-Encoding"] = "gzip"; }
  }
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

// Headers for every response. The pages use inline scripts and styles, so the policy allows those, but it still
// blocks other origins for scripts, connections, frames and forms, which limits what any injected script could do.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
function securityHeaders(req, res, url) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin"); // invoice links carry a private token: never send it to another site
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (req.headers["x-forwarded-proto"] === "https") res.setHeader("Strict-Transport-Security", "max-age=15552000");
  // Restaurant pages (their links carry table keys), staff screens and the API are not for search engines.
  if (url.pathname.startsWith("/r/") || url.pathname.startsWith("/api/") || url.pathname === "/superadmin" || url.pathname === "/superadmin/reset" || url.pathname === "/superadmin/billing" || url.pathname === "/qr") res.setHeader("X-Robots-Tag", "noindex, nofollow");
}

// One JSON line per request on stdout (collected by Docker/Dokploy). The query string is never logged: it carries
// table keys and invoice tokens. Streams (SSE) are logged when they close, with their full duration. On by default in
// production, off elsewhere so local runs and tests stay quiet; LOG_REQUESTS=1 / 0 overrides.
const LOG_REQUESTS = process.env.LOG_REQUESTS ? /^(1|true|yes)$/i.test(process.env.LOG_REQUESTS) : IS_PROD;
function logRequest(req, res, url, id, started) {
  if (!LOG_REQUESTS || url.pathname === "/health" || url.pathname === "/api/health") return;
  res.on("close", () => {
    const slug = url.pathname.match(/^\/(?:api\/)?r\/([^/]+)/)?.[1];
    console.log(JSON.stringify({ t: new Date().toISOString(), level: res.statusCode >= 500 ? "error" : "info", msg: "request", id, method: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - started, ip: clientIp(req), ...(slug && { slug }) }));
  });
}
await loadStore();
let shuttingDown = false;
/* --- /sitemap.xml: built per request, so it always matches what is deployed -------------- */
// Absolute URLs come from config only, never req.headers.host — otherwise a request through a
// preview or IP address would put that host into the sitemap.
const SITEMAP_BASE = (() => {
  try { return new URL(process.env.PUBLIC_BASE_URL || "https://chopcue.com.ng").origin; }
  catch { return "https://chopcue.com.ng"; }
})();
// The public, indexable pages. Keep in step with public/robots.txt: a path robots.txt disallows
// must never appear here. `file` makes a page appear only once it is actually deployed.
const SITEMAP_PAGES = [
  { path: "/", file: "index.html", priority: "1.0" },
  { path: "/signup", file: "signup.html", priority: "0.8" },
  { path: "/restaurants.html", file: "restaurants.html", priority: "0.9" }, // matches its canonical tag
  { path: "/pricing", file: "pricing.html", priority: "0.8" },
  { path: "/login", file: "login.html", priority: "0.5" },
  { path: "/terms", file: "terms.html", priority: "0.3" },
  { path: "/privacy", file: "privacy.html", priority: "0.3" },
];
// Restaurant pages (/r/<slug>) are deliberately absent: they are served X-Robots-Tag noindex and a
// table key gates them, so listing them would contradict the header. Flip to true only if that
// header is removed.
const SITEMAP_INCLUDE_TENANTS = false;

async function sitemapLastmod(file) {
  try { return new Date((await stat(path.join(PUBLIC_DIR, file))).mtimeMs).toISOString().slice(0, 10); }
  catch { return ""; }
}
async function sitemapXml() {
  const urls = [];
  for (const p of SITEMAP_PAGES) {
    if (p.path !== "/" && !existsSync(path.join(PUBLIC_DIR, p.file))) continue; // page not deployed here
    const lastmod = await sitemapLastmod(p.file);
    urls.push(`  <url><loc>${SITEMAP_BASE}${p.path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}` +
      `<priority>${p.priority}</priority></url>`);
  }
  if (SITEMAP_INCLUDE_TENANTS) {
    for (const rest of Object.values(store?.restaurants || {})) {
      if (!SLUG_RE.test(rest.slug || "")) continue; // a slug that is not URL-safe is not published
      urls.push(`  <url><loc>${SITEMAP_BASE}/r/${rest.slug}</loc></url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
async function sendSitemap(res) {
  let xml;
  try { xml = await sitemapXml(); }
  catch (e) { // a crawler never gets a 500: fall back to the one page that always exists
    console.error("sitemap build failed:", e.message);
    xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITEMAP_BASE}/</loc></url>\n</urlset>\n`;
  }
  const buf = Buffer.from(xml, "utf8");
  res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8", "Content-Length": String(buf.length),
    "Cache-Control": "public, max-age=600, s-maxage=3600" }); // 10 min: a new tenant shows up within ten minutes
  res.end(buf);
}

export async function appHandler(req, res) {
  const started = Date.now();
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || "localhost"}`); } catch { res.writeHead(400); return res.end("Bad request"); }
  const reqId = crypto.randomBytes(6).toString("hex");
  res.setHeader("X-Request-Id", reqId);
  // /sitemap.xml is answered before any page/static gate, so no allow-list entry is needed.
  if (req.method === "GET" && String(req.url || "").split("?")[0] === "/sitemap.xml") return sendSitemap(res);
  logRequest(req, res, url, reqId, started);
  res.acceptsGzip = /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
  securityHeaders(req, res, url);
  try {
    if (url.pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !fromOwnPage(req))
      return json(res, 403, { error: "Cross-site request blocked", code: "CROSS_SITE" });
    if (url.pathname === "/health" || url.pathname === "/api/health") {
      if (shuttingDown) return json(res, 503, { status: "shutting-down" });
      if (pool) {
        try { await Promise.race([pool.query("SELECT 1"), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2000))]); }
        catch { return json(res, 503, { status: "database-unavailable" }); }
      }
      return json(res, 200, { status: "ok" });
    }
    if (url.pathname === "/qr" || url.pathname === "/api/qr") {
      // QR SVG for a table, for managers only: the code carries the table's secret key, so it must
      // not be fetchable by anyone who merely knows the restaurant and table number.
      // It points at the public site a phone can open (PUBLIC_BASE_URL, or on Vercel the production domain),
      // never at whatever host served this image.
      const slug = String(url.searchParams.get("r") || "").toLowerCase();
      const rest = Object.prototype.hasOwnProperty.call(store.restaurants, slug) ? store.restaurants[slug] : null;
      if (!rest) return notFoundPage(res, "Restaurant");
      const staff = staffFromReq(req, rest);
      if (!staff || staff.role !== "manager") return json(res, 401, { error: "Manager sign-in required", code: "AUTH_REQUIRED" });
      const table = rest.tables.find((t) => t.id === String(url.searchParams.get("table") || ""));
      if (!table) return notFoundPage(res, "Table");
      const envBase = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
      const publicBase = envBase || (process.env.VERCEL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "chopcue.com.ng"}`
        : url.origin);
      const target = `${publicBase}/r/${slug}/guest?table=${encodeURIComponent(table.id)}${table.key ? `&k=${encodeURIComponent(table.key)}` : ""}`;
      try {
        const QRCode = (await import("qrcode")).default;
        const svg = await QRCode.toString(target, { type: "svg", margin: 1, width: 240 });
        res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "private, no-store" }); return res.end(svg);
      } catch { res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "private, no-store" }); return res.end(`<p>QR package not installed. Table link:</p><p><a href="${htmlEsc(target)}">${htmlEsc(target)}</a></p>`); }
    }
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    return await serveStatic(req, res, url);
  } catch (e) {
    if (e instanceof StorageError) return json(res, 503, { error: "We couldn’t save that just now. Please try again in a moment.", code: "STORAGE" });
    if (!e?.status) console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", msg: "unhandled request error", id: reqId, method: req.method, path: url.pathname, error: e?.stack || String(e) }));
    if (!res.headersSent) json(res, e?.status || 500, { error: e?.status ? e.message : "Something went wrong. Please try again." });
  }
}
export default appHandler;

// Local run (`npm start`): long-lived server. On Vercel this file is imported
// by api/[...path].js as a serverless function instead, so do not listen there.
if (!process.env.VERCEL) {
  const server = http.createServer(appHandler);
  // Behind Traefik/nginx the proxy reuses idle connections for far longer than Node's 5s default keep-alive;
  // when Node closes one first, the next request on it fails with a 502. Stay open longer than any proxy idle timeout.
  server.keepAliveTimeout = parseInt(process.env.KEEP_ALIVE_MS, 10) || 65_000;
  server.headersTimeout = server.keepAliveTimeout + 1_000;
  // A client has this long to send a whole request (slow-loris guard). Long-lived event streams are unaffected: the
  // limit only covers receiving the request, not the response.
  server.requestTimeout = parseInt(process.env.REQUEST_TIMEOUT_MS, 10) || 30_000;
  server.listen(PORT, () => console.log(`ChopCue running at http://localhost:${PORT}`));
  // A figures line every 5 minutes (production), so growth shows up in the logs before it becomes an outage. MEMORY_WARN_MB
  // (default 700) turns the line into a warning; set it to about 70% of the container's memory limit.
  if (IS_PROD) {
    const warnMb = parseInt(process.env.MEMORY_WARN_MB, 10) || 700;
    setInterval(() => {
      const s = systemStats();
      console.log(JSON.stringify({ t: new Date().toISOString(), level: s.rssMb > warnMb ? "warn" : "info", msg: s.rssMb > warnMb ? "memory above MEMORY_WARN_MB" : "stats", ...s }));
    }, 5 * 60e3).unref();
  }
  // Graceful stop (docker stop / redeploy): refuse new work, close live streams, flush pending writes, release the DB.
  // Node as a container's main process ignores SIGTERM unless it handles it, which means a 10s wait and a hard kill.
  const shutdown = async (sig, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true; console.log(`${sig} received: shutting down`);
    const hard = setTimeout(() => process.exit(1), 8000); hard.unref();
    server.close(); server.closeIdleConnections?.();
    for (const set of [...clients.values(), ...tableClients.values()]) for (const res of set) { try { res.end(); } catch {} }
    try {
      await saveChain; if (hasDirty()) await saveStore();
      await ANALYTICS.flush();
      // Hand the single-writer lock back before closing the pool, or pool.end() waits on it forever.
      if (lockClient) { await lockClient.query("SELECT pg_advisory_unlock($1)", [DB_LOCK_KEY]).catch(() => {}); lockClient.release(); }
      await pool?.end();
    } catch (e) { console.error("shutdown flush failed:", e.message); }
    process.exit(code);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  // A bug that escapes every handler leaves the process in an unknown state. Log it, save pending writes, and exit
  // non-zero so Docker's restart policy brings up a clean process (the first line of the shutdown path flushes data).
  for (const evt of ["uncaughtException", "unhandledRejection"]) {
    process.on(evt, (err) => {
      console.error(JSON.stringify({ t: new Date().toISOString(), level: "fatal", msg: evt, error: err?.stack || String(err) }));
      shutdown(evt, 1);
    });
  }
}
