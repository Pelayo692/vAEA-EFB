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
// Enlace Durable Object: LIVE → clase Live (SQLite, plan gratuito); migración v1 new_sqlite_classes ["Live"]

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
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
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

// ---------- Telemetría en vivo (relé) ----------
// AEA Connect (en el PC del simulador) envía la posición con un código de emparejamiento; la EFB de cualquier
// dispositivo la recibe con el token de vAMSYS del piloto. El código solo permite ESCRIBIR la posición de ese piloto;
// leerla exige su sesión de vAMSYS. La posición vive en un Durable Object (memoria), no en KV, para no gastar escrituras.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z2-9]{5}-[A-Z2-9]{5}$/;
const MAX_LIVE_BODY = 2000;
const STALE_MS = 15000;      // sin datos desde hace más: la EFB marca "sin señal"
const NEW_FLIGHT_GAP = 20 * 60 * 1000; // un hueco así sin datos empieza un rastro nuevo
const TRAIL_MAX = 6000;

export function makeCode(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const b = rand(10);
  const ch = Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]);
  return `${ch.slice(0, 5).join('')}-${ch.slice(5).join('')}`;
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Deja solo los campos de telemetría esperados. Devuelve null si no hay posición válida. */
export function cleanLive(m) {
  const lat = num(m?.lat, -90, 90), lon = num(m?.lon, -180, 180);
  if (lat === null || lon === null) return null;
  return {
    lat, lon,
    alt_ft: num(m.alt_ft, -2000, 100000), gs_kt: num(m.gs_kt, 0, 3000), hdg_deg: num(m.hdg_deg, 0, 360),
    vs_fpm: num(m.vs_fpm, -30000, 30000), fuel_kg: num(m.fuel_kg, 0, 1_000_000), on_ground: m.on_ground === true,
  };
}

// ---------- Ground (equipos del Zibo desde la EFB del móvil) ----------
// El plugin de X-Plane sube su estado cada 1-10 s con el código de emparejamiento y recibe en la respuesta las órdenes
// pendientes. La EFB (con la sesión de vAMSYS) lee el estado y encola órdenes. Todo vive en memoria del Durable Object.
const MAX_GROUND_BODY = 4000;
const GROUND_STALE_MS = 8000;      // sin estado desde hace más: el plugin se da por desconectado
const WATCH_MS = 20000;            // la EFB ha mirado hace menos: el plugin sube el estado cada segundo
const CMD_TTL_MS = 25000;
const GROUND_ACTIONS = ['catering', 'board', 'board_stop', 'uplink', 'gpu', 'chocks', 'stairs', 'asu', 'fuel_truck', 'pb_planner', 'pb_start', 'pb_disconnect', 'pb_reconnect', 'pb_stop', 'door_open', 'door_close', 'fuel'];
const GROUND_DOORS = ['L1', 'R1', 'L2', 'R2', 'FwdCargo', 'AftCargo'];

/** Orden válida o null. */
export function cleanCmd(m) {
  if (!m || !GROUND_ACTIONS.includes(m.a)) return null;
  if (m.a === 'door_open' || m.a === 'door_close') return GROUND_DOORS.includes(m.door) ? { a: m.a, door: m.door } : null;
  if (m.a === 'catering') return { a: 'catering', speed: ['real', 'fast', 'instant'].includes(m.speed) ? m.speed : 'real' };
  if (m.a === 'uplink') return typeof m.user === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(m.user) ? { a: 'uplink', user: m.user } : null;
  if (m.a === 'board') {
    const pax = m.pax == null ? null : num(m.pax, 0, 400), cargo = m.cargo == null ? null : num(m.cargo, 0, 20000);
    if ((m.pax != null && pax === null) || (m.cargo != null && cargo === null)) return null;
    return { a: 'board', what: ['pax', 'cargo', 'all'].includes(m.what) ? m.what : 'all', speed: ['real', 'fast', 'instant'].includes(m.speed) ? m.speed : 'real', ...(pax !== null ? { pax: Math.round(m.pax) } : {}), ...(cargo !== null ? { cargo: Math.round(m.cargo) } : {}) };
  }
  if (m.a === 'fuel') return num(m.kg, 0, 20800) === null ? null : { a: 'fuel', kg: Math.round(m.kg) };
  return { a: m.a };
}

