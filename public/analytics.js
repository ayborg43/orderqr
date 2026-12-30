/* ChopCue visit analytics (first-party). Counts one view per page load and the seconds a person actually spends on it.
   No cookies, no IP address, no third party. A random id in localStorage tells returning visitors apart; the server only
   keeps a salted hash of it. Honours Do Not Track and Global Privacy Control. Open any page with ?notrack=1 to stop
   counting visits from that browser (for the team), ?notrack=0 to count again. */
(function () {
  try {
    var nav = navigator, loc = location, doc = document;
    var path = loc.pathname;
    if (/^\/superadmin(\/|$)/.test(path)) return;
    var q = loc.search || '';
    var ls = null; try { ls = window.localStorage; } catch (e) {}
    var m = q.match(/[?&]notrack=([01])/);
    if (m && ls) { if (m[1] === '1') ls.setItem('cc_notrack', '1'); else ls.removeItem('cc_notrack'); }
    if ((ls && ls.getItem('cc_notrack')) || nav.doNotTrack === '1' || window.doNotTrack === '1' || nav.globalPrivacyControl) return;

    var vid = ls && ls.getItem('cc_vid');
    if (!vid) {
      var a = new Uint8Array(12); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; });
      vid = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      if (ls) try { ls.setItem('cc_vid', vid); } catch (e) {}
    }
    var utm = (q.match(/[?&]utm_source=([^&]{1,40})/) || [])[1] || '';
    try { utm = decodeURIComponent(utm); } catch (e) {}
    var ref = ''; try { ref = doc.referrer ? new URL(doc.referrer).hostname : ''; } catch (e) {}
    if (ref === loc.hostname) ref = '';

    function post(body, beacon) {
      var s = JSON.stringify(body);
      try {
        if (beacon && nav.sendBeacon && nav.sendBeacon('/api/t', new Blob([s], { type: 'text/plain' }))) return;
        fetch('/api/t', { method: 'POST', body: s, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
      } catch (e) {}
    }

    var counted = false, pending = 0, total = 0, last = Date.now(), lastActive = Date.now();
    var IDLE_MS = 120000, MAX_TOTAL = 1800;
    function sendView() { if (counted) return; counted = true; post({ e: 'v', p: path, vid: vid, ref: ref, utm: utm }); }
    function tick() {
      var t = Date.now(), dt = (t - last) / 1000; last = t;
      if (doc.visibilityState === 'visible' && t - lastActive < IDLE_MS && total < MAX_TOTAL && dt < 30) {
        var add = Math.min(dt, MAX_TOTAL - total); pending += add; total += add;
      }
    }
    function flush(beacon) {
      tick();
      var n = Math.floor(pending);
      if (counted && n >= 1) { pending -= n; post({ e: 't', p: path, vid: vid, d: n }, beacon); }
    }
    ['mousemove', 'keydown', 'scroll', 'touchstart', 'click', 'pointerdown'].forEach(function (ev) {
      window.addEventListener(ev, function () { lastActive = Date.now(); }, { passive: true, capture: true });
    });
    doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'hidden') flush(true); else { last = Date.now(); lastActive = Date.now(); } });
    window.addEventListener('pagehide', function () { flush(true); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) { counted = false; pending = total = 0; last = lastActive = Date.now(); sendView(); } });
    setInterval(function () { tick(); if (pending >= 15) flush(false); }, 5000);

    if (doc.visibilityState === 'prerender') doc.addEventListener('visibilitychange', function f() { if (doc.visibilityState === 'visible') { doc.removeEventListener('visibilitychange', f); last = lastActive = Date.now(); sendView(); } });
    else sendView();
  } catch (e) { /* analytics must never break a page */ }
})();
