// Netz zuerst, bei fehlendem Netz die letzte Version aus dem Speicher. Stempeln selbst geht nur online.
const CACHE = 'zeit-v38';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: GitHub Pages lässt Dateien 10 Min. im Browser-Cache, so kommt ein Update sofort an (Abgleich per ETag)
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
