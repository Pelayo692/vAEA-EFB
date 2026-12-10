import test from 'node:test';
import assert from 'node:assert/strict';
import { findSections, SECTIONS } from '../js/ofpdoc.js';

const page = (n, lines, img = false) => ({ n, img, items: lines.map(([s, y], i) => ({ s, y: y ?? 0.05 + i * 0.03 })) });
const IDS = ['LEMD', 'DM001', 'DM002', 'DM003', 'DM004', 'DM005', 'DM006', 'LEBL'];
const ROUTE = 'LEMD/18L DCT DM001 UN851 DM003 UM871 DM006 DCT LEBL';
const WX = ['LEMD 071500Z 24010KT CAVOK 12/03 Q1021', 'LEBL 071500Z 25012KT 9999 FEW020 15/10 Q1018'];
const keys = (s) => s.map((x) => [x.key, x.page]);

// Un OFP con la maqueta habitual: portada con ruta y combustible, flight log, NOTAMs, weather y mapas
const doc = [
  page(1, [['MAV1234 LEMD-LEBL'], ['ROUTING', 0.2], ['LEMD/18L DCT DM001 UN851 DM003 UM871 DM006 DCT LEBL', 0.22], ['PLAN FUEL', 0.4], ['TRIP 1200'], ['CONT 60'], ['ALTN 800'], ['FINRES 600'], ['TAXI 150'], ['BLOCK FUEL 2810']]),
  page(2, [['FLIGHT LOG', 0.05], ['WAYPOINT', 0.08], ['AWY'], ['DIST'], ['ETE'], ['FUEL'], ['WIND'], ...IDS.map((x) => [x])]),
  page(3, [['NOTAMS', 0.05], ['LEMD A1234/26 RWY CLSD']]),
  page(4, [['WEATHER', 0.05], ['METAR'], ['LEMD 071500Z 24010KT CAVOK 12/03 Q1021'], ['TAF'], ['LEMD 071100Z 0712/0818 24008KT CAVOK']]),
  page(5, [], true),
  page(6, [], true),
];
const HINTS = { idents: IDS, notamIds: ['A1234/26'], route: ROUTE, wx: WX };

test('OFP: localiza combustible, routing, flight log, NOTAMs, weather y mapas', () => {
  const s = findSections(doc, HINTS);
  assert.deepEqual(keys(s), [['route', 1], ['fuel', 1], ['log', 2], ['notam', 3], ['wx', 4], ['maps', 5]]);
  assert.ok(Math.abs(s.find((x) => x.key === 'fuel').y - 0.388) < 0.01, 'el combustible apunta a su cabecera, no al inicio de la página');
});

test('OFP: Routing y Flight log son secciones distintas', () => {
  const s = findSections(doc, HINTS);
  const r = s.find((x) => x.key === 'route'), l = s.find((x) => x.key === 'log');
  assert.equal(r.page, 1);
  assert.equal(l.page, 2);
  assert.ok(Math.abs(r.y - 0.208) < 0.02, 'apunta a la ruta escrita');
});

test('OFP: sin cabeceras, el routing sale de la ruta del plan y el log de la tabla con columnas', () => {
  const d = [
    page(1, [['Resumen'], ['LEMD/18L DCT DM001 UN851 DM003 UM871 DM006 DCT LEBL', 0.3]]),
    page(2, [['WAYPOINT', 0.05], ['AWY'], ['DIST'], ['ETE'], ...IDS.map((x) => [x])]),
  ];
  const s = findSections(d, { idents: IDS, route: ROUTE });
  assert.equal(s.find((x) => x.key === 'route').page, 1);
  assert.equal(s.find((x) => x.key === 'log').page, 2);
});

test('OFP: weather se encuentra por los METAR y TAF del plan aunque la cabecera se llame distinto', () => {
  const d = [page(1, [['Resumen']]), page(2, [['AIRPORT INFORMATION', 0.05], ['LEMD 071500Z 24010KT CAVOK 12/03 Q1021', 0.1]])];
  const w = findSections(d, { wx: WX }).find((x) => x.key === 'wx');
  assert.equal(w.page, 2);
  const e = findSections([page(1, [['x']]), page(2, [['METAR LEMD'], ['TAF LEMD']])], {}).find((x) => x.key === 'wx');
  assert.equal(e.page, 2);
});

test('OFP: sin secciones reconocibles no devuelve nada ni falla', () => {
  assert.deepEqual(findSections([page(1, [['hola']]), page(2, [['mundo']])], {}), []);
  assert.deepEqual(findSections([], {}), []);
  assert.deepEqual(findSections(null, {}), []);
});

test('OFP: NOTAMs sin identificadores caen en la cabecera, y una sola mención en la portada no cuenta', () => {
  const a = findSections([page(1, [['Resumen'], ['NOTAMS']]), page(2, [['otra cosa']])], {});
  assert.ok(!a.find((x) => x.key === 'notam'));
  const b = findSections([page(1, [['Resumen']]), page(2, [['NOTAMS', 0.04], ['NOTAM A']])], {}).find((x) => x.key === 'notam');
  assert.equal(b.page, 2);
});

test('OFP: los mapas son el tramo final de páginas con imagen y poco texto', () => {
  const d = [page(1, [['x']]), page(2, [['y']]), page(3, [], true), page(4, [], true)];
  assert.equal(findSections(d, {}).find((x) => x.key === 'maps').page, 3);
  assert.ok(!findSections([page(1, [], true)], {}).find((x) => x.key === 'maps'));
});

test('OFP: nombres de las secciones', () => {
  assert.deepEqual(SECTIONS.map((s) => s.key), ['fuel', 'route', 'log', 'notam', 'wx', 'maps']);
  assert.equal(SECTIONS.find((s) => s.key === 'route').en, 'Routing');
  assert.equal(SECTIONS.find((s) => s.key === 'log').en, 'Flight log');
  assert.equal(SECTIONS.find((s) => s.key === 'wx').es, 'Weather');
  for (const s of SECTIONS) assert.ok(s.es && s.en);
});
