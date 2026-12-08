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

/** Hora (ms) a la que se observó un METAR/ATIS "ddhhmmZ" o "hh:mmZ" (el día más reciente que no sea futuro). */
export function metarMs(day, time, now = Date.now()) {
  const m = /^(\d{2}):(\d{2})Z$/.exec(String(time || ''));
  if (!m) return null;
  const n = new Date(now);
  let t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), day || n.getUTCDate(), +m[1], +m[2]);
  if (t > now + 3600e3) t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - (day ? 1 : 0), day || n.getUTCDate() - 1, +m[1], +m[2]);
  return t;
}

const COVER_EN = { FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', VV: 'Vertical visibility' };
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** METAR palabra a palabra: [código, explicación]. Idioma 'es' o 'en' (escrito aquí, sin pasar por el diccionario). */
export function decodeMetarRows(raw, en = false) {
  const t = String(raw || '').trim().split(/\s+/).filter(Boolean);
  const T = (es, e) => (en ? e : es);
  const rows = [];
  for (let i = 0; i < t.length; i++) {
    const k = t[i]; let m;
    if (k === 'METAR') rows.push([k, T('Informe rutinario', 'Routine report')]);
    else if (k === 'SPECI') rows.push([k, T('Informe especial', 'Special report')]);
    else if (k === 'COR') rows.push([k, T('Corregido', 'Corrected')]);
    else if (k === 'AUTO') rows.push([k, T('Observación automática', 'Automatic observation')]);
    else if (i <= 1 && /^[A-Z]{4}$/.test(k)) rows.push([k, T(`Estación ${k}`, `Station ${k}`)]);
    else if ((m = /^(\d{2})(\d{2})(\d{2})Z$/.exec(k))) rows.push([k, T(`Observado el día ${+m[1]} a las ${m[2]}:${m[3]} UTC`, `Observed on the ${+m[1]}th at ${m[2]}:${m[3]} UTC`)]);
    else if ((m = /^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/.exec(k))) {
      const u = m[4] === 'KT' ? 'kt' : m[4] === 'MPS' ? 'm/s' : 'km/h';
      rows.push([k, (m[1] === 'VRB' ? T(`Viento variable a ${+m[2]} ${u}`, `Variable wind at ${+m[2]} ${u}`) : T(`Viento de ${m[1]}° a ${+m[2]} ${u}`, `Wind from ${m[1]}° at ${+m[2]} ${u}`)) + (m[3] ? T(`, rachas de ${+m[3]} ${u}`, `, gusting ${+m[3]} ${u}`) : '')]);
    } else if ((m = /^(\d{3})V(\d{3})$/.exec(k))) rows.push([k, T(`Dirección variable entre ${m[1]}° y ${m[2]}°`, `Direction varying between ${m[1]}° and ${m[2]}°`)]);
    else if (k === 'CAVOK') rows.push([k, T('CAVOK: visibilidad de 10 km o más, sin nubes bajo 5.000 ft y sin fenómenos significativos', 'CAVOK: visibility 10 km or more, no cloud below 5,000 ft, no significant weather')]);
    else if (/^\d{4}$/.test(k)) rows.push([k, +k >= 9999 ? T('Visibilidad de 10 km o más', 'Visibility 10 km or more') : T(`Visibilidad de ${num(+k)} m`, `Visibility ${num(+k)} m`)]);
    else if ((m = /^(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?$/.exec(k))) rows.push([k, `${en ? COVER_EN[m[1]] : COVER_ES[m[1]]} ${T('a', 'at')} ${num(+m[2] * 100)} ft${m[3] ? (m[3] === 'CB' ? T(' (cumulonimbos)', ' (cumulonimbus)') : T(' (cúmulos torreados)', ' (towering cumulus)')) : ''}`]);
    else if (k === 'NSC' || k === 'SKC' || k === 'NCD') rows.push([k, T('Sin nubes significativas', 'No significant cloud')]);
    else if (WX_RE.test(k)) rows.push([k, en ? k : decodeWx(k)]);
    else if ((m = /^(M?\d{2})\/(M?\d{2})?$/.exec(k))) { const n = (x) => (x ? (x.startsWith('M') ? -x.slice(1) : +x) : null); rows.push([k, T(`Temperatura ${n(m[1])} °C, punto de rocío ${n(m[2]) ?? '–'} °C`, `Temperature ${n(m[1])} °C, dew point ${n(m[2]) ?? '–'} °C`)]); }
    else if ((m = /^Q(\d{4})$/.exec(k))) rows.push([k, T(`QNH ${+m[1]} hPa`, `QNH ${+m[1]} hPa`)]);
    else if ((m = /^A(\d{4})$/.exec(k))) rows.push([k, T(`Altímetro ${(m[1] / 100).toFixed(2)} inHg`, `Altimeter ${(m[1] / 100).toFixed(2)} inHg`)]);
    else if (k === 'NOSIG') rows.push([k, T('Sin cambios significativos en las próximas 2 horas', 'No significant change expected in the next two hours')]);
    else if (k === 'BECMG' || k === 'TEMPO') rows.push([k, k === 'BECMG' ? T('Tendencia: cambio gradual', 'Trend: becoming') : T('Tendencia: temporalmente', 'Trend: temporarily')]);
    else if (k === 'RMK') { rows.push([k, T('Observaciones', 'Remarks')]); break; }
  }
  return rows;
}
