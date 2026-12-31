import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const admin = readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');

test('admin has an Undo button for collected payments', () => {
  assert.match(admin, /data-undo=/);
  assert.match(admin, /\/undo-payment/);
  assert.match(admin, /A manager can undo it/);
  assert.doesNotMatch(admin, /only be reversed by voiding/);
});

test('admin has staff logins list and add form', () => {
  assert.match(admin, /id="staff"/);
  assert.match(admin, /UI\.R\('\/staff'\)/);
  assert.match(admin, /data-rm=/);
  assert.match(admin, /value="waiter"[\s\S]*value="kitchen"/);
});

test('admin has a sales report with dates, tables and CSV', () => {
  assert.match(admin, /id="report"/);
  assert.match(admin, /id="repFrom"[\s\S]*id="repTo"/);
  assert.match(admin, /\/report\/range/);
  assert.match(admin, /format=csv/);
  for (const h of ['Days with sales', 'Best dishes', 'Busiest hours', 'Who collected payments']) assert.match(admin, new RegExp(h));
});
