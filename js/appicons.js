// Dibujos de las aplicaciones (viewBox 64×64): formas blancas con detalles de color, para los iconos de inicio.
import { svg } from './util.js';

const W = '#ffffff';
const el = (tag, attrs, ...kids) => svg(tag, attrs, ...kids);
const rot = (deg, cx = 32, cy = 32) => `rotate(${deg} ${cx} ${cy})`;
const polar = (r, deg, cx = 32, cy = 32) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];

const ART = {
  // Avión en vuelo ascendente con su estela
  vuelo: () => [
    el('path', { d: 'M9 53 C 14 36 26 22 47 13', fill: 'none', stroke: W, 'stroke-opacity': '.55', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': '1 6.5' }),
    el('path', { transform: `translate(4 3) ${rot(40)} scale(.9) translate(3.5 3.5)`, fill: W, d: 'M32 6 C34.4 6 35.8 7.8 35.8 10.2 L35.8 23 L55 34 L55 39.5 L35.8 34.2 L35.8 46.5 L41.8 51 L41.8 55.5 L32 52.6 L22.2 55.5 L22.2 51 L28.2 46.5 L28.2 34.2 L9 39.5 L9 34 L28.2 23 L28.2 10.2 C28.2 7.8 29.6 6 32 6 Z' }),
  ],
  // Mapa plegado con chincheta
  mapa: (t) => [
    el('path', { d: 'M7 19 L22 13.5 L22 49.5 L7 55 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M22 13.5 L42 20 L42 56 L22 49.5 Z', fill: W }),
    el('path', { d: 'M42 20 L57 14.5 L57 50.5 L42 56 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M12 42 C 17 40 19 44 22 43 M42 30 C 47 33 52 29 54 31', fill: 'none', stroke: t[1], 'stroke-opacity': '.45', 'stroke-width': 2, 'stroke-linecap': 'round' }),
    el('path', { d: 'M32 43 C25.5 35.5 23.5 31.5 23.5 27.5 A8.5 8.5 0 0 1 40.5 27.5 C40.5 31.5 38.5 35.5 32 43 Z', fill: '#f0483a', stroke: W, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }),
    el('circle', { cx: 32, cy: 27.5, r: 3.4, fill: W }),
  ],
  // Nube de tormenta con rayo y lluvia
  tiempo: () => [
    el('circle', { cx: 21, cy: 30, r: 10, fill: W }),
    el('circle', { cx: 34, cy: 24, r: 14, fill: W }),
    el('circle', { cx: 46, cy: 32, r: 9, fill: W }),
    el('rect', { x: 21, y: 30, width: 25, height: 10, fill: W }),
    el('path', { d: 'M35 33 L25 49 L32.5 49 L28.5 61 L42 43 L34 43 L38 33 Z', fill: '#ffd23f', stroke: '#f0a500', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }),
    el('path', { d: 'M17 46 L14.5 52 M49 46 L46.5 52', stroke: W, 'stroke-opacity': '.85', 'stroke-width': 3.2, 'stroke-linecap': 'round' }),
  ],
  // Calculadora con pantalla y teclas
  calculos: (t) => [
    el('rect', { x: 13, y: 7, width: 38, height: 50, rx: 7, fill: W }),
    el('rect', { x: 18.5, y: 12.5, width: 27, height: 13, rx: 3.5, fill: t[1] }),
    el('rect', { x: 36, y: 17, width: 6.5, height: 3.4, rx: 1.7, fill: W, 'fill-opacity': '.9' }),
    ...[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => el('circle', { cx: 23 + c * 9, cy: 34 + r * 8.2, r: 3, fill: r === 2 && c === 2 ? '#f0483a' : t[1], 'fill-opacity': r === 2 && c === 2 ? 1 : '.85' }))),
  ],
  // Carta de navegación: rosa de los vientos
  cartas: (t) => [
    el('circle', { cx: 32, cy: 32, r: 24, fill: 'none', stroke: W, 'stroke-width': 3.4 }),
    ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const [x1, y1] = polar(a % 90 === 0 ? 19 : 21, a); const [x2, y2] = polar(24, a); return el('line', { x1, y1, x2, y2, stroke: W, 'stroke-width': a % 90 === 0 ? 3.4 : 2, 'stroke-linecap': 'round' }); }),
    el('path', { d: 'M32 10 L38.5 32 L32 28 L25.5 32 Z', fill: '#f0483a' }),
    el('path', { d: 'M32 54 L25.5 32 L32 36 L38.5 32 Z', fill: W }),
    el('path', { d: 'M10 32 L32 25.5 L28 32 L32 38.5 Z', fill: W, 'fill-opacity': '.8' }),
    el('path', { d: 'M54 32 L32 38.5 L36 32 L32 25.5 Z', fill: W, 'fill-opacity': '.8' }),
    el('circle', { cx: 32, cy: 32, r: 3.4, fill: t[1] }),
  ],
  // Portapapeles con comprobaciones
  checklists: (t) => [
    el('rect', { x: 11, y: 10, width: 42, height: 48, rx: 8, fill: W }),
    el('rect', { x: 22, y: 5, width: 20, height: 11, rx: 4.5, fill: t[1], stroke: W, 'stroke-width': 2.4 }),
    ...[0, 1, 2].flatMap((i) => [
      el('path', { d: `M18.5 ${28 + i * 10} l3.6 3.8 7-8.4`, fill: 'none', stroke: i === 2 ? '#c9d2dc' : '#17b26a', 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      el('rect', { x: 35, y: 26 + i * 10, width: 12, height: 4.4, rx: 2.2, fill: t[1], 'fill-opacity': i === 2 ? '.2' : '.45' }),
    ]),
  ],
  // Piloto: busto con galones de capitán
  perfil: (t) => [
    el('circle', { cx: 32, cy: 22, r: 11, fill: W }),
    el('path', { d: 'M10 56 C10 41 20 35 32 35 C44 35 54 41 54 56 Z', fill: W }),
    el('path', { d: 'M24 44 L32 50 L40 44', fill: 'none', stroke: t[1], 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    el('path', { d: 'M24 51 L32 57 L40 51', fill: 'none', stroke: t[1], 'stroke-opacity': '.55', 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  ],
  // Zibo: B737-800 de perfil, tren recogido, despegando sobre la pista con el amanecer detrás
  zibo: (t) => [
    el('ellipse', { cx: 32, cy: 46, rx: 31, ry: 17, fill: '#ff9f43', 'fill-opacity': '.16' }),
    el('ellipse', { cx: 32, cy: 47, rx: 19, ry: 9, fill: '#ffd23f', 'fill-opacity': '.2' }),
    el('path', { d: 'M24 41 L40 41 L61 63 L3 63 Z', fill: W, 'fill-opacity': '.14' }),
    el('path', { d: 'M32 43 V45.2 M32 47.6 V51 M32 54 V59 M32 62 V63.4', stroke: W, 'stroke-opacity': '.8', 'stroke-width': 1.6 }),
    ...[[25.5, 42.4, 1], [38.5, 42.4, 1], [19.6, 49, 1.3], [44.4, 49, 1.3], [12.5, 58.2, 1.7], [51.5, 58.2, 1.7]].map(([x, y, r]) => el('circle', { cx: x, cy: y, r, fill: '#ffd23f' })),
    el('g', { transform: 'translate(32 27) rotate(-8) scale(1.02) translate(-32 -28)' },
      el('path', { d: 'M27 39 L45 39 L55 48 L41 48 Z', fill: W, 'fill-opacity': '.82' }),
      el('path', { d: 'M55 48 L55.8 39.5 L58.4 48 Z', fill: W, 'fill-opacity': '.82' }),
      el('path', { d: 'M4 36 C4 31 9 28 16 28 L46 28 C49.5 28 51 26 52.6 22 L56.4 12.4 C57 11 58 10.6 59.4 10.6 L62 10.6 L59 31 C58.2 36 54 40.5 47 41 L15 41 C8 41 4 40 4 36 Z', fill: W }),
      el('path', { d: 'M5 37.2 C20 38.6 42 38.6 58.4 34.6 L58.8 32.4 C42 36.4 20 36.4 4.6 35 Z', fill: t[0] }),
      el('path', { d: 'M6.2 33.2 C6.7 31.3 8.8 30.2 11.6 30.2 L12.4 33.2 Z', fill: t[1] }),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => el('circle', { cx: 17 + i * 3.6, cy: 33, r: 1, fill: t[1], 'fill-opacity': '.7' })),
      el('path', { d: 'M15.5 44.5 C15.5 41.8 17.6 40.6 21 40.6 H32 V48.4 H21 C17.6 48.4 15.5 47.2 15.5 44.5 Z', fill: W, stroke: t[1], 'stroke-width': 1.4 }),
      el('ellipse', { cx: 17.4, cy: 44.5, rx: 1.9, ry: 3.4, fill: t[1] }),
      el('path', { d: 'M56 12 L60 12', stroke: '#ffd23f', 'stroke-width': 2, 'stroke-linecap': 'round' })),
    el('path', { d: 'M3 28 H12 M1 33 H8', stroke: W, 'stroke-opacity': '.35', 'stroke-width': 1.6, 'stroke-linecap': 'round' }),
  ],
  // Engranaje
  ajustes: (t) => [
    ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => el('rect', { x: 27.5, y: 6, width: 9, height: 12, rx: 3, fill: W, transform: rot(a) })),
    el('circle', { cx: 32, cy: 32, r: 19, fill: W }),
    el('circle', { cx: 32, cy: 32, r: 8.5, fill: t[1] }),
    el('circle', { cx: 32, cy: 32, r: 4, fill: W, 'fill-opacity': '.9' }),
  ],
};

export function appArt(id, tint) {
  const parts = (ART[id] || ART.vuelo)(tint);
  return svg('svg', { viewBox: '0 0 64 64', class: 'art', 'aria-hidden': 'true' }, parts);
}
