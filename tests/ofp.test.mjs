import test from 'node:test';
import assert from 'node:assert/strict';
import { findSections, SECTIONS } from '../js/ofpdoc.js';

const page = (n, lines, img = false) => ({ n, img, items: lines.map(([s, y], i) => ({ s, y: y ?? 0.05 + i * 0.03 })) });
const IDS = ['LEMD', 'DM001', 'DM002', 'DM003', 'DM004', 'DM005', 'DM006', 'LEBL'];
const doc = [
  page(1, [['MAV1234 LEMD-LEBL'], ['PLAN FUEL', 0.3], ['TRIP 1200'], ['CONT 60'], ['ALTN 800'], ['FINRES 600'], ['TAXI 150'], ['BLOCK FUEL 2810']]),
  page(2, [['NAVLOG', 0.05], ['WAYPOINT', 0.08], ...IDS.map((x) => [x])]),
  page(3, [['NOTAMS', 0.05], ['LEMD A1234/26 RWY CLSD']]),
  page(4, [['WEATHER', 0.05], ['METAR LEMD 071500Z'], ['TAF LEMD 071100Z']]),
  page(5, [], true),
  page(6, [], true),
];

test('OFP: localiza combustible, puntos, NOTAMs, meteorología y mapas', () => {
  const s = findSections(doc, { idents: IDS, notamIds: ['A1234/26'] });
  assert.deepEqual(s.map((x) => [x.key, x.page]), [['fuel', 1], ['route', 2], ['notam', 3], ['wx', 4], ['maps', 5]]);
  assert.ok(Math.abs(s[0].y - 0.288) < 0.01, 'el combustible apunta a su cabecera, no al inicio de la página');
});

test('OFP: sin secciones reconocibles no devuelve nada ni falla', () => {
  assert.deepEqual(findSections([page(1, [['hola']]), page(2, [['mundo']])], {}), []);
  assert.deepEqual(findSections([], {}), []);
  assert.deepEqual(findSections(null, {}), []);
});

test('OFP: los puntos se encuentran por los identificadores del plan aunque no haya cabecera', () => {
  const d = [page(1, [['Resumen']]), page(2, IDS.map((x) => [x]))];
  const r = findSections(d, { idents: IDS }).find((x) => x.key === 'route');
  assert.equal(r.page, 2);
});

test('OFP: NOTAMs sin identificadores caen en la cabecera, y una sola mención en la portada no cuenta', () => {
  const a = findSections([page(1, [['Resumen'], ['NOTAMS']]), page(2, [['otra cosa']])], {});
  assert.ok(!a.find((x) => x.key === 'notam'));
  const b = findSections([page(1, [['Resumen']]), page(2, [['NOTAMS', 0.04], ['NOTAM A']])], {});
  assert.equal(b.find((x) => x.key === 'notam').page, 2);
});

test('OFP: los mapas son el tramo final de páginas con imagen y poco texto', () => {
  const d = [page(1, [['x']]), page(2, [['y']]), page(3, [], true), page(4, [], true)];
  assert.equal(findSections(d, {}).find((x) => x.key === 'maps').page, 3);
  assert.ok(!findSections([page(1, [], true)], {}).find((x) => x.key === 'maps'));
});

test('OFP: nombres de las secciones en español e inglés', () => {
  assert.equal(SECTIONS.length, 5);
  for (const s of SECTIONS) assert.ok(s.es && s.en);
});
