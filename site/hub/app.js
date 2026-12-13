/*
 * AIGAMERIA — the command hub.
 *
 * The panel holds the menu the API answers, and the dock holds the four tabs.
 * Nothing else is drawn: a search suggestion sheet is gone from the hub, so the
 * search field only keeps its own words.
 */

const $ = (selector, scope = document) => scope.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const panel = $('#panel');
const panelBody = $('#panelBody');
const panelTitle = $('#panelTitle');
const panelNote = $('#panelNote');
const fold = $('#fold');

let booted = false;
let readyNote = '';
let liveNote = '';

/* the boot line leaves as soon as the hub answers */
function doneBoot() {
  if (booted) return;
  booted = true;
  const boot = $('#boot');
  if (boot) boot.classList.add('is-done');
}
setTimeout(doneBoot, 3000);
window.addEventListener('load', () => setTimeout(doneBoot, 500));

/* what the panel says: the quick actions and the live matches */
function paintNote() {
  if (!panelNote) return;
  panelNote.textContent = [readyNote, liveNote].filter(Boolean).join(' \u00b7 ');
}

function setFold() {
  if (!panel || !fold) return;
  const min = panel.classList.toggle('is-min');
  fold.setAttribute('aria-expanded', String(!min));
  fold.setAttribute('aria-label', min ? 'Expand panel' : 'Collapse panel');
}
if (fold) fold.addEventListener('click', setFold);

/* Route menu actions to the applications that actually implement them. */
function openItem(item) {
  const action = String((item && (item.action || item.id)) || '').toLowerCase();
  if (action === 'tournament' || action === 'arena') { location.href = '/arena/'; return; }
  if (action === 'social' || action === 'club') { location.href = '/social/'; return; }
  if (action === 'store') { location.href = '/social/?tab=store'; return; }
  if (action === 'demo' || action === 'coach') { location.href = '/coach/'; return; }
  if (action === 'identity') {
    const profile = document.querySelector('[data-ag-profile]');
    if (profile) { profile.click(); return; }
  }
  if (panelNote) panelNote.textContent = 'This action is not available yet.';
}

async function renderMenu() {
  try {
    const answer = await fetch('/api/v1/menu');
    if (!answer.ok) throw new Error('Menu request failed');
    const body = await answer.json();
    const data = (body && body.data) || {};
    const brand = data.brand || {};
    const items = data.items || [];
    if (panelTitle && brand.name) {
      panelTitle.textContent = brand.name + (brand.tagline ? ' \u00b7 ' + brand.tagline : '');
    }
    readyNote = items.length ? items.length + ' quick actions ready' : '';
    paintNote();
    if (!panelBody || !items.length) return;
    panelBody.replaceChildren();
    items.forEach((item) => {
      const row = el('button', 'q-item');
      row.type = 'button';
      row.appendChild(el('strong', null, String(item.title || item.id || '')));
      const line = [String(item.subtitle || ''), String(item.badge || '')].filter(Boolean).join(' \u00b7 ');
      if (line) row.appendChild(el('span', 't-small', line));
      row.addEventListener('click', () => openItem(item));
      panelBody.appendChild(row);
    });
  } catch (error) {
    readyNote = 'Could not load the menu. Please try again.';
    paintNote();
  }
}

async function countLive() {
  try {
    const answer = await fetch('/api/v1/arena/matches');
    const body = await answer.json();
    const matches = ((body && body.data) || {}).matches || [];
    const live = matches.filter((one) => String(one.status || '').toLowerCase() === 'active').length;
    if (live) liveNote = live + ' live now';
    else if (matches.length) liveNote = matches.length + (matches.length === 1 ? ' match' : ' matches');
    else liveNote = '';
    paintNote();
  } catch (error) {
    /* no arena answer: the note keeps the quick actions alone */
  }
}

/* the hub's SOCIAL and COACH tabs open their own applications */
document.addEventListener('click', (event) => {
  if (!event.target || !event.target.closest) return;
  if (event.target.closest('[data-tab="coach"]')) { location.href = '/coach/'; return; }
  if (!event.target.closest('[data-tab="social"]')) return;
  location.href = '/social/';
});

/* The search field only keeps its own words: Enter must not reload the page and
   the X only clears the text, because the hub no longer draws a result box. */
const searchForm = $('#searchForm');
const searchInput = $('#q');
const searchClear = $('#clear');
if (searchForm) {
  searchForm.addEventListener('submit', (event) => event.preventDefault());
}
if (searchInput && searchClear) {
  searchInput.addEventListener('input', () => { searchClear.hidden = !searchInput.value; });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.hidden = true;
    searchInput.focus();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { renderMenu(); countLive(); });
} else {
  renderMenu();
  countLive();
}
setInterval(countLive, 60000);

/* code-studio: the service worker is always checked, never served from a cache */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then((registration) => registration.update())
    .catch(() => {});
}
