// La ventana al cielo: un corte lateral del aeropuerto hecho con su METAR, no con una foto.
// Vertical = altura sobre el aeropuerto (escala que ensancha lo bajo, que es lo que importa al aterrizar).
// Horizontal = distancia desde la torre (misma idea). Así se ve de un vistazo lo que de verdad limita al piloto:
//  · un cielo cubierto (OVC) tapa todo lo que hay encima de su base, no solo una franja;
//  · la visibilidad es una pared de niebla a esa distancia, con regla en el suelo;
//  · el techo y las categorías VFR/MVFR/IFR/LIFR están en la regla de la derecha;
//  · con techo o visibilidad bajos, la senda de 3° enseña a qué distancia empezarías a ver la pista.
import { svg } from '../util.js';
import { COVER_FRAC, CAT_COLOR } from '../wxwords.js';
import { flightCategory } from '../metar.js';

// ── utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (c) => { const [r, g, b] = hex(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
const grayOf = (c, k = 1) => { const l = lum(c) * k; return toHex([l, l, l]); };
function rng(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (let i = 0; i < String(seed).length; i++) { h = Math.imul(h ^ String(seed).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Colores del cielo según la altura del sol: [altura, cenit, horizonte].
const SKY = [[-18, '#04060f', '#0a1228'], [-12, '#070d22', '#16254f'], [-6, '#13224d', '#3d4a86'], [-2, '#1f2f66', '#d9825f'], [2, '#3a5fa8', '#ffc489'], [8, '#3f86d6', '#cfe6f7'], [20, '#2f7fd8', '#a8d6fb'], [45, '#2a74d0', '#9fd0f7']];
function skyColors(alt) {
  if (alt <= SKY[0][0]) return [SKY[0][1], SKY[0][2]];
  for (let i = 1; i < SKY.length; i++) if (alt <= SKY[i][0]) { const [a0, t0, h0] = SKY[i - 1], [a1, t1, h1] = SKY[i], k = (alt - a0) / (a1 - a0); return [mix(t0, t1, k), mix(h0, h1, k)]; }
  const l = SKY[SKY.length - 1]; return [l[1], l[2]];
}
const PHASE_CLOUD = (alt) => {
  // [parte alta, parte baja] de una nube según la luz
  if (alt > 8) return ['#ffffff', '#c6d1dd'];
  if (alt > 0) return ['#fff0dd', '#d9a58a'];
  if (alt > -6) return ['#e7b7a1', '#6b5a7a'];
  if (alt > -12) return ['#4a5875', '#232c47'];
  return ['#2d3957', '#141b30'];
};

export const fmtFt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const GLIDE = Math.tan((3 * Math.PI) / 180) / 0.3048;            // pies que sube una senda de 3° por cada metro de distancia
const MAXFT = 12000, MAXM = 10000;

/**
 * Dibuja la escena a pantalla completa. opts: { cond, sun:{alt,az}|null, W, H, seed, T(es,en), top, ground }
 * cond: { wind, vis_m, clouds[], wx[], ceiling_ft, cavok }
 * top = altura reservada arriba para la información; ground = alto de la franja de suelo (donde se apoyan las baldosas).
 */
let seq = 0;
export function skyScene({ cond, sun, W = 960, H = 380, seed = 'x', T = (es) => es, narrow = false, top = 22, ground = narrow ? 70 : 76, lang = 'es' }) {
  const U = `wk${(seq += 1)}`, r = rng(seed);
  const alt = sun ? sun.alt : 30;                       // sin posición se dibuja de día, sin sol
  const asc = (cond.clouds || []).filter((c) => c.base_ft !== null).sort((a, b) => a.base_ft - b.base_ft);
  const deck = asc.find((c) => c.cover === 'OVC' || c.cover === 'VV') || null;                 // la capa cubierta más baja tapa todo lo de encima
  const clouds = asc.filter((c) => !deck || c.base_ft <= deck.base_ft).sort((a, b) => b.base_ft - a.base_ft);   // de arriba abajo
  const wx = cond.wx || [];
  const vis = cond.vis_m ?? 9999;
  const groundY = H - ground, k = clamp(Math.min(W / 900, H / 560), 0.85, 1.5), span = groundY - top;
  const yOf = (ft) => groundY - Math.sqrt(clamp(ft, 0, MAXFT) / MAXFT) * span;
  const x0 = narrow ? W * 0.3 : Math.max(150, W * 0.16), x1 = W - (narrow ? 100 : 120);
  const xOf = (m) => x0 + Math.sqrt(clamp(m, 0, MAXM) / MAXM) * (x1 - x0);
  const cover = deck ? 0.98 : 1 - clouds.reduce((p, c) => p * (1 - (COVER_FRAC[c.cover] ?? 0.5) * 0.9), 1);       // 0 = despejado, ~1 = cubierto
  const wet = wx.some((w) => /RA|DZ|SN|GR|GS|PL|SG|UP/.test(w)), stormy = wx.some((w) => /TS/.test(w)) || clouds.some((c) => c.type === 'CB');
  const lowest = asc.find((c) => c.cover === 'BKN' || c.cover === 'OVC' || c.cover === 'VV');   // el techo
  const gloom = lowest ? clamp(0.06 + (1 - clamp(lowest.base_ft, 0, 4000) / 4000) * (deck ? 0.4 : 0.22), 0, 0.5) : 0;
  const dayK = alt > 0 ? 1 : clamp(0.3 + ((alt + 12) / 12) * 0.7, 0.3, 1), dark = dayK * (1 - gloom);
  const [zenith0, horizon0] = skyColors(alt);
  const gray = (c, kk = 0.9) => mix(c, grayOf(c, kk), clamp(cover * 0.8 + (wet ? 0.12 : 0), 0, 0.92));
  const zenith = gray(zenith0), horizon = gray(horizon0);
  const [cTop0, cBot0] = PHASE_CLOUD(alt);
  const defs = svg('defs', {},
    svg('linearGradient', { id: `${U}Sky`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': zenith }), svg('stop', { offset: 1, 'stop-color': horizon })),
    svg('radialGradient', { id: `${U}Sun` }, svg('stop', { offset: 0, 'stop-color': '#fff6d6', 'stop-opacity': 0.95 }), svg('stop', { offset: 0.25, 'stop-color': '#ffd27a', 'stop-opacity': 0.55 }), svg('stop', { offset: 1, 'stop-color': '#ffb347', 'stop-opacity': 0 })),
    svg('linearGradient', { id: `${U}Fog`, x1: 0, y1: 1, x2: 0, y2: 0 }, svg('stop', { offset: 0, 'stop-color': mix(horizon, '#ffffff', alt > 0 ? 0.35 : 0.05), 'stop-opacity': 1 }), svg('stop', { offset: 1, 'stop-color': horizon, 'stop-opacity': 0 })));
  const kids = [defs, svg('rect', { width: W, height: groundY + 2, fill: `url(#${U}Sky)` })];

  // Estrellas (solo de noche y con el cielo a la vista)
  if (alt < -4 && !deck) {
    const n = Math.round(80 * (1 - cover * 0.9)), kk = clamp((-alt - 4) / 8);
    for (let i = 0; i < n; i++) kids.push(svg('circle', { cx: (r() * W).toFixed(1), cy: (r() * (groundY - 40)).toFixed(1), r: (0.5 + r() * 1.1).toFixed(2), fill: '#fff', 'fill-opacity': (0.25 + r() * 0.6) * kk }));
  } else r(); // mantiene el generador alineado

  // Sol: de este (izquierda) a oeste (derecha), mirando al sur; con cielo cubierto no se ve
  if (sun && alt > -4 && !deck) {
    const az = sun.az, sx = W * (0.08 + 0.84 * clamp((az - 90) / 180, -0.12, 1.12)), sy = groundY - 8 - (clamp(alt, -4, 70) / 70) * (groundY - 8 - (top + 30));
    const veil = 1 - cover * 0.85, low = alt < 8;
    kids.push(svg('circle', { cx: sx, cy: sy, r: 90, fill: `url(#${U}Sun)`, 'fill-opacity': clamp(veil + 0.1, 0, 1) }),
      svg('circle', { cx: sx, cy: sy, r: 17, fill: low ? '#ffb15c' : '#fff3c4', 'fill-opacity': clamp(0.25 + veil, 0, 1) }));
  }

  // Lomas del horizonte: la visibilidad las borra de lejos a cerca
  const hill = (base, amp, seedK, color, a) => {
    const rr = rng(`${seed}-h${seedK}`);
    let d = `M0 ${groundY}`;
    for (let x = 0; x <= W; x += 24) { const y = base - amp * (0.5 + 0.5 * Math.sin(x / (70 + seedK * 30) + rr() * 6)) - rr() * 5; d += ` L${x} ${y.toFixed(1)}`; }
    d += ` L${W} ${groundY} Z`;
    return svg('path', { d, fill: mix(horizon, mix(color, '#000000', 1 - dark), a) });
  };
  const aFar = clamp((vis - 4500) / 5500), aMid = clamp((vis - 1500) / 3500), aNear = clamp((vis - 250) / 1200);
  kids.push(hill(groundY - 6, 38 * k, 1, '#7b8fa6', aFar), hill(groundY - 4, 26 * k, 2, '#5d7487', aMid), hill(groundY - 2, 14 * k, 3, '#3e5750', aNear));

  // ── Nubes: cada capa a su altura, de arriba abajo ──────────────────────────────────────────────────────────────────
  const drift = cond.wind && !cond.wind.vrb && cond.wind.dir !== null && cond.wind.spd > 0 ? -Math.sin(((cond.wind.dir + 180) * Math.PI) / 180) : 0;   // + = hacia la derecha (oeste)
  const wspd = cond.wind?.spd || 0;
  clouds.forEach((c, idx) => {
    const frac = COVER_FRAC[c.cover] ?? 0.5, yb = yOf(c.base_ft), rr = rng(`${seed}-c${idx}-${c.base_ft}`);
    const tower = c.type === 'CB' || c.type === 'TCU', solid = c.cover === 'OVC' || c.cover === 'VV', vv = c.cover === 'VV';
    const heavy = clamp(1 - c.base_ft / 4000, 0, 1);                                   // cuanto más baja la base, más oscura y pesada
    const topCol = vv ? mix(cTop0, '#d3dae1', 0.55) : mix(cTop0, '#8d98a6', clamp(0.3 + heavy * 0.4 + (wet ? 0.18 : 0) + (solid ? 0.1 : 0), 0, 0.92));
    const botCol = vv ? mix(cBot0, '#aab4bf', 0.5) : mix(cBot0, '#262d38', clamp(heavy * 0.78 + (wet ? 0.15 : 0) + (tower ? 0.25 : 0), 0, 0.92));
    const R = (tower ? 30 : c.base_ft < 2000 ? 26 : 22) * k * (c.cover === 'BKN' ? 1.12 : 1);
    const yTopT = tower ? yOf(Math.min(MAXFT, c.base_ft + (c.type === 'CB' ? 14000 : 7000))) : 0;
    const y1g = solid ? Math.max(top, yb - 230 * k) : tower ? yTopT : yb - R * 3.2;
    defs.append(svg('linearGradient', { id: `${U}G${idx}`, gradientUnits: 'userSpaceOnUse', x1: 0, y1: Math.min(y1g, yb - 10), x2: 0, y2: yb },
      svg('stop', { offset: 0, 'stop-color': topCol }), tower ? svg('stop', { offset: 0.6, 'stop-color': mix(botCol, topCol, 0.35) }) : null, svg('stop', { offset: 1, 'stop-color': botCol })));
    const fill = `url(#${U}G${idx})`, tile = [];
    if (solid) {
      // capa continua desde el techo hasta arriba del todo; la base es irregular y repite sin cortes (ondas con ciclos enteros)
      const p1 = rr() * 6.28, p2 = rr() * 6.28, A1 = 7 * k, A2 = 4 * k, A3 = 2.4 * k, p3 = rr() * 6.28;
      const wave = (x) => A1 * Math.sin((2 * Math.PI * 7 * x) / W + p1) + A2 * Math.sin((2 * Math.PI * 17 * x) / W + p2) + A3 * Math.sin((2 * Math.PI * 41 * x) / W + p3);
      let d = `M-20 -60 L${W + 20} -60`;
      for (let x = W + 20; x >= -20; x -= 10) d += ` L${x} ${(yb + wave(x)).toFixed(1)}`;
      tile.push(svg('path', { d: `${d} Z`, fill, 'fill-opacity': vv ? 0.92 : 1 }));
      if (!vv) {
        for (let x = 0; x < W; x += 46) tile.push(svg('ellipse', { cx: (x + rr() * 30).toFixed(1), cy: (yb + wave(x) - 5 + rr() * 6).toFixed(1), rx: (30 + rr() * 38).toFixed(1), ry: (8 + rr() * 8).toFixed(1), fill: mix(botCol, '#0a0e14', 0.25), 'fill-opacity': 0.5 }));
        for (let x = 0; x < W; x += 120) tile.push(svg('ellipse', { cx: (x + rr() * 80).toFixed(1), cy: (yb - 40 - rr() * 150 * k).toFixed(1), rx: (60 + rr() * 70).toFixed(1), ry: (14 + rr() * 22).toFixed(1), fill: mix(topCol, '#ffffff', 0.18), 'fill-opacity': 0.2 }));
        if (c.base_ft < 3000) for (let x = 0; x < W; x += 64) tile.push(svg('ellipse', { cx: (x + rr() * 50).toFixed(1), cy: (yb + wave(x) + 5 + rr() * 16).toFixed(1), rx: (18 + rr() * 36).toFixed(1), ry: (3 + rr() * 4).toFixed(1), fill: botCol, 'fill-opacity': 0.34 }));
      }
    } else {
      // celdas sueltas: cubren aproximadamente `frac` del ancho (las rotas, más anchas y apiladas); las bajas son aplastadas, tipo estratocúmulo
      const broken = c.cover === 'BKN', flat = !tower && c.base_ft < 3500;
      const cells = Math.max(1, Math.round((W * frac) / (R * (broken ? 6.4 : 4.2))));
      for (let q = 0; q < cells; q++) {
        const cx = ((q + 0.15 + rr() * 0.7) / cells) * W, puffs = (broken ? 8 : 5) + Math.floor(rr() * 4) + (tower ? 3 : 0), rows = broken ? 2 : 1;
        for (let row = 0; row < rows; row++) {
          for (let p = 0; p < puffs; p++) {
            const pr = R * (0.55 + rr() * 0.6) * (tower ? 1 + (1 - p / puffs) * 0.3 : 1) * (row ? 0.8 : 1), px = cx + (p - puffs / 2) * R * 0.85 + (rr() - 0.5) * 8;
            const lift = tower ? Math.sin((p / (puffs - 1)) * Math.PI) * R * 0.5 : 0, cy = yb - pr * (flat ? 0.38 : 0.5) - lift - row * pr * 0.75;
            tile.push(flat ? svg('ellipse', { cx: px.toFixed(1), cy: cy.toFixed(1), rx: (pr * 1.55).toFixed(1), ry: (pr * 0.62).toFixed(1), fill }) : svg('circle', { cx: px.toFixed(1), cy: cy.toFixed(1), r: pr.toFixed(1), fill, 'fill-opacity': c.cover === 'FEW' ? 0.92 : 1 }));
          }
        }
        if (tower) {
          // columna de bolsas que se ensancha hacia arriba y termina en yunque
          const steps = Math.max(4, Math.round((yb - yTopT) / 20));
          for (let s = 1; s <= steps; s++) {
            const t = s / steps, rad = R * (0.9 + t * 0.9) * (0.85 + rr() * 0.3);
            tile.push(svg('circle', { cx: (cx + (rr() - 0.5) * R * 0.7).toFixed(1), cy: (yb - t * (yb - yTopT)).toFixed(1), r: rad.toFixed(1), fill, 'fill-opacity': 0.98 }));
          }
          if (c.type === 'CB') tile.push(svg('ellipse', { cx: cx + R * 0.8, cy: yTopT - 2, rx: R * 3.4, ry: 9, fill, 'fill-opacity': 0.95 }));
        }
      }
    }
    // dos copias para que el desplazamiento se repita sin cortes
    const speed = clamp(wspd * 0.5 + 3, 3, 26), dur = Math.round(W / speed), moving = wspd > 0 && drift !== 0;
    const g = (dx) => svg('g', { transform: dx ? `translate(${dx} 0)` : null }, ...tile.map((t) => t.cloneNode(true)));
    const mover = svg('g', { class: moving ? 'wk-drift' : '', style: moving ? `--dx:${drift > 0 ? W : -W}px; animation-duration:${dur}s` : '' }, g(0), g(drift > 0 ? -W : W));
    kids.push(svg('g', { 'clip-path': `url(#${U}K${idx})` }, svg('defs', {}, svg('clipPath', { id: `${U}K${idx}` }, svg('rect', { x: 0, y: -60, width: W, height: yb + 60 + (solid ? 26 : 3) }))), mover));
  });

  // Niebla pegada al suelo
  const fog = wx.some((w) => /FG/.test(w)) || vis < 1000, mist = wx.some((w) => /BR|HZ|FU|DU|SA/.test(w)) || vis < 5000;
  const fogH = fog ? 110 + (1000 - Math.min(vis, 1000)) / 6 : mist ? 70 : vis < 9000 ? 44 : 0;
  if (fogH) kids.push(svg('rect', { x: 0, y: groundY - fogH, width: W, height: fogH + 2, fill: `url(#${U}Fog)`, 'fill-opacity': fog ? clamp(0.55 + (1000 - Math.min(vis, 1000)) / 1000 * 0.4, 0.55, 0.95) : mist ? 0.55 : 0.3 }));

  // Precipitación: cae desde la capa más baja con cobertura
  const rainy = wx.find((w) => /RA|DZ|SN|GR|GS|PL|SG|UP/.test(w));
  if (rainy) {
    const src = [...clouds].filter((c) => c.cover !== 'FEW').sort((a, b) => a.base_ft - b.base_ft)[0], y0 = src ? yOf(src.base_ft) + 2 : yOf(3000), rr = rng(`${seed}-p`);
    const heavy = rainy.startsWith('+') ? 1.9 : rainy.startsWith('-') ? 0.55 : 1, snow = /SN|SG|IC/.test(rainy), hail = /GR|GS|PL/.test(rainy), driz = /DZ/.test(rainy);
    const shower = /SH|TS/.test(rainy) || stormy, n = Math.round((driz ? 150 : 70) * heavy * (shower ? 0.6 : 1) * clamp(W / 900, 0.6, 1.4)), lean = clamp(drift * wspd * 0.9, -26, 26);
    const parts = [];
    const lo = shower ? rr() * W * 0.5 : 0, spanX = shower ? W * (0.4 + rr() * 0.3) : W;
    for (let i = 0; i < n; i++) {
      const x = lo + rr() * spanX, len = (driz ? 8 : 16) + rr() * 10;
      if (snow || hail) parts.push(svg('circle', { cx: x.toFixed(1), cy: (y0 + rr() * (groundY - y0)).toFixed(1), r: hail ? 2.6 : 1.7, fill: '#fff', 'fill-opacity': hail ? 0.9 : 0.8 }));
      else parts.push(svg('line', { x1: x.toFixed(1), y1: y0, x2: (x + lean * 0.4).toFixed(1), y2: groundY, class: 'wk-drop', style: `animation-delay:${(-rr() * 0.8).toFixed(2)}s`, 'stroke-dasharray': `${len.toFixed(0)} ${(14 + rr() * 22).toFixed(0)}` }));
    }
    kids.push(svg('g', { class: `wk-rain${snow || hail ? ' wk-snow' : ''}` }, ...parts));
  }
  // Rayo
  if (stormy) {
    const cb = clouds.find((c) => c.type === 'CB') || clouds[clouds.length - 1], yb = cb ? yOf(cb.base_ft) : yOf(3000), bx = W * (0.55 + r() * 0.25);
    let d = `M${bx} ${yb}`, x = bx, y = yb;
    while (y < groundY - 4) { y += 14 + r() * 14; x += (r() - 0.5) * 26; d += ` L${x.toFixed(1)} ${Math.min(y, groundY).toFixed(1)}`; }
    kids.push(svg('path', { d, class: 'wk-bolt', fill: 'none', stroke: '#fff7c2', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }));
  }

  // ── Suelo: franja, hierba en perspectiva y pista ──────────────────────────────────────────────────────────────────
  const gnd = mix('#3b5a3a', '#000000', 1 - dark), gnd2 = mix('#27402a', '#000000', 1 - dark);
  kids.push(svg('rect', { x: 0, y: groundY, width: W, height: H - groundY + 2, fill: gnd2 }), svg('rect', { x: 0, y: groundY, width: W, height: 16, fill: gnd }));
  for (let y = groundY + 30, step = 9, i = 0; y < H; y += step, step *= 1.32, i++) if (i % 2 === 0) kids.push(svg('rect', { x: 0, y, width: W, height: step * 0.9, fill: gnd, 'fill-opacity': 0.45 }));
  // La pista está donde toca el avión (el punto 0 de la regla de distancias) y sigue hacia atrás: no mide 10 km
  const rwY = groundY + 8, rx0 = Math.max(10, x0 - W * 0.12), rx1 = x0 + 18;
  kids.push(svg('rect', { x: rx0, y: rwY, width: rx1 - rx0, height: 11, rx: 2, fill: mix('#4a4f57', '#000000', 1 - dark) }),
    svg('line', { x1: rx0 + 12, x2: x0 - 6, y1: rwY + 5.5, y2: rwY + 5.5, stroke: '#fff', 'stroke-opacity': 0.75 * dark, 'stroke-width': 1.6, 'stroke-dasharray': '10 8' }),
    svg('line', { x1: x0 + 2, x2: x0 + 2, y1: rwY + 1, y2: rwY + 10, stroke: '#fff', 'stroke-opacity': 0.9 * dark, 'stroke-width': 3, 'stroke-dasharray': '1.6 1.6' }));
  if (alt < -2 || gloom > 0.3) for (let x = rx0 + 6; x <= rx1 - 4; x += 36) kids.push(svg('circle', { cx: x, cy: rwY + 12, r: 1.8, fill: '#ffe9a8' }));

  // ── Pared de visibilidad: más allá de esa distancia no se ve nada ─────────────────────────────────────────────────
  const xv = xOf(vis), visCol = vis < 1500 ? '#ff7a59' : vis < 5000 ? '#ffd166' : '#7ee0a6';
  if (vis < 9500) {
    const a = vis < 1000 ? 0.94 : vis < 3000 ? 0.84 : vis < 5000 ? 0.7 : 0.5, ramp = clamp((x1 - x0) * 0.12, 50, 120), fogCol = mix(horizon, '#ffffff', alt > 0 ? 0.5 : 0.08);
    defs.append(svg('linearGradient', { id: `${U}Veil`, gradientUnits: 'userSpaceOnUse', x1: xv, y1: 0, x2: Math.min(W, xv + ramp), y2: 0 }, svg('stop', { offset: 0, 'stop-color': fogCol, 'stop-opacity': 0 }), svg('stop', { offset: 1, 'stop-color': fogCol, 'stop-opacity': a })));
    kids.push(svg('rect', { x: xv, y: 0, width: W - xv, height: H, fill: `url(#${U}Veil)` }));
  }

  // Torre (el observador) y manga de viento
  const tx = x0;
  kids.push(svg('rect', { x: tx - 4, y: groundY - 30, width: 8, height: 30, fill: mix('#8d97a6', '#000', 1 - dark) }),
    svg('rect', { x: tx - 11, y: groundY - 44, width: 22, height: 14, rx: 2, fill: alt < 0 || gloom > 0.3 ? '#ffd877' : mix('#2d3a4f', '#9fd0f7', 0.35), 'fill-opacity': 0.95 }),
    svg('rect', { x: tx - 13, y: groundY - 48, width: 26, height: 4, rx: 1.5, fill: mix('#5b6678', '#000', 1 - dark) }));
  const wsx = Math.max(26, x0 * 0.42), wsy = groundY - 62;
  const calm = wspd < 1, ang = calm ? 68 : 90 - clamp(wspd, 0, 15) / 15 * 88;                  // grados bajo la horizontal
  const sxk = calm ? 0.5 : clamp(Math.abs(drift), 0.28, 1);
  const dirX = drift >= 0 ? 1 : -1, len = (calm ? 34 : 56) * (0.45 + 0.55 * sxk);
  const ex = wsx + dirX * len * Math.cos((ang * Math.PI) / 180), ey = wsy + len * Math.sin((ang * Math.PI) / 180);
  const sock = [];
  for (let i = 0; i < 5; i++) {
    const t0 = i / 5, t1 = (i + 1) / 5, px = (t) => wsx + (ex - wsx) * t, py = (t) => wsy + (ey - wsy) * t, w0 = 9 - 5 * t0, w1 = 9 - 5 * t1;
    sock.push(svg('polygon', { points: `${px(t0)},${py(t0) - w0 / 2} ${px(t1)},${py(t1) - w1 / 2} ${px(t1)},${py(t1) + w1 / 2} ${px(t0)},${py(t0) + w0 / 2}`, fill: i % 2 ? '#f4f4f4' : '#ff6b2c' }));
  }
  kids.push(svg('line', { x1: wsx, y1: groundY, x2: wsx, y2: wsy, stroke: '#1d2630', 'stroke-width': 4.4, 'stroke-linecap': 'round' }), svg('line', { x1: wsx, y1: groundY, x2: wsx, y2: wsy, stroke: mix('#e6ebf1', '#000', 1 - dark), 'stroke-width': 2.4, 'stroke-linecap': 'round' }), svg('g', { class: cond.wind?.vrb ? 'wk-sway' : '', style: `transform-origin:${wsx}px ${wsy}px` }, ...sock),
    svg('circle', { cx: wsx, cy: wsy, r: 2.6, fill: '#cfd6df' }));

  // ── Regla de visibilidad en el suelo: lo que ves desde la torre ───────────────────────────────────────────────────
  const gy = rwY + 30;
  kids.push(svg('line', { x1: x0, x2: x1, y1: gy, y2: gy, stroke: '#fff', 'stroke-opacity': 0.28, 'stroke-width': 3, 'stroke-linecap': 'round' }),
    svg('line', { x1: x0, x2: Math.min(xv, x1), y1: gy, y2: gy, stroke: visCol, 'stroke-width': 5, 'stroke-linecap': 'round' }));
  for (const [m, lab] of [[0, '0'], [200, '200 m'], [800, '800 m'], [2000, '2 km'], [5000, '5 km'], [10000, '10 km']]) {
    const px = xOf(m);
    kids.push(svg('line', { x1: px, x2: px, y1: gy - 4, y2: gy + 4, stroke: '#fff', 'stroke-opacity': 0.55 }), svg('text', { x: px, y: gy + 17, 'text-anchor': m === 0 ? 'start' : m === 10000 ? 'end' : 'middle', class: 'wk-rl', fill: '#fff', 'fill-opacity': 0.78 }, lab));
  }
  const visTxt = vis >= 9999 ? '≥ 10 km' : vis >= 5000 ? `${(vis / 1000).toFixed(1).replace('.', lang === 'en' ? '.' : ',')} km` : `${Math.round(vis)} m`;
  kids.push(svg('text', { x: Math.max(10, x0 - 8), y: gy + 4, 'text-anchor': 'end', class: 'wk-rl wk-halo', fill: '#fff' }, T('Visibilidad', 'Visibility')),
    svg('text', { x: clamp(xv, x0 + 20, x1 - 10), y: gy - 10, 'text-anchor': 'middle', class: 'wk-chip wk-halo', fill: visCol }, visTxt));

  // ── Senda de 3°: a qué distancia empezarías a ver la pista (solo si algo limita) ──────────────────────────────────
  const ceilFt = cond.ceiling_ft ?? lowest?.base_ft ?? null;
  const seeM = Math.min(vis, ceilFt !== null && ceilFt !== undefined ? ceilFt / GLIDE : Infinity, MAXM);
  {
    const clear = seeM >= MAXM - 5;
    const slope = (Math.sqrt((GLIDE * MAXM) / MAXFT) * span) / (x1 - x0), yAt = (x) => groundY - (x - x0) * slope, xs = xOf(seeM), ys = yAt(xs), seeFt = seeM * GLIDE;
    if (!clear) kids.push(svg('line', { x1: xs, y1: ys, x2: x1, y2: yAt(x1), class: 'wk-gp blind' }));
    kids.push(svg('line', { x1: x0, y1: groundY, x2: xs, y2: ys, class: 'wk-gp see' }));
    const ang2 = (Math.atan2(groundY - ys, x0 - xs) * 180) / Math.PI - 180;
    kids.push(svg('g', { transform: `translate(${xs} ${ys}) rotate(${ang2.toFixed(1)}) scale(1.15)` }, svg('path', { d: 'M-15 0 Q-15 -4.5 -8 -4.5 L9 -4.5 L13 -10 L16 -10 L15.5 -3.5 L15.5 3 L-8 4.5 Q-15 4.5 -15 0 Z M-3 1 L6 1 L1 9 L-3 9 Z', fill: '#fff', stroke: '#0b1424', 'stroke-width': 1, 'stroke-linejoin': 'round' })));
    const nm = seeM / 1852, dist = `${clear ? '≥ ' : ''}${nm < 10 ? nm.toFixed(1) : Math.round(nm)} NM`.replace('.', lang === 'en' ? '.' : ',');
    const l1 = `${T('Ves la pista a', 'You see the runway at')} ${dist}`, l2 = `${fmtFt(seeFt)} ft · ${T('senda de 3° (aprox.)', '3° path (approx.)')}`;
    const w = Math.max(l1.length * 7.2, l2.length * 6.2) + 20;
    const px = narrow ? clamp(xs - w / 2, 8, W - 36 - w) : xs + 22 + w > W - 40 ? xs - 22 - w : xs + 22, py = clamp(ys - (narrow ? 100 : 46), top + 6, groundY - 70);
    if (narrow) kids.push(svg('line', { x1: clamp(xs, px + 10, px + w - 10), y1: py + 38, x2: xs, y2: ys - 8, stroke: '#fff', 'stroke-opacity': 0.6, 'stroke-dasharray': '2 3' }));
    kids.push(svg('rect', { x: px, y: py, width: w, height: 38, rx: 10, fill: '#0b1424', 'fill-opacity': 0.86, stroke: seeM < 2000 ? '#ff7a59' : '#7ee0a6', 'stroke-width': 1.5 }),
      svg('text', { x: px + 10, y: py + 15, class: 'wk-chip', fill: '#fff' }, l1), svg('text', { x: px + 10, y: py + 30, class: 'wk-rl', fill: '#b9c8de' }, l2));
  }

  // ── Regla de alturas con las categorías de vuelo y el techo ───────────────────────────────────────────────────────
  const sx = W - 46, sw = 16, rulerCol = '#f1f5fb';
  for (const ft of [500, 1000, 2000, 5000, 10000]) kids.push(svg('line', { x1: 0, x2: sx, y1: yOf(ft), y2: yOf(ft), stroke: '#fff', 'stroke-opacity': 0.14, 'stroke-dasharray': '2 6' }), svg('text', { x: sx - 6, y: yOf(ft) - 4, 'text-anchor': 'end', class: 'wk-rl wk-halo', fill: rulerCol }, `${fmtFt(ft)} ft`));
  const SEG = [[0, 500, 'LIFR'], [500, 1000, 'IFR'], [1000, 3000, 'MVFR'], [3000, MAXFT, 'VFR']];
  for (const [lo, hi, nameC] of SEG) {
    const ya = yOf(lo), yb2 = yOf(hi);
    kids.push(svg('rect', { x: sx, y: yb2, width: sw, height: ya - yb2, fill: CAT_COLOR[nameC], 'fill-opacity': 0.92 }));
    if (ya - yb2 >= 22) kids.push(svg('text', { x: sx + sw / 2 + 3.5, y: (ya + yb2) / 2, 'text-anchor': 'middle', transform: `rotate(-90 ${sx + sw / 2 + 3.5} ${(ya + yb2) / 2})`, class: 'wk-seg' }, nameC));
  }
  if (ceilFt !== null && ceilFt !== undefined && lowest) {
    const cy = yOf(ceilFt), cc = CAT_COLOR[flightCategory(99999, ceilFt)];
    kids.push(svg('line', { x1: 0, x2: sx, y1: cy, y2: cy, stroke: cc, 'stroke-width': 5, 'stroke-opacity': 0.28 }), svg('line', { x1: 0, x2: sx, y1: cy, y2: cy, stroke: cc, 'stroke-width': 2, 'stroke-dasharray': '9 5' }),
      svg('polygon', { points: `${sx - 13},${cy - 7} ${sx - 1},${cy} ${sx - 13},${cy + 7}`, fill: '#fff', stroke: '#0b1424', 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
  }
  // Etiquetas: una pastilla por capa (la del techo, con el color de su categoría), de abajo arriba y sin solaparse
  const tags = clouds.map((c) => ({ y: yOf(c.base_ft), ceil: !!lowest && c === lowest, base: c.base_ft, txt: `${c.cover}${c.type ? ` ${c.type}` : ''} ${fmtFt(c.base_ft)} ft` }));
  tags.sort((a, b) => b.y - a.y);
  let free = 1e9;
  for (const tg of tags) {
    const txt = tg.ceil ? `${T('Techo', 'Ceiling')} ${tg.txt}` : tg.txt, ty = Math.max(top - 6, Math.min(tg.y - 24, free - 23)), w = txt.length * 7 + 20, cc = CAT_COLOR[flightCategory(99999, tg.base)];
    free = ty;
    kids.push(svg('rect', { x: 10, y: ty, width: w, height: 20, rx: 10, fill: '#0b1424', 'fill-opacity': 0.82, stroke: tg.ceil ? cc : 'none', 'stroke-width': 1.8 }), svg('text', { x: 20, y: ty + 14, class: 'wk-chip', fill: tg.ceil ? '#fff' : '#e3ebf6' }, txt));
  }
  if (deck && asc.some((c) => c.base_ft > deck.base_ft)) kids.push(svg('text', { x: 14, y: top + 8, class: 'wk-rl wk-halo', fill: '#e8eef8' }, T('Hay más capas por encima, pero el cielo cubierto las tapa', 'There are more layers above, hidden by the overcast')));

  return svg('svg', { class: 'wk-sky', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': T('Dibujo del cielo: nubes y visibilidad reales', 'Drawing of the sky: real clouds and visibility'), preserveAspectRatio: 'xMidYMid slice' }, ...kids);
}
