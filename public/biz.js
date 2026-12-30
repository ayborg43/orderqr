/* More than one business on one login: "Switch business" and "Add another business" in the admin menu. */
(function () {
  'use strict';
  var UI = window.UI; if (!UI) return;
  var $ = UI.$, esc = UI.esc, send = UI.send;
  var TYPES = { restaurant: 'Restaurant', shop: 'Share a menu', events: 'Events' };
  var acct = document.querySelector('.bar-acct'); if (!acct) return;
  var home = document.getElementById('homeLink');

  function mk(tag, attrs, html) { var e = document.createElement(tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; }
  var sw = mk('button', { type: 'button', class: 'btn small ghost', id: 'bizSwitch', hidden: '' }, 'Switch business');
  var add = mk('button', { type: 'button', class: 'btn small ghost', id: 'bizAdd' }, 'Add another business');
  acct.insertBefore(sw, home || null);
  acct.insertBefore(add, home || null);
  var st = document.createElement('style');
  st.textContent = '.biz-list{list-style:none;margin:14px 0;padding:0;display:grid;gap:10px}.biz-row{display:flex;width:100%;min-height:56px;align-items:center;padding:10px 16px;border-radius:14px;border:1.5px solid var(--line,#d8d8d0);background:var(--surface,#fff);color:inherit;font:inherit;text-align:left;cursor:pointer}.biz-row span{display:grid;gap:2px}.biz-row small{color:var(--muted,#5b6660);font-size:13.5px}.biz-row.is-current{border-color:var(--brand,#0c7a4d);cursor:default}.biz-row:focus-visible{outline:3px solid var(--brand,#0c7a4d);outline-offset:2px}';
  document.head.appendChild(st);

  var dlgS = mk('dialog', { class: 'sheet', id: 'bizDlg', 'aria-labelledby': 'bizTitle' },
    '<button type="button" class="sheet__close" aria-label="Close" data-bclose></button>' +
    '<div class="sheet__body"><h3 class="sheet__title" id="bizTitle">Your businesses</h3>' +
    '<p class="muted">One login, one password. Each business has its own plan and payment.</p>' +
    '<ul class="biz-list" id="bizList"></ul><p class="field-err" id="bizErr" role="alert"></p>' +
    '<button class="btn secondary" type="button" id="bizAdd2">Add another business</button></div>');
  var dlgA = mk('dialog', { class: 'sheet', id: 'bizAddDlg', 'aria-labelledby': 'bizAddTitle' },
    '<button type="button" class="sheet__close" aria-label="Close" data-bclose></button>' +
    '<form id="bizForm" novalidate><div class="sheet__body"><h3 class="sheet__title" id="bizAddTitle">Add another business</h3>' +
    '<p class="muted">Same login and password. It gets its own address, its own 14-day free trial and its own plan.</p>' +
    '<div class="formgrid">' +
    '<label class="field span2"><span>What is it?</span><select id="bType"><option value="restaurant">Restaurant</option><option value="shop">Share a menu</option><option value="events">Events</option></select></label>' +
    '<label class="field span2"><span>Business name</span><input type="text" id="bName" maxlength="80" autocomplete="off" required></label>' +
    '<label class="field span2"><span>Web address</span><input type="text" id="bSlug" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="bSlugHint"><small class="muted" id="bSlugHint">chopcue.com.ng/r/…  It is part of your QR codes, so it cannot be changed later.</small></label>' +
    '<label class="field span2" id="bTablesFld"><span>Number of tables</span><input type="text" id="bTables" value="10" inputmode="numeric" maxlength="2" autocomplete="off"></label>' +
    '</div><p class="field-err" id="bErr" role="alert"></p>' +
    '</div><div class="sheet__foot"><button class="btn block" type="submit" id="bGo">Create business</button></div></form>');
  var link = location.origin + '/r/' + UI.rid;
  var shareBtn = mk('button', { type: 'button', class: 'btn small ghost', id: 'bizLink' }, 'Share my link');
  acct.insertBefore(shareBtn, acct.firstChild);
  var dlgL = mk('dialog', { class: 'sheet', id: 'bizLinkDlg', 'aria-labelledby': 'bizLinkTitle' },
    '<button type="button" class="sheet__close" aria-label="Close" data-bclose></button>' +
    '<div class="sheet__body"><h3 class="sheet__title" id="bizLinkTitle">Your business link</h3>' +
    '<p class="muted" id="bizLinkNote">Customers open this link. Send it on WhatsApp, put it in your bio or print the QR code.</p>' +
    '<label class="field"><span>Your link</span><input type="text" id="bizUrl" readonly></label>' +
    '<div class="row" style="gap:10px;flex-wrap:wrap;margin-top:12px"><button class="btn" type="button" id="bizCopy">Copy link</button><button class="btn secondary" type="button" id="bizShare">Share</button><a class="btn secondary" id="bizWa" target="_blank" rel="noopener">WhatsApp</a><a class="btn secondary" id="bizOpen" target="_blank" rel="noopener">Open page</a></div></div>');
  document.body.appendChild(dlgL);
  $('#bizUrl').value = link; $('#bizOpen').href = link;
  var bizName = function () { return (document.getElementById('restName') || {}).textContent || 'my business'; };
  $('#bizWa').href = 'https://wa.me/?text=' + encodeURIComponent(link);
  $('#bizUrl').onfocus = function (e) { e.target.select(); };
  $('#bizCopy').onclick = async function (e) {
    var b = e.currentTarget, old = 'Copy link';
    try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; } catch (x) { $('#bizUrl').select(); try { document.execCommand('copy'); b.textContent = 'Copied'; } catch (y) { b.textContent = 'Press and hold to copy'; } }
    setTimeout(function () { b.textContent = old; }, 1800);
  };
  if (navigator.share) $('#bizShare').onclick = function () { navigator.share({ title: bizName(), text: bizName() + ' on ChopCue', url: link }).catch(function () {}); };
  else $('#bizShare').hidden = true;
  shareBtn.onclick = function () { dlgL.showModal(); };
  try { if (sessionStorage.getItem('cc-new') === UI.rid) { $('#bizLinkTitle').textContent = 'Your business is ready'; $('#bizLinkNote').textContent = 'This is your link. Send it to customers on WhatsApp, put it in your bio or print the QR code. You can find it again in the menu under Share my link.'; setTimeout(function () { try { sessionStorage.removeItem('cc-new'); } catch (x) {} dlgL.showModal(); }, 600); } } catch (x) {}
  document.body.appendChild(dlgS); document.body.appendChild(dlgA);
  Array.prototype.forEach.call(document.querySelectorAll('[data-bclose]'), function (b) { b.innerHTML = UI.icon('x'); b.onclick = function () { b.closest('dialog').close(); }; });

  var list = [];
  function renderList() {
    $('#bizList').innerHTML = list.map(function (b) {
      var inner = '<span><b>' + esc(b.name) + '</b><small>' + esc(TYPES[b.mode] || 'Restaurant') + (b.current ? ' · Open now' : '') + '</small></span>';
      return '<li>' + (b.current ? '<div class="biz-row is-current">' + inner + '</div>' : '<button type="button" class="biz-row" data-slug="' + esc(b.slug) + '">' + inner + '</button>') + '</li>';
    }).join('');
  }
  function openAdd() { dlgS.close(); $('#bErr').textContent = ''; dlgA.showModal(); $('#bName').focus(); }
  sw.onclick = function () { $('#bizErr').textContent = ''; renderList(); dlgS.showModal(); };
  add.onclick = openAdd; $('#bizAdd2').onclick = openAdd;
  $('#bizList').onclick = async function (e) {
    var b = e.target.closest('[data-slug]'); if (!b) return;
    b.disabled = true;
    var r = await send(UI.R('/switch'), 'POST', { slug: b.dataset.slug });
    if (r.ok && r.data.next) { location.href = r.data.next; return; }
    b.disabled = false; $('#bizErr').textContent = (r.data && r.data.error) || 'Could not switch. Try again.';
  };

  var slugTouched = false;
  var slugify = function (s) { return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, ''); };
  $('#bName').oninput = function () { if (!slugTouched) $('#bSlug').value = slugify($('#bName').value); };
  $('#bSlug').oninput = function () { slugTouched = true; };
  $('#bType').onchange = function () { $('#bTablesFld').hidden = $('#bType').value !== 'restaurant'; };
  $('#bizForm').onsubmit = async function (e) {
    e.preventDefault(); var err = $('#bErr'); err.textContent = '';
    var name = $('#bName').value.trim(), slug = $('#bSlug').value.trim().replace(/-+$/, ''), mode = $('#bType').value, n = Number($('#bTables').value);
    if (!name) { err.textContent = 'Enter the business name.'; $('#bName').focus(); return; }
    if (slug.length < 3 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) { err.textContent = 'Use 3 to 40 letters, numbers and single hyphens for the web address.'; $('#bSlug').focus(); return; }
    if (mode === 'restaurant' && !(n >= 1 && n <= 30)) { err.textContent = 'Enter a whole number of tables from 1 to 30.'; $('#bTables').focus(); return; }
    var go = $('#bGo'); go.disabled = true; go.textContent = 'Creating…';
    try {
      var r = await send(UI.R('/businesses'), 'POST', { name: name, slug: slug, mode: mode, tables: mode === 'restaurant' ? n : 10 });
      if (r.ok && r.data.adminUrl) { try { sessionStorage.setItem('cc-new', slug); } catch (x) {} location.href = r.data.adminUrl; return; }
      err.textContent = (r.data && r.data.error) || 'Could not create it. Try again.';
      var f = r.data && r.data.field === 'slug' ? '#bSlug' : r.data && r.data.field === 'name' ? '#bName' : null; if (f) $(f).focus();
    } catch (x) { err.textContent = 'Could not reach the server. Check your connection and try again.'; }
    go.disabled = false; go.textContent = 'Create business';
  };

  UI.api(UI.R('/businesses')).then(function (r) {
    list = (r.ok && r.data.businesses) || [];
    if (list.length > 1) sw.hidden = false;
  }).catch(function () {});
})();
