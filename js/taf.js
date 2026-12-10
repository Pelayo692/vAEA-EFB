// TAF por periodos: de la línea de texto a "qué tiempo hay a tal hora".
// Entiende cabecera (emisión y validez), grupo base, BECMG, TEMPO, FM y PROB30/40 (con o sin TEMPO).
// Cada elemento que un grupo de cambio no nombra se hereda del anterior, como dice el formato.
import { flightCategory } from './metar.js';

const RANK = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3, UNK: -1 };
export const worseCat = (a, b) => (RANK[b] > RANK[a] ? b : a);
export const CAT_RANK = RANK;

const WX_RE = /^(\+|-|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?(DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)+$/;

/** Elementos de tiempo de un grupo (viento, visibilidad, fenómenos, nubes) a partir de sus palabras. */
export function parseConds(tokens) {
  const c = { wind: null, vis_m: null, cavok: false, wx: null, clouds: null };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let m;
    if ((m = /^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/.exec(t))) {
      const f = m[4] === 'MPS' ? 1.943844 : m[4] === 'KMH' ? 0.539957 : 1;
      c.wind = { dir: m[1] === 'VRB' ? null : +m[1], vrb: m[1] === 'VRB', spd: Math.round(+m[2] * f), gust: m[3] ? Math.round(+m[3] * f) : null, variable: null };
    } else if (t === 'CAVOK') {
      c.cavok = true; c.vis_m = 9999; c.clouds = []; c.wx = [];
    } else if (/^\d{4}$/.test(t) && c.vis_m === null) {
      c.vis_m = +t;
    } else if ((m = /^(P)?(?:(\d+) )?(?:(\d+)\/(\d+)|(\d+))SM$/.exec(/^\d+$/.test(t) && /^\d+\/\d+SM$/.test(tokens[i + 1] || '') ? `${t} ${tokens[++i]}` : t))) {
      const val = m[5] ? +m[5] : (m[2] ? +m[2] : 0) + (m[3] ? +m[3] / +m[4] : 0);
      c.vis_m = Math.round(val * 1609.34);
    } else if ((m = /^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)(CB|TCU)?$/.exec(t))) {
      (c.clouds ||= []).push({ cover: m[1], base_ft: m[2] === '///' ? null : +m[2] * 100, type: m[3] || null });
    } else if (/^(NSC|NCD|SKC|CLR)$/.test(t)) {
      c.clouds = [];
    } else if (t === 'NSW') {
      c.wx = [];
    } else if (WX_RE.test(t)) {
      (c.wx ||= []).push(t);
    }
  }
  return c;
}

const ceilingOf = (clouds) => {
  const l = (clouds || []).filter((x) => (x.cover === 'BKN' || x.cover === 'OVC' || x.cover === 'VV') && x.base_ft !== null);
  return l.length ? Math.min(...l.map((x) => x.base_ft)) : null;
};

/** Completa un grupo con lo heredado y calcula techo y categoría. */
export function withCategory(c) {
  const out = { ...c, wx: c.wx || [], clouds: c.clouds || [] };
  out.ceiling_ft = ceilingOf(out.clouds);
  out.category = flightCategory(out.vis_m, out.ceiling_ft);
  return out;
}

/** Aplica un grupo de cambio sobre las condiciones de partida: solo cambia lo que el grupo nombra. */
export function applyChange(base, ch) {
  const c = { ...base };
  if (ch.wind) c.wind = ch.wind;
  if (ch.vis_m !== null && ch.vis_m !== undefined) c.vis_m = ch.vis_m;
  if (ch.cavok) { c.cavok = true; c.clouds = []; c.wx = []; } else if (ch.vis_m !== null && ch.vis_m !== undefined) c.cavok = false;
  if (ch.wx) c.wx = ch.wx;
  if (ch.clouds) { c.clouds = ch.clouds; if (ch.clouds.length) c.cavok = false; }
  return withCategory(c);
}

/** Día/hora de un TAF (ddhh o ddhhmm) a ms, tomando como referencia la hora de emisión. */
function resolve(day, hour, min, ref) {
  const r = new Date(ref);
  let y = r.getUTCFullYear(), mo = r.getUTCMonth();
  const refDay = r.getUTCDate();
  if (day < refDay - 15) mo += 1; // la validez cruza de mes
  if (hour === 24) { hour = 0; day += 1; }
  return Date.UTC(y, mo, day, hour, min || 0);
}

const issueMs = (day, hh, mm, now) => {
  const n = new Date(now);
  let t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), day, hh, mm);
  if (t > now + 3 * 3600e3) t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 1, day, hh, mm);
  return t;
};

/**
 * TAF → { icao, issued, from, to, amended, periods[] }.
 * period: { type: 'BASE'|'FM'|'BECMG'|'TEMPO'|'PROB30'|'PROB40'|'PROB30 TEMPO'|'PROB40 TEMPO', from, to, change, raw }
 * (change = lo que el grupo nombra; la mezcla con lo heredado la hace effectiveAt).
 */
