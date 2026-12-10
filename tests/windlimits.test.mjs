// Límites de viento del OM-B (737-800 NG): tablas de cruzado por estado de pista, cola máxima y avisos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { xwLimit, xwState, tailState, phaseOf, condFromWx, windFlags, AUTOLAND, TAIL_MAX } from '../js/windlimits.js';

const T = (es) => es;

test('Cruzado en despegue por estado de pista (tabla FCTM cap. 3, NG winglets)', () => {
  const v = (c) => { const L = xwLimit('to', c); return L.nil ? null : L.ext ? [L.lim, L.ext] : L.lim; };
  assert.equal(v('dry'), 34);
  assert.deepEqual(v('wet'), [25, 33]);
  assert.equal(v('4'), 22);
  assert.equal(v('3'), 20);
  assert.equal(v('2'), 15);
  assert.equal(v('1'), 13);
  assert.equal(v('0'), null);
});

test('Cruzado en aterrizaje por estado de pista (tabla FCTM cap. 6, NG winglets)', () => {
  const v = (c) => { const L = xwLimit('ldg', c); return L.nil ? null : L.lim; };
  assert.deepEqual(['dry', 'wet', '4', '3', '2', '1', '0'].map(v), [40, 40, 35, 25, 17, 15, null]);
});

test('Fase según el papel del aeropuerto y estricto para otros', () => {
  assert.equal(phaseOf('dep'), 'to'); assert.equal(phaseOf('arr'), 'ldg'); assert.equal(phaseOf('alt'), 'ldg'); assert.equal(phaseOf('x'), 'min');
  const m = xwLimit('min', 'wet');
  assert.equal(m.lim, 25); assert.equal(m.ext, 33);
  assert.equal(xwLimit('min', 'dry').lim, 34);
  assert.equal(xwLimit('min', '0').nil, true);
});

test('Estado de pista por defecto según el METAR', () => {
  assert.equal(condFromWx([]), 'dry');
  assert.equal(condFromWx(['-RA']), 'wet');
  assert.equal(condFromWx(['VCSH']), 'dry');
  assert.equal(condFromWx(['BR']), 'dry');
});

test('Estado del cruzado: aviso al 80 % y entre 25 y 33 kt con pista mojada', () => {
  const dry = xwLimit('to', 'dry'), wet = xwLimit('to', 'wet');
  assert.equal(xwState(20, dry), 'ok'); assert.equal(xwState(28, dry), 'warn'); assert.equal(xwState(34, dry), 'warn'); assert.equal(xwState(35, dry), 'bad');
  assert.equal(xwState(25, wet), 'warn'); assert.equal(xwState(33, wet), 'warn'); assert.equal(xwState(34, wet), 'bad');
  assert.equal(xwState(0, xwLimit('ldg', '0')), 'ok'); assert.equal(xwState(5, xwLimit('ldg', '0')), 'bad');
});

test('Cola: máximo 15 kt', () => {
  assert.equal(TAIL_MAX, 15);
  assert.equal(tailState(15), 'warn'); assert.equal(tailState(16), 'bad'); assert.equal(tailState(1), 'ok');
});

test('Avisos: cruzado, cola, despegue en carrera y autoland', () => {
  const f = (o) => windFlags(T, { rwy: '32L', ...o });
  assert.deepEqual(f({ phase: 'to', cond: 'dry', xw: 10, tail: 0 }), []);
  assert.equal(f({ phase: 'to', cond: '3', xw: 21, tail: 0 }).find((x) => x.sev === 'bad').text.includes('pasa el límite (20 kt)'), true);
  assert.ok(f({ phase: 'to', cond: 'dry', xw: 22, tail: 0 }).some((x) => x.text === 'Despegue en carrera muy recomendado'));
  assert.ok(!f({ phase: 'ldg', cond: 'dry', xw: 22, tail: 0 }).some((x) => x.text === 'Despegue en carrera muy recomendado'));
  assert.ok(f({ phase: 'to', cond: 'dry', xw: 0, tail: 11 }).some((x) => x.text === 'Despegue en carrera muy recomendado'));
  assert.ok(f({ phase: 'ldg', cond: 'dry', xw: 0, tail: 16 }).some((x) => x.sev === 'bad' && /15 kt/.test(x.text)));
  assert.ok(f({ phase: 'to', cond: 'wet', xw: 30, tail: 0 }).some((x) => x.sev === 'warn' && /pasa 25 kt/.test(x.text)));
  assert.ok(f({ phase: 'ldg', cond: '0', xw: 3, tail: 0 }).some((x) => x.sev === 'bad' && /NIL/.test(x.text)));
  const al = f({ phase: 'ldg', cond: 'dry', xw: AUTOLAND.cross + 1, tail: 0, vis: 600 });
  assert.ok(al.some((x) => /autoland/.test(x.text)));
  assert.ok(!f({ phase: 'ldg', cond: 'dry', xw: AUTOLAND.cross + 1, tail: 0, vis: 5000 }).some((x) => /autoland/.test(x.text)));
});
