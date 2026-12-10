// Weather: piezas puras (sin DOM) que comparten la pantalla, el dibujo del cielo y los tests.

export const CAT_COLOR = { VFR: '#2fbf71', MVFR: '#3b82f6', IFR: '#e5484d', LIFR: '#c13fd1', UNK: '#7b8794' };

/** Hora UTC como "13:31Z". */
export const zTime = (ms) => `${String(new Date(ms).getUTCHours()).padStart(2, '0')}:${String(new Date(ms).getUTCMinutes()).padStart(2, '0')}Z`;

/** Fracción del cielo cubierta por una capa (octavos medios), para dibujar. */
export const COVER_FRAC = { FEW: 0.18, SCT: 0.42, BKN: 0.72, OVC: 1, VV: 1 };

// ── Vocabulario ES/EN de los fenómenos ───────────────────────────────────────────────────────────────────────────
const WX_ES = {
  MI: 'poco profunda', BC: 'bancos de', PR: 'parcial', DR: 'ventisca baja', BL: 'ventisca', SH: 'chubascos de', TS: 'tormenta con', FZ: 'engelante',
  DZ: 'llovizna', RA: 'lluvia', SN: 'nieve', SG: 'cristales de nieve', IC: 'cristales de hielo', PL: 'gránulos de hielo', GR: 'granizo', GS: 'granizo menudo',
  UP: 'precipitación desconocida', BR: 'neblina', FG: 'niebla', FU: 'humo', VA: 'ceniza volcánica', DU: 'polvo', SA: 'arena', HZ: 'calima', PY: 'espray',
  PO: 'torbellinos', SQ: 'turbonadas', FC: 'tromba', SS: 'tormenta de arena', DS: 'tormenta de polvo',
};
const WX_EN = {
  MI: 'shallow', BC: 'patches of', PR: 'partial', DR: 'low drifting', BL: 'blowing', SH: 'showers of', TS: 'thunderstorm with', FZ: 'freezing',
  DZ: 'drizzle', RA: 'rain', SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets', GR: 'hail', GS: 'small hail',
  UP: 'unknown precipitation', BR: 'mist', FG: 'fog', FU: 'smoke', VA: 'volcanic ash', DU: 'dust', SA: 'sand', HZ: 'haze', PY: 'spray',
  PO: 'dust whirls', SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm',
};
export function wxText(token, en = false) {
  let t = token, pre = '';
  if (t.startsWith('+')) { pre = en ? 'heavy ' : 'fuerte '; t = t.slice(1); }
  else if (t.startsWith('-')) { pre = en ? 'light ' : 'débil '; t = t.slice(1); }
  else if (t.startsWith('VC')) { pre = en ? 'nearby: ' : 'cerca: '; t = t.slice(2); }
  const dict = en ? WX_EN : WX_ES, parts = [];
  for (let i = 0; i < t.length; i += 2) parts.push(dict[t.slice(i, i + 2)] || t.slice(i, i + 2));
  return (pre + parts.join(' ')).trim();
}

// ── Pistas y viento ──────────────────────────────────────────────────────────────────────────────────────────────
/** Cabecera contraria: 32L → 14R, 18 → 36, 09R → 27L. */
export function recipRwy(ident) {
  const m = /^(\d{1,2})([LRC]?)/i.exec(String(ident || '').trim());
  if (!m) return '';
  const n = parseInt(m[1], 10);
  if (n < 1 || n > 36) return '';
  const r = ((n + 17) % 36) + 1, side = { L: 'R', R: 'L', C: 'C', '': '' }[m[2].toUpperCase()];
  return `${String(r).padStart(2, '0')}${side}`;
}

/**
 * Geometría del viento sobre una pista para dibujarlo en "rumbo arriba".
 * Devuelve null si no hay viento direccional. rel: grados desde la proa (+ = viento de la derecha).
 * f = vector unitario (x a la derecha, y hacia abajo) que apunta de dónde viene el viento; el aire va hacia -f.
 * wca: ángulo de deriva aproximado (grados) que hay que corregir a la velocidad tas, con el viento sostenido.
 */
export function windGeom(wind, hdg, tas = 140) {
  if (!wind || wind.vrb || !Number.isFinite(wind.dir) || !Number.isFinite(hdg)) return null;
  const rel = ((((wind.dir - hdg) % 360) + 540) % 360) - 180, a = (rel * Math.PI) / 180;
  const spd = wind.spd || 0, gust = wind.gust || 0;
  const head = spd * Math.cos(a), cross = spd * Math.sin(a), gHead = (gust || spd) * Math.cos(a), gCross = (gust || spd) * Math.sin(a);
  const wca = (Math.asin(Math.max(-1, Math.min(1, cross / tas))) * 180) / Math.PI;
  return { rel, f: [Math.sin(a), -Math.cos(a)], spd, gust, head, cross, gHead, gCross, wca };
}
