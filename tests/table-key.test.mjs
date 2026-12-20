import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, client, cookieOf, REST } from "./helpers.mjs";

// L7.
test("a stale table key gets a stable error code so the guest page can stop polling", async () => {
  const s = await startServer(3342);
  try {
    const api = client(s.base);
    const bad = await api("POST", `/api/r/${REST}/orders`, { body: { tableId: "1", k: "stale-key", idempotencyKey: "stale-1", items: [{ menuItemId: "fries", qty: 1 }] } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, "TABLE_KEY_INVALID");
    assert.equal((await api("GET", `/api/r/${REST}/table?table=1&k=stale-key`)).body.code, "TABLE_KEY_INVALID");
  } finally { s.stop(); }
});
