import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNotams, classifyNotam, activeNotams, brief } from '../js/notams.js';

const N = (text, extra = {}) => normalizeNotams([{ location_icao: 'LIRF', notam_id: 'A1/26', notam_text: text, ...extra }])[0];

test('extrae el texto E) y clasifica', () => {
  const n = N('Q) LIRR/QMRLC/IV/NBO/A/000/999/ A) LIRF B) 2612091000 C) 2612121800 E) RWY 16L/34R CLSD DUE WIP F) SFC G) UNL');
  assert.equal(n.text, 'RWY 16L/34R CLSD DUE WIP');
  const c = classifyNotam(n); assert.equal(c.kind, 'rwy'); assert.deepEqual(c.rwys, ['16L', '34R']);
});
test('aeródromo cerrado, ayudas, espacio aéreo y resto', () => {
  assert.equal(classifyNotam(N('AD CLSD TO ALL TRAFFIC')).sev, 'bad');
  assert.equal(classifyNotam(N('ILS RWY 25R U/S')).kind, 'nav');
  assert.equal(classifyNotam(N('TEMPO RESTRICTED AREA LIR12 ACTIVE')).kind, 'air');
  assert.equal(classifyNotam(N('TWY B CLSD')).kind, 'other');
  assert.equal(classifyNotam(N('CRANE ERECTED 300FT AGL', { notam_is_obstacle: '1' })).kind, 'other');
});
test('ventana de vigencia y resumen', () => {
  const a = N('RWY 06 CLSD', { date_effective: 1000000000, date_expire: 1000002000 });
  assert.equal(activeNotams([a], 1000003000e3, 1000004000e3).length, 0); assert.equal(activeNotams([a], 1000001500e3, 1000004000e3).length, 1);
  assert.equal(activeNotams([N('X')], null, null).length, 1);
  assert.ok(brief(N('A'.repeat(300))).length <= 120);
});

test('fechas ISO de SimBrief y NOTAMs colgados de cada aeropuerto', async () => {
  const { normalizeOfp } = await import('../js/simbrief.js');
  const o = normalizeOfp({ origin: { icao_code: 'LEMD', notam: [{ location_icao: 'LEMD', notam_id: '1', notam_text: 'RWY 32L CLSD', date_effective: '2026-12-09T04:40:00Z', date_expire: '' }] }, destination: { icao_code: 'LIRF', notam: { location_icao: 'LIRF', notam_id: '2', notam_text: 'ILS RWY 16L U/S', date_effective: '2026-12-09T04:40:00Z', date_expire: '2026-12-10T04:40:00Z' } } });
  assert.equal(o.notams.length, 2); assert.equal(o.notams[0].from, Date.parse('2026-12-09T04:40:00Z')); assert.equal(o.notams[0].to, null);
});
