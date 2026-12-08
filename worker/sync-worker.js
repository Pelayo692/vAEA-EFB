// Servicio de preferencias de la EFB (Cloudflare Worker + KV).
// Guarda la foto de perfil, el fondo y los ajustes de cada piloto para que le sigan a cualquier navegador.
// El piloto se identifica con su token de vAMSYS: el Worker se lo pregunta a vAMSYS (/profile) en cada petición,
// así nadie puede leer ni escribir las preferencias de otro.
//
// Variables del Worker:
//   ALLOWED_ORIGIN  Dirección de la EFB, p. ej. https://efb.tudominio.com  (varias separadas por comas)
//   AIRLINE_ID      (opcional) id de tu aerolínea en vAMSYS; si se pone, solo entran pilotos de ella
//   VAMSYS_API      (opcional) por defecto https://vamsys.io/api/v3/pilot
// Enlace KV: PREFS

const MAX_BODY = 6_000_000;      // bytes
const MAX_WALLPAPER = 4_000_000; // caracteres del data URL
const MAX_AVATAR = 300_000;
const SETTINGS = { lang: ['es', 'en'], theme: ['auto', 'night', 'day'], weight: ['kg', 'lb'], pressure: ['hpa', 'inhg'], landingN: ['5', '10', '20', 'all'] };
const FREE_TEXT = ['simbriefUser'];
const BOOLS = ['mapFollow', 'mapNight'];

const json = (obj, status, cors) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });

function corsFor(req, env) {
  const origin = req.headers.get('Origin') || '';
  const ok = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
  if (!ok.includes(origin)) return null;
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}

/** Deja solo lo esperado y con el formato esperado. */
export function clean(input) {
  const out = { v: 1, updated: Number.isFinite(input?.updated) ? Math.floor(input.updated) : Date.now(), settings: {} };
  const s = input?.settings || {};
  for (const [k, allowed] of Object.entries(SETTINGS)) if (allowed.includes(s[k])) out.settings[k] = s[k];
  for (const k of FREE_TEXT) if (typeof s[k] === 'string' && s[k].length <= 80) out.settings[k] = s[k];
  for (const k of BOOLS) if (typeof s[k] === 'boolean') out.settings[k] = s[k];
  const w = input?.wallpaper;
  if (w?.kind === 'preset' && typeof w.id === 'string' && w.id.length <= 30) out.wallpaper = { kind: 'preset', id: w.id };
  else if (w?.kind === 'image' && typeof w.data === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(w.data) && w.data.length <= MAX_WALLPAPER) out.wallpaper = { kind: 'image', data: w.data };
  out.avatar = typeof input?.avatar === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(input.avatar) && input.avatar.length <= MAX_AVATAR ? input.avatar : '';
  return out;
}

export default {
  async fetch(req, env) {
    const cors = corsFor(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors || {} });
    if (!cors) return json({ error: 'origin' }, 403, {});
    if (new URL(req.url).pathname !== '/prefs') return json({ error: 'not_found' }, 404, cors);

    const auth = req.headers.get('Authorization') || '';
    if (!/^Bearer .{10,}/.test(auth)) return json({ error: 'auth' }, 401, cors);
    let profile;
    try {
      const r = await fetch(`${env.VAMSYS_API || 'https://vamsys.io/api/v3/pilot'}/profile`, { headers: { Authorization: auth, Accept: 'application/json' } });
      if (!r.ok) return json({ error: 'auth' }, 401, cors);
      profile = (await r.json())?.data;
    } catch { return json({ error: 'upstream' }, 502, cors); }
    if (!profile?.id) return json({ error: 'auth' }, 401, cors);
    if (env.AIRLINE_ID && String(profile.airline_id) !== String(env.AIRLINE_ID)) return json({ error: 'airline' }, 403, cors);
    const key = `pilot:${profile.airline_id ?? 0}:${profile.id}`;

    if (req.method === 'GET') {
      const raw = await env.PREFS.get(key);
      return json(raw ? JSON.parse(raw) : {}, 200, cors);
    }
    if (req.method === 'PUT') {
      const text = await req.text();
      if (text.length > MAX_BODY) return json({ error: 'too_large' }, 413, cors);
      let body;
      try { body = JSON.parse(text); } catch { return json({ error: 'json' }, 400, cors); }
      const value = clean(body);
      await env.PREFS.put(key, JSON.stringify(value));
      return json({ ok: true, updated: value.updated }, 200, cors);
    }
    return json({ error: 'method' }, 405, cors);
  },
};
