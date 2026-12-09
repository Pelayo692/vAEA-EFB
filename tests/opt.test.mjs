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
  const dry = computeTakeoff(base), wet = computeTakeoff({ ...base, wet: true });
  assert.notEqual(dry.derate, 'TO'); assert.ok(wet.v1 < dry.v1);
});
