/* global window, document */
// Resolves the colour theme before first paint: the saved choice, else the system preference.
// Kept in sync afterwards by src/lib/theme.ts. Plain script (not a module) so it blocks render.
(function () {
  var pref = null;
  try {
    pref = localStorage.getItem('bjj.theme');
  } catch {
    /* storage blocked: follow the system */
  }
  var dark =
    pref === 'dark' ||
    (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
