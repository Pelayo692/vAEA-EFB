// Utilidades pequeñas sin dependencias. El DOM se construye siempre con h() (sin innerHTML)
// para que ningún dato externo (API, METAR, nombres) pueda inyectar HTML.

const PROP_ATTRS = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'readOnly']);

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROP_ATTRS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, String(v));
  for (const k of kids.flat(Infinity)) if (k) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

const ICONS = {
  flight: 'M2 16l8-3V6a2 2 0 014 0v7l8 3v2l-8-1.5V20l2 1.5V23l-4-1-4 1v-1.5L10 20v-3.5L2 18z',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  cloud: 'M7 18a4 4 0 01-.5-7.97A5.5 5.5 0 0117 9a4.5 4.5 0 01.5 9z',
  calc: 'M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM8 7h8M8 12h2M12 12h2M16 12h0M8 16h2M12 16h2M16 16h0',
  chart: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  check: 'M4 12l5 5L20 6',
  list: 'M5 6h14M5 12h14M5 18h14M3 6h0M3 12h0M3 18h0',
  ground: 'M5 6h14a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1zM12 9v4M9.5 11.5L12 9l2.5 2.5M9 21h6',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 00-2-1.2L14.3 3h-4l-.4 2.7a7 7 0 00-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 002 1.2l.4 2.7h4l.4-2.7a7 7 0 002-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
  sun: 'M12 7a5 5 0 100 10 5 5 0 000-10zM12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  moon: 'M21 13a9 9 0 11-10-10 7 7 0 0010 10z',
  dim: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 3a9 9 0 010 18',
  refresh: 'M20 5v5h-5M4 19v-5h5M5.6 9A7 7 0 0118 7l2 3M18.4 15A7 7 0 016 17l-2-3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  copy: 'M9 9h10v12H9zM5 3h10v4M5 3v14h4',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8z',
  out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  warn: 'M12 3l10 18H2zM12 10v5M12 18h0',
  close: 'M6 6l12 12M18 6L6 18',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5h0',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  home: 'M3 11.5L12 4l9 7.5M5.5 10v10h4.5v-6h4v6h4.5V10',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  star: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 17l-5.6 3 1.3-6.2L3 9.5l6.3-.7z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h0',
  book: 'M6 3h11a2 2 0 012 2v15H7.5A1.5 1.5 0 016 18.5zM6 18.5A1.5 1.5 0 017.5 17H19M9.5 8.5c1.5-1.8 3.2-2.3 5-1.5',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  chev: 'M9 5l7 7-7 7',
  lock: 'M8 10.5V8a4 4 0 018 0v2.5M6.5 10.5h11a1 1 0 011 1V19a1 1 0 01-1 1h-11a1 1 0 01-1-1v-7.5a1 1 0 011-1z',
};

export function icon(name, size = 22) {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ico' },
    svg('path', { d: ICONS[name] || ICONS.info }));
}

/** Primer valor definido entre varias rutas ('a.b.c') de un objeto. */
export function pick(obj, paths, fallback = null) {
  for (const p of paths) {
    let cur = obj;
    for (const key of p.split('.')) {
      if (cur === null || cur === undefined) { cur = undefined; break; }
      cur = cur[key];
    }
    if (cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return fallback;
}

/** Número tolerante: "0365" → 365, "" → null. */
export function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

/** XML→JSON devuelve objeto único o array: normaliza siempre a array. */
export const arr = (v) => (v === null || v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]);

/** Fecha desde epoch (s) o ISO → ms, o null. */
export function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' || /^\d{9,10}$/.test(String(v))) return Number(v) * 1000;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function fmtClock(ms, { utc = false, seconds = false } = {}) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  const hh = utc ? d.getUTCHours() : d.getHours();
  const mm = utc ? d.getUTCMinutes() : d.getMinutes();
  const ss = utc ? d.getUTCSeconds() : d.getSeconds();
  return `${p(hh)}:${p(mm)}${seconds ? ':' + p(ss) : ''}`;
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function icaoOk(s) { return /^[A-Z0-9]{4}$/.test(String(s || '').trim().toUpperCase()); }

export function toast(message, kind = 'info') {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  host.append(el);
  setTimeout(() => el.classList.add('out'), 4200);
  setTimeout(() => el.remove(), 4700);
}

/** Recarga la app de verdad: borra la caché del modo sin conexión y descarga todo de nuevo (sirve de Ctrl+F5 en el iPad). */
export async function hardReload() {
  try {
    if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.update().catch(() => {}))); }
    if (window.caches) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
  } catch { /* si algo falla igualmente se recarga */ }
  location.reload();
}

export function reloadButton(extra = '') {
  return h('button', { class: `btn icon ghost small reload-btn ${extra}`.trim(), type: 'button', 'aria-label': 'Recargar la aplicación', title: 'Recargar', onClick: (e) => { e.currentTarget.classList.add('spin'); hardReload(); } }, icon('refresh', 20));
}
