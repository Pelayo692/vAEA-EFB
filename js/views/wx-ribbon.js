// La cinta de previsión: el TAF como una banda de tiempo que se lee como un plan de vuelo.
// Arriba, luz del día; luego la categoría de vuelo media hora a media hora (con rayas donde un TEMPO o un PROB la empeora);
// debajo el viento; y los marcadores de ahora y de tu hora de llegada. Se arrastra para ver el cielo a esa hora.
import { svg, h } from '../util.js';
import { sampleTaf } from '../taf.js';
import { sunPos } from '../sun.js';

export const CAT_COLOR = { VFR: '#2fbf71', MVFR: '#3b82f6', IFR: '#e5484d', LIFR: '#c13fd1', UNK: '#7b8794' };
const HALF = 1800e3;
let seq = 0;

const hh = (ms) => String(new Date(ms).getUTCHours()).padStart(2, '0');
export const zTime = (ms) => `${hh(ms)}:${String(new Date(ms).getUTCMinutes()).padStart(2, '0')}Z`;

/**
 * Devuelve { el, setSel, from, to }. onPick(ms | null): null = "ahora" (el METAR).
 * pos = { lat, lon } o null; marks = [{ t, label, kind }].
 */
export function forecastRibbon({ taf, now, marks = [], pos, onPick, T, lang = 'es', narrow = false }) {
  const start = Math.floor(now / HALF) * HALF, end = Math.min(taf.to, start + 36 * 3600e3);
  if (end - start < 2 * HALF) return null;
  const W = narrow ? 380 : 960, padL = 10, padR = 10, pw = W - padL - padR;
  const X = (t) => padL + ((t - start) / (end - start)) * pw;
  let H = narrow ? 150 : 138;
  const id = `wkr${(seq += 1)}`;
  const samples = sampleTaf(taf, start, end, 30);
  const kids = [];

  // trama de rayas por categoría (para los TEMPO / PROB que la empeoran)
  const defs = svg('defs', {}, ...['MVFR', 'IFR', 'LIFR'].map((c) => svg('pattern', { id: `${id}${c}`, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('rect', { width: 7, height: 7, fill: CAT_COLOR[c], 'fill-opacity': 0.35 }), svg('rect', { width: 3.5, height: 7, fill: CAT_COLOR[c] }))));
  kids.push(defs);

  // 1) franja de luz
  if (pos) {
    for (const s of samples) {
      const a = sunPos(pos.lat, pos.lon, s.t + HALF / 2).alt;
      const col = a > 6 ? '#ffd166' : a > -0.833 ? '#f6a65a' : a > -6 ? '#9b6a9f' : '#17224a';
      kids.push(svg('rect', { x: X(s.t), y: 2, width: Math.max(1, X(s.t + HALF) - X(s.t) + 0.6), height: 6, fill: col }));
    }
  }

  // 2) categoría
  const top = 14, bh = 32;
  const runs = [];
  for (const s of samples) {
    const cat = s.e ? s.e.prev.category : 'UNK', worst = s.e ? s.e.worst : 'UNK';
    const last = runs[runs.length - 1];
    if (last && last.cat === cat && last.worst === worst) last.to = s.t + HALF; else runs.push({ cat, worst, from: s.t, to: s.t + HALF });
  }
  for (const r of runs) {
    const x = X(r.from), w = X(r.to) - x;
    kids.push(svg('rect', { x, y: top, width: w + 0.5, height: bh, fill: CAT_COLOR[r.cat] }));
    if (r.worst !== r.cat && r.worst !== 'UNK') kids.push(svg('rect', { x, y: top + bh * 0.52, width: w + 0.5, height: bh * 0.48, fill: `url(#${id}${r.worst})` }));
    if (w > 44) kids.push(svg('text', { x: x + w / 2, y: top + (r.worst !== r.cat ? 15 : 20), 'text-anchor': 'middle', class: 'wk-rb-cat' }, r.cat));
  }
  kids.push(svg('rect', { x: padL, y: top, width: pw, height: bh, fill: 'none', stroke: 'var(--line)', 'stroke-opacity': 0.8, rx: 3 }));

  // 3) viento cada ~3 h
  const wy = top + bh + 8;
  const stepH = narrow ? 6 : 3;
  for (let t = start; t < end; t += stepH * 3600e3) {
    const tt = t === start ? t + HALF / 2 : t + HALF / 2, e = samples.find((s) => s.t === Math.floor(tt / HALF) * HALF)?.e;
    const w = e?.prev.wind;
    if (!w) continue;
    const x = X(t === start ? t + 2 * HALF : t) , hot = (w.gust || w.spd) >= 25;
    const col = hot ? 'var(--warn)' : 'var(--muted)';
    if (!w.vrb && w.dir !== null && w.spd > 0) kids.push(svg('g', { transform: `translate(${x} ${wy + 9}) rotate(${(w.dir + 180) % 360})` }, svg('path', { d: 'M0 -8 L5 4 L0 1.5 L-5 4 Z', fill: col })));
    else kids.push(svg('text', { x, y: wy + 12, 'text-anchor': 'middle', class: 'wk-rb-w', fill: col }, w.spd > 0 ? 'VRB' : '·'));
    kids.push(svg('text', { x, y: wy + 29, 'text-anchor': 'middle', class: 'wk-rb-w', fill: col }, `${String(Math.round(w.spd))}${w.gust ? `G${w.gust}` : ''}`));
  }

  // 4) eje de horas (cada 3 h; a las 00Z, el día)
  const ay = wy + 46;
  const dayFmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  const axStep = (narrow ? 6 : 3) * 3600e3;
  for (let t = Math.ceil(start / axStep) * axStep; t < end; t += axStep) {
    const x = X(t), mid = new Date(t).getUTCHours() === 0;
    kids.push(svg('line', { x1: x, x2: x, y1: top + bh, y2: top + bh + 4, stroke: 'var(--muted)', 'stroke-opacity': 0.7 }), svg('text', { x, y: ay, 'text-anchor': 'middle', class: `wk-rb-ax${mid ? ' day' : ''}` }, mid ? dayFmt.format(t) : `${hh(t)}Z`));
    if (mid) kids.push(svg('line', { x1: x, x2: x, y1: top - 4, y2: top + bh, stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-dasharray': '2 3' }));
  }

  // 5) marcadores: ahora, llegada… (si dos pastillas se pisan, la segunda baja a otra fila)
  const my = ay + 10;
  const all = [{ t: now, label: T('ahora', 'now'), kind: 'now' }, ...marks.filter((m) => m.t > start && m.t < end)];
  const rows = [];
  for (const m of all) {
    const x = Math.max(padL + 1, Math.min(W - padR - 1, X(m.t))), txt = m.label, wd = txt.length * 6.6 + 18, tx = Math.max(padL, Math.min(W - padR - wd, x - wd / 2));
    let row = 0;
    while ((rows[row] || []).some(([a, b]) => tx < b + 4 && tx + wd > a - 4)) row += 1;
    (rows[row] ||= []).push([tx, tx + wd]);
    const py = my + row * 22;
    kids.push(svg('line', { x1: x, x2: x, y1: top - 4, y2: py, class: `wk-rb-mk ${m.kind}` }), svg('rect', { x: tx, y: py, width: wd, height: 18, rx: 9, class: `wk-rb-pill ${m.kind}` }), svg('text', { x: tx + wd / 2, y: py + 12.5, 'text-anchor': 'middle', class: 'wk-rb-pt' }, txt));
  }
  H += Math.max(0, rows.length - 1) * 22;

  // 6) cursor
  const cur = svg('line', { y1: 2, y2: ay - 12, class: 'wk-rb-cur' }), grip = svg('circle', { r: 8, cy: top + bh / 2, class: 'wk-rb-grip' });
  const place = (t) => { const x = X(t ?? now); cur.setAttribute('x1', x); cur.setAttribute('x2', x); grip.setAttribute('cx', x); };
  place(null);
  kids.push(cur, grip);

  const el = svg('svg', { class: 'wk-ribbon', viewBox: `0 0 ${W} ${H}`, role: 'slider', 'aria-label': T('Previsión: arrastra para elegir la hora', 'Forecast: drag to choose the time'), tabindex: 0 }, ...kids);

  // arrastre
  let down = false;
  const timeAt = (e) => {
    const r = el.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
    let t = start + ((x - padL) / pw) * (end - start);
    t = Math.round(t / HALF) * HALF;
    t = Math.max(start, Math.min(end - HALF, t));
    return Math.abs(t - now) < 20 * 60e3 ? null : t;
  };
  const pick = (e) => { const t = timeAt(e); place(t); onPick(t); };
  el.addEventListener('pointerdown', (e) => { down = true; try { el.setPointerCapture(e.pointerId); } catch { /* sin captura */ } pick(e); });
  el.addEventListener('pointermove', (e) => { if (down) pick(e); });
  el.addEventListener('pointerup', () => { down = false; });
  el.addEventListener('pointercancel', () => { down = false; });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const first = Math.ceil((now + 20 * 60e3) / HALF) * HALF, k = el._t ?? null;
    let t;
    if (e.key === 'ArrowRight') t = k === null ? first : k + HALF;
    else t = k === null || k - HALF < first ? null : k - HALF;
    if (t !== null) t = Math.min(end - HALF, t);
    el._t = t; place(t); onPick(t);
  });
  return { el, setSel: (t) => { el._t = t ?? null; place(t); }, from: start, to: end };
}

export const ribbonLegend = (T) => h('div', { class: 'wk-rb-key' },
  ...['VFR', 'MVFR', 'IFR', 'LIFR'].map((c) => h('span', {}, h('i', { style: `background:${CAT_COLOR[c]}` }), c)),
  h('span', {}, h('i', { class: 'hatch' }), T('Rayado: puede empeorar (TEMPO o PROB)', 'Striped: may get worse (TEMPO or PROB)')));
