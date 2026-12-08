// Datos en vivo de la pantalla de Vuelo: ATC y ATIS de VATSIM en los aeropuertos del vuelo, y su meteorología.
import { fetchFeed, FACILITY } from './network.js';
import { fetchMetars, fetchTafs } from './wx.js';
import { atisRunways, textOfAtis } from './atis.js';
import { loadFirTable, ctrPrefixes } from './fir.js';

const ORDER = ['DEL', 'GND', 'TWR', 'APP', 'CTR', 'ATIS'];
const NAME = { DEL: 'Delivery', GND: 'Ground', TWR: 'Torre', APP: 'Aproximación', ATIS: 'ATIS', CTR: 'Centro' };
const RATING = { 1: 'OBS', 2: 'S1', 3: 'S2', 4: 'S3', 5: 'C1', 7: 'C3', 8: 'I1', 10: 'I3', 11: 'SUP', 12: 'ADM' };
/** Datos del controlador para el cuadro emergente. */
const who = (c) => ({ name: c.name || '', rating: RATING[c.rating] || '', since: c.logon_time ? Date.parse(c.logon_time) || 0 : 0, info: textOfAtis(c.text_atis) });
export const atcName = (k) => NAME[k] || k;

/** Del feed de VATSIM: por aeropuerto, el ATIS (con sus pistas) y los controladores conectados. */
export function netForAirports(feed, icaos, fir = null) {
  const out = {};
  for (const icao of icaos) {
    const atis = (feed?.atis || []).filter((a) => String(a.callsign || '').toUpperCase().startsWith(`${icao}_`) || String(a.callsign || '').toUpperCase() === icao)
      .map((a) => {
        const text = textOfAtis(a.text_atis);
        // Un aeropuerto puede tener ATIS separados de salida (D) y llegada (A): el indicativo lo dice (EGLL_D_ATIS).
        const part = /_([DA])_ATIS$/i.exec(a.callsign || '');
        const rws = atisRunways(text);
        // Para rotularlo: salida/llegada según el indicativo o, si no, según qué pistas nombra el texto.
        const kind = part ? (part[1].toUpperCase() === 'D' ? 'dep' : 'arr') : (rws.dep.length && !rws.arr.length ? 'dep' : rws.arr.length && !rws.dep.length ? 'arr' : null);
        return { kind, callsign: a.callsign, code: a.atis_code || '', freq: String(a.frequency || ''), text, role: part ? (part[1].toUpperCase() === 'D' ? 'dep' : 'arr') : null, runways: atisRunways(text) };
      });
    const atc = (feed?.controllers || []).filter((c) => {
      const kind = FACILITY[c.facility];
      return ['DEL', 'GND', 'TWR', 'APP'].includes(kind) && String(c.callsign || '').toUpperCase().startsWith(`${icao}_`) && !/_OBS$/i.test(c.callsign);
    }).map((c) => ({ kind: FACILITY[c.facility], call: c.callsign, freq: String(c.frequency || ''), ...who(c) }));
    // Centro de control (_CTR) de la FIR que cubre el aeropuerto: su indicativo empieza por el código de la FIR.
    const pre = ctrPrefixes(fir, icao);
    for (const c of feed?.controllers || []) {
      const call = String(c.callsign || '').toUpperCase();
      const kind = FACILITY[c.facility];
      const own = call.startsWith(`${icao}_`);
      // En Italia (y en otros sitios) la aproximación se conecta con el prefijo de la FIR: LIRR_AET_APP sirve a LIRF.
      if ((kind === 'CTR' || (kind === 'APP' && !own)) && pre.has(call.split('_')[0]) && !/_OBS$/i.test(call)) atc.push({ kind, call, freq: String(c.frequency || ''), fir: true, ...who(c) });
    }
    atc.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    out[icao] = { atis, atc };
  }
  return out;
}

/** Pistas del ATIS que sirven para este papel (salida o llegada); si hay ATIS separados, el de su papel manda. */
export function atisRunwayInfo(net, role) {
  const list = net?.atis || [];
  if (!list.length) return null;
  const mine = list.filter((a) => !a.role || a.role === (role === 'dep' ? 'dep' : 'arr'));
  const use = mine.length ? mine : list;
  const merged = { dep: [], arr: [], both: [] };
  for (const a of use) for (const k of ['dep', 'arr', 'both']) merged[k].push(...a.runways[k]);
  const uniq = (l) => [...new Set(l)];
  const rw = { dep: uniq(merged.dep), arr: uniq(merged.arr), both: uniq(merged.both) };
  const own = role === 'dep' ? rw.dep : rw.arr;
  const rwList = own.length ? own : rw.both;
  return { code: use[0].code, freq: use[0].freq, callsign: use[0].callsign, list: rwList, kind: own.length ? role : 'both', rw, has: rwList.length > 0 };
}

/** Carga todo lo "en vivo" del vuelo. Si algo falla, devuelve lo que sí llegó. */
export async function loadFlightLive(icaos, force = false) {
  const ids = [...new Set(icaos.filter(Boolean))];
  const res = { at: Date.now(), metars: {}, tafs: {}, net: {}, netOk: false, wxOk: false };
  await Promise.all([
    Promise.all([fetchFeed(), loadFirTable().catch(() => null)]).then(([f, fir]) => { res.net = netForAirports(f, ids, fir); res.netOk = true; }).catch(() => {}),
    fetchMetars(ids, force).then((m) => { res.metars = m; res.wxOk = true; }).catch(() => {}),
    fetchTafs(ids, force).then((t) => { res.tafs = t; }).catch(() => {}),
  ]);
  return res;
}
