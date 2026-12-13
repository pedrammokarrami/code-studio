/*
 * AIGAMERIA — the command hub.
 *
 * The hub is its header with the search, the analysis sheet that search opens
 * (js/agc.js) and the four tabs. The panel that listed the API's quick actions
 * is gone, so no card stands over the dock.
 */

const $ = (selector, scope = document) => scope.querySelector(selector);

let booted = false;

/* the boot line leaves as soon as the hub answers */
function doneBoot() {
  if (booted) return;
  booted = true;
  const boot = $('#boot');
  if (boot) boot.classList.add('is-done');
}
setTimeout(doneBoot, 3000);
window.addEventListener('load', () => setTimeout(doneBoot, 500));

/* the hub's SOCIAL tab opens the social app; COACH opens the AI core itself */
document.addEventListener('click', (event) => {
  if (!event.target || !event.target.closest) return;
  if (event.target.closest('[data-tab="coach"]')) { location.href = '/ai/'; return; }
  if (!event.target.closest('[data-tab="social"]')) return;
  location.href = '/social/';
});

/* code-studio: the service worker is always checked, never served from a cache */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then((registration) => registration.update())
    .catch(() => {});
}
