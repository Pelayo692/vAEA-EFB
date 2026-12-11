import test from 'node:test';
import assert from 'node:assert/strict';
import { landingClass, gcNm, project, summarize, demoFlights, weekStart } from '../js/logbook-core.js';

const POS = { LEMD: [40.4722, -3.5609], LIRF: [41.8118, 12.2523], LEBL: [41.2971, 2.0785], LPPT: [38.7813, -9.1359], LSZH: [47.4647, 8.5492] };
const VA = { LEMD: { iata: 'MAD' }, LIRF: { iata: 'FCO' }, LEBL: { iata: 'BCN' }, LPPT: { iata: 'LIS' }, LSZH: { iata: 'ZRH' } };
const NOW = new Date(2026, 11, 11, 12, 0, 0).getTime();   // viernes 11/12/2026
const day = (n, h = 10) => { const d = new Date(NOW); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.getTime(); };
let id = 0;
const fl = (o) => ({ id: String(++id), callsign: 'AEA1', flight: '', minutes: 60, distance: 0, points: 100, score: 90, landing: -180, status: 'accepted', reg: '', type: '', ...o });

test('clases de aterrizaje: mantequilla, suave, normal y duro', () => {
  assert.equal(landingClass(-120), 'butter');
  assert.equal(landingClass(150), 'butter');
  assert.equal(landingClass(-151), 'good');
  assert.equal(landingClass(-200), 'good');
  assert.equal(landingClass(-320), 'ok');
  assert.equal(landingClass(-401), 'hard');
  assert.equal(landingClass(null), null);
  assert.equal(landingClass(0), null);
});

test('distancia ortodrómica LEMD–LIRF y proyección Natural Earth como d3', () => {
  const d = gcNm(POS.LEMD, POS.LIRF);
  assert.ok(d > 710 && d < 730, String(d));
  const [x, y] = project(40.4722, -3.5609);
  assert.ok(Math.abs(x - -7.97) < 0.05 && Math.abs(y - -114.24) < 0.05, `${x},${y}`);
  assert.deepEqual(project(0, 0).map((v) => Math.round(v) + 0), [0, 0]);
});

test('resumen: totales solo con vuelos aceptados, mejor aterrizaje, racha y destinos nuevos', () => {
  const flights = [
    fl({ dep: 'LEMD', arr: 'LIRF', when: day(20), landing: -310, minutes: 150, distance: 760 }),
    fl({ dep: 'LIRF', arr: 'LEMD', when: day(19), landing: -140 }),
    fl({ dep: 'LEMD', arr: 'LEBL', when: day(10), landing: -95, minutes: 70 }),
    fl({ dep: 'LEBL', arr: 'LEMD', when: day(9), landing: -180 }),
    fl({ dep: 'LEMD', arr: 'LPPT', when: day(2), landing: -60, minutes: 75 }),
    fl({ dep: 'LPPT', arr: 'LEMD', when: day(1), status: 'pending', landing: -500 }),
    fl({ dep: 'LEMD', arr: 'LSZH', when: day(30), status: 'rejected', landing: -900 }),
  ];
  const s = summarize(flights, { va: VA, pos: POS, now: NOW });
  assert.equal(s.totals.flights, 5);
  assert.equal(s.totals.pending, 1);
  assert.equal(s.totals.minutes, 150 + 60 + 70 + 60 + 75);
  assert.equal(s.totals.airports, 4);                       // LEMD, LIRF, LEBL, LPPT (LSZH fue rechazado)
  assert.equal(s.bestLanding.landing, -60);
  assert.equal(s.butter, 3);                                // -140, -95, -60
  assert.equal(s.streak.current, 4);                        // -60, -180, -95, -140 seguidos; el de -310 corta
  assert.equal(s.streak.best, 4);
  assert.equal(s.hub, 'LEMD');
  assert.deepEqual(s.unvisited, ['LSZH']);
  assert.equal(s.vaVisited, 4);
  assert.equal(s.vaTotal, 5);
  const byId = Object.fromEntries(s.flights.map((f) => [f.dep + f.arr, f]));
  assert.equal(byId.LEMDLIRF.isNew, true);
  assert.equal(byId.LIRFLEMD.isNew, false);                 // LEMD ya estaba pisado
  assert.equal(byId.LEMDLPPT.isNew, true);
  assert.equal(s.flights[0].when > s.flights.at(-1).when, true);   // más reciente primero
  assert.equal(s.longest.minutes, 150);
});

