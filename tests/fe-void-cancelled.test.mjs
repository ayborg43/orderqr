import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = f => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('guest: cancelled and void orders get their own text', () => {
  const g = r('guest.html');
  assert.match(g, /o\.cancelled \|\| o\.status === 'Cancelled'/);
  assert.match(g, /payment is VOID/);
  assert.match(g, /badge Cancelled">VOID/);
});
test('admin: voiding a paid order needs a manager confirmation and voidPaid', () => {
  const a = r('admin.html');
  assert.match(a, /Void paid order/);
  assert.match(a, /voidPaid: true/);
  assert.match(a, /PAID_ORDER/);
  assert.match(a, /ORDER_CANCELLED/);
  assert.match(a, /<strong>VOID<\/strong>/);
});
test('kitchen: a refused cancel of a paid order is shown, not swallowed', () => {
  const k = r('kitchen.html');
  assert.match(k, /PAID_ORDER/);
  assert.match(k, /Could not cancel the order/);
});
