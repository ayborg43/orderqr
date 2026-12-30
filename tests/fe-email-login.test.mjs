import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const h = readFileSync(new URL("../public/login.html", import.meta.url), "utf8");

test("login page asks managers for email, not the business address", () => {
  assert.match(h, /id="slugRow" hidden/);
  assert.match(h, /<input type="email" id="username"/);
  assert.match(h, /\/api\/auth\/email-login/);
  assert.match(h, /\/api\/auth\/email-forgot/);
  assert.match(h, /data\.choose/, "one email, several businesses: the person picks one");
});

test("kitchen and waiter log in keeps the business address", () => {
  assert.match(h, /id="staffLink"[^>]*>Kitchen or waiter log in/);
  assert.match(h, /\/auth\/login/);
  assert.match(h, /get\('r'\)/, "a ?r=<address> link opens the staff form");
});
