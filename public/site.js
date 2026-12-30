/* ChopCue marketing config and renderer. Used by the landing and pricing pages.
   ONE place to change numbers, plans and contact details: edit SITE below, nothing else.

   OWNER TO CONFIRM before this goes live (see the PR description). These FOUR values fill every page
   (landing, pricing, footers, Terms, Privacy):
     - company         : the legal name that runs ChopCue (Terms and Privacy).
     - email           : the support and privacy email address. Empty hides email links.
     - whatsapp.number : international format, digits only, no "+" (e.g. 2348012345678). Empty hides the WhatsApp buttons.
     - onlinePayment   : set to true on the day the Paystack keys are live. Until then the pages say "Online payment opens soon".
     - plans[].price   : Naira per month. null = "price to be confirmed" placeholder, shown as such on the page.
     - plans[].yearly  : optional Naira per year. If any plan sets it, a Monthly/Yearly switch appears.
     - plans[].tables  : fallback only. The live limits and prices come from /api/billing/plans on the server. */
(() => {
  const SITE = {
    brand: 'ChopCue',
    domain: 'chopcue.com.ng',
    currency: '₦',
    company: 'ABIC Consults (trading as ChopCue)', // legal operator name for Terms and Privacy
    regNo: '8142436',         // CAC registered business name number, shown in Terms and Privacy (no tax ID or street address)
    email: 'info@chopcue.com.ng', // support and privacy email
    phones: ['08060723053', '09116896747'], // call numbers (local format). Shown as tap-to-call links in footers and contact lines
    onlinePayment: false,     // OWNER/DEV: true once Paystack keys are set on the server
    whatsapp: {
      number: '2349116896747',
      demoText: 'Hello ChopCue, I run a restaurant and I would like to book a demo.',
      helpText: 'Hello ChopCue, I have a question about your QR ordering.',
    },
    // Provisional plans from Shared/chopcue/pricing.md. Same features on every plan; only the table count differs.
    // Keep prices and tables equal to the billing config on the server, or the page and checkout will disagree.
    trial: { days: 14, tables: 30 },
    plans: [
      {
        id: 'free', name: 'Free', price: 0, yearly: 0,
        blurb: 'To try ChopCue, or for a very small spot.',
        tables: 5,
        features: ['Up to 5 tables with QR cards', 'Your own menu, prices and dish photos', 'Kitchen display with station filters', 'Admin dashboard and receipts', 'Manager and kitchen logins'],
        cta: { label: 'Start free', href: '/signup' },
      },
      {
        id: 'starter', name: 'Starter', price: 10000, yearly: 100000,
        blurb: 'For a cafe or a small restaurant.',
        tables: 10,
        features: ['Up to 10 tables with QR cards', 'Your own menu, prices and dish photos', 'Kitchen display with station filters', 'Admin dashboard and receipts', 'Manager and kitchen logins'],
        cta: { label: 'Start free trial', href: '/signup' },
      },
      {
        id: 'standard', name: 'Standard', price: 15000, yearly: 150000, featured: true,
        blurb: 'For one busy restaurant.',
        tables: 30,
        features: ['Up to 30 tables with QR cards', 'Your own menu, prices and dish photos', 'Kitchen display with station filters', 'Admin dashboard and receipts', 'Manager and kitchen logins'],
        cta: { label: 'Start free trial', href: '/signup' },
      },
      {
        id: 'large', name: 'Large', price: 30000, yearly: 300000,
        blurb: 'For big rooms and lounges.',
        tables: 80,
        features: ['Up to 80 tables with QR cards', 'Your own menu, prices and dish photos', 'Kitchen display with station filters', 'Admin dashboard and receipts', 'Manager and kitchen logins'],
        cta: { label: 'Start free trial', href: '/signup' },
      },
    ],
  };
  window.CHOPCUE = SITE;

  const wa = (text) => SITE.whatsapp.number
    ? 'https://wa.me/' + SITE.whatsapp.number + '?text=' + encodeURIComponent(text) : '';
  const money = (n) => SITE.currency + Number(n).toLocaleString('en-NG');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // [data-wa="demo|help"] links open WhatsApp; hidden when no number is set.
  // [data-demo] links are "Book a demo": WhatsApp if available, else the read-only demo page.
  function hydrateLinks() {
    document.querySelectorAll('[data-wa]').forEach((a) => {
      const url = wa(a.dataset.wa === 'demo' ? SITE.whatsapp.demoText : SITE.whatsapp.helpText);
      if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; } else a.hidden = true;
    });
    document.querySelectorAll('[data-demo]').forEach((a) => {
      const url = wa(SITE.whatsapp.demoText);
      if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; } else a.href = '/demo.html';
    });
  }

  // [data-legal="operator|email"] fill Terms and Privacy; [data-email] links are mailto links (hidden when no email);
  // [data-pay="soon|on"] blocks show only for the matching onlinePayment state.
  function hydrateContact() {
    document.querySelectorAll('[data-legal]').forEach((el) => {
      const k = el.dataset.legal;
      if (k === 'operator' && SITE.company) el.textContent = SITE.company;
      else if (k === 'regno' && SITE.regNo) el.textContent = SITE.regNo;
      else if (k === 'email') {
        if (SITE.email) { const a = document.createElement('a'); a.href = 'mailto:' + SITE.email; a.textContent = SITE.email; el.replaceChildren(a); }
        else if (SITE.whatsapp.number) { const a = document.createElement('a'); a.href = wa(SITE.whatsapp.helpText); a.textContent = 'WhatsApp'; a.target = '_blank'; a.rel = 'noopener'; el.replaceChildren(a); }
        else el.textContent = 'the contact details shown on ' + SITE.domain;
      }
    });
    document.querySelectorAll('[data-email]').forEach((a) => {
      if (SITE.email) { a.href = 'mailto:' + SITE.email; a.textContent = a.dataset.email === 'show' ? SITE.email : a.textContent; } else a.hidden = true;
    });
    // [data-phones] spans list every number in SITE.phones as tap-to-call links.
    document.querySelectorAll('[data-phones]').forEach((el) => {
      el.innerHTML = (SITE.phones || []).map((n) => '<a href="tel:+234' + esc(String(n).replace(/\D/g, '').replace(/^0/, '')) + '">' + esc(n) + '</a>').join(' ');
    });
    document.querySelectorAll('[data-pay]').forEach((el) => { el.hidden = (el.dataset.pay === 'on') !== !!SITE.onlinePayment; });
  }

  function priceHtml(p, yearly) {
    const v = yearly && p.yearly != null ? p.yearly : p.price;
    if (v === 0) return '<p class="n-plan__price">' + money(0) + '<small>free forever · no card needed</small></p>';
    if (v == null) return '<p class="n-plan__price n-plan__price--tbc">' + SITE.currency + '<span class="tbc">price to be confirmed</span><small>Ask us on WhatsApp for the current price</small></p>';
    return '<p class="n-plan__price">' + money(v) + '<small>per ' + (yearly && p.yearly != null ? 'year · 2 months free' : 'month') + '</small></p>';
  }

  function render(el, yearly) {
    el.innerHTML = SITE.plans.map((p) => {
      const href = p.cta.demo ? '#' : p.cta.href;
      return '<article class="n-plan' + (p.featured ? ' n-plan--featured' : '') + '" data-plan="' + esc(p.id) + '">' +
        (p.featured ? '<span class="n-plan__tag">Most restaurants start here</span>' : '') +
        '<h3>' + esc(p.name) + '</h3><p class="n-plan__blurb">' + esc(p.blurb) + '</p>' +
        priceHtml(p, yearly) +
        '<ul>' + p.features.map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' +
        '<a class="n-btn ' + (p.featured ? 'n-btn--green' : 'n-btn--dark') + '" href="' + href + '"' + (p.cta.demo ? ' data-demo' : '') + '>' + esc(p.cta.label) + '</a>' +
        '</article>';
    }).join('');
    hydrateLinks();
  }


  // Share a menu and Events plans come from the server (GET /api/billing/plans?mode=...), so the numbers live in one place:
  // billing.js DEFAULT_MODE_SETTINGS, or Super admin > Billing. Only words are written here, never prices or limits.
  const MODE_COPY = {
    shop: {
      href: '/signup?mode=shop', cta: 'Create my shop link',
      free: { blurb: 'Start sharing your menu today.', feats: ['Your own menu link and QR code', 'Customers send their order to your WhatsApp', 'Photos, prices, categories, sold-out switch', '\u201cPowered by ChopCue\u201d on your page'] },
      paid: { tag: 'For growing sellers', blurb: 'More items and no ChopCue label.', tiers: ['For a small menu. No ChopCue label.', 'For a big menu. No ChopCue label.'], feats: ['Everything in Free', 'No \u201cPowered by ChopCue\u201d', 'Stock counts and low-stock alerts, on every plan'] },
    },
    events: {
      href: '/signup?mode=events', cta: 'Create my events page',
      free: { blurb: 'Try it on a couple of events.', feats: ['Packages and a public enquiry form', 'Quotes, deposit and balance records', 'Calendar and a checklist for each event', 'Staff and supplier list, per-event menu and shopping list'] },
      paid: { tag: 'For busy caterers', blurb: 'Room for a busy calendar.', tiers: ['For a few events a month.', 'Room for a busy calendar.'], feats: ['Everything in Free', 'Stock counts and low-stock alerts, on every plan'] },
    },
  };
  const limLabel = (p) => (p.limit && p.limit.label) || '';
  // "unlimited items" reads on its own; a number needs "up to" in front
  const upTo = (p, cap) => { const l = limLabel(p); return /^unlimited/i.test(l) ? (cap ? l.charAt(0).toUpperCase() + l.slice(1) : l) : (cap ? 'Up to ' : 'up to ') + l; };
  function modeCards(mode, plans) {
    const c = MODE_COPY[mode], free = plans.find((p) => p.monthly === 0), paid = plans.filter((p) => p.monthly > 0);
    const many = paid.length > 1;
    const blurbOf = (p, k) => (k === 'paid' && many && c.paid.tiers[paid.indexOf(p)]) || c[k].blurb;
    const card = (p, k, featured) => '<article class="n-plan' + (featured ? ' n-plan--featured' : '') + '" data-plan="' + esc(p.id) + '">' +
      (featured ? '<span class="n-plan__tag">' + esc(c.paid.tag) + '</span>' : '') + '<h3>' + esc(p.name) + '</h3><p class="n-plan__blurb">' + esc(blurbOf(p, k)) + '</p>' +
      (k === 'free' ? '<p class="n-plan__price">' + money(0) + '<small>free forever \u00b7 ' + esc(upTo(p)) + '</small></p>'
        : '<p class="n-plan__price">' + money(p.monthly) + '<small>per month</small></p><p class="n-plan__yearly">or ' + money(p.annual) + ' a year (2 months free)</p>') +
      '<ul>' + (k === 'paid' ? '<li>' + esc(c.paid.feats[0]) + '</li><li>' + esc(upTo(p, 1)) + '</li>' + c.paid.feats.slice(1).map((f) => '<li>' + esc(f) + '</li>').join('')
        : c.free.feats.map((f) => '<li>' + esc(f) + '</li>').join('')) + '</ul>' +
      '<a class="n-btn ' + (featured ? 'n-btn--green' : 'n-btn--dark') + '" href="' + c.href + '">' + esc(c.cta) + '</a></article>';
    return (free ? card(free, 'free', false) : '') + paid.map((p, i) => card(p, 'paid', i === paid.length - 1)).join('');
  }
  function modePlans() {
    ['shop', 'events'].forEach((mode) => {
      const box = document.getElementById('plans-' + mode);
      if (!box || typeof fetch !== 'function') return;
      fetch('/api/billing/plans?mode=' + mode).then((r) => { if (!r.ok) throw 0; return r.json(); }).then((d) => {
        const plans = (d && d.plans) || []; if (!plans.length) throw 0;
        box.innerHTML = modeCards(mode, plans);
        const free = plans.find((p) => p.monthly === 0), paidList = plans.filter((p) => p.monthly > 0), paid = paidList[paidList.length - 1];
        document.querySelectorAll('[data-paid-all="' + mode + '"]').forEach((e) => { if (paidList.length) e.textContent = paidList.map((p) => p.name + (/^unlimited/i.test(limLabel(p)) ? ' allows ' + limLabel(p) : ' allows up to ' + limLabel(p))).join(', ') + '.'; });
        document.querySelectorAll('[data-free-lim="' + mode + '"]').forEach((e) => { if (free) e.textContent = upTo(free); });
        document.querySelectorAll('[data-paid-lim="' + mode + '"]').forEach((e) => { if (paid) e.textContent = upTo(paid); });
      }).catch(() => { box.innerHTML = '<p>We could not load these plans just now. Use the WhatsApp button to ask for the current prices.</p>'; });
    });
  }

  function pricing() {
    const el = document.getElementById('plans');
    if (!el || !el.classList.contains('n-plans')) return; // landing pages use #plans for a whole section; landing.js fills those
    const hasYearly = SITE.plans.some((p) => p.yearly != null);
    const sw = document.getElementById('billingSwitch');
    if (sw) sw.hidden = !hasYearly;
    render(el, false);
    // The server owns the real numbers. When it answers, its prices and table counts replace the fallback list above.
    if (typeof fetch === 'function') fetch('/api/billing/plans').then((r) => (r.ok ? r.json() : null)).then((d) => {
      const sp = d && Array.isArray(d.plans) ? d.plans : null; if (!sp || !sp.length) return;
      let changed = false;
      SITE.plans.forEach((p) => { const q = sp.find((x) => x.id === p.id); if (!q) return; p.price = q.monthly; p.yearly = q.annual; p.tables = q.tables; p.features = p.features.map((f) => /^Up to \d+ tables/.test(f) ? 'Up to ' + q.tables + ' tables with QR cards' : f); changed = true; });
      if (changed) { SITE.trial.days = d.trialDays || SITE.trial.days; render(el, sw && sw.querySelector('[aria-pressed="true"]')?.dataset.term === 'year'); }
    }).catch(() => {});
    if (hasYearly && sw) sw.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-term]'); if (!b) return;
      sw.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      render(el, b.dataset.term === 'year');
    });
  }

  // The server may know the contact details too (SUPPORT_EMAIL / SUPPORT_WHATSAPP in /api/platform). Values written above win;
  // when they are empty the server's values fill them, and every contact link on the page is refreshed.
  function mergeServerContact() {
    if (typeof fetch !== 'function' || SITE.email && SITE.whatsapp.number) return;
    fetch('/api/platform').then((r) => (r.ok ? r.json() : {})).then((d) => {
      const s = (d && d.support) || {};
      if (!SITE.email && s.email) SITE.email = String(s.email);
      if (!SITE.whatsapp.number && s.whatsapp) SITE.whatsapp.number = String(s.whatsapp).replace(/\D/g, '');
      hydrateLinks(); hydrateContact();
    }).catch(() => {});
  }

  const start = () => { hydrateLinks(); hydrateContact(); pricing(); modePlans(); mergeServerContact(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
