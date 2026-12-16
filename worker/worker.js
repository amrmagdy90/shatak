// shatak-api worker
// Admin auth: the PIN lives either in the ADMIN_PIN secret (first run) or, once the
// admin changes it from the app, as a salted PBKDF2 hash in KV — never in the bundle.
// Public surface: GET /listings, GET /contact (public fields only).
// Admin surface (all PIN-checked, rate-limited): POST /auth, POST /admin/pin,
// POST /admin/contact, POST /listings, DELETE /listings/:id, legacy POST /publish.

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

const KEY_LIST = 'listings';
const KEY_PIN = 'admin:pin';
const KEY_CONTACT = 'site:contact';
const MAX_LISTINGS = 500;
const FAIL_LIMIT = 20;
const FAIL_WINDOW = 600;
const PIN_ITER = 60000;

const DEFAULT_CONTACT = { whatsapp: '201282642152', name: 'أستاذ عمرو', tagline: '' };

async function load(env) {
  const raw = await env.shatak.get(KEY_LIST);
  let d = null;
  try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
  if (!d || !Array.isArray(d.listings)) d = { listings: [], updatedAt: 0 };
  return d;
}

async function save(env, d) {
  d.updatedAt = Date.now();
  await env.shatak.put(KEY_LIST, JSON.stringify(d));
  return d;
}

async function contact(env) {
  const raw = await env.shatak.get(KEY_CONTACT);
  let c = null;
  try { c = raw ? JSON.parse(raw) : null; } catch (e) { c = null; }
  if (!c || typeof c !== 'object') return { ...DEFAULT_CONTACT, updatedAt: 0 };
  return {
    whatsapp: String(c.whatsapp || DEFAULT_CONTACT.whatsapp).slice(0, 20),
    name: String(c.name || DEFAULT_CONTACT.name).slice(0, 60),
    tagline: String(c.tagline || '').slice(0, 160),
    updatedAt: Number(c.updatedAt) || 0,
  };
}

// constant-time compare
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!a.length || !b.length || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function b64(buf) {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

function unb64(s) {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt, iterations: PIN_ITER, hash: 'SHA-256' },
    key,
    256
  );
  return b64(bits);
}

async function pinRecord(env) {
  const raw = await env.shatak.get(KEY_PIN);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

async function verifyPin(env, pin) {
  if (typeof pin !== 'string' || !pin) return false;
  const rec = await pinRecord(env);
  if (!rec) return same(pin, env.ADMIN_PIN);
  try {
    const got = await hashPin(pin, unb64(rec.salt));
    return same(got, rec.hash);
  } catch (e) {
    return false;
  }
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

    // public contact block — whitelisted fields only
    if (url.pathname === '/contact' && request.method === 'GET') {
      const c = await contact(env);
      return new Response(JSON.stringify(c), {
        headers: {
          ...CORS,
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=10',
        },
      });
    }

    if (request.method === 'POST' || request.method === 'DELETE') {
      if (await tooMany(env, ip)) return json({ ok: false, error: 'rate' }, 429);
      const body = request.method === 'POST' ? await readBody(request) : null;
      const pin = pinFrom(request, body);
      if (!(await verifyPin(env, pin))) {
        await noteFail(env, ip);
        return json({ ok: false, error: 'pin' }, 401);
      }

      // check a PIN; returns the live contact block so a login also refreshes it
      if (url.pathname === '/auth' && request.method === 'POST') {
        return json({ ok: true, contact: await contact(env) });
      }

      // change the PIN from inside the app: current PIN + new PIN
      if (url.pathname === '/admin/pin' && request.method === 'POST') {
        const next = String((body && body.newPin) || '').trim();
        if (!/^[0-9]{4,12}$/.test(next)) return json({ ok: false, error: 'weak' }, 400);
        if (same(next, pin)) return json({ ok: false, error: 'same' }, 400);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPin(next, salt);
        const ver = Date.now();
        await env.shatak.put(
          KEY_PIN,
          JSON.stringify({ salt: b64(salt), hash, ver, at: ver, iter: PIN_ITER })
        );
        return json({ ok: true, pinVersion: ver });
      }

      // contact details the app and the site read live
      if (url.pathname === '/admin/contact' && request.method === 'POST') {
        const cur = await contact(env);
        const wa = String((body && body.whatsapp) || '').replace(/[^0-9]/g, '');
        const name = String((body && body.name) || '').trim();
        const tagline = String((body && body.tagline) || '').trim();
        if (wa && (wa.length < 8 || wa.length > 15)) return json({ ok: false, error: 'whatsapp' }, 400);
        if (name && name.length > 40) return json({ ok: false, error: 'name' }, 400);
        if (tagline.length > 120) return json({ ok: false, error: 'tagline' }, 400);
        const next = {
          whatsapp: wa || cur.whatsapp,
          name: name || cur.name,
          tagline: tagline,
          updatedAt: Date.now(),
        };
        await env.shatak.put(KEY_CONTACT, JSON.stringify(next));
        return json({ ok: true, contact: next });
      }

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
        await save(env, { listings: cleaned, updatedAt: 0 });
        return json({ ok: true, count: cleaned.length });
      }
    }

    return new Response('shatak', { headers: CORS });
  },
};
