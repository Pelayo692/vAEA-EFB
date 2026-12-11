// Genera js/world.js: tierra, fronteras y nombres de países (Natural Earth 50 m, dominio público, vía el paquete npm world-atlas)
// ya proyectados con la proyección Natural Earth, como trazos SVG. Se ejecuta una sola vez:
//   mkdir /tmp/wg && cd /tmp/wg && npm i world-atlas topojson-client topojson-simplify d3-geo i18n-iso-countries
//   node /ruta/a/tools/gen-world.mjs /tmp/wg/node_modules [pesoMinimo] > js/world.js
import { createRequire } from 'node:module';
const base = process.argv[2];
const MINW = Number(process.argv[3] || 4e-6);
const require = createRequire(base + '/x.js');
const topo = require('topojson-client');
const simp = require('topojson-simplify');
const { geoNaturalEarth1, geoPath, geoArea } = require('d3-geo');
const iso = require('i18n-iso-countries');
const atlas = simp.simplify(simp.presimplify(require('world-atlas/countries-50m.json')), MINW);

const S = 160;
const proj = geoNaturalEarth1().scale(S).translate([0, 0]).precision(0.3);
const gp = geoPath(proj).digits ? geoPath(proj).digits(1) : geoPath(proj);
const noAnt = (g) => {
  const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  const keep = polys.filter((p) => p[0].some(([, lat]) => lat > -60));
  return keep.length ? { type: 'MultiPolygon', coordinates: keep } : null;
};
const countries = topo.feature(atlas, atlas.objects.countries).features;
// tierra: la unión de los países (sin la Antártida, que no aporta nada a un logbook y pesa mucho)
const landGeo = noAnt(topo.merge(atlas, atlas.objects.countries.geometries));
const land = gp(landGeo);
// fronteras interiores (sin las costas)
const borders = gp(topo.mesh(atlas, atlas.objects.countries, (a, b) => a !== b));
// nombres: el centro del polígono mayor de cada país y su anchura en el mapa
const labels = [];
for (const f of countries) {
  const a2 = iso.numericToAlpha2(String(f.id).padStart(3, '0'));
  if (!a2 || !f.geometry) continue;
  const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
  let best = null, ba = 0;
  for (const p of polys) { const g = { type: 'Polygon', coordinates: p }; const ar = geoArea(g); if (ar > ba) { ba = ar; best = g; } }
  if (!best) continue;
  const [[x0, y0], [x1, y1]] = gp.bounds(best);
  const c = gp.centroid(best);
  const w = x1 - x0;
  if (w < 1.4 || !Number.isFinite(c[0])) continue;
  labels.push([a2, +c[0].toFixed(1), +c[1].toFixed(1), +w.toFixed(1)]);
}
const b = geoPath(proj).bounds({ type: 'Sphere' });
console.error('land', land.length, 'borders', borders.length, 'labels', labels.length);
console.log(`// Generado por tools/gen-world.mjs (Natural Earth 50 m, dominio público). No editar a mano.
export const WORLD_PATH = '${land}';
export const BORDERS_PATH = '${borders}';
// [código ISO, x, y, ancho del país en unidades del mapa]
export const COUNTRY_LABELS = ${JSON.stringify(labels)};
export const WORLD_BOUNDS = ${JSON.stringify(b.map((p) => p.map((v) => +v.toFixed(1))))};
export const WORLD_SCALE = ${S};`);
