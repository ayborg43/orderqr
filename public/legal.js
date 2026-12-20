/* Shared details for the Privacy Policy and Terms pages.
   Edit these three values and both pages update. */
(() => {
  const LEGAL = {
    operator: 'ChopCue',          // the company or person that runs the platform
    email: '',                     // REQUIRED before launch: the address people write to about privacy and these terms
    updated: '20 December 2026',    // bump when either document changes
  };
  document.querySelectorAll('[data-legal]').forEach((el) => {
    const k = el.dataset.legal;
    if (k === 'email') {
      if (LEGAL.email) { const a = document.createElement('a'); a.href = 'mailto:' + LEGAL.email; a.textContent = LEGAL.email; el.replaceChildren(a); }
      else el.textContent = 'the contact details published by the platform operator';
    } else if (LEGAL[k]) el.textContent = LEGAL[k];
  });
})();
