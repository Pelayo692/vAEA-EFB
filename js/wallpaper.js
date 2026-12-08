// Fondo de pantalla de la pantalla de inicio: un degradado de la lista o una foto del propio piloto.
// La foto se reduce y se guarda solo en este dispositivo (localStorage).
const KEY = 'efb.wallpaper';

export const PRESETS = [
  ['aea', 'Azul AEA', 'radial-gradient(110% 80% at 18% 0%, #3d7bf0 0%, rgba(61,123,240,0) 58%), linear-gradient(165deg, #12275a 0%, #0a1530 55%, #060c1c 100%)'],
  ['noche', 'Noche', 'radial-gradient(90% 60% at 80% 100%, #26407a 0%, rgba(38,64,122,0) 60%), linear-gradient(180deg, #060a16 0%, #0b1226 100%)'],
  ['amanecer', 'Amanecer', 'radial-gradient(120% 70% at 50% 100%, #ffb36b 0%, rgba(255,179,107,0) 62%), linear-gradient(180deg, #1c2f66 0%, #5b6fb0 55%, #f1a77a 100%)'],
  ['cielo', 'Cielo', 'radial-gradient(100% 70% at 20% 0%, #ffffff 0%, rgba(255,255,255,0) 55%), linear-gradient(180deg, #4f9bf0 0%, #9cc9f7 100%)'],
  ['grafito', 'Grafito', 'linear-gradient(160deg, #2a313d 0%, #12161d 100%)'],
];

const subs = new Set();
let cache;

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export function getWallpaper() {
  if (cache === undefined) cache = read() || { kind: 'preset', id: 'aea' };
  return cache;
}

/** Valor para la propiedad CSS `background`. */
export function wallpaperCss(w = getWallpaper()) {
  if (w.kind === 'image' && w.data) return `linear-gradient(rgba(4,9,22,.18), rgba(4,9,22,.38)), url("${w.data}") center / cover no-repeat`;
  const p = PRESETS.find((x) => x[0] === w.id) || PRESETS[0];
  return p[2];
}

function commit(w) {
  cache = w;
  let saved = true;
  try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { saved = false; }
  subs.forEach((fn) => fn(w));
  return saved;
}

export function setPreset(id) { return commit({ kind: 'preset', id }); }
export function clearWallpaper() { return commit({ kind: 'preset', id: 'aea' }); }
/** Aplica un fondo recibido de la nube (ya viene reducido). */
export function importWallpaper(w) { if (w && (w.kind === 'preset' || (w.kind === 'image' && typeof w.data === 'string'))) commit(w.kind === 'image' ? { kind: 'image', data: w.data } : { kind: 'preset', id: String(w.id || 'aea') }); }
export function onWallpaper(fn) { subs.add(fn); return () => subs.delete(fn); }

/** Reduce la foto (lado largo 1920 px, JPEG) para que quepa en el almacenamiento del navegador. */
export async function setImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Elige un archivo de imagen (JPG, PNG o WebP).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('No se pudo leer esa imagen.')); i.src = url; });
    const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    let data = c.toDataURL('image/jpeg', 0.85);
    if (data.length > 2_500_000) data = c.toDataURL('image/jpeg', 0.6);
    const saved = commit({ kind: 'image', data });
    return { saved };
  } finally {
    URL.revokeObjectURL(url);
  }
}
