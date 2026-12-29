import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('home page asks "What do you run?" with three mode cards', () => {
  const h = read('index.html');
  assert.match(h, /id="modes"/);
  assert.match(h, /What do you run\?/);
  for (const t of ['Restaurant', 'Share a menu', 'Events']) assert.match(h, new RegExp('<h3>' + t + '</h3>'));
  assert.match(h, /href="\/share-a-menu\.html"/);
  assert.match(h, /href="\/events\.html"/);
});

test('mode pages are live (no Preview banner), still kept out of search while on staging', () => {
  for (const f of ['share-a-menu.html', 'events.html']) {
    const p = read(f);
    assert.match(p, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(p, /n-prevbar|<b>Preview\.<\/b>/);
    assert.match(p, /href="\/signup\?mode=(shop|events)"/);
    assert.match(p, /<h1 /);
  }
});
