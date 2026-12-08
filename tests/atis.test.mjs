import test from 'node:test';
import assert from 'node:assert/strict';
import { atisRunways, runwaysFor, sameRwy } from '../js/atis.js';

test('atis: una pista en uso sin distinguir salida y llegada', () => {
  assert.deepEqual(atisRunways('MADRID INFORMATION K. RWY IN USE 36L. WIND 360/08KT'), { dep: [], arr: [], both: ['36L'] });
  assert.deepEqual(atisRunways('RUNWAY IN USE 18'), { dep: [], arr: [], both: ['18'] });
});

test('atis: salida y llegada separadas', () => {
  const r = atisRunways('LEMD INFORMATION K. DEPARTURE RUNWAY 36L. ARRIVAL RUNWAY 32R. ILS APPROACH.');
  assert.deepEqual(r.dep, ['36L']); assert.deepEqual(r.arr, ['32R']);
  const r2 = atisRunways('DEP RWY 36L, ARR RWY 32R');
  assert.deepEqual(r2.dep, ['36L']); assert.deepEqual(r2.arr, ['32R']);
});

test('atis: varias pistas activas a la vez', () => {
  assert.deepEqual(atisRunways('LANDING RUNWAYS 18L AND 18R. TAKEOFF RUNWAY 18R').arr, ['18L', '18R']);
  assert.deepEqual(atisRunways('ARR RWY 32L/32R. DEP RWY 36L, 36R').dep, ['36L', '36R']);
  assert.deepEqual(atisRunways('RUNWAYS IN USE 07L AND 07R').both, ['07L', '07R']);
});

test('atis: las aproximaciones cuentan como llegada', () => {
  assert.deepEqual(atisRunways('EXPECT ILS RWY 07L APPROACH').arr, ['07L']);
  assert.deepEqual(atisRunways('RNAV RWY 25 AND VISUAL APPROACH RWY 25').arr, ['25']);
});

test('atis: ignora pistas cerradas, frecuencias, rumbos y viento', () => {
  assert.deepEqual(atisRunways('RWY 36R CLOSED. RWY IN USE 36L. WIND 360/10 QNH 1013 TRL 70 FREQ 118.755'), { dep: [], arr: [], both: ['36L'] });
  const none = atisRunways('INFORMATION B. WIND 270/12KT VIS 9999 QNH 1021 TRANSITION LEVEL 60 CONTACT 121.800');
  assert.deepEqual(none, { dep: [], arr: [], both: [] });
});

test('atis: acepta el texto como lista de líneas y mayúsculas o minúsculas', () => {
  assert.deepEqual(atisRunways(['Departure runway 36L.', 'Landing runway 36R.']), { dep: ['36L'], arr: ['36R'], both: [] });
});

test('atis: qué pistas le importan al piloto', () => {
  const rw = { dep: ['36L'], arr: ['32R'], both: [] };
  assert.deepEqual(runwaysFor(rw, 'dep').list, ['36L']);
  assert.deepEqual(runwaysFor(rw, 'arr').list, ['32R']);
  assert.deepEqual(runwaysFor({ dep: [], arr: [], both: ['18'] }, 'arr'), { list: ['18'], kind: 'both', other: [] });
  assert.equal(sameRwy('07L', '7l'), true); assert.equal(sameRwy('36L', '36R'), false);
});

test('atis: la palabra clave puede ir detrás de la pista', () => {
  const r = atisRunways('RWY 36L FOR DEPARTURE AND RWY 32R FOR LANDING');
  assert.deepEqual(r.dep, ['36L']); assert.deepEqual(r.arr, ['32R']);
  const r2 = atisRunways('RUNWAYS IN USE: 18L FOR LANDING, 18R FOR DEPARTURE');
  assert.deepEqual(r2.arr, ['18L']); assert.deepEqual(r2.dep, ['18R']);
});

test('atis: llegada y salida por la misma pista', () => {
  assert.deepEqual(atisRunways('ARRIVAL AND DEPARTURE RUNWAY 24').both, ['24']);
  assert.deepEqual(atisRunways('SIMULTANEOUS LANDING AND TAKEOFF RWY 27').both, ['27']);
});

