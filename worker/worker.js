const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);

    if (url.pathname === '/listings' && request.method === 'GET') {
      const raw = await env.shatak.get('listings');
      return new Response(raw || JSON.stringify({ listings: [], updatedAt: 0 }), {
        headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=15' },
      });
    }

    if (url.pathname === '/publish' && request.method === 'POST') {
      let body = null;
      try { body = await request.json(); } catch (e) { body = null; }
      const pin = body && String(body.pin || '');
      const good = env.ADMIN_PIN && pin && pin === env.ADMIN_PIN;
      if (!good) return json({ ok: false, error: 'pin' }, 401);
      const listings = Array.isArray(body.listings) ? body.listings.slice(0, 500) : [];
      await env.shatak.put('listings', JSON.stringify({ listings: listings, updatedAt: Date.now() }));
      return json({ ok: true, count: listings.length });
    }

    return new Response('shatak', { headers: CORS });
  },
};