export class Live {
  constructor(state) { this.state = state; this.last = null; this.at = 0; this.trail = null; this.savedAt = 0; this.offAt = null; this.onAt = null; }
  async load() {
    if (this.trail !== null) return;
    this.trail = (await this.state.storage.get('trail')) || [];
    const m = (await this.state.storage.get('meta')) || {};
    this.offAt = m.offAt ?? null; this.onAt = m.onAt ?? null; this.at = m.at ?? 0;
  }
  async ground(req) {
    const now = Date.now();
    this.cmds = (this.cmds || []).filter((c) => now - c.at < CMD_TTL_MS);
    if (req.method === 'PUT') {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return new Response('bad', { status: 400 });
      this.g = body; this.gAt = now;
      const cmds = this.cmds.map((c) => c.cmd); this.cmds = [];
      return new Response(JSON.stringify({ cmds, watch: now - (this.watchAt || 0) < WATCH_MS }), { headers: { 'Content-Type': 'application/json' } });
    }
    if (req.method === 'POST') {
      const cmd = cleanCmd(await req.json().catch(() => null));
      if (!cmd) return new Response('bad', { status: 400 });
      this.watchAt = now;
      if (this.cmds.length < 12) this.cmds.push({ cmd, at: now });
      return new Response('ok');
    }
    this.watchAt = now;
    const age = this.g ? now - this.gAt : null;
    return new Response(JSON.stringify({ online: age !== null && age < GROUND_STALE_MS, age, data: this.g || null }), { headers: { 'Content-Type': 'application/json' } });
  }
  async fetch(req) {
    if (new URL(req.url).pathname === '/ground') return this.ground(req);
    await this.load();
    if (req.method === 'PUT') {
      const now = Date.now();
      const d = cleanLive(await req.json().catch(() => null));
      if (!d) return new Response('bad', { status: 400 });
      if (now - this.at > NEW_FLIGHT_GAP) { this.trail = []; this.offAt = null; this.onAt = null; }
      this.last = d; this.at = now;
      // Despegue y toma de tierra, para que el tiempo de vuelo sea correcto aunque abras la EFB a mitad de vuelo.
      if (!d.on_ground && (d.gs_kt ?? 0) > 40) { if (this.offAt === null) this.offAt = now; this.onAt = null; }
      else if (d.on_ground && this.offAt !== null && this.onAt === null) this.onAt = now;
      const t = this.trail, p = t[t.length - 1], alt = d.alt_ft ?? 0;
      const far = !p || Math.hypot((d.lat - p[0]) * 60, (d.lon - p[1]) * 60 * Math.cos((d.lat * Math.PI) / 180)) >= 0.15 || Math.abs(alt - p[2]) >= 150;
      if (far) { t.push([Math.round(d.lat * 1e5) / 1e5, Math.round(d.lon * 1e5) / 1e5, Math.round(alt)]); if (t.length > TRAIL_MAX) this.trail = t.filter((_, i) => i % 2 === 0 || i === t.length - 1); }
      if (now - this.savedAt > 60000) { this.savedAt = now; await this.state.storage.put('trail', this.trail); await this.state.storage.put('meta', { offAt: this.offAt, onAt: this.onAt, at: this.at }); }
      return new Response('ok');
    }
    const age = this.last ? Date.now() - this.at : null;
    const withTrail = new URL(req.url).searchParams.get('trail') === '1';
    return new Response(JSON.stringify({ live: age !== null && age < STALE_MS, age, data: this.last, offAt: this.offAt, onAt: this.onAt, ...(withTrail ? { trail: this.trail } : {}) }), { headers: { 'Content-Type': 'application/json' } });
  }
}

async function sha(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}
const liveStub = async (env, code) => env.LIVE.get(env.LIVE.idFromName(await sha(code)));

// Quién es cada token, recordado unos minutos: la EFB consulta cada pocos segundos y no hay que preguntar a vAMSYS cada vez
// (con tanta consulta vAMSYS puede limitar o rechazar la petición y el piloto acabaría teniendo que entrar de nuevo).
const WHO_TTL = 5 * 60_000;
const whoCache = new Map();
export const clearWhoCache = () => whoCache.clear(); // para las pruebas

