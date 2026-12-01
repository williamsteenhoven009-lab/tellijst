// Bewaart de app op de telefoon, zodat hij ook zonder bereik (magazijn) opent. Nieuwe versie: verhoog het nummer.
const CACHE = 'tellijst-v2';
const BESTANDEN = ['./', 'index.html', 'app.mjs', 'tellijst.mjs', 'manifest.json', 'icoon-192.png',
  'lib/pdf.min.mjs', 'lib/pdf.worker.min.mjs', 'lib/pdf-lib.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(BESTANDEN)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Eerst online proberen (altijd de nieuwste versie), anders de bewaarde kopie.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const k = r.clone(); caches.open(CACHE).then(c => c.put(e.request, k)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
