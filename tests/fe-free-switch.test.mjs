import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const f = (n) => readFileSync(new URL('../public/' + n, import.meta.url), 'utf8');

test('free card does not claim a per-station split', () => {
  assert.doesNotMatch(f('site.js'), /split by station/);
  assert.match(f('site.js'), /Kitchen display with station filters/);
});
test('billing: Switch to Free posts to billing/free and shows the server error', () => {
  const h = f('billing.html');
  assert.match(h, /data-free/);
  assert.match(h, /'\/billing\/free'/);
  assert.match(h, /status === 'free'/);
  assert.match(h, /data\.error/);
});
test('admin: percent boxes never strip commas, VAT and tax number fields exist', () => {
  const h = f('admin.html');
  assert.match(h, /function parsePct/);
  assert.doesNotMatch(h, /parseNum\(\$\('#(cardPct|holPct)'\)/);
  assert.match(h, /id="vatPct"/); assert.match(h, /id="taxNumber"/);
  assert.match(h, /vatPct: vat, taxNumber/);
});
test('kitchen keeps Confirm collected; signup text says 30 and mentions Free', () => {
  assert.match(f('kitchen.html'), /Confirm collected|confirmPay/);
  assert.match(f('signup.html'), /Free plan \(up to 5 tables/);
  assert.doesNotMatch(f('signup.html'), /1 and 60/);
});
