const CACHE_NAME = 'nord-buds-2-v71';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './ble.js',
  './protocol.js',
  './manifest.webmanifest',
  './icon.svg',
  './assets/nord-buds-2-case-white.jpg',
  './assets/nord-buds-2-case-white-open.png',
  './assets/nord-buds-2-case-white-closed.png',
  './assets/nord-buds-2-case-white-left-only.png',
  './assets/nord-buds-2-case-white-right-only.png',
  './assets/nord-buds-2-case-white-empty.png',
  './assets/nord-buds-2-bud-left-real.png',
  './assets/nord-buds-2-bud-right-real.png',
  './assets/nord-buds-2-bud-white.jpg',
  './assets/nord-buds-2-case-gray.jpg',
  './assets/nord-buds-2-bud-gray.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request)),
  );
});
