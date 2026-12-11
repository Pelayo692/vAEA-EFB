// Genera js/world.js: la tierra del mundo (Natural Earth 110 m, dominio público, vía el paquete npm world-atlas)
// ya proyectada con la proyección Natural Earth, como un único trazo SVG. Se ejecuta una sola vez:
//   mkdir /tmp/wg && cd /tmp/wg && npm i world-atlas topojson-client d3-geo
//   node /ruta/a/tools/gen-world.mjs /tmp/wg/node_modules > js/world.js
import { createRequire } from 'node:module';
const base = process.argv[2];
const require = createRequire(base + '/x.js');
const topo = require('topojson-client');
const { geoNaturalEarth1, geoPath } = require('d3-geo');
const atlas = require('world-atlas/land-110m.json');
const all = topo.feature(atlas, atlas.objects.land);
// sin la Antártida (todo lo que queda por debajo de 60° S): no aporta nada a un logbook y pesa mucho
const polys = all.features ? all.features.flatMap((f) => (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates])) : (all.geometry.type === 'MultiPolygon' ? all.geometry.coordinates : [all.geometry.coordinates]);
const land = { type: 'MultiPolygon', coordinates: polys.filter((p) => p[0].some(([, lat]) => lat > -60)) };
const S = 160; // 1 grado de ecuador ≈ unidades; el mapa mide unos 1000 de ancho
const proj = geoNaturalEarth1().scale(S).translate([0, 0]).precision(0.3);
const path = geoPath(proj).digits ? geoPath(proj).digits(1) : geoPath(proj);
const d = path(land);
// medidas del mapa completo
const b = geoPath(proj).bounds({ type: 'Sphere' });
const probe = [[0, 0], [10, 50], [-120, 35], [150, -30]].map((p) => proj(p).map((v) => +v.toFixed(2)));
console.error('bounds', b, 'sample', JSON.stringify(probe), 'bytes', d.length);
console.log(`// Generado por tools/gen-world.mjs (Natural Earth 110 m, dominio público). No editar a mano.\nexport const WORLD_PATH = '${d}';\nexport const WORLD_BOUNDS = ${JSON.stringify(b.map((p) => p.map((v) => +v.toFixed(1))))};\nexport const WORLD_SCALE = ${S};`);
