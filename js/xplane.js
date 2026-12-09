// Conexión con el plugin de X-Plane (PI_AEAGroundTest.py): lee el estado del avión en tierra y manda órdenes.
// El plugin escucha solo en este ordenador (127.0.0.1) y solo acepta peticiones de la EFB.
const BASE = 'http://127.0.0.1:8765';

export const xp = { state: null, online: false, error: null };
const subs = new Set();
let timer = null, users = 0, busy = false;

const emit = () => subs.forEach((f) => { try { f(xp); } catch { /* una vista rota no debe parar a las demás */ } });

async function poll() {
  if (busy) return;
  busy = true;
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(`${BASE}/state`, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(to);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const s = await r.json();
    xp.state = s; xp.online = !!s.ok; xp.error = null;
  } catch (e) {
    xp.online = false; xp.error = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'error');
  } finally { busy = false; }
  emit();
}

/** Empieza a consultar el plugin mientras haya alguna vista que lo use. Devuelve la función para dejar de hacerlo. */
export function watchXPlane(fn) {
  subs.add(fn); users += 1;
  if (!timer) { poll(); timer = setInterval(poll, 1000); }
  fn(xp);
  return () => { subs.delete(fn); users -= 1; if (users <= 0 && timer) { clearInterval(timer); timer = null; } };
}

/** Manda una orden al plugin. Devuelve true si la aceptó. */
export async function sendXPlane(msg) {
  try {
    const r = await fetch(`${BASE}/do`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(msg) });
    setTimeout(poll, 400); setTimeout(poll, 1500);
    return r.ok;
  } catch { return false; }
}
