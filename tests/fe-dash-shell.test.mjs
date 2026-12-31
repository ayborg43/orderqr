import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
test('all three dashboards load the shell with their mode', () => {
  for (const [f, m] of [['admin.html', 'restaurant'], ['shop-admin.html', 'shop'], ['events-admin.html', 'events']]) {
    const p = read(f);
    assert.match(p, /href="\/dash\.css\?v=\d+"/);
    assert.match(p, new RegExp('<script src="/dash-shell\\.js\\?v=\\d+" data-mode="' + m + '"></script>'));
    assert.ok(p.indexOf('/biz.js') < p.indexOf('/dash-shell.js'), 'shell loads after biz.js');
  }
});
test('the shell keeps ids the page scripts use and only shows one part at a time', () => {
  const j = read('dash-shell.js'), c = read('dash.css');
  assert.match(j, /id = 'today'/);
  assert.match(j, /#bizLink/); assert.match(j, /#bizSwitch/); assert.match(j, /#bizAdd/); assert.match(j, /#signOut/);
  assert.match(c, /body\.dash \.a-sec\{display:none/);
  assert.match(c, /body\.dash \.a-sec\.on\{display:block/);
  assert.match(c, /@media print/);
});
test('restaurant tabs', () => {
  const j = read('dash-shell.js');
  for (const id of ["'orders'", "'menu'", "'tables'", "'report'", "'staff'", "'settings'"]) assert.ok(j.includes(id), id);
});
test('computer sidebar has the account actions (Sign out, Switch, Add, Share)', () => {
  const j = read('dash-shell.js');
  for (const id of ['#signOut', '#bizSwitch', '#bizAdd', '#bizLink']) assert.match(j, new RegExp('dsh-side__acct[\\s\\S]*data-proxy="' + id));
  assert.match(read('dash.css'), /\.dsh-side__acct/);
});
test('no invalid font shorthand with inherit (DASH-8)', () => {
  assert.doesNotMatch(read('dash.css'), /font:\s*\d+\s+\d+px\/[\d.]+\s+inherit/);
});
test('the red "ordering paused" banner stays on every tab (DASH-10)', () => {
  assert.match(read('dash.css'), /#billBanner:not\(:has\(\.is-bad\)\)/);
});
test('restaurant orders are cards with one main button and a More menu, same data hooks', () => {
  const a = read('admin.html');
  assert.match(a, /function orderCard\(/);
  assert.match(a, /class="btn dsh-main"[^`]*data-status=/);
  assert.match(a, /data-confirm=/); assert.match(a, /data-undo=/); assert.match(a, /class="status-sel"/);
  assert.match(a, /<details class="dsh-more"/);
  assert.doesNotMatch(a, /<table class="dt"><thead><tr><th>Order<\/th>/);
});
test('restaurant report lists only days with sales', () => {
  const a = read('admin.html');
  assert.match(a, /Days with sales/);
  assert.match(a, /data\.daily\.filter\(d => d\.placed \|\| d\.collectedCount\)/);
});
test('dish search, table tiles and Today data hook are in the shell', () => {
  const j = read('dash-shell.js');
  assert.match(j, /Find a dish/); assert.match(j, /Find an item/);
  assert.match(j, /Calling/); assert.match(j, /Food ready/); assert.match(j, /open order/);
  assert.match(j, /dash:data/);
  for (const f of ['admin.html', 'shop-admin.html', 'events-admin.html']) assert.match(read(f), /dash:data/);
});
test('events: one event screen with money, food, tasks, staff and notes; no second Share my link; neutral empty hint', () => {
  const e = read('events-admin.html'), j = read('dash-shell.js');
  for (const w of ['Money', 'Food', 'Tasks', 'Who works this event', 'Notes']) assert.ok(e.includes('<b>' + w + '</b>'), w);
  assert.doesNotMatch(j, /\['share', 'Share my link'/);
  assert.doesNotMatch(e, /\(More, then Share my link\)/);
});
