// Conexión con el plugin de X-Plane (PI_AEAGroundTest.py): lee el estado del avión en tierra y manda órdenes.
// Dos caminos: directo al plugin (127.0.0.1, solo en el ordenador del simulador) o, desde cualquier otro dispositivo,
// a través de la nube de la EFB (el plugin sube su estado con el código de emparejamiento de AEA Connect).
import { CONFIG } from './config.js';
import { getAccessToken } from './auth.js';

const LOCAL = 'http://127.0.0.1:8765';
const cloudBase = () => String(CONFIG.sync?.url || '').replace(/\/$/, '');

export const xp = { state: null, online: false, error: null, via: null, paired: null };
const subs = new Set();
let timer = null, users = 0, busy = false, localOk = false, localTries = 0, fails = 0;
const GRACE = 5; // fallos seguidos que se aguantan (con el último estado) antes de dar la conexión por perdida

const emit = () => subs.forEach((f) => { try { f(xp); } catch { /* una vista rota no debe parar a las demás */ } });

async function getJson(url, init = {}, ms = 2500) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(to); }
}

async function pollLocal() {
  const s = await getJson(`${LOCAL}/state`, {}, 3500);
  xp.state = s; xp.online = !!s.ok; xp.via = 'local'; xp.error = null; xp.paired = true;
  localOk = true;
}

async function pollCloud() {
  const token = await getAccessToken();
  if (!token) throw new Error('sin sesión');
  const r = await getJson(`${cloudBase()}/ground`, { headers: { Authorization: `Bearer ${token}` } }, 5000);
  xp.paired = r.paired !== false;
  xp.state = r.data || null; xp.online = !!(r.online && r.data?.ok); xp.via = 'cloud'; xp.error = xp.paired ? null : 'unpaired';
}

async function poll() {
  if (busy || (typeof document !== 'undefined' && document.hidden)) return;
  busy = true;
  try {
    // En el propio ordenador se prefiere el camino directo. Si falla, se prueba la nube (y se reintenta lo local cada pocos ciclos).
    if (localOk || localTries % 5 === 0) {
      try { await pollLocal(); } catch { localOk = false; await pollCloud(); }
    } else await pollCloud();
    localTries += 1; fails = 0;
  } catch (e) {
    // Un fallo suelto (el simulador va justo, la red parpadea) no debe bloquear la pantalla: se conserva el último estado.
    fails += 1;
    xp.error = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'error');
    if (fails >= GRACE || !xp.state) { xp.online = false; xp.state = null; }
  } finally { busy = false; }
  emit();
}

/** Empieza a consultar el plugin mientras haya alguna vista que lo use. Devuelve la función para dejar de hacerlo. */
export function watchXPlane(fn) {
  subs.add(fn); users += 1;
  if (!timer) { localTries = 0; poll(); timer = setInterval(poll, 1500); }
  fn(xp);
  return () => { subs.delete(fn); users -= 1; if (users <= 0 && timer) { clearInterval(timer); timer = null; } };
}

/** Manda una orden al plugin. Devuelve true si la aceptó. */
export async function sendXPlane(msg) {
  const again = () => { setTimeout(poll, 600); setTimeout(poll, 2000); };
  try {
    if (xp.via === 'local') {
      const r = await fetch(`${LOCAL}/do`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(msg) });
      again(); return r.ok;
    }
    const token = await getAccessToken();
    if (!token) return false;
    const r = await fetch(`${cloudBase()}/ground`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(msg) });
    again(); return r.ok;
  } catch { return false; }
}
