const CACHE = 'shopping-list-v38';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './locales/languages.json',
  './locales/en.json',
  './locales/ru.json',
  './locales/de.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-copy.png',
  './icons/icon-maskable-512.png',
  './icons/icon-180.png',
  './icons/favicon.png',
  './icons/icon-share.png',
  './icons/icon-setting.png',
  './icons/icon-user.png',
  './icons/icon-dark_mode.png',
  './icons/icon-light_mode.png',
  './icons/icon-info.png',
  './js/modal-history.js',
  './js/info.js',
  './js/config.js',
  './js/state.js',
  './js/utils.js',
  './js/storage.js',
  './js/units.js',
  './js/data.js',
  './js/ui-config.js',
  './js/i18n.js',
  './js/theme.js',
  './js/gdrive.js',
  './js/sync.js',
  './js/sync-ui.js',
  './js/dishes-list.js',
  './js/dish-modal.js',
  './js/shopping.js',
  './js/settings.js',
  './js/share.js',
  './js/views.js',
  './js/main.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const path = new URL(req.url).pathname;
  const isNetworkFirst = path.endsWith('/manifest.json') || path.includes('/locales/');

  if (isNetworkFirst) {
    event.respondWith(
      fetch(req).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return resp;
      }).catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;

      return fetch(req).then((resp) => {
        if (resp.ok && new URL(req.url).origin === self.location.origin) {
          const copy = resp.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return resp;
      }).catch(() => caches.match('./index.html'));
    })
  );
});