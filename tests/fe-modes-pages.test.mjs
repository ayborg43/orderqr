import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('home page asks "What do you run?" with three equal mode cards that lead to the business pages', () => {
  const h = read('index.html');
  assert.match(h, /<h1[^>]*>What do you run\?<\/h1>/);
  for (const t of ['Restaurants', 'Share a menu', 'Events']) assert.match(h, new RegExp('<h2>' + t + '</h2>'));
  assert.equal((h.match(/class="mode-card /g) || []).length, 3);
  for (const href of ['/restaurants.html', '/share-a-menu.html', '/events.html']) assert.ok(h.includes('href="' + href + '"'), href);
  assert.doesNotMatch(h, /fonts\.googleapis|fonts\.gstatic/, 'the page CSP allows no external fonts');
});

test('business pages take plans from the server and write no price or limit on the page', () => {
  const js = read('landing.js');
  assert.match(js, /\/api\/billing\/plans/);
  for (const [f, mode] of [['restaurants.html', ''], ['share-a-menu.html', 'shop'], ['events.html', 'events']]) {
    const p = read(f);
    assert.match(p, new RegExp('id="plans-box" data-mode="' + mode + '"'));
    assert.match(p, /href="\/pricing">View pricing/);
    assert.match(p, /landing\.js/);
    assert.doesNotMatch(p, /₦\s?\d|Up to \d+ (tables|items|events)/, f + ': no price or limit written on the page');
    assert.match(p, /Start free/); assert.match(p, /See plans/);
    assert.match(p, mode ? new RegExp('href="/signup\\?mode=' + mode + '"') : /href="\/signup"/);
  }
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
