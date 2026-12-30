// sw.js: keeps a copy of the app on the phone so it opens with no signal.
//
// IMPORTANT: change VERSION whenever any app file changes. That is what tells
// phones to fetch the new files. Your workouts live elsewhere (see store.js)
// and are never touched by an update.
const VERSION = 'v1';
const CACHE = `lift-log-${VERSION}`;
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'logic.js', 'store.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // All files or none, so you never get half of one version and half of another.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lift-log-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async (c) =>
    (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
