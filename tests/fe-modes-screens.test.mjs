import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('sign-up asks "What do you run?" and hides tables and kitchen for sellers and events', () => {
  const s = read('signup.html');
  assert.match(s, /What do you run\?/);
  for (const v of ['restaurant', 'shop', 'events']) assert.match(s, new RegExp('name="mode" value="' + v + '"'));
  assert.match(s, /mode: modeNow\(\)/);
  assert.match(s, /id="tablesFld"/); assert.match(s, /\$\('#tablesFld'\)\.hidden = !rest/);
  assert.match(s, /\$\('#kitchenFld'\)\.hidden = !rest/);
  assert.match(s, /searchParams|URLSearchParams\(location\.search\)\.get\('mode'\)/);
});

test('staff and public pages send shop and events accounts to their own screens', () => {
  for (const f of ['admin.html', 'guest.html', 'kitchen.html', 'restaurant.html']) {
    const h = read(f);
    assert.match(h, /shop-admin\.html/); assert.match(h, /events-admin\.html/); assert.match(h, /\/shop\.html/); assert.match(h, /\/book\.html/);
  }
  assert.match(read('ui.js'), /shop\|book\|shop-admin\|events-admin/);
});

test('share a menu: public page has basket and a WhatsApp button, powered-by only on free', () => {
  const p = read('shop.html');
  assert.match(p, /Send order to WhatsApp/);
  assert.match(p, /\/shop-order/);
  assert.match(p, /whatsappUrl/);
  assert.match(p, /Powered by/); assert.match(p, /poweredBy === false/);
  assert.match(p, /Sold out/);
});

