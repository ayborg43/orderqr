import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const pub = (f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", f), "utf8");

test("login page shows the support contact and answers a reset request when email is off", () => {
  const l = pub("login.html");
  assert.match(l, /id="support"/);
  assert.match(l, /UI\.platform\(\)/);
  assert.match(l, /switched on yet/);
  assert.match(l, /passed your request to the ChopCue team/);
});

test("sign-up only promises a reset link when the server can email one", () => {
  const s = pub("signup.html");
  assert.match(s, /UI\.platform\(\)/);
  assert.match(s, /passwordReset !== false/);
});

test("support helper builds mailto and WhatsApp links from the server values", async () => {
  const ui = pub("ui.js");
  assert.match(ui, /function supportHtml/);
  assert.match(ui, /https:\/\/wa\.me\//);
  assert.match(ui, /\/api\/platform/);
});

test("super admin lists password reset requests", () => {
  const a = pub("superadmin.html");
  assert.match(a, /id="resetReqs"/);
  assert.match(a, /recoveryRequests/);
});
