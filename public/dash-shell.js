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
      more: [['team', 'Team', 'Cooks, waiters, drivers', 'user'], ['stock', 'Stock', 'Dishes you count in store', 'sliders'], ['share', 'Share my link', 'Your enquiry page and QR', 'qr']],
      quick: [['Enquiries', 'receipt', 'enquiries'], ['Calendar', 'calendar', 'calendar'], ['Add a package', 'plus', 'packages', '#addPkg'], ['Share my link', 'qr', 'share']] }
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

  /* Today */
  var today = document.createElement('section'); today.className = 'a-sec dsh-today'; today.id = 'today';
  var d = new Date(); var dateStr = d.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' });
  today.innerHTML = '<div class="a-sec__head"><div><h2>Today</h2><p class="muted">' + esc(dateStr) + '</p></div></div><div id="dshNeed"></div><div id="dshMoved"></div><h3 class="dsh-h3">Quick actions</h3><div class="dsh-quick" id="dshQuick"></div>';
  main.insertBefore(today, main.querySelector('.a-sec'));
  ['assist', 'summary'].forEach(function (id) { var el = document.getElementById(id); if (el) $('#dshMoved', today).appendChild(el); });
  var q = $('#dshQuick', today);
  CFG.quick.forEach(function (a) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'dsh-q'; b.innerHTML = icon(a[1]) + '<span>' + esc(a[0]) + '</span>';
    b.onclick = function () { go(a[2]); if (a[3]) setTimeout(function () { var t = $(a[3]); if (t) t.click(); }, 60); };
    q.appendChild(b);
  });
  var needs = $('#dshNeed', today);
  function updateNeed() {
    var badge = $('#tabOrders'); var n = badge && !badge.hidden ? parseInt(badge.textContent, 10) || 0 : 0;
    if (!n) { needs.innerHTML = ''; return; }
    needs.innerHTML = '<button type="button" class="dsh-need" id="dshNeedBtn"><b>' + n + (n > 99 ? '+' : '') + '</b><span>' + (n === 1 ? 'order needs' : 'orders need') + ' you now</span>' + icon('arrow') + '</button>';
    $('#dshNeedBtn').onclick = function () { go('orders'); };
  }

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
    var out = $('#signOut'); $('#dshOut').hidden = !out || out.hidden; $('#dshSideOut').hidden = !out || out.hidden; $('#dshSideSwitch').hidden = !sw || sw.hidden;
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
    + '<button type="button" data-proxy="#signOut" id="dshSideOut" hidden>' + icon('x') + '<span>Sign out</span></button></div>';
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
  setInterval(function () { updateNeed(); syncAcct(); }, 1500); updateNeed(); syncAcct();
})();
