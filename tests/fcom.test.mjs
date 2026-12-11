// Motor del FCOM. Las tablas no están en el repositorio: se ejecuta solo si PERF_FCOM apunta a perf-fcom.json
//   PERF_FCOM=/ruta/perf-fcom.json node --test tests/fcom.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeFcom } from '../js/fcom.js';
import { computeTakeoff, computeLanding } from '../js/opt.js';

const file = process.env.PERF_FCOM;
const skip = !file || !fs.existsSync(file);
const F = skip ? null : makeFcom(JSON.parse(fs.readFileSync(file, 'utf8')));
const LEBL = { elevFt: 14, qnh: 1013.25, runwayM: 3346, cond: 'dry', cg: 20, ac: 'ON', ai: 'OFF', slope: 0, rwy: '24R', wd: 0, ws: 0 };

test('límites de peso: valores de la tabla del FCOM (flap 5, nivel del mar)', { skip }, () => {
  const a = F.limits.weight({ fieldM: 3400, paFt: 0, oat: 46 });
  assert.equal(Math.round(a.field), 83400); assert.equal(Math.round(a.climb), 76600);
  const b = F.limits.weight({ fieldM: 3400, paFt: 0, oat: 50 });
  assert.equal(Math.round(b.field), 81100); assert.equal(Math.round(b.climb), 73900);
});

test('26K, 65 t, LEBL 24R, 15 °C: empuje pleno y temperatura asumida', { skip }, () => {
  const full = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'FULL', fcom: F });
  assert.deepEqual([full.v1, full.vr, full.v2, full.n1, full.trim], [135, 137, 147, 98.0, 5.5]);
  const atm = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO', fcom: F });
  assert.deepEqual([atm.sel, atm.n1, atm.v1, atm.vr, atm.v2], [56, 90.4, 139, 141, 144]);
});

test('75 t: la temperatura asumida la limita el peso de ascenso (no la tabla 1)', { skip }, () => {
  const atm = computeTakeoff({ ...LEBL, wKg: 75000, flap: 5, oat: 15, thrust: 'TO', fcom: F });
  assert.equal(atm.sel, 39); // límites 26K del FPPM
  assert.ok(atm.vr <= atm.v2 && atm.v1 <= atm.vr);
});

test('frío (−10 °C): la temperatura asumida sube hasta el tope de la tabla 1, no hasta OAT + 60', { skip }, () => {
  const atm = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: -10, thrust: 'TO', fcom: F });
  assert.deepEqual([atm.sel, atm.n1], [56, 87]);
  const full = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: -10, thrust: 'FULL', fcom: F });
  assert.equal(full.n1, 94.0);
});

test('LEMD 18L (1998 ft), 65 t, 15 °C: temperatura asumida 52 °C (flap óptimo 1) sin aviso de fuera de tablas', { skip }, () => {
  const LEMD = { ...LEBL, elevFt: 1998, qnh: 1013, runwayM: 3497, rwy: '18L' };
  const atm = computeTakeoff({ ...LEMD, wKg: 65000, flap: 'OPT', oat: 15, thrust: 'TO', fcom: F });
  assert.deepEqual([atm.flap, atm.sel, atm.n1, atm.v1, atm.vr, atm.v2, atm.trim], [1, 52, 91.7, 145, 147, 150, 5.5]);
  assert.ok(!atm.fcomFlags.outOfTable);
});

test('24K, 65 t, LEBL 24R, 15 °C: FULL = derate fijo sin temperatura asumida (N1 93.8); ATM a 24K sigue su tabla 1', { skip }, () => {
  const full24 = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO-1', noAtm: true, fcom: F });
  assert.deepEqual([full24.derate, full24.sel, full24.n1], ['TO-1', null, 93.8]);
  assert.ok(full24.v1 <= full24.vr && full24.vr <= full24.v2);
  const atm24 = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO-1', fcom: F });
  assert.equal(atm24.derate, 'TO-1');
  assert.ok(atm24.sel > 15 && atm24.n1 < 93.8);
});

test('sin tablas el cálculo sigue funcionando (modelo aproximado)', () => {
  const r = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO' });
  assert.equal(r.fcom, false);
  assert.ok(Number.isFinite(r.v1) && Number.isFinite(r.n1));
});

test('aterrizaje: distancias de referencia del FPPM (60 000 kg, nivel del mar, ISA, sin viento, VREF)', { skip }, async () => {
  const q = { wKg: 60000, cond: 'dry' };
  assert.equal(Math.round(F.landing.distance({ ...q, flap: 30, ab: '3' })), 1610);
  assert.equal(Math.round(F.landing.distance({ ...q, flap: 40, ab: 'MAX' })), 1070);
  assert.equal(Math.round(F.landing.distance({ ...q, flap: 15, ab: '1' })), 2465);
  // +5 t de peso en flap 30, autofreno 3: +105 m; viento de cola de 10 kt: +235 m; pista mojada (buena): mucho más larga
  assert.equal(Math.round(F.landing.distance({ ...q, wKg: 65000, flap: 30, ab: '3' })), 1715);
  assert.equal(Math.round(F.landing.distance({ ...q, flap: 30, ab: '3', headKt: -10 })), 1845);
  assert.equal(Math.round(F.landing.distance({ ...q, flap: 30, ab: '3', cond: 'wet' })), 1860);
  const { computeLanding } = await import('../js/opt.js');
  const r = computeLanding({ wKg: 60000, qnh: 1013.25, elevFt: 0, ldaM: 4000, oat: 15, rwy: '36', wd: 0, ws: 0, flap: 30, ab: '3', fcom: F });
  assert.equal(r.tables, true); assert.equal(r.real, 1693); assert.ok(Math.abs(r.req - 1692.5 * 1.67) < 1.5); // despacho seco ×1,67 con viento nulo
});

