import test from 'node:test';
import assert from 'node:assert/strict';
import { hemisphere, levelHemisphere, levelOk, nearestLevels, levelChecks, windByLevel, transFt } from '../js/levels.js';

test('semicircular estándar', () => {
  assert.equal(hemisphere(90), 'E'); assert.equal(hemisphere(270), 'W'); assert.equal(hemisphere(179.9), 'E'); assert.equal(hemisphere(180), 'W');
  assert.equal(levelHemisphere(350), 'E'); assert.equal(levelHemisphere(340), 'W'); assert.equal(levelHemisphere(410), 'E');
  assert.equal(levelHemisphere(430), 'W'); assert.equal(levelHemisphere(450), 'E'); assert.equal(levelHemisphere(470), 'W'); assert.equal(levelHemisphere(245), null);
  assert.ok(levelOk(340, 200)); assert.ok(!levelOk(340, 80));
  assert.deepEqual(nearestLevels(80, 340), { down: 330, up: 350 });
});
test('tramos de crucero por FIR', () => {
  const n = [{ ident: 'A', stage: 'CLB' }, { ident: 'B', stage: 'CRZ', altFt: 34000, trackMag: 100, fir: 'LECM', distLeg: 50 }, { ident: 'C', stage: 'CRZ', altFt: 34000, trackMag: 110, fir: 'LECM', distLeg: 60 }, { ident: 'D', stage: 'CRZ', altFt: 34000, trackMag: 190, fir: 'LIRR', distLeg: 70 }];
  const r = levelChecks(n);
  assert.equal(r.length, 2); assert.equal(r[0].ok, false); assert.equal(r[0].nm, 110); assert.equal(r[1].ok, true);
});
test('viento por nivel: cola positiva y mejor nivel', () => {
  const n = [{ stage: 'CRZ', trackTrue: 90, distLeg: 100, windLevels: [{ ft: 34000, dir: 270, spd: 20, oat: -57 }, { ft: 38000, dir: 90, spd: 10, oat: -60 }] }];
  const r = windByLevel(n, 340);
  assert.equal(Math.round(r[1].comp), 20); assert.equal(Math.round(r[0].comp), -10); assert.ok(r[1].plan && r[1].best);
});
test('transición en pies', () => { assert.equal(transFt(13000), 13000); assert.equal(transFt(70), 7000); assert.equal(transFt(null), null); });
