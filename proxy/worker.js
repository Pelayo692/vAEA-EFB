// Proxy CORS opcional para Cloudflare Workers. Úsalo solo si el navegador bloquea alguna petición
// directa (vAMSYS, SimBrief o aviationweather.gov). Solo reenvía a hosts de la lista y solo a tu EFB.
//
// Despliegue: Cloudflare → Workers → Crear → pega este archivo → Ajustes → Variables:
//   ALLOWED_ORIGIN = https://tu-efb.ejemplo.com      (el origen EXACTO donde publicas la EFB)
// Después pon la URL del worker en js/config.js:  proxy: { url: 'https://tu-worker.workers.dev/' }
const ALLOWED_HOSTS = new Set(['vamsys.io', 'www.simbrief.com', 'aviationweather.gov']);

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || '';
    const cors = {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (!allowed || origin !== allowed) return new Response('Origen no permitido', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const target = new URL(request.url).searchParams.get('url');
    let u;
    try { u = new URL(target); } catch { return new Response('URL no válida', { status: 400, headers: cors }); }
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) return new Response('Destino no permitido', { status: 403, headers: cors });

    const headers = new Headers();
    for (const k of ['Authorization', 'Content-Type', 'Accept']) { const v = request.headers.get(k); if (v) headers.set(k, v); }
    const res = await fetch(u.toString(), { method: request.method, headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer() });
    const out = new Headers(res.headers);
    Object.entries(cors).forEach(([k, v]) => out.set(k, v));
    out.delete('set-cookie');
    return new Response(res.body, { status: res.status, headers: out });
  },
};
