// Viento en la ruta: una rejilla (fijo × nivel) con el viento de cola o de cara en cada celda y, encima, el perfil que vuela tu plan.
// Así se ve de un vistazo si subir o bajar de nivel cambia algo, y dónde el plan cruza el viento fuerte.
import { svg, h } from '../util.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const OK = '#2fbf71', HEAD = '#ff9a2e';
const fl = (ft) => `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
/** Componente a lo largo de la ruta: positivo = de cola. */
export const tailKt = (spd, dir, track) => (Number.isFinite(spd) && Number.isFinite(dir) && Number.isFinite(track) ? -spd * Math.cos(((dir - track) * Math.PI) / 180) : null);

/** Devuelve { el, info } o null si el plan no trae viento por niveles. */
export function routeWindGrid(flight, { T, narrow = false }) {
  const nav = flight?.ofp?.navlog || [];
  let cum = 0;
  const pts = nav.map((f) => { cum += f.distLeg || 0; return { ...f, x: cum }; }).filter((p) => p.windLevels?.length && Number.isFinite(p.trackTrue));
  if (pts.length < 3 || cum <= 0) return null;
  const levels = [...new Set(pts.flatMap((p) => p.windLevels.map((l) => l.ft)))].sort((a, b) => b - a).slice(0, 10);
  if (levels.length < 2) return null;

  const W = narrow ? 420 : 960, padL = 52, padR = 8, padT = narrow ? 66 : 62, rowH = narrow ? 22 : 24, plotH = levels.length * rowH, H = padT + plotH + 14, pw = W - padL - padR;
  const total = pts[pts.length - 1].x || cum;
  const X = (d) => padL + (d / total) * pw;
  const rowOf = (ft) => {                                            // fila (fraccionaria) de una altitud, interpolando entre niveles
    if (ft >= levels[0]) return 0;
    if (ft <= levels[levels.length - 1]) return levels.length - 1;
    for (let i = 1; i < levels.length; i++) if (ft >= levels[i]) { const a = levels[i - 1], b = levels[i]; return i - 1 + (a - ft) / (a - b); }
    return levels.length - 1;
  };
  const Y = (row) => padT + (row + 0.5) * rowH;
  const kids = [];
  const wmax = 70;
  // celdas
  const cell = (p, i) => {
    const a = i === 0 ? p.x : (pts[i - 1].x + p.x) / 2, b = i === pts.length - 1 ? p.x : (p.x + pts[i + 1].x) / 2;
    return [X(a), Math.max(1, X(b) - X(a))];
  };
  pts.forEach((p, i) => {
    const [x, w] = cell(p, i);
    levels.forEach((ft, r) => {
      const l = p.windLevels.find((q) => q.ft === ft), t = l ? tailKt(l.spd, l.dir, p.trackTrue) : null;
      if (t === null) { kids.push(svg('rect', { x, y: padT + r * rowH, width: w + 0.4, height: rowH, fill: 'var(--surface-2)', 'fill-opacity': 0.6 })); return; }
      const k = clamp(Math.abs(t) / wmax);
      kids.push(svg('rect', { x, y: padT + r * rowH, width: w + 0.4, height: rowH, fill: t >= 0 ? OK : HEAD, 'fill-opacity': 0.1 + k * 0.82 }));
      if (w > 27 && rowH >= 22) kids.push(svg('text', { x: x + w / 2, y: padT + r * rowH + rowH / 2 + 4, 'text-anchor': 'middle', class: 'wk-rg-n', 'fill-opacity': 0.5 + k * 0.5 }, String(Math.round(Math.abs(t)))));
    });
  });
  // marco y niveles
  levels.forEach((ft, r) => kids.push(svg('text', { x: padL - 8, y: padT + r * rowH + rowH / 2 + 4, 'text-anchor': 'end', class: 'wk-rg-l' }, fl(ft))));
  kids.push(svg('rect', { x: padL, y: padT, width: pw, height: plotH, fill: 'none', stroke: 'var(--line)', rx: 3 }));
  // fijos arriba (sin amontonar)
  let lastX = -99;
  pts.forEach((p) => {
    const x = X(p.x), big = /^(TOC|TOD)$/i.test(p.ident);
    if (x - lastX < 14 && !big) return;
    lastX = x;
    kids.push(svg('line', { x1: x, x2: x, y1: padT - 6, y2: padT, stroke: 'var(--muted)' }), svg('text', { transform: `translate(${x + 3} ${padT - 9}) rotate(-60)`, class: `wk-rg-f${big ? ' big' : ''}` }, p.ident));
  });
  // perfil del plan
  const prof = pts.filter((p) => Number.isFinite(p.altFt));
  if (prof.length > 1) {
    const d = prof.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(rowOf(p.altFt)).toFixed(1)}`).join(' ');
    kids.push(svg('path', { d, fill: 'none', stroke: '#0b1424', 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-opacity': 0.55 }), svg('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }),
      ...prof.map((p) => svg('circle', { cx: X(p.x), cy: Y(rowOf(p.altFt)), r: 2.8, fill: '#fff', stroke: '#0b1424', 'stroke-width': 1 })));
  }
  // cursor + lectura
  const cur = svg('line', { y1: padT - 4, y2: padT + plotH, class: 'wk-rg-cur', style: 'display:none' });
  kids.push(cur);
  const el = svg('svg', { class: 'wk-rg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': T('Rejilla de viento de cola y de cara por nivel y fijo', 'Grid of tailwind and headwind by level and fix') }, ...kids);
  const read = h('div', { class: 'wk-rg-read' }, h('span', { class: 'muted' }, T('Mueve el ratón o el dedo sobre la rejilla: verás el viento de cada punto y nivel.', 'Move the mouse or your finger over the grid to see the wind at each point and level.')));
  const idle = () => { cur.style.display = 'none'; read.replaceChildren(h('span', { class: 'muted' }, T('Mueve el ratón o el dedo sobre la rejilla: verás el viento de cada punto y nivel.', 'Move the mouse or your finger over the grid to see the wind at each point and level.'))); };
  const at = (e) => {
    const r = el.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    if (x < padL || x > W - padR || y < padT || y > padT + plotH) { idle(); return; }
    const d = ((x - padL) / pw) * total;
    const p = pts.reduce((b, q) => (Math.abs(q.x - d) < Math.abs(b.x - d) ? q : b), pts[0]);
    const row = clamp(Math.floor((y - padT) / rowH), 0, levels.length - 1), ft = levels[row], l = p.windLevels.find((q) => q.ft === ft);
    cur.setAttribute('x1', X(p.x)); cur.setAttribute('x2', X(p.x)); cur.style.display = '';
    if (!l) { read.replaceChildren(h('b', {}, p.ident), h('span', { class: 'muted' }, ` ${fl(ft)} · ${T('sin dato', 'no data')}`)); return; }
    const t = tailKt(l.spd, l.dir, p.trackTrue);
    read.replaceChildren(...[h('b', {}, p.ident || '–'), h('span', {}, `${fl(ft)}`), h('span', {}, `${String(Math.round(l.dir)).padStart(3, '0')}/${String(Math.round(l.spd)).padStart(2, '0')}`),
      t === null ? null : h('b', { class: t >= 0 ? 'wk-t' : 'wk-hd' }, `${t >= 0 ? T('Cola', 'Tail') : T('Cara', 'Head')} ${Math.abs(Math.round(t))} kt`), l.oat !== null && l.oat !== undefined ? h('span', {}, `${Math.round(l.oat)} °C`) : null].filter(Boolean));
  };
  el.addEventListener('pointermove', at); el.addEventListener('pointerdown', at); el.addEventListener('pointerleave', idle);
  const legend = h('div', { class: 'wk-rg-key' }, h('span', {}, h('i', { class: 'g' }), T('De cola (kt)', 'Tailwind (kt)')), h('span', {}, h('i', { class: 'o' }), T('De cara (kt)', 'Headwind (kt)')), h('span', {}, h('i', { class: 'l' }), T('Tu plan', 'Your plan')));
  return { el, read, legend };
}
