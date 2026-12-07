// node tests/adapters.test.mjs — normalizadores de SimBrief, vAMSYS, meteo y ruta (sin DOM)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeOfp, flightFromOfp, mergeOfp, ofpMatches } from '../js/simbrief.js';
import { normalizeBooking, normalizePilot } from '../js/vamsys.js';
import { parseMetarBlock, parseTafBlock } from '../js/wx.js';
import { buildRoute, progress, pointAt, findTod, windProfile } from '../js/nav.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const raw = JSON.parse(readFileSync(new URL('../data/demo-ofp.json', import.meta.url)));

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
