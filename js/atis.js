// Pistas activas según el ATIS. Se leen del texto del ATIS de VATSIM: "RWY IN USE 36L", "DEP RWY 36L, ARR RWY 32R",
// "LANDING RUNWAY 18L AND 18R", "ILS RWY 07L"… Solo se toman las pistas que el texto nombra con claridad.

const IDENT = '(?:0[1-9]|[12]\\d|3[0-6])[LRC]?';
// Tras la palabra RWY/RUNWAY: una o más pistas separadas por AND, comas, barras u "OR".
const AFTER = new RegExp(`^\\s*(?:(?:IN USE|ACTIVE|IS|ARE|FOR|IN OPERATION)\\s*)*:?\\s*((?:${IDENT})(?:\\s*(?:AND|OR|&|,|/|\\+)\\s*(?:${IDENT}))*)`, 'i');
const KEY = /\b(?:RWYS?|RUNWAYS?|PISTAS?)\b/gi;
const SKIP = /\b(?:CLOSED|CLSD|CLOSURE|U\/S|UNSERVICEABLE|NOT AVAILABLE|WIP|WORK IN PROGRESS|CERRADA)\b/i;
const DEP = /\b(?:DEP|DEPS|DEPART|DEPARTURE|DEPARTURES|TAKE[- ]?OFF|TKOF|T\/O|SALIDAS?|DESPEGUE)\b/i;
const ARR = /\b(?:ARR|ARRS|ARRIVAL|ARRIVALS|LANDING|LDG|APCH|APPROACH|ILS|RNAV|RNP|VOR|NDB|VISUAL|LOC|LLZ|ARRIVING|LLEGADAS?|ATERRIZAJE)\b/i;

const sortRwy = (a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b);
const uniq = (l) => [...new Set(l)].sort(sortRwy);

export const textOfAtis = (t) => (Array.isArray(t) ? t.join(' ') : String(t || '')).replace(/\s+/g, ' ').trim();

const WORD_DEP = new RegExp(DEP.source, 'gi');
const WORD_ARR = new RegExp(ARR.source, 'gi');
const SUFFIX = /^\s*(?:\(.*?\)\s*)?(?:IS |ARE )?(?:FOR|FOR THE|FOR ALL)?\s*(DEPARTURES?|DEPS?|TAKE[- ]?OFFS?|TKOF|LANDINGS?|ARRIVALS?|ARRS?|LDG|APPROACHES)\b/i;

const MORE = new RegExp(`^\\s*(?:,|AND|&|;)\\s*(${IDENT})\\s*(?:IS |ARE )?FOR\\s*(?:THE )?(DEPARTURES?|DEPS?|TAKE[- ]?OFFS?|LANDINGS?|ARRIVALS?|ARRS?|LDG)\\b`, 'i');
const kindOf = (word) => (/^(?:DEP|TAKE|TKOF)/i.test(word) ? 'dep' : 'arr');

/**
 * { dep, arr, both }: pistas de salida, de llegada y las que el ATIS da sin distinguir.
 * Cada mención de pista se clasifica por la palabra clave que la acompaña:
 * "DEP RWY 36L" y "RWY 36L FOR DEPARTURE" → dep; "ILS RWY 32R" y "36R FOR LANDING" → arr; "RWY IN USE 18" → both.
 */
