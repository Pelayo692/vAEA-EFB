// Decodificador METAR sencillo y tolerante. Trabaja sobre el texto crudo para evitar
// ambigüedades de unidades (metros vs. millas, hPa vs. inHg) entre fuentes.

const COVER_ES = { FEW: 'Escasas', SCT: 'Dispersas', BKN: 'Fragmentadas', OVC: 'Cubierto', VV: 'Cielo oscurecido' };

const WX_ES = {
  MI: 'poco profunda', BC: 'bancos de', PR: 'parcial', DR: 'ventisca baja', BL: 'ventisca', SH: 'chubascos de',
  TS: 'tormenta con', FZ: 'engelante', DZ: 'llovizna', RA: 'lluvia', SN: 'nieve', SG: 'cristales de nieve',
  IC: 'cristales de hielo', PL: 'gránulos de hielo', GR: 'granizo', GS: 'granizo menudo', UP: 'precipitación desconocida',
  BR: 'neblina', FG: 'niebla', FU: 'humo', VA: 'ceniza volcánica', DU: 'polvo', SA: 'arena', HZ: 'calima',
  PY: 'espray', PO: 'torbellinos de polvo', SQ: 'turbonadas', FC: 'tromba/tornado', SS: 'tormenta de arena', DS: 'tormenta de polvo',
};

export function decodeWx(token) {
  let t = token, intensity = '';
  if (t.startsWith('+')) { intensity = 'fuerte '; t = t.slice(1); }
  else if (t.startsWith('-')) { intensity = 'débil '; t = t.slice(1); }
  else if (t.startsWith('VC')) { intensity = 'en las proximidades: '; t = t.slice(2); }
  const parts = [];
  for (let i = 0; i < t.length; i += 2) parts.push(WX_ES[t.slice(i, i + 2)] || t.slice(i, i + 2));
  return (intensity + parts.join(' ')).trim();
}

const WX_RE = /^(\+|-|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?(DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)+$/;

export function parseMetar(raw) {
  const text = String(raw || '').trim().replace(/\s+/g, ' ');
  const out = {
    raw: text, icao: null, day: null, time: null, auto: false, wind: null, vis_m: null, cavok: false,
    wx: [], clouds: [], ceiling_ft: null, temp: null, dew: null, qnh_hpa: null, trend: null, category: 'UNK',
  };
  if (!text) return out;
  const body = text.split(/\s(?:TEMPO|BECMG|NOSIG)\b/)[0]; // sin tendencia para el cuerpo
  const tm = /\s(TEMPO|BECMG|NOSIG)\b.*$/.exec(text);
  if (tm) out.trend = tm[0].trim();

  const tokens = body.split(' ');
  let i = 0;
  if (tokens[i] === 'METAR' || tokens[i] === 'SPECI') i++;
  if (/^[A-Z]{4}$/.test(tokens[i] || '')) out.icao = tokens[i++];
  const tt = /^(\d{2})(\d{2})(\d{2})Z$/.exec(tokens[i] || '');
  if (tt) { out.day = +tt[1]; out.time = `${tt[2]}:${tt[3]}Z`; i++; }
  if (tokens[i] === 'AUTO') { out.auto = true; i++; }
  if (tokens[i] === 'COR') i++;

  for (; i < tokens.length; i++) {
    const t = tokens[i];
    let m;
    if (t === 'RMK') break;
    if ((m = /^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/.exec(t))) {
      const f = m[4] === 'MPS' ? 1.943844 : m[4] === 'KMH' ? 0.539957 : 1;
      out.wind = {
        dir: m[1] === 'VRB' ? null : +m[1], vrb: m[1] === 'VRB',
        spd: Math.round(+m[2] * f), gust: m[3] ? Math.round(+m[3] * f) : null, variable: null,
      };
    } else if ((m = /^(\d{3})V(\d{3})$/.exec(t)) && out.wind) {
      out.wind.variable = [+m[1], +m[2]];
    } else if (t === 'CAVOK') {
      out.cavok = true; out.vis_m = 9999;
    } else if (/^\d{4}$/.test(t) && out.vis_m === null) {
      out.vis_m = +t;
    } else if (/^(M)?(\d+\/\d+|\d+)SM$/.test(t) || (/^\d+$/.test(t) && /^\d+\/\d+SM$/.test(tokens[i + 1] || ''))) {
      let s = t;
      if (/^\d+$/.test(t)) { s = t + ' ' + tokens[++i]; }
      const mm = /^(M)?(?:(\d+) )?(?:(\d+)\/(\d+)|(\d+))SM$/.exec(s);
      if (mm) {
        const whole = mm[2] ? +mm[2] : 0;
        const frac = mm[3] ? +mm[3] / +mm[4] : 0;
        const val = mm[5] ? +mm[5] : whole + frac;
        out.vis_m = Math.round(val * 1609.34);
      }
    } else if ((m = /^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)(CB|TCU)?$/.exec(t))) {
      const base = m[2] === '///' ? null : +m[2] * 100;
      out.clouds.push({ cover: m[1], base_ft: base, type: m[3] || null });
    } else if (/^(NSC|NCD|SKC|CLR)$/.test(t)) {
      out.clouds = [];
    } else if ((m = /^(M?\d{2})\/(M?\d{2})?$/.exec(t))) {
      const p = (s) => (s ? (s[0] === 'M' ? -+s.slice(1) : +s) : null);
      out.temp = p(m[1]); out.dew = p(m[2]);
    } else if ((m = /^Q(\d{4})$/.exec(t))) {
      out.qnh_hpa = +m[1];
    } else if ((m = /^A(\d{4})$/.exec(t))) {
      out.qnh_hpa = Math.round((+m[1] / 100) * 33.8639);
    } else if (WX_RE.test(t)) {
      out.wx.push(t);
    }
  }

  const ceil = out.clouds.filter((c) => (c.cover === 'BKN' || c.cover === 'OVC' || c.cover === 'VV') && c.base_ft !== null);
  out.ceiling_ft = ceil.length ? Math.min(...ceil.map((c) => c.base_ft)) : null;
  out.category = flightCategory(out.vis_m, out.ceiling_ft);
  return out;
}

/** Categoría de vuelo estilo FAA. */
export function flightCategory(vis_m, ceiling_ft) {
  if (vis_m === null || vis_m === undefined) return 'UNK';
  const sm = vis_m / 1609.34;
  const c = ceiling_ft === null || ceiling_ft === undefined ? Infinity : ceiling_ft;
  if (c < 500 || sm < 1) return 'LIFR';
  if (c < 1000 || sm < 3) return 'IFR';
  if (c <= 3000 || sm <= 5) return 'MVFR';
  return 'VFR';
}

export const CATEGORY_LABEL = { VFR: 'VFR', MVFR: 'MVFR', IFR: 'IFR', LIFR: 'LIFR', UNK: 'N/D' };

export function coverText(c) { return COVER_ES[c] || c; }

/** Parte un TAF en líneas (cabecera + un grupo de cambio por línea). */
export function splitTaf(raw) {
  const t = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!t) return [];
  return t.replace(/\s(?=(BECMG|TEMPO|FM\d{6}|PROB\d{2}\b))/g, '\n').split('\n');
}
