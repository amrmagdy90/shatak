// شقتك service worker.
// The app shell (index.html, app.js, app.css) is network-first so a deploy is
// visible on the next load; hashed assets are cache-first so it stays fast.
// The تحديث button deletes these caches and reloads, which forces a clean fetch.
const CACHE = 'shatak-v20';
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
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        const c = await caches.open(CACHE);
        c.put(req, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        const hit = await caches.match(req);
        return hit || (await caches.match('./index.html')) || Response.error();
      }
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
