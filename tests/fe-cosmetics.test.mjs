import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('privacy tables carry a label on every cell so they can stack on phones', () => {
  const p = read('privacy.html');
  const cells = (p.match(/<td/g) || []).length;
  assert.equal((p.match(/<td data-label="/g) || []).length, cells);
  assert.match(read('app.css'), /\.legal__table td::before\{content:attr\(data-label\)/);
});

test('billing page does not promise bank transfer', () => {
  assert.doesNotMatch(read('billing.html'), /bank transfer/i);
});

test('trial box tells "Set here" only when the server says customTrialDays is true', () => {
  const s = read('superadmin-billing.html');
  assert.match(s, /data\.customTrialDays === true/);
  assert.doesNotMatch(s, /customTrialDays != null/);
});
