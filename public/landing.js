/* Plans on the business pages come from the server only: GET /api/billing/plans (restaurants) or ?mode=shop|events.
   No price or limit is written in the page. If the request fails, the page keeps its "View pricing" link. */
(function () {
  var box = document.getElementById('plans-box');
  if (!box || typeof fetch !== 'function') return;
  var mode = box.getAttribute('data-mode');
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (n) { return '\u20a6' + Number(n).toLocaleString('en-NG'); };
  var upTo = function (p) { var l = (p.limit && p.limit.label) || ''; return /^unlimited/i.test(l) ? l.charAt(0).toUpperCase() + l.slice(1) : 'Up to ' + l; };
  fetch('/api/billing/plans' + (mode ? '?mode=' + mode : '')).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
    var plans = (d && d.plans) || [];
    if (!plans.length) throw 0;
    var li = plans.map(function (p) {
      var free = p.monthly === 0;
      return '<li class="plan"><h3>' + esc(p.name) + '</h3><p class="plan__limit">' + esc(upTo(p)) + '</p><p class="plan__price">' +
        (free ? 'Free<small>does not expire</small>' :
          '<span class="m"><span aria-hidden="true">\u20a6</span>' + Number(p.monthly).toLocaleString('en-NG') + ' <small>per month</small></span>' +
          '<span class="y"><span aria-hidden="true">\u20a6</span>' + Number(p.annual).toLocaleString('en-NG') + ' <small>per year</small></span>') + '</p></li>';
    }).join('');
    box.innerHTML = '<ul class="plans plans--' + plans.length + '">' + li + '</ul>';
    var note = document.getElementById('plans-note');
    if (note) {
      var days = d.trialDays || 14, top = plans[plans.length - 1], tp = !mode && plans.find(function (p) { return p.id === d.trialPlan; });
      note.textContent = 'Your ' + days + '-day trial ' + (tp ? 'covers ' + (tp.limit.label) : 'includes the top plan\u2019s limit') + '. The Free plan does not expire.';
    }
    var y = document.querySelector('.period');
    if (y && !plans.some(function (p) { return p.monthly > 0; })) y.hidden = true;
  }).catch(function () { /* keep the View pricing link */ });
})();
