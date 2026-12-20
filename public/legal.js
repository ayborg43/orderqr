/* Dates for the Privacy Policy and Terms pages.
   The company name and contact email come from site.js (window.CHOPCUE.company / .email): edit them there, in ONE place.
   site.js fills every [data-legal="operator|email"] span. Bump `updated` when either document changes. */
(() => {
  const updated = '20 December 2026';
  document.querySelectorAll('[data-legal="updated"]').forEach((el) => { el.textContent = updated; });
})();
