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
