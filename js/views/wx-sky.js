// La ventana al cielo: un dibujo del tiempo de un aeropuerto hecho con sus datos, no con una foto.
// Las nubes están a su altura real sobre el aeropuerto (escala que ensancha lo bajo, que es lo que importa al aterrizar),
// la visibilidad borra las lomas del horizonte, el viento mueve la manga y las nubes, y el sol y las estrellas salen de la hora y el lugar.
import { svg } from '../util.js';
import { COVER_FRAC } from '../taf.js';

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

/**
 * Dibuja la escena. opts: { cond, sun:{alt,az}|null, W, H, seed, T(es,en), lang }
 * cond: { wind, vis_m, clouds[], wx[], ceiling_ft, cavok }
 */
let seq = 0;
export function skyScene({ cond, sun, W = 960, H = 380, seed = 'x', T = (es) => es, narrow = false }) {
  const U = `wk${(seq += 1)}`, r = rng(seed);
  const alt = sun ? sun.alt : 30;                       // sin posición se dibuja de día, sin sol
  const clouds = (cond.clouds || []).filter((c) => c.base_ft !== null).sort((a, b) => b.base_ft - a.base_ft);
  const wx = cond.wx || [];
  const vis = cond.vis_m ?? 9999;
  const groundY = H - (narrow ? 70 : 76), top = 22, MAXFT = 12000;
  const yOf = (ft) => groundY - Math.sqrt(clamp(ft, 0, MAXFT) / MAXFT) * (groundY - top);
  const cover = 1 - clouds.reduce((p, c) => p * (1 - (COVER_FRAC[c.cover] ?? 0.5) * 0.9), 1);       // 0 = despejado, ~1 = cubierto
  const wet = wx.some((w) => /RA|DZ|SN|GR|GS|PL|SG|UP/.test(w)), stormy = wx.some((w) => /TS/.test(w)) || clouds.some((c) => c.type === 'CB');
  const [zenith0, horizon0] = skyColors(alt);
  const gray = (c, k = 0.9) => mix(c, grayOf(c, k), clamp(cover * 0.78 + (wet ? 0.12 : 0), 0, 0.9));
  const zenith = gray(zenith0), horizon = gray(horizon0);
  const [cTop0, cBot0] = PHASE_CLOUD(alt);
  const dull = clamp(wet ? 0.38 : 0, 0, 1);
  const defs = svg('defs', {},
    svg('linearGradient', { id: `${U}Sky`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': zenith }), svg('stop', { offset: 1, 'stop-color': horizon })),
    svg('radialGradient', { id: `${U}Sun` }, svg('stop', { offset: 0, 'stop-color': '#fff6d6', 'stop-opacity': 0.95 }), svg('stop', { offset: 0.25, 'stop-color': '#ffd27a', 'stop-opacity': 0.55 }), svg('stop', { offset: 1, 'stop-color': '#ffb347', 'stop-opacity': 0 })),
    svg('linearGradient', { id: `${U}Cl`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': mix(cTop0, '#8b97a6', dull) }), svg('stop', { offset: 1, 'stop-color': mix(cBot0, '#4f5a69', dull) })),
    svg('linearGradient', { id: `${U}Cb`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': mix(cTop0, '#9aa4b3', 0.15) }), svg('stop', { offset: 0.6, 'stop-color': mix(cBot0, '#6b7686', 0.35) }), svg('stop', { offset: 1, 'stop-color': mix(cBot0, '#2b3340', 0.7) })),
    svg('linearGradient', { id: `${U}Fog`, x1: 0, y1: 1, x2: 0, y2: 0 }, svg('stop', { offset: 0, 'stop-color': mix(horizon, '#ffffff', alt > 0 ? 0.35 : 0.05), 'stop-opacity': 1 }), svg('stop', { offset: 1, 'stop-color': horizon, 'stop-opacity': 0 })));

  const kids = [defs, svg('rect', { width: W, height: groundY + 2, fill: `url(#${U}Sky)` })];

  // Estrellas (solo de noche y con cielo no cubierto)
  if (alt < -4) {
    const n = Math.round(80 * (1 - cover * 0.9)), k = clamp((-alt - 4) / 8);
    for (let i = 0; i < n; i++) kids.push(svg('circle', { cx: (r() * W).toFixed(1), cy: (r() * (groundY - 40)).toFixed(1), r: (0.5 + r() * 1.1).toFixed(2), fill: '#fff', 'fill-opacity': (0.25 + r() * 0.6) * k }));
  } else r(); // mantiene el generador alineado

  // Sol: de este (izquierda) a oeste (derecha), mirando al sur
  if (sun && alt > -4) {
    const az = sun.az, sx = W * (0.08 + 0.84 * clamp((az - 90) / 180, -0.12, 1.12)), sy = groundY - 8 - (clamp(alt, -4, 70) / 70) * (groundY - 8 - 52);
    const veil = 1 - cover * 0.85, low = alt < 8;
    kids.push(svg('circle', { cx: sx, cy: sy, r: 90, fill: `url(#${U}Sun)`, 'fill-opacity': clamp(veil + 0.1, 0, 1) }),
      svg('circle', { cx: sx, cy: sy, r: 17, fill: low ? '#ffb15c' : '#fff3c4', 'fill-opacity': clamp(0.25 + veil, 0, 1) }));
  }

  // Líneas guía de altura
  const ruler = [500, 1000, 2000, 5000, 10000];
  for (const ft of ruler) kids.push(svg('line', { x1: 0, x2: W, y1: yOf(ft), y2: yOf(ft), stroke: '#fff', 'stroke-opacity': alt < 0 ? 0.1 : 0.16, 'stroke-dasharray': '2 6' }));

  // Lomas del horizonte: la visibilidad las borra de lejos a cerca
  const hill = (base, amp, seedK, color, a) => {
    const rr = rng(`${seed}-h${seedK}`);
    let d = `M0 ${groundY}`;
    let y = base;
    for (let x = 0; x <= W; x += 24) { y = base - amp * (0.5 + 0.5 * Math.sin(x / (70 + seedK * 30) + rr() * 6)) - rr() * 5; d += ` L${x} ${y.toFixed(1)}`; }
    d += ` L${W} ${groundY} Z`;
    const dark = alt > 0 ? 1 : clamp(0.28 + (alt + 12) / 12 * 0.5, 0.28, 1);
    return svg('path', { d, fill: mix(horizon, mix(color, '#000000', 1 - dark), a), 'fill-opacity': 1 });
  };
  const aFar = clamp((vis - 4500) / 5500), aMid = clamp((vis - 1500) / 3500), aNear = clamp((vis - 250) / 1200);
  kids.push(hill(groundY - 6, 38, 1, '#7b8fa6', aFar), hill(groundY - 4, 26, 2, '#5d7487', aMid), hill(groundY - 2, 14, 3, '#3e5750', aNear));

  // Nubes
  const layers = [];
  const drift = cond.wind && !cond.wind.vrb && cond.wind.dir !== null && cond.wind.spd > 0 ? -Math.sin(((cond.wind.dir + 180) * Math.PI) / 180) : 0;   // + = hacia la derecha (oeste)
  const wspd = cond.wind?.spd || 0;
  clouds.forEach((c, idx) => {
    const frac = COVER_FRAC[c.cover] ?? 0.5, yb = yOf(c.base_ft), rr = rng(`${seed}-c${idx}-${c.base_ft}`);
    const tower = c.type === 'CB' || c.type === 'TCU';
    const tile = [];
    const lowDark = c.cover === 'OVC' && c.base_ft < 3500;
    const fill = tower ? `url(#${U}Cb)` : `url(#${U}Cl)`;
    const op = c.cover === 'FEW' ? 0.92 : 1;
    const R = tower ? 30 : c.base_ft < 2000 ? 26 : 22;
    if (c.cover === 'OVC' || c.cover === 'VV') {
      // capa continua con la parte superior ondulada
      const thick = c.cover === 'VV' ? 26 : 54 + rr() * 8;
      let d = `M-20 ${yb}`;
      for (let x = -20; x <= W + 20; x += 18) d += ` L${x} ${(yb - thick + (rr() - 0.5) * 18).toFixed(1)}`;
      d += ` L${W + 20} ${yb} Z`;
      tile.push(svg('path', { d, fill, 'fill-opacity': c.cover === 'VV' ? 0.9 : 1 }));
      if (c.cover === 'OVC') for (let x = 0; x < W; x += 52) tile.push(svg('ellipse', { cx: x + rr() * 40, cy: yb - thick + rr() * 8, rx: 34 + rr() * 26, ry: 13 + rr() * 8, fill, 'fill-opacity': 0.95 }));
    } else {
      // celdas sueltas: cubren aproximadamente `frac` del ancho
      const cells = Math.max(1, Math.round((W * frac) / (R * 4.2)));
      for (let k = 0; k < cells; k++) {
        const cx = ((k + 0.15 + rr() * 0.7) / cells) * W, puffs = 5 + Math.floor(rr() * 4) + (tower ? 3 : 0);
        for (let p = 0; p < puffs; p++) {
          const pr = R * (0.55 + rr() * 0.6) * (tower ? 1 + (1 - p / puffs) * 0.3 : 1), px = cx + (p - puffs / 2) * R * 0.85 + (rr() - 0.5) * 8;
          const lift = tower ? Math.sin((p / (puffs - 1)) * Math.PI) * R * 0.5 : 0;
          tile.push(svg('circle', { cx: px.toFixed(1), cy: (yb - pr * 0.5 - lift).toFixed(1), r: pr.toFixed(1), fill, 'fill-opacity': op }));
        }
        if (tower) {
          // columna de bolsas que se ensancha hacia arriba y termina en yunque
          const yTop = yOf(Math.min(MAXFT, c.base_ft + (c.type === 'CB' ? 14000 : 7000))), steps = Math.max(4, Math.round((yb - yTop) / 20));
          for (let k = 1; k <= steps; k++) {
            const t = k / steps, rad = R * (0.9 + t * 0.9) * (0.85 + rr() * 0.3);
            tile.push(svg('circle', { cx: (cx + (rr() - 0.5) * R * 0.7).toFixed(1), cy: (yb - t * (yb - yTop)).toFixed(1), r: rad.toFixed(1), fill, 'fill-opacity': 0.98 }));
          }
          if (c.type === 'CB') tile.push(svg('ellipse', { cx: cx + R * 0.8, cy: yTop - 2, rx: R * 3.4, ry: 9, fill: `url(#${U}Cl)`, 'fill-opacity': 0.95 }));
        }
      }
    }
    // dos copias para que el desplazamiento se repita sin cortes
    const speed = clamp(wspd * 0.5 + 3, 3, 26), dur = Math.round(W / speed);
    const g = (dx) => svg('g', { transform: dx ? `translate(${dx} 0)` : null }, ...tile.map((t) => t.cloneNode(true)));
    const mover = svg('g', { class: wspd > 0 && drift !== 0 ? 'wk-drift' : '', style: wspd > 0 && drift !== 0 ? `--dx:${drift > 0 ? W : -W}px; animation-duration:${dur}s` : '' }, g(0), g(drift > 0 ? -W : W));
    layers.push(svg('g', { 'clip-path': `url(#${U}K${idx})` }, svg('defs', {}, svg('clipPath', { id: `${U}K${idx}` }, svg('rect', { x: 0, y: 0, width: W, height: yb + 3 }))), mover));
  });
  kids.push(...layers);

  // Niebla y calima: banco pegado al suelo
  const fog = wx.some((w) => /FG/.test(w)) || vis < 1000, mist = wx.some((w) => /BR|HZ|FU|DU|SA/.test(w)) || vis < 5000;
  const fogH = fog ? 110 + (1000 - Math.min(vis, 1000)) / 6 : mist ? 70 : vis < 9000 ? 44 : 0;
  if (fogH) kids.push(svg('rect', { x: 0, y: groundY - fogH, width: W, height: fogH + 2, fill: `url(#${U}Fog)`, 'fill-opacity': fog ? clamp(0.55 + (1000 - Math.min(vis, 1000)) / 1000 * 0.4, 0.55, 0.95) : mist ? 0.55 : 0.3 }));

  // Precipitación: cae desde la capa más baja con cobertura
  const rainy = wx.find((w) => /RA|DZ|SN|GR|GS|PL|SG|UP/.test(w));
  if (rainy) {
    const src = clouds.filter((c) => c.cover !== 'FEW').sort((a, b) => a.base_ft - b.base_ft)[0], y0 = src ? yOf(src.base_ft) + 2 : yOf(3000), rr = rng(`${seed}-p`);
    const heavy = rainy.startsWith('+') ? 1.9 : rainy.startsWith('-') ? 0.55 : 1, snow = /SN|SG|IC/.test(rainy), hail = /GR|GS|PL/.test(rainy), driz = /DZ/.test(rainy);
    const shower = /SH|TS/.test(rainy) || stormy, n = Math.round((driz ? 150 : 70) * heavy * (shower ? 0.6 : 1)), lean = clamp(drift * wspd * 0.9, -26, 26);
    const parts = [];
    const lo = shower ? rr() * W * 0.5 : 0, span = shower ? W * (0.4 + rr() * 0.3) : W;
    for (let i = 0; i < n; i++) {
      const x = lo + rr() * span, len = (driz ? 8 : 16) + rr() * 10;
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

  // Suelo: franja, pista y torre
  const dark = alt > 0 ? 1 : clamp(0.3 + (alt + 12) / 12 * 0.7, 0.3, 1);
  const gnd = mix('#3b5a3a', '#000000', 1 - dark), gnd2 = mix('#27402a', '#000000', 1 - dark);
  kids.push(svg('rect', { x: 0, y: groundY, width: W, height: H - groundY, fill: gnd2 }), svg('rect', { x: 0, y: groundY, width: W, height: 16, fill: gnd }));
  const rwY = groundY + 8;
  kids.push(svg('rect', { x: W * 0.12, y: rwY, width: W * 0.76, height: 11, rx: 2, fill: mix('#4a4f57', '#000000', 1 - dark) }),
    svg('line', { x1: W * 0.14, x2: W * 0.86, y1: rwY + 5.5, y2: rwY + 5.5, stroke: '#fff', 'stroke-opacity': 0.75 * dark, 'stroke-width': 1.6, 'stroke-dasharray': '10 8' }));
  // torre de control
  const tx = W * 0.2;
  kids.push(svg('rect', { x: tx - 4, y: groundY - 30, width: 8, height: 30, fill: mix('#8d97a6', '#000', 1 - dark) }),
    svg('rect', { x: tx - 11, y: groundY - 44, width: 22, height: 14, rx: 2, fill: alt < 0 ? '#ffd877' : mix('#2d3a4f', '#9fd0f7', 0.35), 'fill-opacity': alt < 0 ? 0.95 : 0.9 }),
    svg('rect', { x: tx - 13, y: groundY - 48, width: 26, height: 4, rx: 1.5, fill: mix('#5b6678', '#000', 1 - dark) }));
  // balizas de pista de noche
  if (alt < -2) for (let x = W * 0.14; x <= W * 0.86; x += 36) kids.push(svg('circle', { cx: x, cy: rwY + 12, r: 1.8, fill: '#ffe9a8' }));

  // Manga de viento
  const wsx = W * 0.07, wsy = groundY - 62;
  const calm = wspd < 1, ang = calm ? 68 : 90 - clamp(wspd, 0, 15) / 15 * 88;                  // grados bajo la horizontal
  const sx = calm ? 0.5 : clamp(Math.abs(drift), 0.28, 1);
  const dirX = drift >= 0 ? 1 : -1, len = (calm ? 34 : 56) * (0.45 + 0.55 * sx);
  const ex = wsx + dirX * len * Math.cos((ang * Math.PI) / 180), ey = wsy + len * Math.sin((ang * Math.PI) / 180);
  const sock = [];
  const nSeg = 5;
  for (let i = 0; i < nSeg; i++) {
    const t0 = i / nSeg, t1 = (i + 1) / nSeg, px = (t) => wsx + (ex - wsx) * t, py = (t) => wsy + (ey - wsy) * t, w0 = 9 - 5 * t0, w1 = 9 - 5 * t1;
    sock.push(svg('polygon', { points: `${px(t0)},${py(t0) - w0 / 2} ${px(t1)},${py(t1) - w1 / 2} ${px(t1)},${py(t1) + w1 / 2} ${px(t0)},${py(t0) + w0 / 2}`, fill: i % 2 ? '#f4f4f4' : '#ff6b2c' }));
  }
  kids.push(svg('line', { x1: wsx, y1: groundY, x2: wsx, y2: wsy, stroke: '#1d2630', 'stroke-width': 4.4, 'stroke-linecap': 'round' }), svg('line', { x1: wsx, y1: groundY, x2: wsx, y2: wsy, stroke: mix('#e6ebf1', '#000', 1 - dark), 'stroke-width': 2.4, 'stroke-linecap': 'round' }), svg('g', { class: cond.wind?.vrb ? 'wk-sway' : '', style: `transform-origin:${wsx}px ${wsy}px` }, ...sock),
    svg('circle', { cx: wsx, cy: wsy, r: 2.6, fill: '#cfd6df' }));

  // Escala de alturas y techo
  const txtCol = alt < -2 ? '#c9d5ea' : alt < 6 ? '#f3f0ea' : '#1b2a3a';
  const rulerEls = [];
  for (const ft of ruler) rulerEls.push(svg('text', { x: W - 10, y: yOf(ft) - 4, 'text-anchor': 'end', class: 'wk-rl', fill: txtCol, 'fill-opacity': 0.75 }, `${fmtFt(ft)} ft`));
  kids.push(...rulerEls);
  if (cond.ceiling_ft) { const cy = yOf(cond.ceiling_ft); kids.push(svg('line', { x1: 0, x2: W, y1: cy, y2: cy, stroke: '#ffd166', 'stroke-width': 1.6, 'stroke-dasharray': '8 5' })); }
  // Etiquetas: una pastilla por capa (la del techo, en amarillo), de abajo arriba y sin solaparse
  const tags = clouds.map((c) => ({ y: yOf(c.base_ft), ceil: !!cond.ceiling_ft && c.base_ft === cond.ceiling_ft && /BKN|OVC|VV/.test(c.cover), txt: `${c.cover}${c.type ? ` ${c.type}` : ''} ${fmtFt(c.base_ft)} ft` }));
  tags.sort((a, b) => b.y - a.y);
  let free = 1e9;
  for (const tg of tags) {
    const txt = tg.ceil ? `${T('Techo', 'Ceiling')} ${tg.txt}` : tg.txt, ty = Math.min(tg.y - 24, free - 23), w = txt.length * 7 + 20;
    free = ty;
    kids.push(svg('rect', { x: 10, y: ty, width: w, height: 20, rx: 10, fill: '#0b1424', 'fill-opacity': 0.78 }), svg('text', { x: 20, y: ty + 14, class: 'wk-chip', fill: tg.ceil ? '#ffd166' : '#e3ebf6' }, txt));
  }

  // Escala de visibilidad (raíz para dar espacio a lo bajo)
  const gx0 = 20, gx1 = W - 20, gy = H - 26, pos = (m) => gx0 + Math.sqrt(clamp(m, 0, 10000) / 10000) * (gx1 - gx0);
  kids.push(svg('line', { x1: gx0, x2: gx1, y1: gy, y2: gy, stroke: '#fff', 'stroke-opacity': 0.25, 'stroke-width': 3, 'stroke-linecap': 'round' }),
    svg('line', { x1: gx0, x2: pos(vis), y1: gy, y2: gy, stroke: vis < 1500 ? '#ff7a59' : vis < 5000 ? '#ffd166' : '#7ee0a6', 'stroke-width': 4, 'stroke-linecap': 'round' }));
  for (const [m, lab] of [[0, '0'], [200, '200 m'], [800, '800 m'], [2000, '2 km'], [5000, '5 km'], [10000, '10 km']]) {
    kids.push(svg('line', { x1: pos(m), x2: pos(m), y1: gy - 5, y2: gy + 5, stroke: '#fff', 'stroke-opacity': 0.5 }), svg('text', { x: pos(m), y: gy + 17, 'text-anchor': m === 0 ? 'start' : m === 10000 ? 'end' : 'middle', class: 'wk-rl', fill: '#fff', 'fill-opacity': 0.7 }, lab));
  }
  kids.push(svg('text', { x: gx0, y: gy - 10, class: 'wk-rl', fill: '#fff', 'fill-opacity': 0.8 }, T('Visibilidad', 'Visibility')));

  return svg('svg', { class: 'wk-sky', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': T('Dibujo del cielo: nubes y visibilidad reales', 'Drawing of the sky: real clouds and visibility'), preserveAspectRatio: 'xMidYMid slice' }, ...kids);
}
