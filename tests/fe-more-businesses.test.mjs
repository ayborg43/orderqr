import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const f = (p) => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');

test('admin loads biz.js, which wires switch and add against the business API', () => {
  assert.match(f('admin.html'), /<script src="\/biz\.js\?v=\d+"><\/script>/);
  for (const p of ['shop-admin.html', 'events-admin.html']) assert.match(f(p), /<script src="\/biz\.js\?v=\d+"><\/script>/);
  const s = f('biz.js');
  assert.match(s, /UI\.R\('\/businesses'\)/);
  assert.match(s, /UI\.R\('\/switch'\)/);
  assert.match(s, /Switch business/); assert.match(s, /Add another business/);
  assert.match(s, /sw\.hidden = false/); assert.match(s, /list\.length > 1/);
  assert.doesNotMatch(s, /type="password"/);
});
test('login choice list shows the business type; billing names the business; signup hints at adding', () => {
  assert.match(f('login.html'), /c\.mode/);
  assert.match(f('billing.html'), /Plan and billing for/);
  assert.match(f('signup.html'), /Already have a ChopCue business\?/);
});

test('a new business shows its link with copy and share, and the menu keeps a Share my link button', () => {
  const s = f('biz.js');
  assert.match(s, /Share my link/); assert.match(s, /navigator\.share/); assert.match(s, /wa\.me/);
  assert.match(s, /cc-new/); assert.match(f('signup.html'), /cc-new/);
});
