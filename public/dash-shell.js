/* Dashboard shell for the restaurant, Share a menu and Events screens: a Today screen, a few bottom tabs on phones,
   a sidebar on computers, and one part of the dashboard on screen at a time. It only moves and shows or hides what each
   page already builds, so every id, endpoint and confirm in the page scripts is unchanged. Loaded last, after biz.js. */
(function () {
  'use strict';
  var UI = window.UI; if (!UI) return;
  var mode = document.currentScript && document.currentScript.dataset.mode || 'restaurant';
  var $ = UI.$, esc = UI.esc, icon = UI.icon;
  var CFG = {
    restaurant: { today: ['Today', 'home'], tabs: [['orders', 'Orders', 'receipt', ['orders']], ['menu', 'Menu', 'menu', ['menu']], ['tables', 'Tables', 'qr', ['tables']]],
      more: [['report', 'Sales report', 'Money, best dishes, busy hours', 'receipt'], ['stock', 'Stock', 'Count food and drinks', 'sliders'], ['staff', 'Staff logins', 'Waiters and kitchen', 'user'], ['settings', 'Charges and receipts', 'Service charge', 'sliders']],
      account: true, quick: [['Add a dish', 'plus', 'menu', '#addDish'], ['Table QR codes', 'qr', 'tables'], ['Sales report', 'receipt', 'report'], ['Stock', 'sliders', 'stock']] },
    shop: { today: ['Today', 'home'], tabs: [['orders', 'Orders', 'receipt', ['orders']], ['items', 'Items', 'menu', ['items']], ['share', 'Share', 'qr', ['share']]],
      more: [['stock', 'Stock', 'Count what you have', 'sliders'], ['whatsapp', 'WhatsApp number', 'Where orders arrive', 'bell']],
      quick: [['Add an item', 'plus', 'items', '#addItem'], ['Share my menu', 'qr', 'share'], ['Orders', 'receipt', 'orders']] },
    events: { today: ['Today', 'home'], tabs: [['enquiries', 'Enquiries', 'receipt', ['enquiries']], ['calendar', 'Calendar', 'calendar', ['calendar', 'checklist']], ['packages', 'Menu', 'menu', ['packages', 'dishes']]],
      more: [['team', 'Team', 'Cooks, waiters, drivers', 'user'], ['stock', 'Stock', 'Dishes you count in store', 'sliders'], ['share', 'Booking page and QR', 'Your enquiry page, link and QR code', 'qr']],
      quick: [['Enquiries', 'receipt', 'enquiries'], ['Calendar', 'calendar', 'calendar'], ['Add a package', 'plus', 'packages', '#addPkg'], ['Booking page', 'qr', 'share']] }
  }[mode];
  if (!CFG) return;
  var main = $('main.wrap'); if (!main) return;
  document.body.classList.add('dash');

  /* Which part of the page belongs to which tab. */
  var tabOf = { today: 'today', more: 'more' }, secs = {};
  CFG.tabs.forEach(function (t) { t[3].forEach(function (id) { tabOf[id] = t[0]; }); });
  CFG.more.forEach(function (m) { tabOf[m[0]] = 'more'; });
  tabOf.account = 'more';
  UI.$$('.a-sec', main).forEach(function (s) { secs[s.id] = s; });

  /* Today: built from the data each page has just loaded (the page sends it in a "dash:data" event). No new requests,
     except the stock list on Share a menu, which is the same call the Stock screen makes. */
  var today = document.createElement('section'); today.className = 'a-sec dsh-today'; today.id = 'today';
  var d = new Date(); var dateStr = d.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' });
  today.innerHTML = '<div class="a-sec__head"><div><h2>Today</h2><p class="muted">' + esc(dateStr) + '</p></div></div><div id="dshHero"></div><div id="dshSetup"></div><div id="dshTrio"></div>'
    + '<div class="dsh-cols"><div><h3 class="dsh-h3">Needs you now</h3><div id="dshTodo" class="dsh-todos" aria-live="off"><p class="dsh-allclear">Loading…</p></div></div><div id="dshSide"></div></div>'
    + '<div id="dshMoved" hidden></div><h3 class="dsh-h3">Quick actions</h3><div class="dsh-quick" id="dshQuick"></div>';
  main.insertBefore(today, main.querySelector('.a-sec'));
  ['assist', 'summary'].forEach(function (id) { var el = document.getElementById(id); if (el) $('#dshMoved', today).appendChild(el); });
  var q = $('#dshQuick', today);
  CFG.quick.forEach(function (a) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'dsh-q'; b.innerHTML = icon(a[1]) + '<span>' + esc(a[0]) + '</span>';
    b.onclick = function () { go(a[2]); if (a[3]) setTimeout(function () { var t = $(a[3]); if (t) t.click(); }, 60); };
    q.appendChild(b);
  });
  var fmt = UI.fmt, sigs = {};
  function put(id, html) { if (sigs[id] === html) return; sigs[id] = html; var el = $('#' + id, today); if (el) el.innerHTML = html; }
  function ago(iso) { var m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' }); }
  function hero(over, big, small) { return '<div class="dsh-hero dsh-hero--' + mode + '"><p class="dsh-hero__over">' + esc(over) + '</p><p class="dsh-hero__big">' + big + '</p><p class="dsh-hero__small">' + small + '</p></div>'; }
  function todo(cls, ic, title, sub, btn) { return '<div class="dsh-todo ' + cls + '"><span class="dsh-todo__ic">' + icon(ic) + '</span><span class="dsh-todo__t"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + btn + '</div>'; }
  var CLEAR = '<p class="dsh-allclear">All done. New ' + (mode === 'restaurant' ? 'orders and table calls' : mode === 'shop' ? 'orders' : 'enquiries') + ' show here.</p>';
  var midnight = function () { var m = new Date(); m.setHours(0, 0, 0, 0); return m; };

  function todayRestaurant(dt) {
    var live = (dt.orders || []).filter(function (o) { return o.status !== 'Cancelled'; }), reqs = dt.reqs || [], mid = midnight();
    var paid = function (o) { return o.payment && o.payment.state === 'paid'; };
    var owed = live.filter(function (o) { return !paid(o); }).reduce(function (n, o) { return n + (Number(o.total) || 0); }, 0);
    var got = live.filter(function (o) { return paid(o) && o.payment.confirmedAt && new Date(o.payment.confirmedAt) >= mid; }).reduce(function (n, o) { return n + (Number(o.total) || 0); }, 0);
    var cnt = function (st) { return live.filter(function (o) { return o.status === st; }).length; };
    put('dshHero', hero('Money today', fmt(owed), 'still to collect<br>' + fmt(got) + ' collected today'));
    put('dshTrio', '<div class="dsh-trio"><a href="#orders"><b>' + cnt('Received') + '</b><span>New</span></a><a href="#orders"><b>' + cnt('Preparing') + '</b><span>Cooking</span></a><a href="#orders" class="' + (cnt('Ready') ? 'is-ready' : '') + '"><b>' + cnt('Ready') + '</b><span>Ready</span></a></div>');
    var items = [];
    reqs.forEach(function (r) { items.push(todo('is-alert', 'bell', esc(r.tableLabel) + ' is calling', r.at ? esc(ago(r.at)) : '', '<button type="button" class="btn dsh-red" data-act="assist" data-id="' + esc(r.id) + '" aria-label="Done: ' + esc(r.tableLabel) + ' was helped">Done</button>')); });
    live.filter(function (o) { return o.status === 'Ready'; }).forEach(function (o) { items.push(todo('', 'check', esc(o.tableLabel) + ': food is ready', esc((o.items || []).map(function (i) { return i.qty + '× ' + i.name; }).join(', ')), '<button type="button" class="btn dsh-main" data-act="status" data-to="Served" data-id="' + esc(o.id) + '" aria-label="Mark the ' + esc(o.tableLabel) + ' order served">Served</button>')); });
    live.filter(function (o) { return o.status === 'Received'; }).forEach(function (o) { items.push(todo('', 'receipt', esc(o.tableLabel) + ': new order', fmt(o.total) + ' · ' + (o.items || []).length + (((o.items || []).length === 1) ? ' item' : ' items'), '<button type="button" class="btn dsh-main" data-act="status" data-to="Preparing" data-id="' + esc(o.id) + '" aria-label="Start preparing the ' + esc(o.tableLabel) + ' order">Start</button>')); });
    var more = items.length > 6;
    put('dshTodo', items.length ? items.slice(0, 6).join('') + (more ? '<a class="dsh-seeall" href="#orders">See all ' + items.length + ' in Orders</a>' : '') : CLEAR);
  }

  function todayShop(dt) {
    var orders = (dt.orders || []).filter(function (o) { return o.status !== 'cancelled'; }), mid = midnight();
    var todays = orders.filter(function (o) { return o.at && new Date(o.at) >= mid; });
    var worth = todays.reduce(function (n, o) { return n + (Number(o.total) || 0); }, 0);
    put('dshHero', hero('Orders today', todays.length + (todays.length === 1 ? ' order' : ' orders'), 'sent to your WhatsApp today<br>Worth ' + fmt(worth)));
    put('dshSetup', dt.wa ? '' : '<p class="dsh-setup">' + icon('alert') + '<span><b>Add your WhatsApp number.</b> Customers cannot send orders until you do.</span><a href="#whatsapp">Add it</a></p>');
    var link = (dt.url || '').replace(/^https?:\/\//, '');
    put('dshSide', '<div class="dsh-linkcard"><h3 class="dsh-h3">Your menu link</h3><p class="dsh-url">' + esc(link) + '</p><a class="btn dsh-main dsh-wide" id="dshWa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(dt.url || '') + '">' + icon('phone') + '<span>Share on WhatsApp</span></a><div class="dsh-two"><button type="button" class="btn dsh-line" data-act="copy" data-url="' + esc(dt.url || '') + '">' + icon('copy') + '<span>Copy link</span></button><button type="button" class="btn dsh-line" data-act="go" data-to="share">' + icon('qr') + '<span>Show QR</span></button></div></div>');
    var items = [], last = orders[0];
    (lowList || []).slice(0, 4).forEach(function (i) { items.push(todo('is-warn', 'alert', esc(i.name) + (i.stock <= 0 ? ': sold out' : ': ' + i.stock + ' left'), 'Running low', '<button type="button" class="btn dsh-line" data-act="go" data-to="stock">Update</button>')); });
    if (last) items.push(todo('', 'receipt', 'Latest order' + (last.name ? ': ' + esc(last.name) : ''), fmt(last.total) + ' · ' + esc(ago(last.at)), '<button type="button" class="btn dsh-main" data-act="go" data-to="orders">View</button>'));
    put('dshTodo', items.length ? items.join('') : CLEAR);
  }

  function todayEvents(dt) {
    var enqs = dt.enqs || [], iso = new Date().toISOString().slice(0, 10);
    var upcoming = enqs.filter(function (e) { return e.status === 'confirmed' && e.date >= iso; }).sort(function (a, b) { return a.date.localeCompare(b.date); })[0];
    var live = enqs.filter(function (e) { return ['quoted', 'confirmed', 'done'].indexOf(e.status) >= 0; });
    var quoted = live.reduce(function (n, e) { return n + (e.quoteAmount || 0); }, 0), got = live.reduce(function (n, e) { return n + (e.depositPaid || 0) + (e.balancePaid || 0); }, 0);
    var owing = live.filter(function (e) { return e.status !== 'quoted'; }).reduce(function (n, e) { return n + (e.owing || 0); }, 0);
    if (upcoming) {
      var days = Math.round((new Date(upcoming.date + 'T00:00:00') - midnight()) / 86400000);
      var tasks = upcoming.checklist || [], done = tasks.filter(function (t) { return t.done; }).length;
      put('dshHero', hero('Next event · ' + (days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days'), esc(upcoming.name), esc(new Date(upcoming.date + 'T00:00:00').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'long' })) + ' · ' + esc(upcoming.guests) + ' guests' + (upcoming.place ? ' · ' + esc(upcoming.place) : '')));
      put('dshTrio', '<button type="button" class="dsh-next" data-act="open" data-id="' + esc(upcoming.id) + '"><span><small>Still to collect</small><b>' + fmt(upcoming.owing || 0) + '</b></span><span><small>Tasks done</small><b>' + done + ' of ' + tasks.length + '</b></span><span class="dsh-next__go">Open' + icon('arrow') + '</span></button>');
    } else { put('dshHero', hero('Next event', 'None coming up', 'Confirmed events show here.')); put('dshTrio', ''); }
    var items = [];
    enqs.filter(function (e) { return e.status === 'new'; }).forEach(function (e) { items.push(todo('is-warn', 'receipt', esc(e.name) + ' wants a price', esc(new Date(e.date + 'T00:00:00').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })) + ' · ' + esc(e.guests) + ' guests', '<button type="button" class="btn dsh-main" data-act="open" data-id="' + esc(e.id) + '">Quote</button>')); });
    enqs.filter(function (e) { return e.status === 'quoted' && !(e.depositPaid || e.balancePaid); }).forEach(function (e) { items.push(todo('', 'clock', esc(e.name) + ': no answer yet', fmt(e.quoteAmount || 0) + ' quote · ' + esc(new Date(e.date + 'T00:00:00').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })), e.phone ? '<a class="btn dsh-line" href="tel:' + esc(e.phone) + '">' + icon('phone') + '<span>Call</span></a>' : '<button type="button" class="btn dsh-line" data-act="open" data-id="' + esc(e.id) + '">Open</button>')); });
    put('dshTodo', items.length ? items.slice(0, 6).join('') : CLEAR);
    put('dshSide', '<h3 class="dsh-h3">Your money</h3><div class="dsh-stats"><div><small>Still owed</small><b>' + fmt(owing) + '</b><em>confirmed and done events</em></div><div><small>Received so far</small><b>' + fmt(got) + '</b><em>deposits and balances</em></div><div><small>Quoted</small><b>' + fmt(quoted) + '</b><em>' + live.length + ' event' + (live.length === 1 ? '' : 's') + '</em></div></div><button type="button" class="btn dsh-main dsh-wide" data-act="share">' + icon('qr') + '<span>Share my booking page</span></button>');
  }

  /* Buttons on Today. They call the same page functions as the buttons on the Orders screen, so the same confirms run. */
  today.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act, last = window.__dashLast || {};
    if (act === 'assist' && window.doneAssist) { b.disabled = true; window.doneAssist(b.dataset.id); }
    else if (act === 'status' && window.setOrderStatus) { b.disabled = true; Promise.resolve(window.setOrderStatus(b.dataset.id, b.dataset.to, function () { b.disabled = false; })); }
    else if (act === 'go') go(b.dataset.to);
    else if (act === 'copy') { var u = b.dataset.url; var done = function () { var s = b.querySelector('span'); if (s) { s.textContent = 'Copied'; setTimeout(function () { s.textContent = 'Copy link'; }, 1800); } }; if (navigator.clipboard) navigator.clipboard.writeText(u).then(done, function () {}); }
    else if (act === 'open' && last.openEnq) last.openEnq(b.dataset.id);
    else if (act === 'share') { var t = $('#bizLink'); if (t) t.click(); }
  });
  function onData(dt) {
    if (!dt) return; window.__dashLast = dt;
    try { if (mode === 'restaurant') { todayRestaurant(dt); tiles(dt); searchApply(); } else if (mode === 'shop') { todayShop(dt); searchApply(); lowStock(dt); } else todayEvents(dt); } catch (err) { if (window.console) console.error(err); }
  }
  var lowSig = '', lowList = [];
  /* The low-stock list lives in the shell, and Today is redrawn from the newest page data when the answer arrives. */
  function lowStock(dt) {
    var sig = JSON.stringify((dt.items || []).map(function (i) { return [i.id, i.available]; })) + JSON.stringify(dt.stock || {}); if (sig === lowSig) return; lowSig = sig;
    UI.api(UI.R('/inventory')).then(function (r) {
      if (!r.ok) return;
      lowList = (r.data.items || []).filter(function (i) { return i.stock !== null && i.stock !== undefined && (i.out || i.low); });
      if (window.__dashLast && window.__dashLast.mode === 'shop') todayShop(window.__dashLast);
    }).catch(function () {});
  }

  /* Find a dish or item: filters what is already on the page. */
  var search = null;
  function addSearch(host, label, noun) {
    if (!host) return;
    var l = document.createElement('label'); l.className = 'dsh-search'; l.innerHTML = icon('search') + '<span class="sr">' + label + '</span><input type="search" id="dshFind" placeholder="' + label + '" autocomplete="off">';
    var none = document.createElement('p'); none.className = 'dsh-nomatch muted'; none.hidden = true; none.id = 'dshNoMatch';
    host.parentNode.insertBefore(l, host); host.parentNode.insertBefore(none, host);
    search = { host: host, input: $('input', l), none: none, noun: noun };
    search.input.addEventListener('input', searchApply);
  }
  function searchApply() {
    if (!search) return; var v = search.input.value.trim().toLowerCase(), shown = 0, rows = UI.$$('.avail-row', search.host);
    rows.forEach(function (r) { var b = r.querySelector('b'); var hit = !v || (b ? b.textContent : r.textContent).toLowerCase().indexOf(v) >= 0; r.hidden = !hit; if (hit) shown++; });
    UI.$$('.avail-group', search.host).forEach(function (g) { g.hidden = !!v && !g.querySelector('.avail-row:not([hidden])'); });
    search.none.hidden = !(v && rows.length && !shown); search.none.textContent = 'No ' + search.noun + ' matches “' + search.input.value.trim() + '”.';
  }
  if (mode === 'restaurant') addSearch($('#menuAdmin'), 'Find a dish', 'dish');
  if (mode === 'shop') addSearch($('#itemsBox'), 'Find an item', 'item');

  /* Table tiles (restaurant): Calling, Food ready, or the number of open orders. Tap one to see its QR code. */
  var selTable = -1, tileBox = null;
  if (mode === 'restaurant' && $('#tablesBox')) {
    tileBox = document.createElement('div'); tileBox.className = 'dsh-tiles'; tileBox.id = 'dshTiles';
    var hint = document.createElement('p'); hint.className = 'muted dsh-tblhint'; hint.id = 'dshTblHint'; hint.textContent = 'Tap a table to see its QR code.';
    $('#tablesBox').parentNode.insertBefore(tileBox, $('#tablesBox')); $('#tablesBox').parentNode.insertBefore(hint, $('#tablesBox'));
    tileBox.addEventListener('click', function (e) { var t = e.target.closest('[data-i]'); if (!t) return; var i = +t.dataset.i; selTable = selTable === i ? -1 : i; tileSel(); var c = UI.$$('#tablesBox .tcard')[i]; if (c && selTable >= 0 && c.scrollIntoView) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }
  function tileSel() {
    UI.$$('#tablesBox .tcard').forEach(function (c, i) { c.classList.toggle('is-sel', i === selTable); });
    UI.$$('#dshTiles [data-i]').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.i === selTable)); });
  }
  function tiles(dt) {
    if (!tileBox) return; var orders = (dt.orders || []).filter(function (o) { return o.status !== 'Cancelled'; }), reqs = dt.reqs || [];
    var html = (dt.tables || []).map(function (t, i) {
      var m = String(t.label).match(/^(.*\S)\s+(\S+)$/), calling = reqs.some(function (r) { return r.tableLabel === t.label; });
      var mine = orders.filter(function (o) { return o.tableLabel === t.label; });
      var ready = mine.some(function (o) { return o.status === 'Ready'; }), unpaid = mine.some(function (o) { return o.status === 'Served' && !(o.payment && (o.payment.state === 'paid' || o.payment.state === 'void')); }), open = mine.filter(function (o) { return o.status === 'Received' || o.status === 'Preparing'; }).length;
      var cls = calling ? 'is-call' : ready ? 'is-ready' : open || unpaid ? 'is-busy' : '', txt = calling ? 'Calling' : ready ? 'Food ready' : open ? open + (open === 1 ? ' open order' : ' open orders') : unpaid ? 'Bill not paid' : 'Free';
      return '<button type="button" class="dsh-tile ' + cls + '" data-i="' + i + '" aria-pressed="false" aria-label="' + esc((m ? m[1] : 'Table') + ' ' + (m ? m[2] : t.label) + ' ' + txt) + '"><small>' + esc(m ? m[1] : 'Table') + '</small><b>' + esc(m ? m[2] : t.label) + '</b><span>' + txt + '</span></button>';
    }).join('');
    if (sigs.tiles !== html) { sigs.tiles = html; tileBox.innerHTML = html; }
    tileSel();
  }
  window.addEventListener('dash:data', function (e) { onData(e.detail); });
  if (window.__dashLast) onData(window.__dashLast);

  /* More */
  var more = document.createElement('section'); more.className = 'a-sec dsh-more'; more.id = 'more';
  var rows = CFG.more.map(function (m) { return '<a class="dsh-row" href="#' + m[0] + '"><span class="dsh-row__ic">' + icon(m[3]) + '</span><span><b>' + esc(m[1]) + '</b><small>' + esc(m[2]) + '</small></span>' + icon('arrow') + '</a>'; });
  var acct = [];
  if (secs.account) acct.push('<a class="dsh-row" href="#account"><span class="dsh-row__ic">' + icon('user') + '</span><span><b>Your account</b><small>Email and passwords</small></span>' + icon('arrow') + '</a>');
  var bill = $('#billingLink'); var billHref = bill ? '/r/' + UI.rid + '/billing' : '/r/' + UI.rid + '/billing';
  acct.push('<a class="dsh-row" href="' + billHref + '"><span class="dsh-row__ic">' + icon('card') + '</span><span><b>Plan and billing</b><small>Your plan, trial and payments</small></span>' + icon('arrow') + '</a>');
  acct.push('<button type="button" class="dsh-row" data-proxy="#bizLink"><span class="dsh-row__ic">' + icon('qr') + '</span><span><b>Share my link</b><small>Copy it or send it on WhatsApp</small></span>' + icon('arrow') + '</button>');
  acct.push('<button type="button" class="dsh-row" data-proxy="#bizSwitch" id="dshSwitch" hidden><span class="dsh-row__ic">' + icon('arrow') + '</span><span><b>Switch business</b><small>Use another of your businesses</small></span>' + icon('arrow') + '</button>');
  acct.push('<button type="button" class="dsh-row" data-proxy="#bizAdd"><span class="dsh-row__ic">' + icon('plus') + '</span><span><b>Add another business</b><small>Same login, its own trial</small></span>' + icon('arrow') + '</button>');
  acct.push('<button type="button" class="dsh-row" data-proxy="#signOut" id="dshOut" hidden><span class="dsh-row__ic">' + icon('x') + '</span><span><b>Sign out</b><small id="dshWho"></small></span>' + icon('arrow') + '</button>');
  more.innerHTML = '<div class="a-sec__head"><div><h2>More</h2></div></div><h3 class="dsh-h3">Your business</h3><div class="dsh-list">' + rows.join('') + '</div><h3 class="dsh-h3">Account</h3><div class="dsh-list">' + acct.join('') + '</div>';
  main.appendChild(more);
  UI.$$('[data-proxy]', more).forEach(function (b) { b.onclick = function () { var t = $(b.dataset.proxy); if (t) t.click(); }; });
  function syncAcct() {
    var sw = $('#bizSwitch'); $('#dshSwitch').hidden = !sw || sw.hidden;
    var out = $('#signOut'); $('#dshOut').hidden = !out || out.hidden; $('#dshSideOut').classList.toggle('dsh-wait', !out || out.hidden); $('#dshSideSwitch').hidden = !sw || sw.hidden;
    var who = $('#staffUser'); $('#dshWho').textContent = who ? who.textContent : '';
  }

  /* Back link for a screen that lives under More */
  Object.keys(secs).forEach(function (id) {
    if (tabOf[id] !== 'more') return;
    var h = secs[id].querySelector('.a-sec__head'); if (!h) return;
    var a = document.createElement('a'); a.className = 'dsh-back'; a.href = '#more'; a.innerHTML = icon('arrow') + 'More'; secs[id].insertBefore(a, h);
  });

  /* Top bar: a Share button; the old menu drawer is no longer needed */
  var head = $('.a-head__in');
  if (head) {
    var sb = document.createElement('button'); sb.type = 'button'; sb.className = 'dsh-share'; sb.innerHTML = icon('qr') + '<span>Share</span>';
    sb.onclick = function () { var t = $('#bizLink'); if (t) t.click(); };
    head.appendChild(sb);
  }

  /* Bottom tabs (phones) and sidebar (computers) */
  var old = $('nav.a-tabs'); var badge = $('#tabOrders'); if (old) old.remove();
  var items = [['today', CFG.today[0], CFG.today[1]]].concat(CFG.tabs.map(function (t) { return [t[0], t[1], t[2]]; }), [['more', 'More', 'sliders']]);
  var nav = document.createElement('nav'); nav.className = 'dsh-tabs'; nav.setAttribute('aria-label', 'Sections');
  nav.style.setProperty('--n', items.length);
  items.forEach(function (it) { var a = document.createElement('a'); a.href = '#' + it[0]; a.dataset.tab = it[0]; a.innerHTML = icon(it[2]) + '<span>' + esc(it[1]) + '</span>'; nav.appendChild(a); });
  document.body.appendChild(nav);
  if (badge) { badge.classList.add('dsh-badge'); $('a[data-tab="orders"]', nav).appendChild(badge); }
  var side = document.createElement('aside'); side.className = 'dsh-side'; side.setAttribute('aria-label', 'Dashboard');
  var sideItems = [['today', CFG.today[0], CFG.today[1]]].concat(CFG.tabs.map(function (t) { return [t[0], t[1], t[2]]; }));
  CFG.more.forEach(function (m) { sideItems.push([m[0], m[1], m[3]]); });
  if (secs.account) sideItems.push(['account', 'Your account', 'user']);
  var html = '<p class="dsh-side__name" id="dshName"></p>' + sideItems.map(function (it) { return '<a href="#' + it[0] + '" data-tab="' + it[0] + '">' + icon(it[2]) + '<span>' + esc(it[1]) + '</span></a>'; }).join('');
  html += '<a href="/r/' + esc(UI.rid) + '/billing">' + icon('card') + '<span>Plan and billing</span></a>';
  html += '<div class="dsh-side__acct"><button type="button" data-proxy="#bizLink">' + icon('qr') + '<span>Share my link</span></button>'
    + '<button type="button" data-proxy="#bizSwitch" id="dshSideSwitch" hidden>' + icon('arrow') + '<span>Switch business</span></button>'
    + '<button type="button" data-proxy="#bizAdd">' + icon('plus') + '<span>Add another business</span></button>'
    + '<button type="button" data-proxy="#signOut" id="dshSideOut" class="dsh-wait">' + icon('x') + '<span>Sign out</span></button></div>';
  side.innerHTML = html; document.body.appendChild(side);
  UI.$$('[data-proxy]', side).forEach(function (b) { b.onclick = function () { var t = $(b.dataset.proxy); if (t) t.click(); }; });
  UI.info.then(function (r) { var n = $('#dshName'); if (n) n.textContent = r.name; });

  /* Routing: the hash picks what is on screen */
  function show(route) {
    var tab = tabOf[route] || 'today'; var id = tabOf[route] ? route : 'today';
    var onIds = {};
    if (tab === 'more' && route !== 'more') onIds[route] = 1;
    else if (tab === 'more') onIds.more = 1;
    else if (tab === 'today') onIds.today = 1;
    else CFG.tabs.forEach(function (t) { if (t[0] === tab) t[3].forEach(function (s) { onIds[s] = 1; }); });
    UI.$$('.a-sec', main).forEach(function (s) { s.classList.toggle('on', !!onIds[s.id]); });
    UI.$$('[data-tab]').forEach(function (a) {
      var t = a.dataset.tab, cur = a.closest('.dsh-side') ? (t === route || (tabOf[t] !== 'more' && t === tab && t !== 'today' && tabOf[route] === t)) || (t === 'today' && tab === 'today') : (t === tab);
      if (cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    document.body.dataset.screen = tab;
    document.body.classList.toggle('dsh-bill', tab === 'today' || tab === 'more');
  }
  function go(route) { if (location.hash === '#' + route) show(route); else location.hash = '#' + route; }
  function route() { var h = decodeURIComponent((location.hash || '').slice(1)); show(h); window.scrollTo(0, 0); }
  addEventListener('hashchange', route);
  route();
  setInterval(syncAcct, 1500); syncAcct();
})();
