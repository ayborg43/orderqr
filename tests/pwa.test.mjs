import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

// M13: home-screen install.
test("home-screen install: iPhone icon, and kitchen/admin shortcuts open their own screen", async () => {
  const s = await startServer(3341);
  try {
    const icon = await fetch(`${s.base}/apple-touch-icon.png`);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get("content-type"), "image/png");
    const m = await (await fetch(`${s.base}/r/${REST}/kitchen/manifest.webmanifest`)).json();
    assert.equal(m.start_url, `/r/${REST}/kitchen`);
    assert.equal(m.scope, `/r/${REST}/`);
    assert.ok(m.icons.length >= 2);
    assert.equal((await fetch(`${s.base}/r/${REST}/admin/manifest.webmanifest`)).status, 200);
    assert.equal((await fetch(`${s.base}/r/nope-nope/admin/manifest.webmanifest`)).status, 404);

  } finally { s.stop(); }
});
