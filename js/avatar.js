// Foto de perfil del piloto: se reduce a un cuadrado pequeño y se guarda solo en este dispositivo.
import { h } from './util.js';

const KEY = 'efb.avatar';
const subs = new Set();
let cache;

const read = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export function getAvatar() { if (cache === undefined) cache = read(); return cache; }
export function onAvatar(fn) { subs.add(fn); return () => subs.delete(fn); }
function commit(data) {
  cache = data;
  try { if (data) localStorage.setItem(KEY, data); else localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
  subs.forEach((fn) => fn(data));
}
/** Aplica una foto recibida de la nube. */
export function importAvatar(data) { commit(typeof data === 'string' && data.startsWith('data:image/') ? data : ''); }
export function clearAvatar() { commit(''); }

/** Recorta la foto al centro, 320×320 px, JPEG. */
export async function setAvatar(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Elige un archivo de imagen (JPG, PNG o WebP).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('No se pudo leer esa imagen.')); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas'); c.width = c.height = 320;
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
    commit(c.toDataURL('image/jpeg', 0.88));
  } finally { URL.revokeObjectURL(url); }
}

export const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** Círculo con la foto o, si no hay, con las iniciales. Se actualiza solo al cambiar la foto. */
export function avatarEl(name, cls = '') {
  const el = h('span', { class: `avatar ${cls}`, 'aria-hidden': 'true' });
  const paint = () => {
    const d = getAvatar();
    el.style.backgroundImage = d ? `url("${d}")` : '';
    el.textContent = d ? '' : initials(name());
    el.classList.toggle('has-photo', !!d);
  };
  paint();
  const off = onAvatar(paint);
  el._off = off; el.repaint = paint;
  return el;
}
