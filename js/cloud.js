// Preferencias del piloto en la nube: foto de perfil, fondo, idioma, tema y demás ajustes siguen al piloto
// en cualquier navegador o dispositivo. Se identifica con su sesión de vAMSYS (el servicio de worker/ la
// comprueba). Gana siempre el cambio más reciente. Si el servicio no está configurado o no responde, no pasa nada:
// todo sigue guardándose en este dispositivo.
import { CONFIG } from './config.js';
import { store } from './store.js';
import { getAccessToken } from './auth.js';
import { getWallpaper, importWallpaper, onWallpaper } from './wallpaper.js';
import { getAvatar, importAvatar, onAvatar } from './avatar.js';

const META = 'efb.syncMeta';
export const SYNCED_SETTINGS = ['lang', 'theme', 'weight', 'pressure', 'simbriefUser', 'landingN', 'mapFollow', 'mapNight'];

const readMeta = () => { try { return JSON.parse(localStorage.getItem(META) || '{}'); } catch { return {}; } };
const writeMeta = (m) => { try { localStorage.setItem(META, JSON.stringify(m)); } catch { /* sin almacenamiento */ } };

let started = false, applying = false, timer = null, offs = [], lastPull = 0, lastSig = '';

const signature = () => JSON.stringify([SYNCED_SETTINGS.map((k) => store.get().settings[k]), getWallpaper(), getAvatar()]);

function bundle(updated) {
  const settings = {};
  for (const k of SYNCED_SETTINGS) settings[k] = store.get().settings[k];
  return { v: 1, updated, settings, wallpaper: getWallpaper(), avatar: getAvatar() };
}

async function call(method, body) {
  const token = await getAccessToken();
  if (!token) return null;
  const res = await fetch(`${CONFIG.sync.url.replace(/\/$/, '')}/prefs`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`sync ${res.status}`);
  return res.json();
}

async function push() {
  timer = null;
  const meta = readMeta();
  try { await call('PUT', bundle(meta.updated || Date.now())); } catch { /* sin conexión: se reintenta con el próximo cambio */ }
}

function dirty() {
  if (applying) return;
  const sig = signature();
  if (sig === lastSig) return;
  lastSig = sig;
  writeMeta({ updated: Date.now() });
  clearTimeout(timer);
  timer = setTimeout(push, 1500);
}

function apply(remote) {
  applying = true;
  const reloadForLang = remote.settings?.lang && remote.settings.lang !== store.get().settings.lang;
  try {
    const patch = {};
    for (const k of SYNCED_SETTINGS) if (remote.settings && k in remote.settings) patch[k] = remote.settings[k];
    store.setSettings(patch);
    if (remote.wallpaper) importWallpaper(remote.wallpaper);
    importAvatar(remote.avatar || '');
    writeMeta({ updated: remote.updated });
    lastSig = signature();
  } finally { applying = false; }
  if (reloadForLang) { try { store.flush?.(); } catch { /* nada */ } setTimeout(() => location.reload(), 200); }
}

/** Descarga lo guardado y lo aplica si es más reciente; si lo local es más reciente, lo sube. */
export async function pull() {
  lastPull = Date.now();
  try {
    const remote = await call('GET');
    const local = readMeta().updated || 0;
    if (remote && remote.updated && remote.updated > local) apply(remote);
    else if (!remote || !remote.updated || local > remote.updated) { clearTimeout(timer); await push(); }
  } catch { /* sin servicio o sin conexión */ }
}

export async function startCloudSync() {
  if (started || !CONFIG.sync?.url || store.get().demo) return;
  started = true;
  await pull();
  lastSig = signature();
  offs.push(store.subscribe((_s, keys) => { if (keys.includes('settings')) dirty(); }), onWallpaper(dirty), onAvatar(dirty));
  const onVis = () => { if (document.visibilityState === 'visible' && Date.now() - lastPull > 30000) pull(); };
  document.addEventListener('visibilitychange', onVis);
  offs.push(() => document.removeEventListener('visibilitychange', onVis));
}

export function stopCloudSync() {
  clearTimeout(timer); offs.forEach((f) => f()); offs = []; started = false;
}
