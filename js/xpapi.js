// API web local de X-Plane (12.1.4 o superior): lista y lee/escribe datarefs y lanza comandos del avión cargado.
// Las lecturas de las listas van por REST (petición simple, sin permisos extra del navegador); las escrituras y los
// comandos van por WebSocket, que no necesita preflight de CORS. Solo funciona en el ordenador del simulador.
const HTTP = 'http://localhost:8086';
const WS = 'ws://localhost:8086/api/v3';

async function getJson(path, ms = 15000) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`${HTTP}${path}`, { signal: ctl.signal, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_message || `HTTP ${r.status}`);
    return j;
  } finally { clearTimeout(to); }
}

/** Versión de X-Plane y de la API; lanza si no responde. */
export async function xpInfo() {
  const caps = await getJson('/api/capabilities', 4000).catch(() => null);
  const n = await getJson('/api/v3/datarefs/count', 4000);
  const c = await getJson('/api/v3/commands/count', 4000).catch(() => ({ data: null }));
  return { version: caps?.['x-plane']?.version || '', datarefs: n.data, commands: c.data };
}

/** Todos los datarefs [{ id, name, value_type }] o comandos [{ id, name, description }]. */
export async function xpList(kind) {
  const j = await getJson(`/api/v3/${kind}`);
  return Array.isArray(j.data) ? j.data : [];
}

/** Cliente WebSocket: valores en vivo, escritura y comandos. */
export function xpSocket() {
  const ws = new WebSocket(WS);
  let seq = 0, closed = false;
  const pending = new Map(), subs = new Set();
  const api = {
    ready: new Promise((res, rej) => { ws.onopen = () => res(api); ws.onerror = () => rej(new Error('ws')); }),
    onclose: null,
    /** Escucha los valores de los datarefs { id → valor } que llegan (los primeros, completos; luego solo los cambiados). */
    onValues(fn) { subs.add(fn); return () => subs.delete(fn); },
    request(type, params) {
      return new Promise((res, rej) => {
        const id = (seq += 1);
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ req_id: id, type, params }));
        setTimeout(() => { if (pending.delete(id)) rej(new Error('timeout')); }, 15000);
      });
    },
    subscribe(ids) { return api.request('dataref_subscribe_values', { datarefs: ids.map((id) => ({ id })) }); },
    unsubscribe(ids = 'all') { return api.request('dataref_unsubscribe_values', { datarefs: ids === 'all' ? 'all' : ids.map((id) => ({ id })) }); },
    set(id, value, index) { return api.request('dataref_set_values', { datarefs: [index === undefined ? { id, value } : { id, value, index }] }); },
    run(id) { return api.request('command_set_is_active', { commands: [{ id, is_active: true, duration: 0 }] }); },
    close() { closed = true; try { ws.close(); } catch { /* ya cerrado */ } },
  };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'result') {
      const p = pending.get(m.req_id); if (!p) return;
      pending.delete(m.req_id);
      if (m.success) p.res(m); else p.rej(new Error(m.error_message || m.error_code || 'error'));
    } else if (m.type === 'dataref_update_values') subs.forEach((f) => { try { f(m.data || {}); } catch { /* una vista rota no debe parar a las demás */ } });
  };
  ws.onclose = () => { if (!closed && api.onclose) api.onclose(); };
  return api;
}

/** Foto de los valores de un grupo de datarefs: se suscribe, espera a que llegue todo y se da de baja. */
export async function xpSnapshot(sock, ids) {
  const snap = new Map();
  let last = 0;
  const off = sock.onValues((d) => { for (const [k, v] of Object.entries(d)) snap.set(Number(k), v); last = Date.now(); });
  try {
    for (let i = 0; i < ids.length; i += 4000) await sock.subscribe(ids.slice(i, i + 4000));
    const t0 = Date.now();
    while (Date.now() - t0 < 12000 && (snap.size < ids.length * 0.98 || Date.now() - last < 350)) await new Promise((r) => setTimeout(r, 100));
  } finally { off(); await sock.unsubscribe('all').catch(() => {}); }
  return snap;
}

export const fmtVal = (v, type) => {
  if (v === undefined || v === null) return '–';
  if (type === 'data') { try { return atob(String(v)).replace(/\0+$/, ''); } catch { return String(v); } }
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'number' && !Number.isInteger(x) ? +x.toFixed(4) : x)).join(', ');
  return typeof v === 'number' && !Number.isInteger(v) ? String(+v.toFixed(5)) : String(v);
};

/** Texto escrito → valor para el dataref según su tipo; null si no es válido. */
export function parseVal(text, type) {
  const t = String(text).trim();
  if (type === 'data') return null;
  const num = (s) => (s === '' || !Number.isFinite(Number(s)) ? NaN : Number(s));
  if (type.endsWith('_array')) { const a = t.split(/[,\s]+/).filter(Boolean).map(num); return a.length && a.every((x) => !Number.isNaN(x)) ? (type === 'int_array' ? a.map(Math.round) : a) : null; }
  const n = num(t);
  return Number.isNaN(n) ? null : type === 'int' ? Math.round(n) : n;
}
