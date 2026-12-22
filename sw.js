// =============================================================
// sw.js — Le « service worker » : garde l'application en cache
// pour qu'elle fonctionne sans connexion, et gère les mises à jour.
// Il ne touche JAMAIS aux données (elles sont dans IndexedDB).
// VERSION doit être identique à APP_VERSION (js/model.js) : un test le vérifie.
// =============================================================
const VERSION = '2.0.0';
const CACHE = `piliers-${VERSION}`;
const SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/app.js',
  './js/model.js',
  './js/backup.js',
  './js/db.js',
  './js/catalog.js',
  './js/stats.js',
  './js/store.js',
  './js/ui.js',
  './js/charts.js',
  './js/today.js',
  './js/progress.js',
  './js/sunday.js',
  './js/settings.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', event => {
  // La nouvelle version se prépare, mais attend ton feu vert (bandeau « Recharger »).
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('piliers-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Cache d'abord : l'application s'ouvre même en mode avion.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
    if (hit) return hit;
    return fetch(req);
  })());
});