test('límites por flap del FPPM (26K): flap 5 seco, 15 °C, 2000 ft, 2500 m ≈ 75,8 t; más flap = más peso de campo', { skip }, () => {
  const w = (flap) => F.limitsF.weight({ cond: 'dry', flap, fieldM: 2500, paFt: 2000, oat: 15 });
  assert.ok(Math.abs(w(5).field - 75800) < 400);
  assert.ok(w(25).field > w(15).field && w(15).field > w(5).field && w(5).field > w(1).field);
  assert.ok(w(1).climb > w(5).climb && w(5).climb > w(25).climb); // más flap = menos peso de ascenso
});

test('límites por derate (FPPM): 22K < 24K < 26K con las mismas condiciones, y los tres bajan con el peso de campo', { skip }, () => {
  const w = (d, flap) => F.limitsOf(d).weight({ cond: 'dry', flap, fieldM: 2500, paFt: 2000, oat: 15 }).min;
  for (const flap of [1, 5, 10, 15, 25]) assert.ok(w('TO-2', flap) < w('TO-1', flap) && w('TO-1', flap) < w('TO', flap), `flap ${flap}`);
  const short = F.limitsOf('TO-1').weight({ cond: 'dry', flap: 5, fieldM: 2000, paFt: 2000, oat: 15 }).field;
  const long = F.limitsOf('TO-1').weight({ cond: 'dry', flap: 5, fieldM: 3000, paFt: 2000, oat: 15 }).field;
  assert.ok(short < long);
});

test('derate fijo: TO-1 y TO-2 usan sus propios límites y el %N1 de su tabla; TO-2 no trae temperatura asumida', { skip }, () => {
  const r1 = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO-1', noAtm: true, fcom: F });
  const r2 = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'TO-2', fcom: F });
  assert.deepEqual([r2.derate, r2.sel, r2.n1], ['TO-2', null, 91.6]);
  assert.ok(r2.n1 < r1.n1 && r2.trim >= r1.trim);
  assert.equal(F.rating('22k').hasAtm, false);
  // un avión cargado al límite del 22K ya no cabe en TO-2 y pasa a TO-1
  const heavy = computeTakeoff({ ...LEBL, wKg: 69000, flap: 5, oat: 15, thrust: 'OPT', fcom: F });
  assert.notEqual(heavy.derate, 'TO-2');
});

test('pista mojada: V1 de las tablas de pista mojada del FPPM (VR igual que en seco)', { skip }, () => {
  const dry = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'FULL', fcom: F });
  const wet = computeTakeoff({ ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'FULL', cond: 'wet', fcom: F });
  assert.equal(wet.vr, dry.vr);
  assert.ok(Math.abs(wet.v2 - dry.v2) <= 1);
  assert.equal(wet.v1, 127);
  assert.ok(wet.v1 < dry.v1);
});

test('distancia necesaria: sale de invertir el peso límite de campo del FPPM (pista más corta = más peso límite)', { skip }, () => {
  const r = computeTakeoff({ ...LEBL, wKg: 70000, flap: 5, oat: 15, thrust: 'FULL', fcom: F });
  assert.equal(r.tableDist, true);
  // a esa pista exacta el peso límite de campo es el peso
  const w = F.limitsF.weight({ cond: 'dry', flap: 5, fieldM: r.reqM, paFt: r.pa, oat: 15, packsOff: false }).field;
  assert.ok(Math.abs(w - 70000) < 60, String(w));
  const heavy = computeTakeoff({ ...LEBL, wKg: 76000, flap: 5, oat: 15, thrust: 'FULL', fcom: F });
  assert.ok(heavy.reqM > r.reqM);
  const red = computeTakeoff({ ...LEBL, wKg: 70000, flap: 5, oat: 15, thrust: 'TO-2', fcom: F });
  assert.ok(red.reqM > r.reqM);
});

test('clearway y stopway ajustan V1 con las tablas del FPPM (seca: clearway − stopway; mojada: solo stopway, sin clearway)', { skip }, () => {
  const b = { ...LEBL, wKg: 65000, flap: 5, oat: 15, thrust: 'FULL', fcom: F, toraM: 3346 };
  const base = computeTakeoff(b);
  const cw = computeTakeoff({ ...b, cwyM: 200 });
  const sw = computeTakeoff({ ...b, swyM: 200 });
  assert.ok(cw.v1 < base.v1, 'con clearway V1 baja');
  assert.ok(sw.v1 >= base.v1, 'con stopway V1 sube o igual');
  assert.equal(cw.vr, base.vr);
  const wet = computeTakeoff({ ...b, cond: 'wet' });
  assert.equal(computeTakeoff({ ...b, cond: 'wet', cwyM: 200 }).v1, wet.v1); // en mojada no se usa clearway
  assert.ok(computeTakeoff({ ...b, cond: 'wet', swyM: 200 }).v1 > wet.v1);
});

test('VREF de la tabla del QRH por flap y peso (60 t: 149 / 142 / 134)', { skip }, () => {
  assert.deepEqual([15, 30, 40].map((f) => F.vref(f, 60000)), [149, 142, 134]);
  assert.equal(F.vref(30, 65000), 148); // interpolado entre 60 t (142) y 70 t (153), redondeado
  const r = computeLanding({ wKg: 62900, flap: 30, qnh: 1013, elevFt: 0, ldaM: 3000, fcom: F });
  assert.equal(r.vref, F.vref(30, 62900));
});
