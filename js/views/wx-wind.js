// Pista y viento: un instrumento con las pistas del aeropuerto dibujadas por su rumbo, el viento fluyendo por encima
// (más rápido cuanto más sopla, y las rachas en naranja) y, sobre la pista elegida, el viento descompuesto en
// cara/cola y cruzado como un triángulo rectángulo.
import { svg } from '../util.js';
import { runwayHeading } from '../calc.js';
import { sameRwy } from '../atis.js';
import { xwState, tailState } from '../windlimits.js';

const RAD = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const C = 200, RO = 180, RI = 150, LEN = 252;
const INK = '#08111f', OK = '#2fbf71', WARN = '#ffb347', BAD = '#ff6b5e', FLOW = '#7dd3fc';
let seq = 0;

function lcg(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
}

/** Cabecera opuesta de una pista: 14L ↔ 32R, 09 ↔ 27, 18C ↔ 36C. */
export function oppositeRwy(r) {
  const m = /^(\d{1,2})([LRC]?)$/.exec(String(r || '').trim().toUpperCase());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (n < 1 || n > 36) return null;
  const o = ((n + 18 - 1) % 36) + 1;
  return `${String(o).padStart(2, '0')}${{ L: 'R', R: 'L', C: 'C', '': '' }[m[2]]}`;
}

/** Agrupa las cabeceras por pista física: [[14L, 32R], [14R, 32L], …]. Una cabecera sin pareja en la lista va sola. */
export function runwayPairs(list) {
  const seen = new Set(), out = [];
  for (const r of list) {
    if (seen.has(r)) continue;
    const o = oppositeRwy(r), other = o ? list.find((x) => x !== r && sameRwy(x, o)) : null;
    seen.add(r); if (other) seen.add(other);
    out.push(other ? [r, other] : [r]);
  }
  return out;
}

/**
 * wind: { dir, spd, gust, vrb, variable:[a,b] } | null; runways: ['14L', …]; sel: pista elegida; lim: límite de cruzado { lim, ext, nil, top } (windlimits.js).
 * T(es,en) traduce. Devuelve el <svg>.
 */
