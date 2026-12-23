import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const admin = readFileSync(new URL("../public/admin.html", import.meta.url), "utf8");

// N5: the table-limit refusal is an in-page message, says "free trial" during the trial and has a contact.
test("table limit is an in-page message, not a pop-up", () => {
  assert.match(admin, /id="tableMsg"/);
  const add = admin.match(/\$\('#addTable'\)\.onclick = [\s\S]*?\n};/)[0];
  assert.doesNotMatch(add, /alert\(/);
  assert.match(add, /PLAN_LIMIT/);
  assert.match(admin, /Your free trial includes up to \$\{b\.tableLimit\} tables/);
  assert.match(admin, /UI\.supportHtml\(p && p\.support\)/);
  assert.match(admin, /<script src="\/site\.js"><\/script>/, "site.js gives the contact fallback");
});
