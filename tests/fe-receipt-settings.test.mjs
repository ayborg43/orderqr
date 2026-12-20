import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const a = readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');
test('admin settings have Address and Phone fields that load and save', () => {
  assert.match(a, /id="restAddress"[^>]*maxlength="160"/);
  assert.match(a, /id="restPhone"[^>]*maxlength="30"/);
  assert.match(a, /value="\$\{esc\(s\.address/);
  assert.match(a, /address: \$\('#restAddress'\)\.value\.trim\(\), phone: \$\('#restPhone'\)\.value\.trim\(\)/);
});
test('a server field error is pointed at the right input', () => {
  assert.match(a, /data\.field === 'address'/);
  assert.match(a, /data\.field === 'phone'/);
});