export function atisRunways(text) {
  const out = { dep: [], arr: [], both: [] };
  const full = textOfAtis(text).toUpperCase();
  if (!full) return out;
  // Frases: se separa por punto, salto o guion largo; el punto decimal de una frecuencia (118.755) no corta.
  const sentences = full.split(/(?<!\d)\.(?!\d)|[;|]|\s-\s|\s\.\.\.\s/).map((x) => x.trim()).filter(Boolean);
  for (const s of sentences) {
    if (SKIP.test(s)) continue;
    const sentDep = DEP.test(s), sentArr = ARR.test(s);
    let from = 0, m;
    KEY.lastIndex = 0;
    while ((m = KEY.exec(s))) {
      const found = AFTER.exec(s.slice(m.index + m[0].length));
      if (!found) continue;
      const end = m.index + m[0].length + found[0].length;
      const before = s.slice(from, m.index);
      const bd = [...before.matchAll(WORD_DEP)].map((x) => ({ i: x.index, k: 'dep' }));
      const ba = [...before.matchAll(WORD_ARR)].map((x) => ({ i: x.index, k: 'arr' }));
      const words = [...bd, ...ba].sort((x, y) => x.i - y.i);
      const suf = SUFFIX.exec(s.slice(end));
      let kind;
      if (suf) kind = kindOf(suf[1]);
      else if (words.length >= 2 && /\b(?:AND|&|\/)\b/.test(before.slice(words[0].i)) && words[0].k !== words[words.length - 1].k) kind = 'both';
      else if (words.length) kind = words[words.length - 1].k;
      else if (sentDep && !sentArr) kind = 'dep';
      else if (sentArr && !sentDep) kind = 'arr';
      else kind = 'both';
      for (const id of found[1].match(new RegExp(IDENT, 'g')) || []) out[kind].push(id);
      from = end + (suf ? suf[0].length : 0);
      // "18L FOR LANDING, 18R FOR DEPARTURE": las siguientes pistas vienen sin la palabra RWY.
      let tail;
      while ((tail = MORE.exec(s.slice(from)))) {
        out[kindOf(tail[2])].push(tail[1]);
        from += tail[0].length;
        KEY.lastIndex = from;
      }
    }
  }
  return { dep: uniq(out.dep), arr: uniq(out.arr), both: uniq(out.both) };
}

/** Pistas que le importan al piloto en ese aeropuerto: de salida en el origen, de llegada en destino y alternativo. */
export function runwaysFor(rw, role) {
  const dep = role === 'dep';
  const own = dep ? rw.dep : rw.arr;
  const list = own.length ? own : rw.both;
  return { list, kind: own.length ? (dep ? 'dep' : 'arr') : 'both', other: dep ? rw.arr : rw.dep };
}

/** Identificador de pista sin espacios ni ceros de más, para comparar ("07L" y "7L" son la misma). */
export const sameRwy = (a, b) => String(a || '').replace(/^0/, '').toUpperCase() === String(b || '').replace(/^0/, '').toUpperCase();

/** Tiempo que da el propio ATIS (viento, QNH, visibilidad, temperatura) para usarlo en lugar del METAR cuando no coinciden. */
export function atisWeather(text) {
  const t = String(text || '').toUpperCase();
  const out = { wind: null, qnh_hpa: null, vis_m: null, cavok: false, temp: null, dew: null, time: null };
  let m;
  if ((m = /\bWIND\s*:?\s*(VRB|\d{3})\s*(?:\/|DEG(?:REES)?)?\s*(\d{2,3})(?:\s*G\s*(\d{2,3}))?\s*(?:KT|KTS|KNOTS)\b/.exec(t)) || (m = /\b(VRB|\d{3})\/(\d{2,3})(?:G(\d{2,3}))?\s*KTS?\b/.exec(t)) || (m = /\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(t)))
    out.wind = { dir: m[1] === 'VRB' ? null : +m[1], vrb: m[1] === 'VRB', spd: +m[2], gust: m[3] ? +m[3] : null, variable: null };
  if ((m = /\b(?:QNH|Q)\s*:?\s*(\d{3,4})(?:\s*HPA)?\b/.exec(t)) && +m[1] >= 900 && +m[1] <= 1100) out.qnh_hpa = +m[1];
  if (/\bCAVOK\b/.test(t)) { out.cavok = true; out.vis_m = 9999; }
  else if ((m = /\bVIS(?:IBILITY)?\s*:?\s*(\d+(?:\.\d+)?)\s*(KM|M)\b/.exec(t))) out.vis_m = Math.round(+m[1] * (m[2] === 'KM' ? 1000 : 1));
  if ((m = /\bT\s*(M?\d{1,2})\s*DP\s*(M?\d{1,2})\b/.exec(t)) || (m = /\bTEMP(?:ERATURE)?\s*:?\s*(M?\d{1,2})\s*(?:\/|DEW(?:\s*POINT)?|DP)\s*(M?\d{1,2})\b/.exec(t))) {
    const n = (v) => (v.startsWith('M') ? -v.slice(1) : +v);
    out.temp = n(m[1]); out.dew = n(m[2]);
  }
  if ((m = /\b(\d{2})(\d{2})Z\b/.exec(t))) out.time = `${m[1]}:${m[2]}Z`;
  return out;
}
