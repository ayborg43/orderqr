import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, DEMO } from "./helpers.mjs";

// Dish photos: a manager uploads one, guests see it on the menu, and removing the dish or photo clears it.
const API = `/api/r/${DEMO}`;
let srv, req, cookie = "";
// Smallest valid-looking files: the server checks the leading bytes, not the whole image.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const put = (id, body, type = "image/jpeg", c = cookie) => fetch(`${srv.base}${API}/menu/${id}/photo`, { method: "PUT", headers: { "Content-Type": type, ...(c ? { Cookie: c } : {}) }, body });

before(async () => {
  srv = await startServer(3291);
  req = client(srv.base);
  const login = await req("POST", `${API}/auth/login`, { body: { username: "admin", password: "admin123" } });
  if (login.status !== 200) throw new Error("staff login failed in test setup");
  cookie = cookieOf(login.cookie);
});
after(() => srv?.stop());

test("a manager uploads a dish photo and guests can load it with long caching", async () => {
  const up = await put("fries", JPEG);
  assert.equal(up.status, 200);
  const { item } = await up.json();
  assert.match(item.photo, /^[\w-]{6,}$/);
  const menu = await req("GET", `${API}/menu`);
  assert.equal(menu.body.items.find((i) => i.id === "fries").photo, item.photo);
  const img = await fetch(`${srv.base}${API}/photos/fries?v=${item.photo}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.match(img.headers.get("cache-control"), /immutable/);
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), JPEG);
  // An old version token is still served, but not cached for good.
  assert.equal((await fetch(`${srv.base}${API}/photos/fries?v=old`)).headers.get("cache-control"), "no-cache");
  // Editing the dish keeps its photo.
  assert.equal((await req("PATCH", `${API}/menu/fries`, { body: { price: 3200 }, cookie })).body.item.photo, item.photo);
});

test("photo uploads need a manager, a real image and a sensible size", async () => {
  assert.equal((await put("burrata", JPEG, "image/jpeg", "")).status, 401);
  assert.equal((await put("burrata", Buffer.from("<svg onload=alert(1)></svg>"), "image/svg+xml")).status, 400);
  assert.equal((await put("burrata", Buffer.concat([JPEG, Buffer.alloc(800_000)]))).status, 413);
  assert.equal((await put("no-such-dish", JPEG)).status, 404);
  assert.equal((await fetch(`${srv.base}${API}/photos/burrata`)).status, 404);
});

test("removing the photo, or the dish, takes the photo away", async () => {
  assert.equal((await put("iced-tea", JPEG)).status, 200);
  const rm = await req("DELETE", `${API}/menu/iced-tea/photo`, { cookie });
  assert.equal(rm.status, 200);
  assert.equal(rm.body.item.photo, undefined);
  assert.equal((await fetch(`${srv.base}${API}/photos/iced-tea`)).status, 404);

  assert.equal((await put("flat-white", JPEG)).status, 200);
  assert.equal((await req("DELETE", `${API}/menu/flat-white`, { cookie })).status, 200);
  assert.equal((await fetch(`${srv.base}${API}/photos/flat-white`)).status, 404);
});

test("a thumbnail can be added for the menu list and falls back to the full photo", async () => {
  const thumb = Buffer.concat([JPEG, Buffer.from("thumb")]);
  const putThumb = (id, body, c = cookie) => fetch(`${srv.base}${API}/menu/${id}/photo?size=thumb`, { method: "PUT", headers: { "Content-Type": "image/jpeg", ...(c ? { Cookie: c } : {}) }, body });
  const { item } = await (await put("fries", JPEG)).json();
  assert.equal((await putThumb("fries", thumb, "")).status, 401);
  assert.equal((await putThumb("fries", Buffer.concat([JPEG, Buffer.alloc(200_000)]))).status, 413);
  // Before a thumbnail exists the list URL still shows the full photo.
  const fallback = await fetch(`${srv.base}${API}/photos/fries?size=thumb&v=${item.photo}`);
  assert.deepEqual(Buffer.from(await fallback.arrayBuffer()), JPEG);
  assert.equal((await putThumb("fries", thumb)).status, 200);
  const small = await fetch(`${srv.base}${API}/photos/fries?size=thumb&v=${item.photo}`);
  assert.deepEqual(Buffer.from(await small.arrayBuffer()), thumb);
  assert.deepEqual(Buffer.from(await (await fetch(`${srv.base}${API}/photos/fries?v=${item.photo}`)).arrayBuffer()), JPEG); // the dish sheet still gets the full one
  // A dish without a photo cannot take a thumbnail, and removing the photo removes the thumbnail.
  assert.equal((await putThumb("burrata", thumb)).status, 409);
  assert.equal((await req("DELETE", `${API}/menu/fries/photo`, { cookie })).status, 200);
  assert.equal((await fetch(`${srv.base}${API}/photos/fries?size=thumb`)).status, 404);
});
