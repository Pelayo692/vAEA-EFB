// NOTAMs del OFP de SimBrief: normaliza, clasifica por palabras clave y filtra los que afectan a la ventana del vuelo.
import { pick, arr, toMs } from './util.js';

const eText = (t) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  const m = /\bE\)\s*(.*?)(?:\s+[FG]\)\s|$)/i.exec(s);
  return (m ? m[1] : s).trim();
};

export function normalizeNotams(raw) {
  return arr(raw).filter((n) => n && typeof n === 'object').map((n) => {
    const text = eText(pick(n, ['notam_text', 'notam_raw', 'text'], ''));
    return {
      icao: String(pick(n, ['location_icao', 'location_id', 'icao'], '')).toUpperCase(),
      id: String(pick(n, ['notam_id', 'id'], '')),
      text,
      from: toMs(pick(n, ['date_effective', 'effective'])), to: toMs(pick(n, ['date_expire', 'expire'])),
      obstacle: String(pick(n, ['notam_is_obstacle'], '0')) === '1',
    };
  }).filter((n) => n.text);
}

const RWY_RE = /\b(?:RWY|RUNWAY)\s*((?:\d{2}[LRC]?(?:\s*\/\s*\d{2}[LRC]?)?\s*(?:,|AND|&)?\s*)+)/i;

/** { kind: 'ad'|'rwy'|'nav'|'air'|'other', sev: 'bad'|'warn'|'info', rwys: ['06L',…] } */
export function classifyNotam(n) {
  const t = n.text.toUpperCase();
  const closed = /\b(CLSD|CLOSED)\b/.test(t);
  const rwys = []; const m = RWY_RE.exec(t); if (m) for (const x of m[1].matchAll(/\d{2}[LRC]?/g)) rwys.push(x[0]);
  if (!n.obstacle && /\b(AD|AERODROME|AIRPORT|AIRFIELD)\b/.test(t) && closed && !/\b(RWY|RUNWAY|TWY|TAXIWAY|APRON|STAND)\b/.test(t)) return { kind: 'ad', sev: 'bad', rwys };
  if (/\b(RWY|RUNWAY)\b/.test(t) && closed && !/\b(TWY|TAXIWAY)\s+[A-Z]/.test(t.split(/\b(?:RWY|RUNWAY)\b/)[0] || '')) return { kind: 'rwy', sev: 'warn', rwys };
  if (/\b(ILS|LOC|LOCALI[SZ]ER|GP|GLIDE ?PATH|VOR|DME|NDB|RNAV|GNSS|LPV)\b/.test(t) && /(U\/S|UNSERVICEABLE|OUT OF SERVICE|NOT AVBL|NOT AVAILABLE|INOP|NOT AUTH)/.test(t)) return { kind: 'nav', sev: 'warn', rwys };
  if (!n.obstacle && /\b(RESTRICTED|DANGER AREA|PROHIBITED|TEMPO RESERVED|TSA|TRA|MILITARY EXERCISE|AIRSPACE)\b/.test(t)) return { kind: 'air', sev: 'warn', rwys };
  return { kind: 'other', sev: 'info', rwys };
}

/** Los que están en vigor en algún momento de la ventana [fromMs, toMs]. Sin fechas, se dan por vigentes. */
export const activeNotams = (list, fromMs, toMs_) => list.filter((n) => (n.from === null || toMs_ === null || n.from <= toMs_) && (n.to === null || fromMs === null || n.to >= fromMs));

/** Resumen corto de una línea. */
export const brief = (n, max = 120) => (n.text.length > max ? `${n.text.slice(0, max - 1).trimEnd()}…` : n.text);
