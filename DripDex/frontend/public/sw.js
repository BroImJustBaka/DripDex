// Red primero para la página: así cada deploy se ve al instante.
// Caché primero solo para /_next/static, cuyos nombres cambian con el contenido.
const CACHE = 'dripdex-v2';

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.json', '/icon.svg']))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function fetchAndStore(request) {
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then((c) => c.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.match(request).then((hit) => hit || fetchAndStore(request)));
    return;
  }
  e.respondWith(
    fetchAndStore(request).catch(async () => {
      const hit = await caches.match(request);
      if (hit) return hit;
      return request.mode === 'navigate' ? caches.match('/') : Response.error();
    })
  );
});
