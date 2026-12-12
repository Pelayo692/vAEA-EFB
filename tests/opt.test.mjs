import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTakeoff } from '../js/opt.js';

const base = { wKg: 77500, flap: 5, oat: 15, qnh: 1013.25, elevFt: 0, runwayM: 3500, cg: 26, rwy: '36L' };

test('velocidades de referencia a 77 500 kg y flap 5', () => {
  const r = computeTakeoff(base);
  assert.equal(r.v2, 157); assert.ok(r.v1 < r.vr && r.vr < r.v2); assert.equal(r.trim, 5.5);
});
test('pista corta con calor: sobrepeso y empuje pleno', () => {
  const r = computeTakeoff({ ...base, oat: 38, elevFt: 2000, runwayM: 2400 });
  assert.equal(r.overweight, true); assert.equal(r.derate, 'TO'); assert.ok(r.limitKg < 77500);
});
test('pista larga: se reduce empuje y la V1 baja con pista mojada', () => {
  const dry = computeTakeoff(base), wet = computeTakeoff({ ...base, cond: 'wet' });
  assert.notEqual(dry.derate, 'TO'); assert.ok(wet.v1 < dry.v1);
});

import { computeLanding } from '../js/opt.js';
test('aterrizaje: Vapp > Vref y más autofreno acorta la distancia', () => {
  const r = computeLanding({ wKg: 60000, flap: 30, qnh: 1013.25, elevFt: 0, ldaM: 3000, rwy: '36L', wd: 0, ws: 10 });
  assert.ok(r.vapp > r.vref); assert.ok(r.list[1].real > r.list[4].real); assert.ok(r.list[0].real < r.list[4].real); assert.equal(r.fits, true);
  assert.equal(r.list[0].ab, 'MANUAL'); // la lista empieza por MAX MANUAL, la frenada más corta
});
test('aterrizaje: pista corta no cabe', () => {
  assert.equal(computeLanding({ wKg: 65000, flap: 30, qnh: 1013.25, elevFt: 0, ldaM: 1400, cond: 'wet' }).fits, false);
});

test('flap y empuje optimum', () => {
  const o = computeTakeoff({ ...base, flap: 'OPT', runwayM: 2300, wKg: 76000 });
  assert.ok([5, 15].includes(o.flap)); assert.equal(o.flapOpt, true);
});

test('calibrado con el OPT real: 66 400 kg, flap 5, TO-1, tope de temperatura asumida', () => {
  const r = computeTakeoff({ wKg: 66400, flap: 5, oat: 21, qnh: 1007, elevFt: 21, runwayM: 3962, cg: 20, rwy: '34L', wd: 160, ws: 5, thrust: 'TO-1' });
  assert.deepEqual([r.v1, r.vr, r.v2, r.sel], [145, 146, 149, 51]);
  assert.ok(Math.abs(r.n1 - 88.4) < 1);
});

import { matchRunway, parseRunwayIndex } from '../js/rwydb.js';
test('pistas renumeradas por deriva magnética: 25R → 24R', () => {
  const l = ['02', '06L', '06R', '20', '24L', '24R'];
  assert.equal(matchRunway(l, '25R'), '24R'); assert.equal(matchRunway(l, '24R'), '24R'); assert.equal(matchRunway(l, '15'), null);
  assert.equal(matchRunway(['36L', '18R'], '01L'), '36L'); // cuenta circular
});
test('runway_index: pistas con intersecciones', () => {
  const p = parseRunwayIndex('# comentario\nICAO;RWY;TORA;TODA;ASDA;LDA;ELEV;SLOPE;SIDE\r\nLEMD;14L;3502;3502;3502;3502;1998;0.49\r\nLEMD;14L_K3;3350;3350;3350;3350;1998;0.49;R\r\nLEMD;14L_K4;3020;3020;3020;3020;1998;0.49\r\n');
  assert.equal(p.db.LEMD['14L'].intx[0].id, 'K3'); assert.equal(p.db.LEMD['14L'].intx[0].side, 'R');
  assert.equal(p.db.LEMD['14L'].intx[1].side, undefined); assert.equal(p.db.LEMD['14L'].elev, 1998);
});
test('runway_index: CWY/SWY/DTHR y SIDE en la duodécima columna', () => {
  const p = parseRunwayIndex('ICAO;RWY;TORA;TODA;ASDA;LDA;ELEV;SLOPE;CWY;SWY;DTHR;SIDE\r\nLEMD;14L;3502;3602;3552;3402;1998;0.49;100;50;100;\r\nLEMD;14L_K3;3350;3350;3350;3350;1998;0.49;;;;R\r\n');
  assert.equal(p.db.LEMD['14L'].cwy, 100); assert.equal(p.db.LEMD['14L'].swy, 50); assert.equal(p.db.LEMD['14L'].dthr, 100);
  assert.equal(p.db.LEMD['14L'].intx[0].side, 'R'); assert.equal(p.db.LEMD['14L'].intx[0].cwy, 100); // hereda la CWY de la pista
});

test('código de pista RWYCC: 6 seca … 1 mala; mala = más distancia, V1 menor y empuje pleno', () => {
  const r = {};
  for (const c of ['dry', 'wet', '4', '3', '2', '1']) r[c] = computeTakeoff({ ...base, cond: c });
  assert.ok(r.dry.reqM < r.wet.reqM && r.wet.reqM < r['4'].reqM && r['4'].reqM < r['1'].reqM);
  assert.ok(r.dry.v1 > r.wet.v1 && r.wet.v1 > r['1'].v1);
  assert.equal(r['2'].derate, 'TO'); assert.equal(r['2'].fullForced, true);
  assert.ok(computeLanding({ wKg: 60000, flap: 30, qnh: 1013.25, elevFt: 0, ldaM: 4000, cond: '2' }).list.find((x) => x.ab === 'MAX').real > computeLanding({ wKg: 60000, flap: 30, qnh: 1013.25, elevFt: 0, ldaM: 4000, cond: 'dry' }).list.find((x) => x.ab === 'MAX').real);
});

test('flaps de despegue 1, 5, 10, 15 y 25: más flap = menos distancia y velocidades menores', () => {
  const r = {};
  for (const f of [1, 5, 10, 15, 25]) r[f] = computeTakeoff({ ...base, flap: f, thrust: 'FULL' });
  const fl = [1, 5, 10, 15, 25];
  for (let i = 1; i < fl.length; i++) { assert.ok(r[fl[i]].reqM < r[fl[i - 1]].reqM, `dist ${fl[i]}`); assert.ok(r[fl[i]].v2 < r[fl[i - 1]].v2, `v2 ${fl[i]}`); assert.equal(r[fl[i]].flap, fl[i]); }
});
