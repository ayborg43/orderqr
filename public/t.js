/* ChopCue page statistics. First-party only: no cookies, no third parties. Sends the page path, where the visitor came from
   and how long the page was actually used (tab visible and the person active). Skipped when the browser says Do Not Track. */
(function () {
  try {
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
    var rnd = function () { var a = new Uint8Array(12); (crypto || msCrypto).getRandomValues(a); return Array.prototype.map.call(a, function (x) { return (x % 36).toString(36); }).join(''); };
    var keep = function (store, k) { try { var v = store.getItem(k); if (!v || !/^[a-z0-9]{8,40}$/.test(v)) { v = rnd(); store.setItem(k, v); } return v; } catch (e) { return rnd(); } };
    var vid = keep(localStorage, 'cc_vid'), sid = keep(sessionStorage, 'cc_sid'), pid = rnd();
    var qs = new URLSearchParams(location.search);
    var base = { vid: vid, sid: sid, pid: pid };
    var send = function (o) {
      var body = JSON.stringify(Object.assign({}, base, o));
      try { if (navigator.sendBeacon && navigator.sendBeacon('/api/t', new Blob([body], { type: 'text/plain' }))) return; } catch (e) {}
      try { fetch('/api/t', { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {}); } catch (e) {}
    };
    // Engaged time: the tab is visible and there was a tap, key, scroll or mouse move in the last 2 minutes.
    var IDLE = 120000, engaged = 0, last = Date.now(), lastAct = Date.now(), sent = -1;
    var tick = function () {
      var now = Date.now(), dt = now - last; last = now;
      if (document.visibilityState === 'visible' && dt < 5000 && now - lastAct < IDLE) engaged += dt;
    };
    var act = function () { tick(); lastAct = Date.now(); };
    ['pointerdown', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach(function (e) { addEventListener(e, act, { passive: true, capture: true }); });
    setInterval(tick, 1000);
    var report = function () { tick(); var ms = Math.round(engaged); if (ms !== sent) { sent = ms; send({ t: 'p', ms: ms }); } };
    send({ t: 'v', path: location.pathname, ref: document.referrer || '', src: qs.get('utm_source') || '', ms: 0 });
    setInterval(function () { if (document.visibilityState === 'visible') report(); }, 20000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') report(); else { last = Date.now(); } });
    addEventListener('pagehide', report);
  } catch (e) {}
})();
