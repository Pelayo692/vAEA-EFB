// Dibujos de las aplicaciones (viewBox 64×64): formas blancas con detalles de color, para los iconos de inicio.
import { svg } from './util.js';

const W = 'url(#ag)'; // blanco "cristal": degradado suave de arriba (opaco) a abajo (translúcido)
const Y = 'url(#ay)', R = 'url(#ar)', GR = 'url(#an)';
const el = (tag, attrs, ...kids) => svg(tag, attrs, ...kids);
const rot = (deg, cx = 32, cy = 32) => `rotate(${deg} ${cx} ${cy})`;
const polar = (r, deg, cx = 32, cy = 32) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];

const ART = {
  // Flight: horizonte artificial, círculo grande con la línea del horizonte
  vuelo: () => [
    el('circle', { cx: 32, cy: 32, r: 26, fill: 'none', stroke: W, 'stroke-width': 3.5 }),
    el('path', { d: 'M10 32 L54 32', fill: 'none', stroke: W, 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
  ],
  // Mapa en vivo visto desde arriba: terreno con contraste, retícula, avión grande en el centro y norte arriba a la derecha
  mapa: (t) => [
    el('path', { d: 'M4 4 L32 4 C 30 12 22 18 13 17 C 6 16 3 10 4 4 Z', fill: t[1], 'fill-opacity': '.55' }),
    el('path', { d: 'M42 18 C 52 15 60 21 60 30 C 60 39 52 44 45 41 C 38 38 36 22 42 18 Z', fill: t[1], 'fill-opacity': '.5' }),
    el('path', { d: 'M6 44 C 14 39 26 42 31 49 C 35 55 29 61 20 60 C 11 59 4 52 6 44 Z', fill: W, 'fill-opacity': '.3' }),
    el('path', { d: 'M46 48 C 52 46 58 49 58 54 C 58 58 54 61 50 60 C 46 59 43 52 46 48 Z', fill: W, 'fill-opacity': '.22' }),
    el('path', { d: 'M32 4 L32 60 M4 32 L60 32', fill: 'none', stroke: W, 'stroke-opacity': '.4', 'stroke-width': 2 }),
    el('circle', { cx: 50, cy: 12, r: 8.5, fill: t[1], stroke: W, 'stroke-width': 2 }),
    el('path', { d: 'M50 6.5 L53.5 14.5 L50 12.5 L46.5 14.5 Z', fill: W }),
    el('path', { fill: W, d: 'M32 15 L35.2 28 L45 34 L45 38 L35.2 35 L35.2 44 L38.8 47.5 L38.8 51 L32 49.2 L25.2 51 L25.2 47.5 L28.8 44 L28.8 35 L19 38 L19 34 L28.8 28 Z' }),
  ],
  // Tiempo: radar meteorológico, círculos concéntricos, barrido y nube en el centro
  tiempo: () => [
    el('circle', { cx: 32, cy: 32, r: 26, fill: 'none', stroke: W, 'stroke-width': 2.5, 'stroke-opacity': '.95' }),
    el('circle', { cx: 32, cy: 32, r: 19, fill: 'none', stroke: W, 'stroke-width': 2, 'stroke-opacity': '.7' }),
    el('circle', { cx: 32, cy: 32, r: 12, fill: 'none', stroke: W, 'stroke-width': 2, 'stroke-opacity': '.7' }),
    el('circle', { cx: 32, cy: 32, r: 5, fill: 'none', stroke: W, 'stroke-width': 1.5, 'stroke-opacity': '.5' }),
    el('path', { d: 'M32 32 L50 13 A26 26 0 0 1 58 32 Z', fill: W, 'fill-opacity': '.28' }),
    el('circle', { cx: 26, cy: 35, r: 5, fill: W }),
    el('circle', { cx: 32, cy: 31, r: 6.5, fill: W }),
    el('circle', { cx: 38, cy: 35, r: 5, fill: W }),
    el('rect', { x: 26, y: 35, width: 12, height: 5, fill: W }),
  ],
  // Performance: curva ascendente sobre ejes, con marcador en la curva
  calculos: (t) => [
    el('path', { d: 'M10 54 L10 10 M10 54 L56 54', fill: 'none', stroke: W, 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
    el('path', { d: 'M10 50 C 18 42 22 36 28 30 C 34 24 38 26 44 18 C 48 12 52 10 56 6', fill: 'none', stroke: W, 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
    el('path', { d: 'M56 6 L49 7 L52.5 12.5 Z', fill: W }),
    el('line', { x1: 28, y1: 54, x2: 28, y2: 30, stroke: W, 'stroke-opacity': '.6', 'stroke-width': 2, 'stroke-dasharray': '3 3' }),
    el('circle', { cx: 28, cy: 30, r: 4.5, fill: W, stroke: t[1], 'stroke-width': 2 }),
    el('circle', { cx: 28, cy: 30, r: 1.8, fill: R }),
  ],
  // Carta de navegación plegada, con la ruta y un punto de ruta
  cartas: (t) => [
    el('path', { d: 'M5 18 L21 12 L21 50 L5 56 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M21 12 L43 19 L43 57 L21 50 Z', fill: W }),
    el('path', { d: 'M43 19 L59 13 L59 51 L43 57 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M10 46 C 18 40 24 44 31 36 L47 25', fill: 'none', stroke: t[1], 'stroke-opacity': '.8', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-dasharray': '4 3' }),
    el('path', { d: 'M31 29 L38 36 L31 43 L24 36 Z', fill: R, stroke: W, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }),
    el('circle', { cx: 31, cy: 36, r: 2, fill: W }),
  ],
  // Portapapeles con comprobaciones
  checklists: (t) => [
    el('rect', { x: 11, y: 10, width: 42, height: 48, rx: 8, fill: W }),
    el('rect', { x: 22, y: 5, width: 20, height: 11, rx: 4.5, fill: t[1], stroke: W, 'stroke-width': 2.4 }),
    ...[0, 1, 2].flatMap((i) => [
      el('path', { d: `M18.5 ${28 + i * 10} l3.6 3.8 7-8.4`, fill: 'none', stroke: i === 2 ? '#c9d2dc' : GR, 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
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
  // Zibo: B737 visto de lado, silueta horizontal con la cola a la izquierda
  zibo: (t) => [
    el('path', { d: 'M12 29 L16 12 L21 12 L22 28 Z', fill: W }),
    el('path', { d: 'M6 36 Q6 30 14 29 L50 26 Q58 26 60 30 Q61 34 56 36 L16 40 Q8 40 6 36 Z', fill: W }),
    el('path', { d: 'M30 40 L38 50 L44 50 L38 39 Z', fill: W }),
    el('path', { d: 'M12 38 L16 44 L20 44 L16 38 Z', fill: W }),
    el('ellipse', { cx: 42, cy: 44, rx: 4.5, ry: 2.8, fill: W }),
    el('path', { d: 'M52 28 L57 29 L56 31 L51 30 Z', fill: t[1], 'fill-opacity': '.7' }),
    el('path', { d: 'M24 31 L50 29', fill: 'none', stroke: t[1], 'stroke-opacity': '.5', 'stroke-width': 1.5, 'stroke-linecap': 'round' }),
  ],
  // Fallos: triángulo de aviso con exclamación, ondas de alarma y la luz ámbar de «master caution»
  fallos: (t) => [
    el('path', { d: 'M14 24 C9 29 9 37 14 42 M50 24 C55 29 55 37 50 42 M8.5 19 C1.5 27 1.5 39 8.5 47 M55.5 19 C62.5 27 62.5 39 55.5 47', fill: 'none', stroke: W, 'stroke-opacity': '.5', 'stroke-width': 3, 'stroke-linecap': 'round' }),
    el('polygon', { points: '33.2,13.4 56.2,54.4 10.2,54.4', fill: '#000', 'fill-opacity': '.25', stroke: '#000', 'stroke-opacity': '.25', 'stroke-width': 7, 'stroke-linejoin': 'round' }),
    el('polygon', { points: '32,11 55,52 9,52', fill: W, stroke: W, 'stroke-width': 7, 'stroke-linejoin': 'round' }),
    el('rect', { x: 28.6, y: 25, width: 6.8, height: 17, rx: 3.4, fill: t[1] }),
    el('circle', { cx: 32, cy: 47.2, r: 3.9, fill: t[1] }),
    el('circle', { cx: 32, cy: 47.2, r: 1.5, fill: Y }),
  ],
  // Logbook: libro de a bordo dorado sobre noche, con la ruta grabada, el sello de estrella y el marcapáginas
  logbook: () => {
    const spark = (x, y, k, o) => el('path', { d: 'M0 -3 L.8 -.8 L3 0 L.8 .8 L0 3 L-.8 .8 L-3 0 L-.8 -.8Z', fill: '#fff', 'fill-opacity': o, transform: `translate(${x} ${y}) scale(${k})` });
    const defs = el('defs', {},
        el('linearGradient', { id: 'lbgold', x1: 0, y1: 0, x2: 1, y2: 1 }, el('stop', { offset: 0, 'stop-color': '#ffe9a0' }), el('stop', { offset: .5, 'stop-color': '#f6bf45' }), el('stop', { offset: 1, 'stop-color': '#d98a1a' })),
        el('linearGradient', { id: 'lbpage', x1: 0, y1: 0, x2: 0, y2: 1 }, el('stop', { offset: 0, 'stop-color': '#ffffff' }), el('stop', { offset: 1, 'stop-color': '#d6defa' })));
    const body = [
      spark(53, 11, 1.25, '.95'), spark(8.5, 22, .8, '.7'), spark(57, 33, .6, '.6'),
      el('rect', { x: 17.5, y: 11.5, width: 36, height: 47, rx: 4.5, fill: 'url(#lbpage)' }),
      el('path', { d: 'M53.5 17 V54 M51.6 14.4 V56', stroke: '#9fb0e6', 'stroke-width': .9, 'stroke-linecap': 'round', fill: 'none', 'stroke-opacity': '.8' }),
      el('path', { d: 'M38.5 56 V61.4 L42 59 L45.5 61.4 V56 Z', fill: R }),
      el('rect', { x: 11.5, y: 7.5, width: 38, height: 49, rx: 5.5, fill: 'url(#lbgold)' }),
      el('path', { d: 'M17.5 8 V56', stroke: '#a8641a', 'stroke-opacity': '.45', 'stroke-width': 1.4 }),
      el('path', { d: 'M11.5 13 A5.5 5.5 0 0 1 17 7.5 H18 V56.5 H17 A5.5 5.5 0 0 1 11.5 51 Z', fill: '#a8641a', 'fill-opacity': '.28' }),
      el('path', { d: 'M22 41 C25.5 27.5 34.5 20 44.5 17.4', fill: 'none', stroke: '#13214f', 'stroke-opacity': '.8', 'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-dasharray': '.1 4.6' }),
      el('circle', { cx: 22, cy: 41, r: 2.4, fill: '#13214f', 'fill-opacity': '.85' }),
      el('path', { transform: 'translate(45.6 17.1) rotate(76) scale(.95)', fill: '#13214f', 'fill-opacity': '.9', d: 'M0 -6.2 L1.9 -1.8 L7 1.3 L7 3.1 L1.9 1.7 L1.5 4.5 L3.3 5.9 L3.3 7 L0 6.2 L-3.3 7 L-3.3 5.9 L-1.5 4.5 L-1.9 1.7 L-7 3.1 L-7 1.3 L-1.9 -1.8 Z' }),
      el('circle', { cx: 40, cy: 44.5, r: 11.6, fill: '#000', 'fill-opacity': '.22' }),
      el('circle', { cx: 40, cy: 43.5, r: 11.2, fill: '#fff', stroke: '#13214f', 'stroke-width': 1.8 }),
      el('circle', { cx: 40, cy: 43.5, r: 8.2, fill: 'none', stroke: '#13214f', 'stroke-opacity': '.35', 'stroke-width': 1, 'stroke-dasharray': '1.2 1.8' }),
      el('path', { transform: 'translate(40 43.9)', fill: 'url(#lbgold)', stroke: '#b9741a', 'stroke-width': .8, 'stroke-linejoin': 'round', d: 'M0 -6.3 L1.8 -2 L6.4 -1.9 L2.8 1 L4 5.4 L0 2.9 L-4 5.4 L-2.8 1 L-6.4 -1.9 L-1.8 -2 Z' }),
    ];
    return [defs, el('g', { transform: 'translate(32 33.5) scale(1.12) translate(-32 -33.5)' }, ...body)];
  },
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
  const grad = (i, a, b, o) => el('linearGradient', { id: i, gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: 64 }, el('stop', { offset: 0, 'stop-color': a, 'stop-opacity': o ? .92 : 1 }), el('stop', { offset: 1, 'stop-color': b, 'stop-opacity': o ? .78 : 1 }));
  const defs = el('defs', {}, grad('ag', '#ffffff', '#cfe0ff', 'o'), grad('ay', '#ffd75a', '#ff9d1c'), grad('ar', '#ff7a5c', '#e8392f'), grad('an', '#5fe39a', '#16a860'));
  return svg('svg', { viewBox: '0 0 64 64', class: id === 'tiempo' ? 'art art-big' : 'art', 'aria-hidden': 'true' }, [defs, ...parts]);
}