export function parseTaf(raw, now = Date.now()) {
  const text = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const tk = text.split(' ');
  let i = 0;
  if (tk[i] === 'TAF') i++;
  let amended = null;
  if (tk[i] === 'AMD' || tk[i] === 'COR') amended = tk[i++];
  const icao = /^[A-Z0-9]{4}$/.test(tk[i] || '') ? tk[i++] : null;
  const iss = /^(\d{2})(\d{2})(\d{2})Z$/.exec(tk[i] || '');
  if (!icao || !iss) return null;
  i++;
  const issued = issueMs(+iss[1], +iss[2], +iss[3], now);
  if (tk[i] === 'NIL') return null;
  const val = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(tk[i] || '');
  if (!val) return null;
  i++;
  const from = resolve(+val[1], +val[2], 0, issued), to = resolve(+val[3], +val[4], 0, from);
  const groups = [];
  let cur = { type: 'BASE', from, to, tokens: [] };
  const isGroupStart = (j) => /^(BECMG|TEMPO|INTER|FM\d{6}|PROB[34]0)$/.test(tk[j]);
  for (; i < tk.length; i++) {
    const t = tk[i];
    if (t === 'RMK') break;
    if (isGroupStart(i)) {
      groups.push(cur);
      let m;
      if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(t))) cur = { type: 'FM', from: resolve(+m[1], +m[2], +m[3], from), to, tokens: [] };
      else {
        let type = t === 'INTER' ? 'TEMPO' : t;
        if (/^PROB/.test(t) && (tk[i + 1] === 'TEMPO')) { type = `${t} TEMPO`; i++; }
        const v = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(tk[i + 1] || '');
        if (v) { i++; cur = { type, from: resolve(+v[1], +v[2], 0, from), to: resolve(+v[3], +v[4], 0, from), tokens: [] }; }
        else cur = { type, from, to, tokens: [] };
      }
      continue;
    }
    if (/^T[XN]M?\d{2}\/\d{4}Z$/.test(t)) continue;       // temperaturas máxima y mínima previstas
    cur.tokens.push(t);
  }
  groups.push(cur);
  const periods = groups.map((g) => ({ type: g.type, from: g.from, to: g.to, change: parseConds(g.tokens), raw: g.tokens.join(' ') }));
  // FM y BASE cierran el periodo anterior: el "to" efectivo de un FM es el inicio del siguiente FM (o el fin del TAF).
  const fms = periods.filter((p) => p.type === 'FM').sort((a, b) => a.from - b.from);
  fms.forEach((p, k) => { p.to = fms[k + 1] ? fms[k + 1].from : to; });
  const base = periods[0];
  if (base) base.to = to;
  return { icao, issued, from, to, amended, periods };
}

/**
 * Tiempo previsto a la hora ms: { prev (lo que predomina), becoming, overlays (TEMPO/PROB activos con su mezcla), worst }.
 * Durante un BECMG se toma el estado de después a partir de la mitad de la transición, o antes si es peor (lo prudente).
 */
export function effectiveAt(taf, ms) {
  if (!taf || !taf.periods.length) return null;
  if (ms < taf.from - 60e3 || ms > taf.to) return null;
  const [baseP, ...rest] = taf.periods;
  let prev = withCategory(baseP.change);
  let becoming = null;
  const chrono = rest.filter((p) => p.type === 'FM' || p.type === 'BECMG').sort((a, b) => a.from - b.from || (a.type === 'FM' ? -1 : 1));
  for (const p of chrono) {
    if (p.type === 'FM') { if (ms >= p.from) prev = applyChange(withCategory({ wind: prev.wind, vis_m: null, cavok: false, wx: [], clouds: [] }), p.change); }
    else if (p.type === 'BECMG') {
      if (ms >= p.to) prev = applyChange(prev, p.change);
      else if (ms >= p.from) {
        const after = applyChange(prev, p.change);
        becoming = { to: p.to, after };
        const worse = RANK[after.category] > RANK[prev.category] || (after.category === prev.category && (after.vis_m ?? 9999) < (prev.vis_m ?? 9999));
        if (worse || ms >= (p.from + p.to) / 2) prev = after;
      }
    }
  }
  const overlays = rest.filter((p) => /^(TEMPO|PROB)/.test(p.type) && ms >= p.from && ms < p.to).map((p) => ({ type: p.type, from: p.from, to: p.to, raw: p.raw, conds: applyChange(prev, p.change) }));
  const worst = overlays.reduce((w, o) => worseCat(w, o.conds.category), prev.category);
  return { prev, becoming, overlays, worst };
}

/** Muestras de la cinta: una cada `stepMin` minutos entre dos instantes. */
export function sampleTaf(taf, fromMs, toMs, stepMin = 30) {
  const out = [];
  const step = stepMin * 60e3, start = Math.ceil(fromMs / step) * step;
  for (let t = start; t < toMs; t += step) {
    const e = effectiveAt(taf, t + step / 2);
    out.push({ t, e });
  }
  return out;
}

// ── Vocabulario ES/EN de los fenómenos y las nubes ────────────────────────────────────────────────────────────────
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