test('share a menu: seller dashboard has items, photo, price, category, sold-out, stock, WhatsApp, link, QR and copy', () => {
  const a = read('shop-admin.html');
  for (const t of ['id="iPrice"', 'id="iCat"', 'id="iStock"', 'type="file"', 'data-sold', 'whatsapp: v', 'M.sharePanel', 'M.stock', 'Powered by ChopCue']) assert.ok(a.includes(t), t);
  const m = read('modes-ui.js');
  assert.match(m, /Copy link/); assert.match(m, /navigator\.clipboard/); assert.match(m, /qrcode\(0/);
  assert.ok(existsSync(new URL('../public/qr.js', import.meta.url)));
});

test('events: public enquiry form has every field the backend needs', () => {
  const b = read('book.html');
  for (const id of ['name1', 'phone', 'date', 'place', 'guests', 'budget']) assert.ok(b.includes('id="' + id + '"'), id);
  assert.match(b, /\/enquiries/); assert.match(b, /\/packages/);
});

test('events: dashboard covers enquiries, status, quote, deposit, balance, calendar, checklist, team, packages, menu choices and shopping list', () => {
  const e = read('events-admin.html');
  for (const t of ['id="enquiries"', 'id="calendar"', 'id="checklist"', 'id="team"', 'id="packages"', 'id="stock"', 'quoteAmount', 'depositAmount', 'depositPaid', 'balancePaid', '/shopping-list', '/checklist', '/contacts', '/team', '/menu', '/calendar?month=', 'supplier', 'id="dishes"']) assert.ok(e.includes(t), t);
});

test('stock panel: add, remove, waste, low-stock alert, log and auto sold-out wording; present on restaurant admin too', () => {
  const m = read('modes-ui.js');
  for (const t of ['"add"', 'Waste', 'Stock log', 'running low', '/inventory/log', '/stock', 'switches to sold out']) assert.ok(m.includes(t) || m.includes(t.replace(/"/g, "'")), t);
  assert.match(read('admin.html'), /M\.stock\(\$\('#stockBox'\)\)/);
});

test('screens use the real routes: no "not available on this server yet" text anywhere', () => {
  for (const f of ['modes-ui.js', 'shop.html', 'shop-admin.html', 'events-admin.html', 'book.html']) assert.ok(!/not available on this server yet/i.test(read(f)), f);
  assert.match(read('shop.html'), /UI\.R\('\/shop'\)/);
  assert.match(read('modes-ui.js'), /lowStockAt/);
});

test('super admin can set the Share a menu and Events plan limits and prices', () => {
  const s = read('superadmin-billing.html');
  for (const t of ['modePlans', 'mpFreeItems', 'mpPaidItems', 'mpShopPrice', 'mpFreeEv', 'mpPaidEv', 'mpEvPrice', 'mpBasicItems', 'mpBasicShopPrice', 'mpBasicEv', 'mpBasicEvPrice', 'basicMonthly', 'basicItems', 'basicEventsPerMonth', 'freeEventsPerMonth', 'paidMonthly']) assert.ok(s.includes(t), t);
});

test('pricing: a tab per mode, restaurant prices exact, other modes have no placeholder notes', () => {
  const p = read('pricing.html');
  for (const t of ['t-restaurant', 't-shop', 't-events']) assert.ok(p.includes('id="' + t + '"'), t);
  assert.ok(!/Placeholder prices|working numbers|prices are placeholders/.test(p) && !/[Pp]laceholder price/.test(read('site.js')) && !/Placeholder prices/.test(read('index.html')), 'placeholder notes are gone');
  const site = read('site.js');
  for (const [n, price] of [['Starter', 10000], ['Standard', 15000], ['Large', 30000]]) assert.match(site, new RegExp(price)); // restaurant prices untouched
  assert.match(p, /Which mode should I pick\?/);
  assert.match(p, /href="\/#modes"/);
});

test('terms and privacy cover Share a menu and Events without any draft label', () => {
  for (const f of ['terms.html', 'privacy.html']) {
    const h = read(f);
    assert.match(h, /Share a menu and Events/); assert.ok(!/DRAFT|legal reviewer|staging site only|Not yet part of/i.test(h), f);
  }
  assert.match(read('privacy.html'), /ChopCue keeps them with the order/);
});

test('QA fixes: sign-up wording follows the mode, plan page counts items or events, no "0 tables"', () => {
  const s = read('signup.html');
  assert.match(s, /introFor/); assert.match(s, /noteFor/); assert.match(s, /document\.title = c\.title/);
  assert.match(s, /'business'/);
  const b = read('billing.html');
  assert.match(b, /MODEW/); assert.match(b, /limit\.label/); assert.match(b, /eventsThisMonth/); assert.match(b, /freeText/);
  assert.ok(!/allows up to 5 tables and never ends/.test(b));
});

test('QA fixes: WhatsApp numbers get the country code, sheet errors sit by Save, limit note is visible', () => {
  const m = read('modes-ui.js');
  assert.match(m, /waNum/); assert.match(read('events-admin.html'), /wa\.me\/\$\{esc\(M\.waNum\(e\.phone\)\)\}/);
  assert.match(m, /<div class="sheet__foot"><p class="inline-err"[^>]*id="mErr"/);
  const a = read('shop-admin.html'); assert.match(a, /id="limitNote"/); assert.match(a, /reached the limit of/);
  // the number helper itself
  const waNum = new Function('return ' + m.match(/const waNum = (\(v\) => \{.*?\});\n/)[1].replace(/\n/g, ' '))();
  for (const [i, o] of [['08031234567', '2348031234567'], ['+234 803 123 4567', '2348031234567'], ['2348031234567', '2348031234567'], ['8031234567', '2348031234567'], ['0803-123-4567', '2348031234567']]) assert.equal(waNum(i), o, i);
});

test('QA fixes: login, staff popup and pricing sections no longer say restaurant-only things on other modes', () => {
  assert.ok(!/Logins belong to one restaurant/.test(read('login.html')));
  assert.match(read('ui.js'), /the account owner/);
  const p = read('pricing.html');
  for (const m of ['restaurant', 'shop', 'events']) assert.ok(p.includes('data-for="' + m + '"'), m);
  assert.match(p, /dataset\.for\.split\(' '\)\.includes\(t\)/);
});

test('QA fixes: booking errors clear, packages without a maximum say "or more", restaurant Stock follows the menu, five tabs fit', () => {
  assert.match(read('book.html'), /addEventListener\('input', \(\) => setErr\(f, ''\)\)/);
  assert.match(read('events-admin.html'), /or more/);
  assert.match(read('admin.html'), /menuSig/);
  const tabs = read('admin.html').match(/<nav class="a-tabs"[\s\S]*?<\/nav>/)[0];
  assert.ok((tabs.match(/<a /g) || []).length <= 4);
});

test('shop admin lists menu orders with Cancel; events quote box shows QUOTE_REQUIRED', () => {
  const s = readFileSync(new URL('../public/shop-admin.html', import.meta.url), 'utf8');
  for (const t of ['id="orders"', "UI.R('/shop-orders')", "/cancel'", 'ALREADY_CANCELLED', 'restocked', 'data-cancel']) assert.ok(s.includes(t), t);
  const e = readFileSync(new URL('../public/events-admin.html', import.meta.url), 'utf8');
  for (const t of ['QUOTE_REQUIRED', 'id="eQuoteErr"', 'aria-describedby="eQuoteErr"']) assert.ok(e.includes(t), t);
});

test('QA round 2: shop WhatsApp uses waNum, month names, quote error clears, no guest-ordering line for events, mode-aware pricing footer, lists refresh', () => {
  const rd = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
  assert.match(rd('shop-admin.html'), /M\.waNum\(raw\)/);
  assert.match(rd('shop-admin.html'), /async function poll\(\)/);
  assert.match(rd('events-admin.html'), /niceMonth/);
  assert.match(rd('events-admin.html'), /M\.err\(\$\('#mErr', d\), ''\)/);
  assert.match(rd('billing.html'), /b\.mode === 'events' \? ''/);
  const p = rd('pricing.html');
  assert.match(p, /data-for="restaurant">Free trial · pay at the counter/);
  assert.match(p, /data-for="restaurant">Waiters collect payment in person/);
  assert.match(p, /aria-label="Operate" data-for="restaurant"/);
  assert.match(rd('admin.html'), /ordChanged/);
});

test('pricing page: Share a menu and Events plan cards are built from the server, no prices written on the page', () => {
  const p = readFileSync(new URL('../public/pricing.html', import.meta.url), 'utf8');
  const hm = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../public/site.js', import.meta.url), 'utf8'), /\/api\/billing\/plans\?mode=/);
  assert.match(hm, /id="plans-shop"/); assert.match(hm, /id="plans-events"/); assert.match(hm, /role="tab"/);
  assert.ok(!/₦5,000|₦10,000|500 items|100 confirmed/.test(hm), 'no hard-coded mode prices on home');
  assert.match(p, /id="plans-shop"/); assert.match(p, /id="plans-events"/);
  assert.ok(!/₦5,000|₦10,000|500 items|100 confirmed/.test(p), 'no hard-coded mode prices');
  const j = readFileSync(new URL('../public/site.js', import.meta.url), 'utf8');
  assert.match(j, /fetch\('\/api\/billing\/plans'\)/);
});

test('Menu orders show customer name, WhatsApp, call link and note; FAQ uses the top plan', () => {
  const s = read('shop-admin.html');
  for (const t of ['o.name', 'o.phone', 'o.note', 'M.waNum(phone)', 'https://wa.me/', 'tel:', 'No customer details']) assert.ok(s.includes(t), t);
  const j = read('site.js'), p = read('pricing.html');
  assert.ok(!/PLAN_TABLES_/.test(j), 'stale comment gone');
  assert.match(j, /paidList\[paidList\.length - 1\]/);
  assert.match(p, /data-paid-all="shop"/); assert.match(p, /data-paid-all="events"/);
});

test('nav links scroll smoothly on every screen, unless the visitor asks for less motion', () => {
  assert.match(read('app.css'), /prefers-reduced-motion:no-preference\)\{html\{scroll-behavior:smooth\}\}/);
});

test('app.css braces are balanced, so no rule is swallowed by an unclosed @media block', () => {
  const c = read('app.css');
  assert.equal(c.split('{').length, c.split('}').length);
});

test('pages can show an unlimited plan without "up to" in front', () => {
  assert.match(read('site.js'), /\^unlimited\/i/); assert.match(read('billing.html'), /\^unlimited\/i/); assert.match(read('signup.html'), /\^unlimited\/i/);
});
