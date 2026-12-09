// Descarga y normaliza el último OFP de SimBrief (xml.fetcher.php, json=v2).
// vAMSYS crea el OFP en TU cuenta de SimBrief al despachar, así que basta con leer "el último plan".
import { CONFIG } from './config.js';
import { getJson } from './net.js';
import { pick, num, arr, toMs } from './util.js';
import { normalizeNotams } from './notams.js';

/** Sube cuando cambia cómo se interpreta el plan: así los planes guardados con una versión antigua se vuelven a leer. */
export const OFP_VERSION = 11;

export async function fetchOfp(username) {
  const user = String(username || '').trim();
  if (!user) throw new Error('Indica tu usuario de SimBrief en Ajustes');
  const q = /^\d{1,7}$/.test(user) ? `userid=${user}` : `username=${encodeURIComponent(user)}`;
  const url = `https://www.simbrief.com/api/xml.fetcher.php?${q}&json=v2&client=${encodeURIComponent(CONFIG.simbrief.client)}`;
  let j;
  try { j = await getJson(url); }
  catch (e) {
    if (e.status === 400) throw new Error('SimBrief no encuentra ese usuario o no hay ningún plan generado todavía');
    throw new Error('No se pudo contactar con SimBrief (¿bloqueo CORS? configura el proxy o carga el OFP desde un archivo)');
  }
  return normalizeOfp(j);
}

/** Duración de SimBrief: "01:00:56" (HH:MM:SS) o segundos sueltos. Devuelve segundos. */
const dur = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const m = String(v).trim().match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : num(v);
};

const airport = (a) => ({
  icao: String(pick(a, ['icao_code', 'icao'], '')).toUpperCase(),
  name: String(pick(a, ['name'], '')),
  elevFt: num(pick(a, ['elevation'])),
  lat: num(pick(a, ['pos_lat', 'lat'])),
  lon: num(pick(a, ['pos_long', 'lon'])),
  rwy: String(pick(a, ['plan_rwy', 'runway'], '')),
  metar: String(pick(a, ['metar'], '')),
  taf: String(pick(a, ['taf'], '')),
  transAlt: num(pick(a, ['trans_alt'])), transLevel: num(pick(a, ['trans_level'])), atisLetter: String(pick(a, ['atis_letter'], '')).toUpperCase(),
});

function normalizeTlr(t) {
  if (!t || typeof t !== 'object') return null;
  const mapRwy = (r) => ({
    ident: String(pick(r, ['identifier', 'ident', 'runway'], '')),
    lengthFt: num(pick(r, ['length', 'length_ft'])),
    flaps: String(pick(r, ['flap_setting', 'flaps'], '')),
    thrust: String(pick(r, ['thrust_setting', 'thrust'], '')),
    v1: num(pick(r, ['speeds_v1', 'v1'])), vr: num(pick(r, ['speeds_vr', 'vr'])), v2: num(pick(r, ['speeds_v2', 'v2'])),
    maxWeight: num(pick(r, ['max_weight', 'max_weight_dry'])),
    maxWeightWet: num(pick(r, ['max_weight_wet'])),
    headwind: num(pick(r, ['headwind_component'])), crosswind: num(pick(r, ['crosswind_component'])),
  });
  const to = pick(t, ['takeoff'], {});
  const ld = pick(t, ['landing'], {});
  return {
    takeoff: { planned: String(pick(to, ['conditions.planned_runway'], '')), plannedWeight: num(pick(to, ['conditions.planned_weight'])), runways: arr(to.runway).map(mapRwy) },
    landing: { planned: String(pick(ld, ['conditions.planned_runway'], '')), plannedWeight: num(pick(ld, ['conditions.planned_weight'])), runways: arr(ld.runway).map(mapRwy) },
  };
}

