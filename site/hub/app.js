/*
 * AIGAMERIA — the command hub.
 *
 * The panel holds the menu the API answers, the dock holds the four tabs, and
 * js/agc.js holds everything the search does.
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

/* the arena and the social club are applications of their own */
function openItem(item) {
  const id = String((item && item.id) || '');
  if (/tournament|arena/i.test(id)) { location.href = '/arena/'; return; }
  if (/social|club/i.test(id)) { location.href = '/social/'; return; }
  const note = $('#panelNote');
  if (note) note.textContent = String((item && item.title) || id) + ' \u00b7 ready here';
}

async function renderMenu() {
  try {
    const answer = await fetch('/api/v1/menu');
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
    /* the panel keeps the title the page was served with */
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

/* the hub's SOCIAL tab is the Social app itself */
document.addEventListener('click', (event) => {
  if (!event.target || !event.target.closest) return;
  if (!event.target.closest('[data-tab="social"]')) return;
  location.href = '/social/';
});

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
