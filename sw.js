// شقتك — site worker. It exists so the company page itself can be installed
// and so the install always opens the app. It caches nothing, so the site can
// never go stale.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).catch(() => caches.match('./').then((h) => h || Response.error())));
});