/** Quién es el piloto del token (vAMSYS). Devuelve { key } o { error, status }. */
async function whoIs(req, env) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer .{10,}/.test(auth)) return { error: 'auth', status: 401 };
  const ck = await sha(auth);
  const hit = whoCache.get(ck);
  if (hit && Date.now() - hit.at < WHO_TTL) return hit.res;
  let profile;
  try {
    const r = await fetch(`${env.VAMSYS_API || 'https://vamsys.io/api/v3/pilot'}/profile`, { headers: { Authorization: auth, Accept: 'application/json' } });
    // Solo un 401/403 de vAMSYS significa «sesión no válida»; un límite de uso (429) o un fallo suyo (5xx) no.
    if (r.status === 401 || r.status === 403) return { error: 'auth', status: 401 };
    if (!r.ok) return { error: 'upstream', status: 502 };
    profile = (await r.json())?.data;
  } catch { return { error: 'upstream', status: 502 }; }
  if (!profile?.id) return { error: 'auth', status: 401 };
  if (env.AIRLINE_ID && String(profile.airline_id) !== String(env.AIRLINE_ID)) return { error: 'airline', status: 403 };
  const res = { key: `pilot:${profile.airline_id ?? 0}:${profile.id}` };
  if (whoCache.size > 200) whoCache.clear();
  whoCache.set(ck, { at: Date.now(), res });
  return res;
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    // AEA Connect (programa de Windows, sin origen web) envía su posición con el código de emparejamiento.
    if (path === '/live' && req.method === 'PUT') {
      const code = (req.headers.get('X-Pair') || '').toUpperCase();
      if (!CODE_RE.test(code)) return json({ error: 'code' }, 400, {});
      const text = await req.text();
      if (text.length > MAX_LIVE_BODY) return json({ error: 'too_large' }, 413, {});
      const owner = await env.PREFS.get(`code:${code}`, { cacheTtl: 60 });
      if (!owner) return json({ error: 'unknown_code' }, 403, {});
      const stub = await liveStub(env, code);
      const r = await stub.fetch('https://live/', { method: 'PUT', body: text });
      return json({ ok: r.ok }, r.ok ? 200 : 400, {});
    }

    if (path === '/ground' && req.method === 'PUT') {
      const code = (req.headers.get('X-Pair') || '').toUpperCase();
      if (!CODE_RE.test(code)) return json({ error: 'code' }, 400, {});
      const text = await req.text();
      if (text.length > MAX_GROUND_BODY) return json({ error: 'too_large' }, 413, {});
      const owner = await env.PREFS.get(`code:${code}`, { cacheTtl: 60 });
      if (!owner) return json({ error: 'unknown_code' }, 403, {});
      const stub = await liveStub(env, code);
      const r = await stub.fetch('https://live/ground', { method: 'PUT', body: text });
      return new Response(await r.text(), { status: r.ok ? 200 : 400, headers: { 'Content-Type': 'application/json' } });
    }

    const cors = corsFor(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors || {} });
    if (!cors) return json({ error: 'origin' }, 403, {});
    if (!['/prefs', '/pair', '/live', '/ground'].includes(path)) return json({ error: 'not_found' }, 404, cors);

    const who = await whoIs(req, env);
    if (who.error) return json({ error: who.error }, who.status, cors);
    const key = who.key;

    if (path === '/pair') {
      // GET: el código actual (se crea el primero si no hay). POST: genera uno nuevo e invalida el anterior.
      let code = await env.PREFS.get(`pair:${key}`);
      if (req.method === 'POST' || !code) {
        if (code) await env.PREFS.delete(`code:${code}`);
        code = makeCode();
        await env.PREFS.put(`pair:${key}`, code);
        await env.PREFS.put(`code:${code}`, key);
      }
      return json({ code }, 200, cors);
    }

    if (path === '/live') {
      const code = await env.PREFS.get(`pair:${key}`, { cacheTtl: 60 });
      if (!code) return json({ paired: false, live: false }, 200, cors);
      const stub = await liveStub(env, code);
      const r = await stub.fetch(`https://live/${new URL(req.url).search}`);
      return new Response(await r.text(), { status: 200, headers: { 'Content-Type': 'application/json', ...cors } });
    }

    if (path === '/ground') {
      const code = await env.PREFS.get(`pair:${key}`, { cacheTtl: 60 });
      if (!code) return json({ paired: false, online: false }, 200, cors);
      const stub = await liveStub(env, code);
      if (req.method === 'POST') {
        const r = await stub.fetch('https://live/ground', { method: 'POST', body: await req.text() });
        return json({ ok: r.ok }, r.ok ? 200 : 400, cors);
      }
      const r = await stub.fetch('https://live/ground');
      return new Response(await r.text(), { status: 200, headers: { 'Content-Type': 'application/json', ...cors } });
    }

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
