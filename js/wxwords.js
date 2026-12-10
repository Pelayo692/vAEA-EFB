// Vocabulario del tiempo (METAR/TAF) en español e inglés y colores de la categoría de vuelo.
export const CAT_COLOR = { VFR: '#2fbf71', MVFR: '#3b82f6', IFR: '#e5484d', LIFR: '#c13fd1', UNK: '#7b8794' };
export const zTime = (ms) => `${String(new Date(ms).getUTCHours()).padStart(2, '0')}:${String(new Date(ms).getUTCMinutes()).padStart(2, '0')}Z`;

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
const COVER = { es: { FEW: 'Escasas', SCT: 'Dispersas', BKN: 'Fragmentadas', OVC: 'Cubierto', VV: 'Cielo oscurecido' }, en: { FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', VV: 'Vertical visibility' } };
export const coverWord = (c, en = false) => (en ? COVER.en : COVER.es)[c] || c;

/** Fracción del cielo cubierta por una capa (octavos medios), para dibujar y para ordenar. */
export const COVER_FRAC = { FEW: 0.18, SCT: 0.42, BKN: 0.72, OVC: 1, VV: 1 };
