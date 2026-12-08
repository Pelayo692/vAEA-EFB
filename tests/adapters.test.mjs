// node tests/adapters.test.mjs — normalizadores de SimBrief, vAMSYS, meteo y ruta (sin DOM)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeOfp, flightFromOfp, mergeOfp, ofpMatches } from '../js/simbrief.js';
import { normalizeBooking, normalizePilot, findHours, rankFor, rankProgress, avgLanding } from '../js/vamsys.js';
import { parseMetarBlock, parseTafBlock } from '../js/wx.js';
import { buildRoute, progress, pointAt, findTod, windProfile } from '../js/nav.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const raw = JSON.parse(readFileSync(new URL('../data/demo-ofp.json', import.meta.url)));

t('vAMSYS: horas de vuelo en horas, minutos o anidadas', () => {
  assert.equal(findHours({ total_hours: 120.5 }), 120.5);
  assert.equal(findHours({ flight_minutes: 600 }), 10);
  assert.equal(findHours({ stats: { flight_hours: '42' } }), 42);
  assert.equal(findHours({ time: 1700000000, id: 5 }), null);
  assert.equal(normalizePilot({ data: { id: 1 } }, { data: { first_name: 'A', last_name: 'B', total_hours: 7 } }).hours, 7);
});

t('vAMSYS: el staff tiene rango honorífico y el de piloto se resuelve aparte', () => {
  const p = normalizePilot({ data: { pilot: { id: 1, rank_id: 30896 } } }, { data: { username: 'AEA0001', rank: { id: 30894, name: 'Staff', abbreviation: 'Staff', honorary_rank: true } } });
  assert.equal(p.rank, ''); assert.equal(p.honoraryRank, 'Staff'); assert.equal(p.rankId, 30896);
  assert.equal(normalizePilot(null, { data: { rank: { name: 'Captain', honorary_rank: false } } }).rank, 'Captain');
});

t('Rangos: requisitos a la vez, de uno en uno, y lo que falta', () => {
  const st = (hours, points, bonus, flights) => ({ hours, points, bonus, flights });
  assert.equal(rankFor(st(0, 0, 0, 0)), 'Cadet');
  assert.equal(rankFor(st(60, 3000, 0, 30)), 'Cadet');                 // horas sí, puntos no
  assert.equal(rankFor(st(60, 4000, 0, 19)), 'Cadet');                 // faltan PIREPs
  assert.equal(rankFor(st(60, 4000, 0, 20)), 'Junior Officer');
  assert.equal(rankFor(st(300, 30000, 1999, 50)), 'Second Officer');   // faltan 1 de bonus para First Officer
  assert.equal(rankFor(st(300, 30000, 2000, 50)), 'First Officer');
  assert.equal(rankFor(st(9000, 900000, 99999, 9999)), 'Commander');
  const p = rankProgress(st(60, 2000, 0, 10));
  assert.equal(p.current, 'Cadet'); assert.equal(p.next, 'Junior Officer');
  assert.deepEqual(p.reqs.map((r) => [r.key, r.left]), [['hours', 0], ['points', 2000], ['pireps', 10]]);
  assert.equal(Math.round(p.pct), 50);
  assert.equal(rankProgress(st(9000, 900000, 99999, 9999)).next, null);
});

t('Media de aterrizajes: últimos 5, 10, 20 o todos', () => {
  const l = Array.from({ length: 25 }, (_, i) => ({ fpm: -(100 + i * 10), when: '' })); // el primero es el más reciente
  assert.deepEqual(avgLanding(l, '5'), { avg: -120, count: 5 });
  assert.equal(avgLanding(l, '10').count, 10); assert.equal(avgLanding(l, '20').count, 20);
  assert.deepEqual(avgLanding(l, 'all'), { avg: -220, count: 25 });
  assert.deepEqual(avgLanding([], '10'), { avg: null, count: 0 });
});

