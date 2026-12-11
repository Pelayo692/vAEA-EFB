// Dibujos de las aplicaciones (viewBox 64×64): formas blancas con detalles de color, para los iconos de inicio.
import { svg } from './util.js';

const W = 'url(#ag)'; // blanco "cristal": degradado suave de arriba (opaco) a abajo (translúcido)
const Y = 'url(#ay)', R = 'url(#ar)', GR = 'url(#an)';
const el = (tag, attrs, ...kids) => svg(tag, attrs, ...kids);
const rot = (deg, cx = 32, cy = 32) => `rotate(${deg} ${cx} ${cy})`;
const polar = (r, deg, cx = 32, cy = 32) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];

const ART = {
  // Avión en vuelo ascendente con su estela
  vuelo: () => [
    el('path', { d: 'M9 53 C 14 36 26 22 47 13', fill: 'none', stroke: W, 'stroke-opacity': '.55', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': '1 6.5' }),
    el('path', { transform: `translate(4 3) ${rot(40)} scale(.9) translate(3.5 3.5)`, fill: W, d: 'M32 6 C34.4 6 35.8 7.8 35.8 10.2 L35.8 23 L55 34 L55 39.5 L35.8 34.2 L35.8 46.5 L41.8 51 L41.8 55.5 L32 52.6 L22.2 55.5 L22.2 51 L28.2 46.5 L28.2 34.2 L9 39.5 L9 34 L28.2 23 L28.2 10.2 C28.2 7.8 29.6 6 32 6 Z' }),
  ],
  // Mapa en vivo visto desde arriba: terreno, avión en el centro y norte arriba a la derecha
  mapa: (t) => [
    el('path', { d: 'M8 12 C 16 8 24 14 28 20 C 32 26 26 32 18 34 C 10 36 6 28 8 20 Z', fill: W, 'fill-opacity': '.22' }),
    el('path', { d: 'M38 44 C 46 40 54 44 56 50 C 58 56 50 60 44 58 C 38 56 34 50 38 44 Z', fill: W, 'fill-opacity': '.18' }),
    el('path', { d: 'M44 8 C 50 6 56 10 56 16 C 56 22 50 26 46 24 C 42 22 40 12 44 8 Z', fill: W, 'fill-opacity': '.14' }),
    el('path', { d: 'M12 48 C 20 44 28 48 34 52 M40 16 C 44 20 48 20 52 16', fill: 'none', stroke: W, 'stroke-opacity': '.45', 'stroke-width': 2, 'stroke-linecap': 'round' }),
    el('circle', { cx: 51, cy: 13, r: 7.5, fill: W, 'fill-opacity': '.92' }),
    el('path', { d: 'M51 8.5 L53.5 15.5 L51 13.8 L48.5 15.5 Z', fill: t[1] }),
    el('path', { fill: W, d: 'M32 17 L34.5 29 L43 34 L43 37.5 L34.5 35 L34.5 44 L37.5 47 L37.5 50 L32 48.5 L26.5 50 L26.5 47 L29.5 44 L29.5 35 L21 37.5 L21 34 L29.5 29 Z' }),
  ],
  // Nube de tormenta con rayo y lluvia
  tiempo: () => [
    el('defs', {},
      el('linearGradient', { id: 'wsun', x1: .2, y1: 0, x2: .8, y2: 1 }, el('stop', { offset: 0, 'stop-color': '#ffe066' }), el('stop', { offset: 1, 'stop-color': '#ff9412' })),
      el('linearGradient', { id: 'wcl', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 22, x2: 0, y2: 53 }, el('stop', { offset: 0, 'stop-color': '#ffffff' }), el('stop', { offset: .55, 'stop-color': '#e6f0ff' }), el('stop', { offset: 1, 'stop-color': '#bcd3f7' })),
      el('radialGradient', { id: 'wglow', cx: .5, cy: .5, r: .5 }, el('stop', { offset: 0, 'stop-color': '#ffd24a', 'stop-opacity': .5 }), el('stop', { offset: 1, 'stop-color': '#ffd24a', 'stop-opacity': 0 })),
      el('filter', { id: 'wsh', x: '-20%', y: '-20%', width: '140%', height: '150%' }, el('feGaussianBlur', { stdDeviation: 2.2 }))),
    el('circle', { cx: 41, cy: 22, r: 15, fill: 'url(#wglow)' }),
    el('circle', { cx: 41, cy: 22, r: 11, fill: 'url(#wsun)' }),
    el('ellipse', { cx: 38.2, cy: 18.6, rx: 4.3, ry: 2.4, fill: '#fff', 'fill-opacity': '.4', transform: 'rotate(-32 38 13.5)' }),
    el('g', { filter: 'url(#wsh)', opacity: '.3', transform: 'translate(0 3)' },
      el('circle', { cx: 18, cy: 42, r: 10, fill: '#1d4fa8' }), el('circle', { cx: 31, cy: 35, r: 15, fill: '#1d4fa8' }), el('circle', { cx: 46, cy: 43, r: 9.5, fill: '#1d4fa8' }), el('rect', { x: 18, y: 42, width: 28, height: 10, fill: '#1d4fa8' })),
    el('g', { opacity: '.9' },
      el('circle', { cx: 18, cy: 42, r: 10, fill: 'url(#wcl)' }),
      el('circle', { cx: 31, cy: 35, r: 15, fill: 'url(#wcl)' }),
      el('circle', { cx: 46, cy: 43, r: 9.5, fill: 'url(#wcl)' }),
      el('rect', { x: 18, y: 42, width: 28, height: 10, fill: 'url(#wcl)' })),
    el('ellipse', { cx: 26, cy: 26.5, rx: 8, ry: 3.6, fill: '#fff', 'fill-opacity': '.85', transform: 'rotate(-26 26 26.5)' }),
  ],
  // Performance: curva ascendente sobre ejes, con marcador en la curva
  calculos: (t) => [
    el('path', { d: 'M13 52 L13 12 M13 52 L54 52', fill: 'none', stroke: W, 'stroke-width': 3, 'stroke-linecap': 'round' }),
    el('path', { d: 'M13 48 C 21 44 25 38 31 32 C 37 26 43 20 52 12', fill: 'none', stroke: W, 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
    el('path', { d: 'M52 12 L46.5 12.5 L49.5 17.5 Z', fill: W }),
    el('line', { x1: 36, y1: 52, x2: 36, y2: 28, stroke: W, 'stroke-opacity': '.6', 'stroke-width': 2, 'stroke-dasharray': '3 3' }),
    el('circle', { cx: 36, cy: 28, r: 4, fill: W, stroke: t[1], 'stroke-width': 2 }),
    el('circle', { cx: 36, cy: 28, r: 1.6, fill: R }),
  ],
  // Carta de navegación plegada, con la ruta y un punto de ruta
  cartas: (t) => [
    el('path', { d: 'M7 19 L22 13.5 L22 49.5 L7 55 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M22 13.5 L42 20 L42 56 L22 49.5 Z', fill: W }),
    el('path', { d: 'M42 20 L57 14.5 L57 50.5 L42 56 Z', fill: W, 'fill-opacity': '.72' }),
    el('path', { d: 'M12 44 C 19 38 25 42 31 35 L45 26', fill: 'none', stroke: t[1], 'stroke-opacity': '.75', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-dasharray': '4 3' }),
    el('path', { d: 'M31 29 L37 35 L31 41 L25 35 Z', fill: R, stroke: W, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    el('circle', { cx: 31, cy: 35, r: 1.8, fill: W }),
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
  // Zibo: B737-800 visto desde arriba (alas en flecha, motores adelantados, winglets, estabilizadores) con sombra
  zibo: (t) => {
    const half = (m) => [
      // ala con su winglet, motor y estabilizador (m = 1 derecha, -1 izquierda)
      `M${32 + m * 3.6} 25 L${32 + m * 27} 39.6 L${32 + m * 27} 43.4 L${32 + m * 3.6} 36 Z`,
      `M${32 + m * 27} 38.4 L${32 + m * 28.8} 34.6 L${32 + m * 28.8} 44.2 L${32 + m * 27} 43.4 Z`,
      `M${32 + m * 3.4} 53.5 L${32 + m * 13.6} 58.2 L${32 + m * 13.6} 60.6 L${32 + m * 3.4} 59.2 Z`,
    ];
    const BODY = 'M32 4 C34.2 4 35.5 7 35.6 11 L35.6 47 C35.6 53 34 58 33 62.4 H31 C30 58 28.4 53 28.4 47 L28.4 11 C28.5 7 29.8 4 32 4 Z';
    const parts = (fill, extra = {}) => [...half(1), ...half(-1)].map((d) => el('path', { d, fill, ...extra }))
      .concat(el('path', { d: BODY, fill, ...extra }), el('ellipse', { cx: 44.4, cy: 29.6, rx: 2.9, ry: 5.2, fill, ...extra }), el('ellipse', { cx: 19.6, cy: 29.6, rx: 2.9, ry: 5.2, fill, ...extra }));
    return [
      el('g', { transform: 'translate(1.1 1.7)' }, ...parts('#000', { 'fill-opacity': '.26' })),
      ...parts(W),
      el('path', { d: 'M29.4 11.2 Q32 9 34.6 11.2 L34 13.6 Q32 12.4 30 13.6 Z', fill: t[1] }),
      el('ellipse', { cx: 44.4, cy: 25.4, rx: 2.1, ry: 1.5, fill: t[1] }), el('ellipse', { cx: 19.6, cy: 25.4, rx: 2.1, ry: 1.5, fill: t[1] }),
      el('path', { d: 'M32 15 V58', stroke: t[1], 'stroke-opacity': '.18', 'stroke-width': 1 }),
      el('path', { d: `M${32 + 3.6} 25 L${32 + 27} 39.6 M${32 - 3.6} 25 L${32 - 27} 39.6`, stroke: t[1], 'stroke-opacity': '.2', 'stroke-width': 1 }),
      el('rect', { x: 30.9, y: 3.2, width: 2.2, height: 1.6, rx: .8, fill: Y }),
    ];
  },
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