export function normalizeOfp(j) {
  const o = j?.OFP || j || {};
  const units = String(pick(o, ['params.units'], 'KGS')).toUpperCase().startsWith('L') ? 'lb' : 'kg';
  const g = o.general || {};
  const navlog = arr(pick(o, ['navlog.fix', 'navlog.fixes', 'navlog'], [])).filter((f) => f && typeof f === 'object' && !Array.isArray(f)).map((f) => ({
    ident: String(pick(f, ['ident'], '')),
    name: String(pick(f, ['name'], '')),
    type: String(pick(f, ['type'], '')),
    freq: String(pick(f, ['frequency'], '')),
    via: String(pick(f, ['via_airway'], '')),
    sidstar: String(pick(f, ['is_sid_star'], '')) === '1',
    altFt: num(pick(f, ['altitude_feet'])),
    lat: num(pick(f, ['pos_lat', 'lat', 'latitude'])), lon: num(pick(f, ['pos_long', 'pos_lon', 'lon', 'lng', 'longitude'])),
    stage: String(pick(f, ['stage'], '')),
    distLeg: num(pick(f, ['distance'])),
    eteLegS: num(pick(f, ['time_leg'])), eteTotS: num(pick(f, ['time_total'])),
    windDir: num(pick(f, ['wind_dir'])), windSpd: num(pick(f, ['wind_spd'])),
    oat: num(pick(f, ['oat'])), tas: num(pick(f, ['true_airspeed', 'tas'])), mach: num(pick(f, ['mach'])),
    fuelRem: num(pick(f, ['fuel_plan_onboard'])), fuelMin: num(pick(f, ['fuel_min_onboard'])), fuelLeg: num(pick(f, ['fuel_leg'])),
    fir: String(pick(f, ['fir'], '')), mora: num(pick(f, ['mora'])), isaDev: num(pick(f, ['oat_isa_dev'])), gs: num(pick(f, ['groundspeed'])),
    trackTrue: num(pick(f, ['track_true'])), trackMag: num(pick(f, ['track_mag'])),
    windLevels: arr(pick(f, ['wind_data.level'], [])).filter((l) => l && typeof l === 'object').map((l) => ({ ft: num(pick(l, ['altitude'])), dir: num(pick(l, ['wind_dir'])), spd: num(pick(l, ['wind_spd'])), oat: num(pick(l, ['oat'])) })).filter((l) => l.ft !== null && l.spd !== null),
  }));
  const origin = airport(o.origin || {});
  const destination = airport(o.destination || {});
  const alternate = airport(arr(o.alternate)[0] || {});
  const callsign = String(pick(o, ['atc.callsign'], `${pick(g, ['icao_airline'], '')}${pick(g, ['flight_number'], '')}`)).toUpperCase();
  return {
    v: OFP_VERSION,
    units,
    callsign,
    flightNumber: String(pick(g, ['flight_number'], '')),
    airline: String(pick(g, ['icao_airline'], '')),
    aircraft: {
      type: String(pick(o, ['aircraft.icaocode', 'aircraft.icao_code'], '')).toUpperCase(),
      name: String(pick(o, ['aircraft.name'], '')),
      reg: String(pick(o, ['aircraft.reg'], '')).toUpperCase(),
    },
    origin, destination, alternate,
    route: String(pick(g, ['route'], '')),
    cruiseAlt: num(pick(g, ['initial_altitude'])),
    costIndex: num(pick(g, ['costindex'])),
    cruiseTas: num(pick(g, ['cruise_tas', 'avg_tas'])),
    cruiseMach: num(pick(g, ['cruise_mach'])),
    distNm: num(pick(g, ['route_distance', 'air_distance', 'gc_distance'])),
    gcNm: num(pick(g, ['gc_distance'])),
    avgWindComp: num(pick(g, ['avg_wind_comp'])),
    steps: String(pick(g, ['stepclimb_string'], '')),
    times: {
      schedOut: toMs(pick(o, ['times.sched_out'])), schedIn: toMs(pick(o, ['times.sched_in'])),
      estOut: toMs(pick(o, ['times.est_out'])), estOff: toMs(pick(o, ['times.est_off'])),
      estOn: toMs(pick(o, ['times.est_on'])), estIn: toMs(pick(o, ['times.est_in'])),
      eteS: dur(pick(o, ['times.est_time_enroute'])),
      taxiOutS: dur(pick(o, ['times.taxi_out'])), taxiInS: dur(pick(o, ['times.taxi_in'])),
      generatedMs: toMs(pick(o, ['params.time_generated'])),
    },
    fuel: {
      taxi: num(pick(o, ['fuel.taxi'])), trip: num(pick(o, ['fuel.enroute_burn'])),
      contingency: num(pick(o, ['fuel.contingency'])), alternate: num(pick(o, ['fuel.alternate_burn'])),
      reserve: num(pick(o, ['fuel.reserve'])), extra: num(pick(o, ['fuel.extra'])),
      minTakeoff: num(pick(o, ['fuel.min_takeoff'])), takeoff: num(pick(o, ['fuel.plan_takeoff'])),
      ramp: num(pick(o, ['fuel.plan_ramp'])), landing: num(pick(o, ['fuel.plan_landing'])),
      avgFlow: num(pick(o, ['fuel.avg_fuel_flow'])), maxTanks: num(pick(o, ['fuel.max_tanks'])),
    },
    weights: {
      oew: num(pick(o, ['weights.oew'])), payload: num(pick(o, ['weights.payload'])),
      pax: num(pick(o, ['weights.pax_count'])), paxWeight: num(pick(o, ['weights.pax_weight'])), bagWeight: num(pick(o, ['weights.bag_weight'])), bags: num(pick(o, ['weights.bag_count'])), cargo: num(pick(o, ['weights.cargo'])),
      zfw: num(pick(o, ['weights.est_zfw'])), maxZfw: num(pick(o, ['weights.max_zfw'])),
      tow: num(pick(o, ['weights.est_tow'])), maxTow: num(pick(o, ['weights.max_tow_struct', 'weights.max_tow'])), maxTowLimit: num(pick(o, ['weights.max_tow'])),
      ldw: num(pick(o, ['weights.est_ldw'])), maxLdw: num(pick(o, ['weights.max_ldw'])),
    },
    navlog,
    // SimBrief los cuelga de cada aeropuerto (origin / destination / alternate → notam[]).
    notams: normalizeNotams([...arr(o.origin?.notam), ...arr(o.destination?.notam), ...arr(arr(o.alternate)[0]?.notam), ...arr(pick(o, ['notams.notamdrec'], []))]),
    tlr: normalizeTlr(o.tlr),
    pdfUrl: (() => {
      const dir = pick(o, ['files.directory'], ''); const link = pick(o, ['files.pdf.link'], '');
      return link ? `${String(dir).replace(/\/?$/, '/')}${link}`.replace(/^\/\//, 'https://') : '';
    })(),
  };
}

/** Un OFP → objeto de vuelo (si no vino de una reserva de vAMSYS). */
export function flightFromOfp(ofp) {
  return {
    source: 'simbrief', id: '',
    callsign: ofp.callsign, flightNumber: ofp.flightNumber,
    dep: { icao: ofp.origin.icao, name: ofp.origin.name }, arr: { icao: ofp.destination.icao, name: ofp.destination.name },
    aircraft: ofp.aircraft, route: ofp.route, cruiseAlt: ofp.cruiseAlt,
    pax: ofp.weights.pax, cargo: ofp.weights.cargo, depTimeMs: ofp.times.schedOut, status: '', ofp,
  };
}

/** Une una reserva de vAMSYS con un OFP (lo que haya en la reserva manda sobre el OFP, salvo huecos). */
export function mergeOfp(booking, ofp, { override = false } = {}) {
  const take = (mine, theirs) => (override ? theirs || mine : mine || theirs);
  return {
    ...booking,
    callsign: booking.callsign || ofp.callsign,
    dep: { icao: take(booking.dep.icao, ofp.origin.icao), name: take(booking.dep.name, ofp.origin.name) },
    arr: { icao: take(booking.arr.icao, ofp.destination.icao), name: take(booking.arr.name, ofp.destination.name) },
    aircraft: { reg: booking.aircraft.reg || ofp.aircraft.reg, type: booking.aircraft.type || ofp.aircraft.type, name: booking.aircraft.name || ofp.aircraft.name },
    route: booking.route || ofp.route,
    cruiseAlt: booking.cruiseAlt ?? ofp.cruiseAlt,
    pax: booking.pax ?? ofp.weights.pax, cargo: booking.cargo ?? ofp.weights.cargo,
    depTimeMs: booking.depTimeMs ?? ofp.times.schedOut,
    ofp,
  };
}

const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const digitsOf = (v) => clean(v).replace(/^[A-Z]+/, '');

/**
 * ¿El OFP corresponde a este vuelo? Con aeropuertos conocidos compara origen y destino. Si la reserva de
 * vAMSYS no trae códigos ICAO, compara indicativo, número de vuelo u hora de salida (±2 h).
 */
export function ofpMatches(flight, ofp) {
  if (!flight) return true;
  const fd = flight.dep?.icao, fa = flight.arr?.icao;
  if (fd && fa) return ofp.origin.icao === fd && ofp.destination.icao === fa;
  const cs = clean(flight.callsign), ocs = clean(ofp.callsign);
  if (cs && ocs && cs === ocs) return true;
  const fn = digitsOf(flight.flightNumber), ofn = digitsOf(ofp.flightNumber);
  if (fn && ofn && fn === ofn) return true;
  const t = flight.depTimeMs, ot = ofp.times?.schedOut;
  return !!(t && ot && Math.abs(t - ot) <= 2 * 3600_000);
}
