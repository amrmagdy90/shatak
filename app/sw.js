// شقتك service worker.
// The app shell (index.html, app.js, app.css) is network-first so a deploy is
// visible on the next load; hashed assets are cache-first so it stays fast.
// The تحديث button deletes these caches and reloads, which forces a clean fetch.
const CACHE = 'shatak-v14';
const CORE = ['./', './index.html', './app.css', './app.js'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const SHELL = ['', 'index.html', 'app.js', 'app.css', 'sw.js'];

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;

  const last = u.pathname.split('/').pop() || '';

  if (req.mode === 'navigate' || SHELL.indexOf(last) >= 0) {
    // Instant paint from the local cache, fresh copy fetched in the background.
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req) || (req.mode === 'navigate' ? await c.match('./index.html') : null);
      const net = fetch(req, { cache: 'no-store' })
        .then((res) => { if (res && res.ok) c.put(req, res.clone()).catch(() => {}); return res; })
        .catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      const res = await net;
      return res || (await c.match('./index.html')) || Response.error();
    })());
    return;
  }

  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    const c = await caches.open(CACHE);
    c.put(req, res.clone()).catch(() => {});
    return res;
  })());
});
