import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const page = readFileSync(new URL("../public/superadmin-billing.html", import.meta.url), "utf8");
test("super admin billing page has a default trial days box wired to the settings API", () => {
  assert.match(page, /id="trialDays"/);
  assert.match(page, /Default trial days/);
  assert.match(page, /\/api\/superadmin\/settings/);
  assert.match(page, /'PUT', \{ trialDays: raw === '' \? null : Number\(raw\) \}/);
  assert.match(page, /0 to 365/);
});
test("the box stays hidden when the server has no such setting", () => {
  assert.match(page, /id="trialBox"[^>]*hidden/);
  assert.match(page, /typeof data\.trialDays !== 'number'\) return/);
});

test("super admin page has boxes for the middle plan of Share a menu and Events", () => {
  for (const [id, g, k] of [["mpBasicItems", "shop", "basicItems"], ["mpBasicShopPrice", "shop", "basicMonthly"], ["mpBasicEv", "events", "basicEventsPerMonth"], ["mpBasicEvPrice", "events", "basicMonthly"]]) {
    assert.match(page, new RegExp(`id="${id}"`));
    assert.match(page, new RegExp(`${id}: \\['${g}', '${k}'\\]`));
  }
});