t('OFP: campos básicos y números desde texto', () => {
  const o = normalizeOfp(raw);
  assert.equal(o.callsign, 'MAV1234'); assert.equal(o.origin.icao, 'LEMD'); assert.equal(o.destination.rwy, '25R');
  assert.equal(o.cruiseAlt, 34000); assert.equal(o.units, 'kg'); assert.equal(o.fuel.ramp, 4450); assert.equal(o.weights.maxTow, 79000);
  assert.equal(o.navlog.length, 12); assert.equal(o.navlog[4].ident, 'TOC'); assert.equal(typeof o.navlog[1].lat, 'number');
  assert.equal(o.tlr.takeoff.runways[0].v1, 139); assert.equal(o.tlr.landing.runways[0].maxWeightWet, 66100);
  assert.ok(o.pdfUrl.startsWith('https://www.simbrief.com/ofp/flightplans/'));
});
t('OFP: un solo fijo/pista (XML→JSON da objeto, no array)', () => {
  const r = structuredClone(raw); r.OFP.navlog.fix = r.OFP.navlog.fix[0]; r.OFP.tlr.takeoff.runway = r.OFP.tlr.takeoff.runway[0];
  const o = normalizeOfp(r); assert.equal(o.navlog.length, 1); assert.equal(o.tlr.takeoff.runways.length, 1);
});
t('OFP: libras y OFP vacío no revientan', () => {
  const r = structuredClone(raw); r.OFP.params.units = 'LBS'; assert.equal(normalizeOfp(r).units, 'lb');
  const e = normalizeOfp({}); assert.equal(e.navlog.length, 0); assert.equal(e.origin.icao, ''); assert.equal(e.tlr, null);
});
t('OFP + reserva: la reserva manda, el OFP rellena huecos', () => {
  const o = normalizeOfp(raw);
  const b = normalizeBooking({ id: 77, callsign: 'mav99', departure: { icao: 'LEMD' }, arrival: 'lebl', aircraft: { registration: 'ec-xyz', type_code: 'a20n' } });
  const m = mergeOfp(b, o);
  assert.equal(m.callsign, 'MAV99'); assert.equal(m.aircraft.reg, 'EC-XYZ'); assert.equal(m.route, o.route); assert.equal(m.id, '77');
  assert.ok(ofpMatches(m, o)); assert.ok(!ofpMatches({ dep: { icao: 'LEMD' }, arr: { icao: 'LEPA' } }, o));
  assert.equal(flightFromOfp(o).dep.icao, 'LEMD');
});
t('Reserva vAMSYS: formas alternativas de la respuesta', () => {
  const a = normalizeBooking({ id: 'x', callsign: 'MAV1', departure_airport: { icao: 'LEMD', name: 'Madrid' }, arrival_airport: { icao: 'LEBL' }, fleet: { type_code: 'B738' }, passengers: '140' });
  assert.equal(a.dep.name, 'Madrid'); assert.equal(a.aircraft.type, 'B738'); assert.equal(a.pax, 140);
  const b = normalizeBooking({}); assert.equal(b.callsign, ''); assert.equal(b.dep.icao, '');
});
t('Piloto: perfil con y sin envoltorio data', () => {
  const p = normalizePilot({ data: { id: 5 } }, { data: { first_name: 'Ana', last_name: 'Ruiz', username: 'MAV0007', rank: { name: 'Capitán' }, airline: { identifier: 'VTA3187' } } });
  assert.equal(p.name, 'Ana Ruiz'); assert.equal(p.rank, 'Capitán'); assert.equal(p.vaId, 'VTA3187'); assert.equal(normalizePilot(null, null).name, 'Piloto');
});
t('METAR/TAF por lotes', () => {
  const m = parseMetarBlock('METAR LEMD 071930Z 27012KT CAVOK 12/03 Q1021\nLEBL 071930Z VRB02KT 9999 FEW020 15/10 Q1018\n');
  assert.deepEqual(Object.keys(m), ['LEMD', 'LEBL']);
  const tf = parseTafBlock('TAF LEMD 071100Z 0712/0818 27010KT 9999 FEW040\n     BECMG 0718/0720 VRB03KT\nTAF LEBL 071100Z 0712/0818 VRB03KT 9999\n');
  assert.equal(Object.keys(tf).length, 2); assert.ok(tf.LEMD.includes('BECMG'));
});
t('Ruta: distancia, proyección y TOD', () => {
  const o = normalizeOfp(raw); const f = flightFromOfp(o); const r = buildRoute(f);
  assert.equal(r.pts.length, 12); assert.ok(r.total > 250 && r.total < 300, 'total ' + r.total);
  const mid = pointAt(r, r.total / 2); const p = progress(r, mid.lat, mid.lon);
  assert.ok(Math.abs(p.along - r.total / 2) < 2, 'along'); assert.ok(p.xtkNm < 0.5);
  assert.equal(progress(r, r.pts[0].lat, r.pts[0].lon).pct, 0);
  assert.ok(progress(r, r.pts[11].lat, r.pts[11].lon).pct > 0.999);
  const tod = findTod(r, f); assert.equal(tod.source, 'plan'); assert.ok(tod.along > r.total * 0.6);
  assert.ok(windProfile(r).length > 8);
});
console.log(`\n${n} pruebas correctas`);

// ── Estructura real de SimBrief v2 (duraciones en HH:MM:SS) y reserva de vAMSYS sin ICAO ──
{
  const real = {
    general: { icao_airline: 'AEA', flight_number: '1', initial_altitude: '31000', costindex: '39', route: 'DCT NANDO', route_distance: '329' },
    origin: { icao_code: 'LEMD', name: 'ADOLFO SUAREZ MADRID-BARAJAS' }, destination: { icao_code: 'LEPA', name: 'PALMA DE MALLORCA' },
    times: { est_time_enroute: '01:00:56', taxi_out: '00:20:00', taxi_in: '00:08:00', sched_out: '2026-12-07T23:05:00Z', sched_in: '2026-12-08T00:30:00Z' },
    aircraft: { icaocode: 'BCS3', name: 'A220-300', reg: 'N203SB' }, atc: { callsign: 'AEA1' }, fuel: {}, navlog: { fix: [] },
  };
  const o = normalizeOfp(real);
  assert.equal(o.times.eteS, 3656); assert.equal(o.times.taxiOutS, 1200); assert.equal(o.times.taxiInS, 480);
  const booking = { source: 'vamsys', id: '1', callsign: 'AEA1', flightNumber: '1', dep: { icao: '', name: '' }, arr: { icao: '', name: '' }, aircraft: { reg: '', type: '', name: '' }, route: '', cruiseAlt: 30000, depTimeMs: Date.parse('2026-12-07T23:05:00Z'), ofp: null };
  assert.ok(ofpMatches(booking, o), 'reserva sin ICAO: se asocia por indicativo');
  assert.ok(!ofpMatches({ ...booking, callsign: 'AEA9', flightNumber: '9', depTimeMs: Date.parse('2026-12-07T10:00:00Z') }, o), 'otro vuelo no coincide');
  const m = mergeOfp(booking, o);
  assert.equal(m.dep.icao, 'LEMD'); assert.equal(m.arr.icao, 'LEPA'); assert.equal(m.aircraft.type, 'BCS3');
  console.log('ok - SimBrief real: duraciones HH:MM:SS y reserva sin ICAO');
}
