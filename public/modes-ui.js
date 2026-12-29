/* Shared pieces for the Share-a-menu and Events screens, and the Stock panel used by every mode.
   Needs ui.js first (UI.*). Nothing here talks to money: ChopCue records, the seller collects. */
const M = (() => {
  const { $, $$, esc, fmt, icon, send, api } = UI;
  const num = (v) => { const t = String(v ?? '').trim().replace(/,/g, ''); return t !== '' && /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  const day = (iso) => { try { return new Date(iso + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); } catch { return iso; } };
  const when = (iso) => { try { return new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
  const origin = () => location.origin;

  /* Staff page frame: header with menu drawer, bottom tabs on phones. sections = [[id, label, icon]] */
  function frame({ kicker, sections, billing = true }) {
    const links = (cls) => sections.map(([id, l, ic]) => `<a href="#${id}" data-spy>${cls ? `<span class="bar-ic" data-ic="${ic}"></span>` : `<span data-ic="${ic}"></span>`}${esc(l)}</a>`).join('');
    document.body.classList.add('has-tabs');
    document.body.insertAdjacentHTML('afterbegin', `<header class="a-head"><div class="a-head__in">
      <div class="a-brand"><span id="restName"></span><small>${esc(kicker)}</small></div>
      <button class="bar-burger" type="button" id="navBtn" aria-expanded="false" aria-controls="navDrawer" aria-label="Open menu"><span class="bar-burger__bars" aria-hidden="true"></span></button>
      <div class="bar-scrim" id="navScrim" aria-hidden="true"></div>
      <div class="bar-drawer" id="navDrawer"><span class="bar-drawer__label">Go to</span>
        <nav class="a-nav" aria-label="Sections">${links(true)}${billing ? `<a href="/r/${esc(UI.rid)}/billing"><span class="bar-ic" data-ic="card"></span>Plan</a>` : ''}</nav>
        <div class="bar-acct"><span class="staff-user" id="staffUser"></span><button class="btn small ghost" type="button" id="signOut" hidden>Sign out</button><a class="btn small ghost a-home" href="/">Home</a></div>
      </div></div></header>`);
    const tabs = sections.slice(0, 4);
    document.body.insertAdjacentHTML('beforeend', `<nav class="a-tabs" aria-label="Sections">${tabs.map(([id, l, ic]) => `<a href="#${id}" data-spy><span data-ic="${ic}"></span>${esc(l)}</a>`).join('')}</nav>`);
    UI.initNav();
    UI.info.then((r) => { $('#restName').textContent = r.name; document.title = r.name + ' · ChopCue'; });
  }

  /* Small helpers */
  const err = (el, msg) => { el.innerHTML = msg ? icon('alert') + '<span>' + esc(msg) + '</span>' : ''; el.hidden = !msg; };
  async function copy(text, btn) {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); btn.textContent = 'Copied'; } catch { btn.textContent = 'Press and hold to copy'; } t.remove(); }
    setTimeout(() => { btn.textContent = old; }, 1800);
  }
  const qrSvg = (text) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); };

  /* A reusable sheet (dialog). body = html, onSubmit(formEl, errEl, close) */
  function sheet(title, body, onSubmit, { submit = 'Save', danger } = {}) {
    let d = $('#mSheet'); if (d) d.remove();
    d = document.createElement('dialog'); d.className = 'sheet'; d.id = 'mSheet'; d.setAttribute('aria-labelledby', 'mSheetT');
    d.innerHTML = `<button type="button" class="sheet__close" aria-label="Close" data-close></button><form novalidate><div class="sheet__body"><h3 class="sheet__title" id="mSheetT">${esc(title)}</h3>${body}</div>
      <div class="sheet__foot"><p class="inline-err" role="alert" hidden id="mErr"></p>${danger ? `<button class="btn danger plainish" type="button" id="mDanger">${esc(danger.label)}</button>` : ''}<button class="btn secondary" type="button" data-close>Cancel</button><button class="btn block" type="submit">${esc(submit)}</button></div></form>`;
    document.body.appendChild(d);
    $$('[data-close]', d).forEach((b) => { if (b.classList.contains('sheet__close')) b.innerHTML = icon('x'); b.onclick = () => d.close(); });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => d.remove());
    const f = $('form', d), er = $('#mErr', d), close = () => d.close();
    f.onsubmit = async (e) => { e.preventDefault(); err(er, ''); const b = $('button[type=submit]', f); b.disabled = true; try { await onSubmit(f, er, close); } finally { b.disabled = false; } };
    if (danger) $('#mDanger', d).onclick = () => danger.fn(er, close);
    d.showModal(); const first = $('input,select,textarea', f); if (first) first.focus();
    return d;
  }

  /* Share link + QR + copy */
  function sharePanel(el, { url, what }) {
    el.innerHTML = `<div class="share">
      <div class="share__qr" id="shareQr" role="img" aria-label="QR code for ${esc(what)}"></div>
      <div class="share__txt">
        <p class="muted">${esc(what)}. Put it in your WhatsApp status, bio, flyers or on your counter.</p>
        <label class="field"><span>Your link</span><input type="text" id="shareUrl" readonly value="${esc(url)}"></label>
        <div class="row" style="gap:10px;flex-wrap:wrap"><button class="btn" type="button" id="shareCopy">Copy link</button><a class="btn secondary" id="shareOpen" href="${esc(url)}" target="_blank" rel="noopener">Open page</a><button class="btn secondary" type="button" id="sharePrint">Print QR</button></div>
      </div></div>`;
    try { $('#shareQr', el).innerHTML = qrSvg(url); } catch { $('#shareQr', el).textContent = ''; }
    $('#shareCopy', el).onclick = (e) => copy(url, e.currentTarget);
    $('#shareUrl', el).onfocus = (e) => e.target.select();
    $('#sharePrint', el).onclick = () => window.print();
  }

  /* ---------- Stock (inventory) panel: all modes. Works on menu items. ---------- */
  async function stock(el) {
    el.innerHTML = '<div class="panel pad"><p class="muted">Loading stock…</p></div>';
    const [inv, lg] = await Promise.all([api(UI.R('/inventory')), api(UI.R('/inventory/log?limit=50'))]);
    if (!inv.ok) { el.innerHTML = '<div class="panel pad"><p class="inline-err">' + icon('alert') + '<span>Could not load stock. Try again.</span></p></div>'; return; }
    const items = [...(inv.data.items || []), ...(inv.data.untracked || []).map((u) => ({ ...u, stock: null, lowStockAt: null, low: false, out: false, available: true }))], log = lg.ok ? (lg.data.log || []) : [];
    const has = (i) => i.stock !== null && i.stock !== undefined;
    const isLow = (i) => has(i) && (i.out || i.low);
    const low = items.filter(isLow);
    const state = (i) => !has(i) ? '<span class="muted">Not counted</span>' : i.stock <= 0 ? '<span class="badge Cancelled">Out</span>' : isLow(i) ? '<span class="badge Received">Low</span>' : '<span class="badge Ready">OK</span>';
    el.innerHTML = `
      ${low.length ? `<div class="panel pad stock-alert" role="status"><b>${low.length} running low</b><span>${low.map((i) => `${esc(i.name)} (${i.stock <= 0 ? 'out' : i.stock + ' left'})`).join(', ')}</span></div>` : ''}
      <div class="panel" style="margin-top:${low.length ? 14 : 0}px">${items.length ? `<table class="dt"><thead><tr><th>Item</th><th class="num">In stock</th><th>Status</th><th>Change</th></tr></thead><tbody>${items.map((i) => `<tr>
        <td data-label="Item"><b>${esc(i.name)}</b><br><span class="muted">${esc(i.category || '')}</span></td>
        <td data-label="In stock" class="num">${!has(i) ? '—' : esc(i.stock)}</td>
        <td data-label="Status">${state(i)}${i.available === false && has(i) && i.stock <= 0 ? '<br><span class="muted">Marked sold out</span>' : ''}</td>
        <td data-label="Change"><button class="btn small secondary" type="button" data-adj="${esc(i.id)}">Update stock</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty-row">Add items first, then count them here.</p>'}</div>
      <h3 class="stock-h">Stock log</h3>
      <div class="panel">${log.length ? `<table class="dt"><thead><tr><th>When</th><th>Item</th><th>What</th><th class="num">Qty</th><th class="num">Left</th><th>Note</th></tr></thead><tbody>${log.map((l) => `<tr>
        <td data-label="When">${esc(when(l.at))}</td><td data-label="Item">${esc(l.name)}</td><td data-label="What">${({ add: 'Added', remove: 'Removed', waste: 'Wasted', order: 'Sold (order)', set: 'Counted' })[l.type] || esc(l.type)}</td>
        <td data-label="Qty" class="num">${esc(l.qty)}</td><td data-label="Left" class="num">${l.after ?? '—'}</td><td data-label="Note">${esc(l.note || '')}${l.by ? ` <span class="muted">${esc(l.by)}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="empty-row">Nothing logged yet. Every add, remove and waste shows up here.</p>'}</div>`;
    $$('[data-adj]', el).forEach((b) => { b.onclick = () => adjust(items.find((i) => i.id === b.dataset.adj), () => stock(el)); });
  }
  function adjust(i, done) {
    const counted = i.stock !== null && i.stock !== undefined;
    const lowAt = i.lowStockAt ?? '';
    sheet('Stock: ' + i.name, `
      <p class="muted">${counted ? 'In stock now: <b>' + esc(i.stock) + '</b>.' : 'Not counted yet. Set a starting number to begin.'} At 0 the item switches to sold out by itself.</p>
      <div class="formgrid">
        <label class="field span2"><span>What happened</span><select id="aType">${counted ? '<option value="add">Add stock (delivery, cooked more)</option><option value="remove">Remove (used, gave away)</option><option value="waste">Waste (spoiled, dropped)</option>' : ''}<option value="set">${counted ? 'Recount (set the exact number)' : 'Set starting number'}</option></select></label>
        <label class="field"><span id="aQtyL">Amount</span><input type="text" id="aQty" inputmode="numeric" required></label>
        <label class="field"><span>Warn me at or below <em>(optional)</em></span><input type="text" id="aLow" inputmode="numeric" value="${esc(lowAt)}"></label>
        <label class="field span2"><span>Note <em>(optional)</em></span><input type="text" id="aNote" maxlength="120"></label>
      </div>`, async (f, er, close) => {
      const type = $('#aType', f).value, q = num($('#aQty', f).value), lowTxt = $('#aLow', f).value.trim(), low = lowTxt === '' ? null : num(lowTxt);
      if (q === null || !Number.isInteger(q)) return err(er, 'Enter a whole number.');
      if (lowTxt !== '' && (low === null || !Number.isInteger(low))) return err(er, 'Enter a whole number for the warning level, or leave it empty.');
      const r = await send(UI.R('/menu/' + encodeURIComponent(i.id) + '/stock'), 'POST', { type, qty: q, note: $('#aNote', f).value.trim() });
      if (!r.ok) return err(er, r.data.error || 'Could not save. Try again.');
      if (low !== (i.lowStockAt ?? null)) { const lr = await send(UI.R('/menu/' + encodeURIComponent(i.id)), 'PATCH', { lowStockAt: low }); if (!lr.ok) return err(er, lr.data.error || 'Stock saved, but the warning level was not.'); }
      close(); done();
    }, { submit: 'Save' });
  }

  /* Nigerian numbers as people type them (0803..., +234 803..., 803...) to the digits WhatsApp links need (234803...). */
  const waNum = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '234' + d.slice(1); else if (/^[789]\d{9}$/.test(d)) d = '234' + d; return d; };
  return { waNum, frame, err, copy, sheet, sharePanel, stock, num, day, when, origin, qrSvg };
})();