test('distancia: la del PIREP si es creíble, la ortodrómica si falta o viene en otra unidad', () => {
  const s = summarize([
    fl({ dep: 'LEMD', arr: 'LIRF', when: day(5), distance: 790 }),
    fl({ dep: 'LEMD', arr: 'LEBL', when: day(4), distance: 0 }),
    fl({ dep: 'LEMD', arr: 'LSZH', when: day(3), distance: 6000 }),
  ], { va: VA, pos: POS, now: NOW });
  const d = Object.fromEntries(s.flights.map((f) => [f.arr, f.distNm]));
  assert.equal(d.LIRF, 790);
  assert.ok(d.LEBL > 260 && d.LEBL < 290, String(d.LEBL));
  assert.ok(d.LSZH < 700, String(d.LSZH));
});

test('constancia: semanas seguidas con vuelos (la semana en curso vacía no rompe la racha)', () => {
  const mon = weekStart(NOW);                                // lunes de esta semana
  const mk = (daysAgoFromMon) => fl({ dep: 'LEMD', arr: 'LEBL', when: mon - daysAgoFromMon * 86400000 + 10 * 3600000 });
  const flights = [mk(2), mk(9), mk(16)];                    // semanas -1, -2, -3 (esta semana, ninguno)
  assert.equal(summarize(flights, { va: VA, pos: POS, now: NOW }).weekStreak, 3);
  const withThis = [...flights, fl({ dep: 'LEMD', arr: 'LEBL', when: NOW - 3600000 })];
  assert.equal(summarize(withThis, { va: VA, pos: POS, now: NOW }).weekStreak, 4);
  assert.equal(summarize([mk(30)], { va: VA, pos: POS, now: NOW }).weekStreak, 0);
});

test('sugerencia del día: un destino de la VA sin visitar, distinto cada día, a una distancia razonable', () => {
  const flights = [fl({ dep: 'LEMD', arr: 'LEBL', when: day(3) })];
  const a = summarize(flights, { va: VA, pos: POS, now: NOW }).suggestion;
  assert.ok(a && ['LIRF', 'LPPT', 'LSZH'].includes(a.icao) && a.from === 'LEMD' && a.nm > 100);
  assert.equal(summarize(flights, { va: VA, pos: POS, now: NOW + 3 * 3600000 }).suggestion.icao, a.icao);   // el mismo día, la misma
});

test('vuelos de demostración: reproducibles y con aterrizajes de todo tipo', () => {
  const pos = { ...POS };
  const va = { ...VA, EGLL: {}, LFPG: {} };
  pos.EGLL = [51.47, -0.4543]; pos.LFPG = [49.0097, 2.5479];
  const a = demoFlights({ now: NOW, pos, va }), b = demoFlights({ now: NOW, pos, va });
  assert.deepEqual(a, b);
  assert.ok(a.length > 15);
  assert.ok(a.every((f) => f.when < NOW && f.dep && f.arr));
});

test('PIREP de vAMSYS → vuelo del logbook (aceptado, pendiente y sin aterrizaje)', async () => {
  const { normalizeFlight } = await import('../js/vamsys.js');
  const f = normalizeFlight({ id: 77, status: 'accepted', departure_time: '2026-12-03T10:30:00Z', flight_time: 125, distance: 720, points: 143, score: 96, landing_rate: -58, callsign: 'AEA123', flight_number: '123', departure: { icao: 'lemd' }, arrival: 'lppt', aircraft: { registration: 'ec-lqx', type_code: 'b738' } });
  assert.equal(f.id, '77'); assert.equal(f.dep, 'LEMD'); assert.equal(f.arr, 'LPPT');
  assert.equal(f.when, Date.parse('2026-12-03T10:30:00Z'));
  assert.equal(f.minutes, 125); assert.equal(f.distance, 720); assert.equal(f.landing, -58);
  assert.equal(f.reg, 'EC-LQX'); assert.equal(f.type, 'B738');
  const p = normalizeFlight({ id: 78, status: 'pending', created_at: '2026-12-04T09:00:00Z', landing_rate: null });
  assert.equal(p.landing, null); assert.equal(p.when, Date.parse('2026-12-04T09:00:00Z')); assert.equal(p.minutes, 0);
  assert.equal(normalizeFlight({ id: 1, landing_rate: '' }).landing, null);
  assert.equal(normalizeFlight({ id: 1, departure_time: 'x' }).when, 0);
});
