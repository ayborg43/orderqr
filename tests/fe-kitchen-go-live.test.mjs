import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const k = readFileSync(new URL('../public/kitchen.html', import.meta.url), 'utf8');

test('kitchen has sold-out button, badge and Back on', () => {
  assert.match(k, /data-sold=/);
  assert.match(k, /\/sold-out/);
  assert.match(k, /soldOut:\s*off/);
  assert.match(k, /Sold out<\/span>/);
  assert.match(k, /Back on/);
});

test('kitchen has Clear table calling the close route', () => {
  assert.match(k, /data-clear=/);
  assert.match(k, /\/close/);
  assert.match(k, /Clear table/);
});

test('kitchen keeps its sound alert', () => {
  assert.match(k, /id="soundBtn"/);
  assert.match(k, /id="testBeep"/);
});
