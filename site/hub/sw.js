// AIGAMERIA Service Worker — offline first PWA
const CACHE_NAME = 'aigameria-v9';
const ASSETS = [
  './',
  './css/system.css?v=5',
  './css/hub.css?v=2',
  './css/agc.css?v=2',
  './js/icons.js?v=4',
  './js/app.js?v=1',
  './js/agc.js?v=2',
  './manifest.json?v=4',
  'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600;700&family=Michroma&display=swap'
];

// Install — cache assets
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS).catch(() => {})));
  self.skipWaiting();
});

// Activate — clean old caches, so an answer cached by an old build is dropped
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch — the API and the sockets always go to the network, never to the cache:
// a cached answer from an old build is what left a page dark. Only the page's own
// files are kept, for an offline start.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.pathname.indexOf('/api/') === 0 || url.pathname.indexOf('/ws') === 0) return;
  // The films the search plays are never kept: a clip is 7–11 MB, it is wanted
  // only while a search runs, and the browser streams the parts it plays.
  if (url.pathname.indexOf('/media/') === 0) return;
  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(e.request).then((cached) => cached || new Response('Offline', { status: 503 })))
  );
});

// Listen for UI update message from main app
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'UPDATE_UI') {
    self.clients.matchAll().then((clients) => {
      clients.forEach((client) => client.postMessage({ type: 'UI_UPDATED', version: e.data.version }));
    });
  }
});