export function windScope({ wind, runways = [], sel = '', lim = null, T = (es) => es }) {
  const U = `ws${(seq += 1)}`, kids = [];
  const pt = (deg, r) => [C + r * Math.sin(deg * RAD), C - r * Math.cos(deg * RAD)];
  const steady = wind && !wind.vrb && wind.dir !== null && wind.dir !== undefined && wind.spd > 0;

  kids.push(svg('defs', {},
    svg('radialGradient', { id: `${U}D`, cx: 0.5, cy: 0.42, r: 0.75 }, svg('stop', { offset: 0, 'stop-color': '#172a47' }), svg('stop', { offset: 1, 'stop-color': '#08111f' })),
    svg('clipPath', { id: `${U}F` }, svg('circle', { cx: C, cy: C, r: RI - 2 }))));
  kids.push(svg('circle', { cx: C, cy: C, r: RO, fill: `url(#${U}D)`, stroke: '#2c4062', 'stroke-width': 2 }), svg('circle', { cx: C, cy: C, r: RI, fill: 'none', stroke: '#2c4062' }));

  // Anillo de rumbos como un indicador de rumbo: cada 5°, número cada 30°
  for (let d = 0; d < 360; d += 5) {
    const len = d % 30 === 0 ? 13 : d % 10 === 0 ? 8 : 4, [x1, y1] = pt(d, RO - 3), [x2, y2] = pt(d, RO - 3 - len);
    kids.push(svg('line', { x1, y1, x2, y2, stroke: d % 30 === 0 ? '#a9bbd6' : '#5f7596', 'stroke-width': d % 30 === 0 ? 1.8 : 1 }));
  }
  for (let d = 0; d < 360; d += 30) {
    const [x, y] = pt(d, RO - 25), card = { 0: 'N', 90: 'E', 180: 'S', 270: T('O', 'W') }[d];
    kids.push(svg('text', { x, y: y + 5, 'text-anchor': 'middle', class: 'wk-sc-n', fill: d === 0 ? BAD : card ? '#e6eefb' : '#8fa5c6' }, card || String(d / 10)));
  }

  // Todo lo que va dentro del campo (recortado al círculo)
  const field = [];

  // Viento fluyendo
  if (steady) {
    const flow = (wind.dir + 180) % 360, ux = Math.sin(flow * RAD), uy = -Math.cos(flow * RAD), px = -uy, py = ux;
    const n = clamp(Math.round(7 + wind.spd / 2), 7, 22), rnd = lcg(Math.round(wind.dir) * 131 + Math.round(wind.spd) * 17 + 7);
    for (let i = 0; i < n; i++) {
      const o = -RI + (i + 0.5) * ((2 * RI) / n) + (rnd() - 0.5) * 8, gustLine = wind.gust && i % 4 === 1;
      const v = clamp((gustLine ? wind.gust : wind.spd) * 3.2, 22, 170), dash = 5 + rnd() * 11, gap = 26 + rnd() * 44, period = dash + gap, dur = (period * 3) / v;
      field.push(svg('line', {
        x1: (C + px * o - ux * 170).toFixed(1), y1: (C + py * o - uy * 170).toFixed(1), x2: (C + px * o + ux * 170).toFixed(1), y2: (C + py * o + uy * 170).toFixed(1),
        class: `wk-flow${gustLine ? ' g' : ''}`, 'stroke-dasharray': `${dash.toFixed(1)} ${gap.toFixed(1)}`, style: `--p:${period.toFixed(1)}px;animation-duration:${dur.toFixed(2)}s;animation-delay:${(-rnd() * dur).toFixed(2)}s`,
      }));
    }
  }

  // Pistas: una banda por pista física, con las paralelas separadas
  const pairs = runwayPairs(runways), selHd = sel ? runwayHeading(sel) : null;
  const axisN = new Map();
  for (const p of pairs) { const k = (Math.round((runwayHeading(p[0]) ?? 0) / 10) * 10) % 180; axisN.set(k, (axisN.get(k) || 0) + 1); }
  const strips = pairs.map((p) => {
    const isSel = !!sel && p.some((r) => sameRwy(r, sel)), start = isSel ? p.find((r) => sameRwy(r, sel)) : p[0], end = p.find((r) => r !== start) || oppositeRwy(start);
    const hd = runwayHeading(start);
    if (hd === null) return null;
    const alone = (axisN.get(hd % 180) || 1) === 1, suf = /[LRC]$/.exec(start)?.[0], off = alone ? 0 : suf === 'L' ? -17 : suf === 'R' ? 17 : 0;
    return { isSel, start, end, hd, off, hasEnd: p.length === 2 };
  }).filter(Boolean).sort((a, b) => Number(a.isSel) - Number(b.isSel));
  const plane = 'M0 -14 L2.3 -6 L14 2 L14 5.4 L2.5 2.8 L2.1 9.5 L5.8 12.4 L5.8 14.4 L0 13 L-5.8 14.4 L-5.8 12.4 L-2.1 9.5 L-2.5 2.8 L-14 5.4 L-14 2 L-2.3 -6 Z';
  const split = (id) => { const m = /^(\d{1,2})([LRC]?)$/.exec(id); return m ? [m[1].padStart(2, '0'), m[2]] : [id, '']; };
  for (const s of strips) {
    const w = s.isSel ? 20 : 10, g = [];
    g.push(svg('rect', { x: -w / 2, y: -LEN / 2, width: w, height: LEN, rx: 2.5, fill: s.isSel ? '#667589' : '#33425a', stroke: s.isSel ? '#8fc4ff' : 'none', 'stroke-width': 1.6 }));
    g.push(svg('line', { x1: 0, x2: 0, y1: -LEN / 2 + 14, y2: LEN / 2 - 14, stroke: '#e3ecf8', 'stroke-opacity': s.isSel ? 0.85 : 0.35, 'stroke-width': 1.3, 'stroke-dasharray': '9 8' }));
    for (const sgn of [-1, 1]) for (let i = -2; i <= 2; i++) g.push(svg('rect', { x: i * (w / 5.5) - 0.9, y: sgn * (LEN / 2 - 11) - 4, width: 1.8, height: 8, fill: '#e3ecf8', 'fill-opacity': s.isSel ? 0.9 : 0.4 }));
    if (s.isSel) {
      // números pintados, como los ve el piloto: cifras arriba y letra debajo (más cerca de él)
      for (const [id, rot] of [[s.start, 0], [s.end, 180]]) {
        if (!id) continue;
        const [num, letter] = split(id);
        g.push(svg('g', { transform: `rotate(${rot})` }, svg('text', { x: 0, y: LEN / 2 - 33, 'text-anchor': 'middle', class: 'wk-sc-rw', fill: '#fff' }, num), letter ? svg('text', { x: 0, y: LEN / 2 - 20, 'text-anchor': 'middle', class: 'wk-sc-rw', fill: '#fff' }, letter) : null));
      }
      g.push(svg('path', { d: plane, transform: 'translate(0 52)', fill: '#fff', stroke: INK, 'stroke-width': 0.8, class: 'wk-sc-ac' }));
    }
    field.push(svg('g', { transform: `translate(${C} ${C}) rotate(${s.hd}) translate(${s.off} 0)` }, ...g.filter(Boolean)));
    if (!s.isSel) {
      // las pistas que no has elegido llevan su designador fuera de los extremos, sin girar
      const ux = Math.sin(s.hd * RAD), uy = -Math.cos(s.hd * RAD), vx = Math.cos(s.hd * RAD), vy = Math.sin(s.hd * RAD);
      for (const [id, sgn] of [[s.start, -1], [s.end, 1]]) {
        if (!id) continue;
        field.push(svg('text', { x: C + ux * sgn * (LEN / 2 + 12) + vx * s.off, y: C + uy * sgn * (LEN / 2 + 12) + vy * s.off + 3.5, 'text-anchor': 'middle', class: 'wk-sc-ot' }, id));
      }
    }
  }

  // Viento descompuesto sobre la pista elegida
  if (steady && selHd !== null) {
    const flow = (wind.dir + 180) % 360, wx = Math.sin(flow * RAD), wy = -Math.cos(flow * RAD);          // hacia dónde sopla
    const ux = Math.sin(selHd * RAD), uy = -Math.cos(selHd * RAD), vx = Math.cos(selHd * RAD), vy = Math.sin(selHd * RAD);   // rumbo y derecha de la pista
    const m = clamp(wind.spd / 30, 0.34, 1) * 126, along = (wx * ux + wy * uy) * m, cross = (wx * vx + wy * vy) * m;
    const Tx = C - wx * m, Ty = C - wy * m, Qx = Tx + ux * along, Qy = Ty + uy * along;
    const head = -(wx * ux + wy * uy) * wind.spd, tail = head < -0.5;
    const xw = Math.abs(wx * vx + wy * vy) * (wind.gust || wind.spd);
    const st = lim ? xwState(xw, lim) : 'ok', xcol = st === 'bad' ? BAD : st === 'warn' ? WARN : OK, hcol = tail ? (tailState(-head) === 'bad' ? BAD : WARN) : OK;
    const out = [];
    if (wind.gust && wind.gust > wind.spd) {
      const mg = clamp(wind.gust / 30, 0.34, 1) * 126;
      out.push(svg('line', { x1: C - wx * mg, y1: C - wy * mg, x2: C, y2: C, class: 'wk-sc-gust' }));
    }
    const leg = (x1, y1, x2, y2, col) => svg('line', { x1, y1, x2, y2, stroke: col, 'stroke-width': 3.4, 'stroke-linecap': 'round', class: 'wk-sc-leg' });
    out.push(leg(Tx, Ty, Qx, Qy, hcol), leg(Qx, Qy, C, C, xcol));
    out.push(svg('line', { x1: Tx, y1: Ty, x2: C - wx * 12, y2: C - wy * 12, stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round' }),
      svg('polygon', { points: `${C},${C} ${C - wx * 15 + wy * 6.5},${C - wy * 15 - wx * 6.5} ${C - wx * 15 - wy * 6.5},${C - wy * 15 + wx * 6.5}`, fill: '#fff' }));
    // ángulo recto en Q
    const sq = 7, sgnU = Math.sign(along) || 1, sgnV = Math.sign(cross) || 1;
    if (Math.abs(along) > 12 && Math.abs(cross) > 12) out.push(svg('path', { d: `M${Qx - ux * sgnU * sq} ${Qy - uy * sgnU * sq} l${vx * sgnV * sq} ${vy * sgnV * sq} l${ux * sgnU * sq} ${uy * sgnU * sq}`, fill: 'none', stroke: '#e3ecf8', 'stroke-opacity': 0.8, 'stroke-width': 1.2 }));
    // etiquetas
    const hmx = (Tx + C) / 2, hmy = (Ty + C) / 2;
    const label = (mx, my, dx, dy, txt, col) => {
      const side = Math.sign((mx - hmx) * dx + (my - hmy) * dy) || 1;
      return svg('text', { x: mx + dx * side * 21, y: my + dy * side * 21 + 4.5, 'text-anchor': 'middle', class: 'wk-sc-lb', fill: col }, txt);
    };
    if (Math.abs(along) > 14) out.push(label((Tx + Qx) / 2, (Ty + Qy) / 2, vx, vy, `${Math.round(Math.abs(head))} ${tail ? T('cola', 'tail') : T('cara', 'head')}`, hcol));
    if (Math.abs(cross) > 14) out.push(label((Qx + C) / 2, (Qy + C) / 2, ux, uy, `${Math.round(xw)} ${T('cruz.', 'xw')}`, xcol));
    field.push(...out);
  }

  if (wind?.vrb) field.push(svg('circle', { cx: C, cy: C, r: 70, class: 'wk-sc-vrb' }));
  kids.push(svg('g', { 'clip-path': `url(#${U}F)` }, ...field));

  // Rosa: marca del viento y rango variable
  if (steady) {
    if (wind.variable) { const [a, b] = wind.variable, [x0, y0] = pt(a, RI + 7), [x1, y1] = pt(b, RI + 7); kids.push(svg('path', { d: `M${x0} ${y0} A${RI + 7} ${RI + 7} 0 ${((b - a + 360) % 360) > 180 ? 1 : 0} 1 ${x1} ${y1}`, fill: 'none', stroke: WARN, 'stroke-opacity': 0.55, 'stroke-width': 6, 'stroke-linecap': 'round' })); }
    const [tx, ty] = pt(wind.dir, RI + 1), [ax, ay] = pt(wind.dir - 4.5, RI + 20), [bx, by] = pt(wind.dir + 4.5, RI + 20);
    kids.push(svg('polygon', { points: `${tx},${ty} ${ax},${ay} ${bx},${by}`, fill: WARN, stroke: INK, 'stroke-width': 1.2, 'stroke-linejoin': 'round' }));
  }
  if (wind?.vrb) kids.push(svg('text', { x: C, y: C - 92, 'text-anchor': 'middle', class: 'wk-sc-big', fill: WARN }, `VRB ${wind.spd} kt`));
  else if (!steady) kids.push(svg('text', { x: C, y: C - 92, 'text-anchor': 'middle', class: 'wk-sc-big', fill: '#9fb3cf' }, T('Calma', 'Calm')));

  return svg('svg', { class: 'wk-scope', viewBox: `0 0 ${C * 2} ${C * 2}`, role: 'img', 'aria-label': T('Pistas y viento: instrumento', 'Runways and wind: instrument') }, ...kids);
}
