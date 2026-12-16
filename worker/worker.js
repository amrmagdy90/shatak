// shatak-api worker
// Admin auth: PIN lives ONLY in the Worker secret ADMIN_PIN (never in the public bundle).
// Writes are per-listing (POST /listings, DELETE /listings/:id). /publish is kept for
// older builds but authenticated and rate-limited the same way.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,x-admin-pin',
  'Access-Control-Max-Age': '86400',
};

const json = (o, s) =>
  new Response(JSON.stringify(o), {
    status: s || 200,
    headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' },
  });

const KEY = 'listings';
const MAX_LISTINGS = 500;
const FAIL_LIMIT = 20;      // failed admin attempts per IP per window
const FAIL_WINDOW = 600;    // seconds

async function load(env) {
  const raw = await env.shatak.get(KEY);
  let d = null;
  try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
  if (!d || !Array.isArray(d.listings)) d = { listings: [], updatedAt: 0 };
  return d;
}

async function save(env, d) {
  d.updatedAt = Date.now();
  await env.shatak.put(KEY, JSON.stringify(d));
  return d;
}

// constant-time compare
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!a.length || !b.length || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function ipOf(request) {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

async function tooMany(env, ip) {
  const n = Number(await env.shatak.get('rl:' + ip)) || 0;
  return n >= FAIL_LIMIT;
}

async function noteFail(env, ip) {
  const n = (Number(await env.shatak.get('rl:' + ip)) || 0) + 1;
  await env.shatak.put('rl:' + ip, String(n), { expirationTtl: FAIL_WINDOW });
}

function clean(l) {
  if (!l || typeof l !== 'object') return null;
  const id = String(l.id || '').trim();
  if (!id || id.length > 64) return null;
  const out = {
    id,
    title: String(l.title || '').slice(0, 200),
    type: String(l.type || '').slice(0, 40),
    deal: String(l.deal || '').slice(0, 20),
    gov: String(l.gov || '').slice(0, 60),
    city: String(l.city || '').slice(0, 60),
    area: String(l.area || '').slice(0, 60),
    price: Number(l.price) || 0,
    size: Number(l.size) || 0,
    rooms: Number(l.rooms) || 0,
    baths: Number(l.baths) || 0,
    floor: Number(l.floor) || 0,
    finish: String(l.finish || '').slice(0, 60),
    ready: !!l.ready,
    elevator: !!l.elevator,
    garage: !!l.garage,
    photos: Array.isArray(l.photos) ? l.photos.slice(0, 12).map((p) => String(p).slice(0, 300)) : [],
    featured: !!l.featured,
    status: String(l.status || 'published').slice(0, 20),
    views: Number(l.views) || 0,
    createdAt: Number(l.createdAt) || Date.now(),
    desc: String(l.desc || '').slice(0, 2000),
    features: Array.isArray(l.features) ? l.features.slice(0, 20).map((f) => String(f).slice(0, 60)) : [],
  };
  // consent metadata (owner-verified listings); never holds the owner's phone
  if (l.verifiedAt) out.verifiedAt = Number(l.verifiedAt) || 0;
  if (l.consentAt) out.consentAt = Number(l.consentAt) || 0;
  return out;
}

async function readBody(request) {
  try { return await request.json(); } catch (e) { return null; }
}

function pinFrom(request, body) {
  const h = request.headers.get('x-admin-pin');
  if (h) return String(h);
  if (body && body.pin != null) return String(body.pin);
  const u = new URL(request.url);
  return String(u.searchParams.get('pin') || '');
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const ip = ipOf(request);

    if (url.pathname === '/listings' && request.method === 'GET') {
      const d = await load(env);
      return new Response(JSON.stringify({ listings: d.listings, updatedAt: d.updatedAt || 0 }), {
        headers: {
          ...CORS,
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=10',
        },
      });
    }

    // ---- admin area ----
    if (request.method === 'POST' || request.method === 'DELETE') {
      if (await tooMany(env, ip)) return json({ ok: false, error: 'rate' }, 429);
      const body = request.method === 'POST' ? await readBody(request) : null;
      const pin = pinFrom(request, body);
      if (!same(pin, env.ADMIN_PIN)) {
        await noteFail(env, ip);
        return json({ ok: false, error: 'pin' }, 401);
      }

      // check a PIN without writing anything
      if (url.pathname === '/auth' && request.method === 'POST') return json({ ok: true });

      // upsert one listing
      if (url.pathname === '/listings' && request.method === 'POST') {
        const one = clean(body && body.listing ? body.listing : body);
        if (!one) return json({ ok: false, error: 'listing' }, 400);
        const d = await load(env);
        const i = d.listings.findIndex((x) => x.id === one.id);
        if (i >= 0) d.listings[i] = one;
        else {
          if (d.listings.length >= MAX_LISTINGS) return json({ ok: false, error: 'full' }, 409);
          d.listings.unshift(one);
        }
        await save(env, d);
        return json({ ok: true, id: one.id, count: d.listings.length });
      }

      // delete one listing
      if (url.pathname.startsWith('/listings/') && request.method === 'DELETE') {
        const id = decodeURIComponent(url.pathname.slice('/listings/'.length));
        if (!id) return json({ ok: false, error: 'id' }, 400);
        const d = await load(env);
        const before = d.listings.length;
        d.listings = d.listings.filter((x) => x.id !== id);
        if (d.listings.length === before) return json({ ok: true, id, removed: 0, count: before });
        await save(env, d);
        return json({ ok: true, id, removed: 1, count: d.listings.length });
      }

      // legacy whole-list publish (old installed builds); authenticated, never used by the new app
      if (url.pathname === '/publish' && request.method === 'POST') {
        const list = Array.isArray(body && body.listings) ? body.listings.slice(0, MAX_LISTINGS) : [];
        const cleaned = list.map(clean).filter(Boolean);
        const d = { listings: cleaned, updatedAt: 0 };
        await save(env, d);
        return json({ ok: true, count: cleaned.length });
      }
    }

    return new Response('shatak', { headers: CORS });
  },
};
