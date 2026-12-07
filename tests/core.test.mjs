// Ejecutar con: node tests/core.test.mjs
import assert from 'node:assert/strict';
import * as C from '../js/calc.js';
import { parseMetar, flightCategory, splitTaf } from '../js/metar.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('distancia LEMD-LEBL ≈ 261 NM', () => {
  near(C.gcDistanceNm(40.4719, -3.5626, 41.2971, 2.0785), 261, 4, 'GC');
});
t('rumbo hacia el este', () => near(C.bearingDeg(0, 0, 0, 10), 90, 0.01, 'brg'));
t('punto intermedio en el ecuador', () => {
  const [la, lo] = C.intermediatePoint(0, 0, 0, 10, 0.5);
  near(la, 0, 1e-6, 'lat'); near(lo, 5, 1e-6, 'lon');
});
t('viento: cara y cruzado', () => {
  const w = C.windComponents(270, 20, 240); // 30° de diferencia
  near(w.head, 17.32, 0.01, 'head'); near(w.cross, 10, 0.01, 'cross'); assert.equal(w.side, 'R');
  const l = C.windComponents(210, 20, 240);
  assert.equal(l.side, 'L'); near(l.cross, -10, 0.01, 'crossL');
  near(C.windComponents(60, 10, 240).head, -10, 1e-9, 'cola');
});
t('rumbo de pista', () => { assert.equal(C.runwayHeading('06L'), 60); assert.equal(C.runwayHeading('36'), 360); assert.equal(C.runwayHeading('XX'), null); });
t('altitud de presión: QNH estándar = elevación', () => near(C.pressureAlt(2000, 1013.25), 2000, 1, 'PA'));
t('altitud de presión: QNH bajo sube PA', () => assert.ok(C.pressureAlt(0, 1003.25) > 250));
t('altitud densidad: ISA = PA', () => {
  const r = C.densityAlt(0, 1013.25, 15);
  near(r.da, 0, 1, 'DA'); near(r.isa, 15, 1e-9, 'ISA');
});
t('altitud densidad: +15°C sobre ISA ≈ +1782 ft', () => near(C.densityAlt(0, 1013.25, 30).da, 1782, 1, 'DA'));
t('TOD 3° desde FL350 a 3000 ft ≈ 102 NM', () => {
  const r = C.todPlan({ altFrom: 35000, altTo: 3000, gsKt: 450 });
  near(r.distNm, 32000 / (Math.tan(3 * Math.PI / 180) * 6076.115), 0.01, 'dist');
  near(r.distNm, 100.5, 1.5, 'regla 3:1'); near(r.vsFpm, 2390, 30, 'VS');
});
t('TAS/Mach a nivel del mar ISA', () => {
  const r = C.casToTas(250, 0, 15);
  near(r.tas, 250, 0.5, 'TAS SL'); near(r.mach, 0.378, 0.002, 'Mach');
});
t('TAS/Mach FL350: Mach 0.78 ≈ 450 kt', () => near(C.machToTas(0.78, -54.3), 449.6, 0.5, 'TAS'));
t('combustible', () => {
  const r = C.fuelRequired({ distNm: 450, gsKt: 450, burnPerHour: 2500, reserveMin: 45, contingencyPct: 5 });
  near(r.trip, 2500, 1e-6, 'trip'); near(r.contingency, 125, 1e-6, 'cont'); near(r.reserve, 1875, 1e-6, 'res');
  near(C.fuelEndurance({ fuel: 5000, burnPerHour: 2500, gsKt: 400 }).rangeNm, 800, 1e-6, 'range');
});
t('conversiones', () => {
  near(C.conv.kgToLb(100), 220.462, 0.001, 'kg'); near(C.conv.hpaToInhg(1013.25), 29.92, 0.01, 'inHg');
  near(C.conv.cToF(100), 212, 1e-9, 'F');
});
t('formato', () => { assert.equal(C.fmtHM(125), '02:05'); assert.equal(C.fmtHM(NaN), '--:--'); });

t('METAR ICAO básico', () => {
  const m = parseMetar('LEMD 071930Z 27012G22KT 240V300 9999 FEW040 SCT250 12/03 Q1021 NOSIG');
  assert.equal(m.icao, 'LEMD'); assert.equal(m.time, '19:30Z');
  assert.deepEqual([m.wind.dir, m.wind.spd, m.wind.gust], [270, 12, 22]);
  assert.deepEqual(m.wind.variable, [240, 300]);
  assert.equal(m.vis_m, 9999); assert.equal(m.clouds.length, 2); assert.equal(m.clouds[0].base_ft, 4000);
  assert.equal(m.temp, 12); assert.equal(m.dew, 3); assert.equal(m.qnh_hpa, 1021); assert.equal(m.category, 'VFR');
  assert.equal(m.trend, 'NOSIG');
});
t('METAR con niebla y techo bajo → LIFR', () => {
  const m = parseMetar('LEVX 071930Z 00000KT 0300 FG VV001 M02/M02 Q1030');
  assert.equal(m.ceiling_ft, 100); assert.equal(m.category, 'LIFR'); assert.deepEqual(m.wx, ['FG']);
  assert.equal(m.temp, -2); assert.equal(m.dew, -2);
});
t('METAR estilo EE. UU.', () => {
  const m = parseMetar('KJFK 071951Z 31015G25KT 1 1/2SM -RA BKN008 OVC015 08/07 A2992');
  assert.equal(m.vis_m, 2414); assert.equal(m.ceiling_ft, 800); assert.equal(m.category, 'IFR');
  assert.equal(m.qnh_hpa, 1013); assert.deepEqual(m.wx, ['-RA']);
});
t('METAR CAVOK, viento variable y m/s', () => {
  const m = parseMetar('LEBL 071930Z VRB02KT CAVOK 15/10 Q1018');
  assert.equal(m.cavok, true); assert.equal(m.wind.vrb, true); assert.equal(m.category, 'VFR');
  const n = parseMetar('UUEE 071930Z 18005MPS 9999 NSC 01/M01 Q1010');
  assert.equal(n.wind.spd, 10);
});
t('categorías', () => {
  assert.equal(flightCategory(9999, 4000), 'VFR'); assert.equal(flightCategory(9999, 2500), 'MVFR');
  assert.equal(flightCategory(6000, null), 'MVFR'); assert.equal(flightCategory(4000, null), 'IFR'); assert.equal(flightCategory(2000, null), 'IFR');
  assert.equal(flightCategory(null, null), 'UNK');
});
t('TAF por líneas', () => {
  const l = splitTaf('TAF LEMD 071100Z 0712/0818 27010KT 9999 FEW040 BECMG 0718/0720 VRB03KT TEMPO 0802/0806 4000 PROB30 0806/0810 TSRA');
  assert.equal(l.length, 4); assert.ok(l[1].startsWith('BECMG'));
});

console.log(`\n${n} pruebas correctas`);