import { netForAirports, atisRunwayInfo } from '../js/flightlive.js';

const feed = {
  atis: [
    { callsign: 'LEMD_ATIS', frequency: '118.755', atis_code: 'K', text_atis: ['LEMD INFORMATION K.', 'DEP RWY 36L. ARR RWY 32R.'] },
    { callsign: 'EGLL_D_ATIS', frequency: '121.935', atis_code: 'B', text_atis: ['DEPARTURE RUNWAY 27R.'] },
    { callsign: 'EGLL_A_ATIS', frequency: '128.075', atis_code: 'C', text_atis: ['LANDING RUNWAY 27L.'] },
  ],
  controllers: [
    { callsign: 'LEMD_TWR', facility: 4, frequency: '118.150' }, { callsign: 'LEMD_GND', facility: 3, frequency: '121.800' },
    { callsign: 'LEMD_OBS', facility: 4, frequency: '199.998' }, { callsign: 'LECM_CTR', facility: 6, frequency: '135.000' },
  ],
};

test('vuelo en vivo: ATC y ATIS por aeropuerto, sin observadores ni centros', () => {
  const n = netForAirports(feed, ['LEMD', 'EGLL', 'LIRF']);
  assert.deepEqual(n.LEMD.atc.map((x) => x.kind), ['GND', 'TWR']);
  assert.equal(n.LEMD.atis[0].code, 'K');
  assert.deepEqual(n.LIRF, { atis: [], atc: [] });
});

test('vuelo en vivo: las pistas del ATIS según salida o llegada', () => {
  const n = netForAirports(feed, ['LEMD', 'EGLL']);
  assert.deepEqual(atisRunwayInfo(n.LEMD, 'dep').list, ['36L']);
  assert.deepEqual(atisRunwayInfo(n.LEMD, 'arr').list, ['32R']);
  assert.deepEqual(atisRunwayInfo(n.EGLL, 'dep').list, ['27R'], 'con ATIS de salida y de llegada manda el de su papel');
  assert.deepEqual(atisRunwayInfo(n.EGLL, 'arr').list, ['27L']);
  assert.equal(atisRunwayInfo({ atis: [], atc: [] }, 'dep'), null);
});

test('dos ATIS sin _D_/_A_ en el indicativo: la tarjeta usa el mismo que los chips (por lo que dice el texto)', () => {
  const feed = { atis: [
    { callsign: 'LEMD_ATIS', frequency: '118.255', atis_code: 'O', text_atis: ['LANDING RUNWAY 32R. ILS RWY 32R.'] },
    { callsign: 'LEMD_ATIS', frequency: '130.855', atis_code: 'M', text_atis: ['DEPARTURE RUNWAY 36L.'] },
  ], controllers: [] };
  const n = netForAirports(feed, ['LEMD']);
  assert.deepEqual(n.LEMD.atis.map((a) => a.kind), ['arr', 'dep']);
  const d = atisRunwayInfo(n.LEMD, 'dep'), a = atisRunwayInfo(n.LEMD, 'arr');
  assert.equal(d.code, 'M'); assert.equal(d.freq, '130.855'); assert.deepEqual(d.list, ['36L']);
  assert.equal(a.code, 'O'); assert.equal(a.freq, '118.255'); assert.deepEqual(a.list, ['32R']);
});

import { atisWeather } from '../js/atis.js';
test('atisWeather: viento, QNH, CAVOK y temperatura del texto del ATIS', () => {
  const w = atisWeather('LIRF ARR AND DEP ATIS C. 1850Z. WIND 070/03KT CAVOK T05 DP04 QNH 1028HPA.');
  assert.deepEqual([w.wind.dir, w.wind.spd, w.qnh_hpa, w.cavok, w.temp, w.dew, w.time], [70, 3, 1028, true, 5, 4, '18:50Z']);
  const v = atisWeather('WIND VRB02KT VIS 6 KM TEMP M2 DEW POINT M4 QNH 1031');
  assert.equal(v.wind.vrb, true); assert.equal(v.vis_m, 6000); assert.equal(v.qnh_hpa, 1031); assert.deepEqual([v.temp, v.dew], [-2, -4]);
  assert.equal(atisWeather('SIN DATOS').wind, null);
});
