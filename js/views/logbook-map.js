// Mapa del logbook: tierra de puntos con tus rutas como arcos. Se arrastra, se hace zoom (rueda, pellizco, doble clic o botones)
// y se puede ver a pantalla completa. Todas las rutas se dibujan igual: el color no depende del aterrizaje.
import { h, svg, icon } from '../util.js';
import { lang } from '../i18n.js';
import { WORLD_PATH, WORLD_BOUNDS } from '../world.js';
import { project } from '../logbook-core.js';

const T = (es, en) => (lang === 'en' ? en : es);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PLANE = 'M6 0 L2.2 -1.1 L-.5 -5.2 L-2.1 -5.2 L-.9 -1.3 L-4.2 -1 L-5.4 -2.6 L-6.6 -2.6 L-5.9 0 L-6.6 2.6 L-5.4 2.6 L-4.2 1 L-.9 1.3 L-2.1 5.2 L-.5 5.2 L2.2 1.1 Z';
const MIN_W = 22, MAX_W = 960;
const WX = WORLD_BOUNDS[1][0], WY = WORLD_BOUNDS[1][1];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LEVELS = [1.1, 2.2, 4.4, 8.8, 17.6];   // separación de los puntos de tierra (unidades del mapa), siempre el doble de la anterior

const ctrl = (a, b, k = 0.27) => {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  let nx = -dy / d, ny = dx / d;
  if (ny > 0) { nx = -nx; ny = -ny; }   // el arco siempre se curva hacia el norte, como en un mapa de rutas
  return [mx + nx * d * k, my + ny * d * k];
};
const arcD = (a, b) => { const c = ctrl(a, b); return `M${a[0].toFixed(2)} ${a[1].toFixed(2)} Q${c[0].toFixed(2)} ${c[1].toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`; };

let seq = 0;

/**
 * opts: { pos: {ICAO:[lat,lon]}, iata(icao), city(icao), aspect, fullscreen: bool, minW }
 * api:  { el, set(flights, {plane}), select(routeKey|null), fit(animated), plane(depIcao, arrIcao) }
 */
export function flightMap({ pos, iata, city, aspect = 2.35, fullscreen = false, minW = 80, hero = false }) {
  const id = `lbm${++seq}`;
  const xy = (icao) => (pos[icao] ? project(pos[icao][0], pos[icao][1]) : null);
  let box = { w: 1000, h: 1000 / aspect };
  let view = { cx: 0, cy: -60, w: 200 };
  let routes = [], aps = [], planeEl = null, hasSel = false, lastLevel = -1, flyId = 0, first = hero, touched = false;

  const patternDot = svg('circle', { fill: '#9fb6ff' });
  const pattern = svg('pattern', { id: `${id}-dots`, patternUnits: 'userSpaceOnUse' }, patternDot);
  const blur = svg('feGaussianBlur', { stdDeviation: 3 });
  const arcsGlow = svg('g', { class: 'lb-arcs-glow', filter: `url(#${id}-glow)`, opacity: '.7', fill: 'none', 'stroke-linecap': 'round' });
  const arcsG = svg('g', { class: 'lb-arcs', fill: 'none', 'stroke-linecap': 'round' });
  const selG = svg('g', { class: 'lb-arc-sel', fill: 'none', 'stroke-linecap': 'round' });
  const apsG = svg('g', { class: 'lb-aps' });
  const planeG = svg('g', {});
  const root = svg('svg', { class: 'lb-map-svg', viewBox: '-100 -50 200 100', preserveAspectRatio: 'xMidYMid meet', role: 'img', tabindex: 0, 'aria-label': T('Mapa con las rutas que has volado. Arrastra para moverlo y usa la rueda para acercar.', 'Map of the routes you have flown. Drag to move it and use the wheel to zoom.') },
    svg('defs', {},
      svg('path', { id: `${id}-w`, d: WORLD_PATH }),
      svg('clipPath', { id: `${id}-land` }, svg('use', { href: `#${id}-w` })),
      pattern,
      svg('radialGradient', { id: `${id}-sea`, cx: '50%', cy: '55%', r: '75%' }, svg('stop', { offset: 0, 'stop-color': '#17265f' }), svg('stop', { offset: 1, 'stop-color': '#060b22' })),
      svg('filter', { id: `${id}-glow`, filterUnits: 'userSpaceOnUse', x: -WX - 20, y: -WY - 20, width: WX * 2 + 40, height: WY * 2 + 40 }, blur)),
    svg('rect', { x: -WX - 600, y: -WY - 400, width: WX * 2 + 1200, height: WY * 2 + 800, fill: `url(#${id}-sea)` }),
    svg('use', { href: `#${id}-w`, fill: '#5d78d6', 'fill-opacity': '.18' }),
    svg('rect', { x: -WX - 4, y: -WY - 4, width: WX * 2 + 8, height: WY * 2 + 8, fill: `url(#${id}-dots)`, 'clip-path': `url(#${id}-land)`, opacity: '.8' }),
    arcsGlow, arcsG, selG, apsG, planeG);

  const zoomIn = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Acercar', 'Zoom in'), 'aria-label': T('Acercar', 'Zoom in'), onClick: () => zoomBy(0.6, true) }, icon('plus', 18));
  const zoomOut = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Alejar', 'Zoom out'), 'aria-label': T('Alejar', 'Zoom out'), onClick: () => zoomBy(1 / 0.6, true) }, icon('minus', 18));
  const center = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Centrar el mapa', 'Recentre the map'), 'aria-label': T('Centrar el mapa', 'Recentre the map'), onClick: () => api.fit(true) }, icon('target', 18));
  const full = fullscreen ? h('button', { type: 'button', class: 'lb-mapbtn', title: T('Pantalla completa', 'Full screen'), 'aria-label': T('Pantalla completa', 'Full screen'), onClick: () => toggleFull() }, icon('expand', 18)) : null;
  const el = h('div', { class: 'lb-map' }, root, h('div', { class: 'lb-mapctl' }, zoomIn, zoomOut, center, full));

  // ── Vista ──
  const k = () => view.w / box.w;                           // unidades del mapa por píxel
  function level() { const px = k(); for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i] / px >= 7) return i; return LEVELS.length - 1; }
  let glowTimer = 0;
  function apply(moving) {
    const kk = k(), vh = view.w * box.h / box.w;
    view.cx = clamp(view.cx, -WX, WX); view.cy = clamp(view.cy, -WY, WY);
    root.setAttribute('viewBox', `${(view.cx - view.w / 2).toFixed(3)} ${(view.cy - vh / 2).toFixed(3)} ${view.w.toFixed(3)} ${vh.toFixed(3)}`);
    const lv = level();
    if (lv !== lastLevel) {
      lastLevel = lv; const p = LEVELS[lv];
      pattern.setAttribute('width', p); pattern.setAttribute('height', p);
      patternDot.setAttribute('cx', p / 2); patternDot.setAttribute('cy', p / 2); patternDot.setAttribute('r', p * 0.2);
    }
    for (const r of routes) { r.p.setAttribute('stroke-width', ((1.1 + Math.min(r.n, 8) * 0.3) * kk).toFixed(3)); r.g.setAttribute('stroke-width', ((2.4 + Math.min(r.n, 8) * 0.4) * kk).toFixed(3)); if (r.s) r.s.setAttribute('stroke-width', (3.2 * kk).toFixed(3)); }
    blur.setAttribute('stdDeviation', (3.2 * kk).toFixed(3));
    const all = box.w / view.w > 7.4;
    for (const a of aps) { a.g.setAttribute('transform', `translate(${a.xy[0].toFixed(3)} ${a.xy[1].toFixed(3)}) scale(${kk.toFixed(4)})`); a.t.style.display = a.top || all ? '' : 'none'; }
    if (planeEl) planeEl.setAttribute('transform', `scale(${(kk * 1.05).toFixed(4)})`);
    if (moving) { arcsGlow.style.display = 'none'; clearTimeout(glowTimer); glowTimer = setTimeout(() => { arcsGlow.style.display = ''; }, 160); }
  }
  function measure() {
    const r = el.getBoundingClientRect();
    if (r.width > 20 && r.height > 20) { box = { w: r.width, h: r.height }; return true; }
    return false;
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (measure()) { if (!touched) api.fit(false); else apply(); } }) : null;

  function fly(to, ms = 650) {
    const my = ++flyId, from = { ...view };
    if (reduce() || !ms) { view = { ...to }; apply(); return; }
    const t0 = performance.now();
    const step = (t) => {
      if (my !== flyId) return;
      const q = Math.min(1, (t - t0) / ms), e = 1 - (1 - q) ** 3;
      // el zoom se interpola en logaritmo para que se note igual al acercar que al alejar
      view = { cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, w: Math.exp(Math.log(from.w) + (Math.log(to.w) - Math.log(from.w)) * e) };
      apply(true);
      if (q < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function boundsView(points, pad, min) {
    const asp = box.w / box.h;
    if (!points.length) return { cx: 0, cy: -60, w: 260 };
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: clamp(Math.max((x1 - x0) * pad, (y1 - y0) * pad * asp, min), MIN_W, MAX_W) };
  }
  function zoomAt(px, py, f) {
    flyId++;
    const r = root.getBoundingClientRect(), fx = (px - r.left) / r.width, fy = (py - r.top) / r.height;
    const vh = view.w * box.h / box.w, mx = view.cx - view.w / 2 + fx * view.w, my = view.cy - vh / 2 + fy * vh;
    const nw = clamp(view.w * f, MIN_W, MAX_W), nvh = nw * box.h / box.w;
    view.cx = mx - fx * nw + nw / 2; view.cy = my - fy * nvh + nvh / 2; view.w = nw;
    apply(true);
  }
  function zoomBy(f, animated) {
    touched = true;
    const nw = clamp(view.w * f, MIN_W, MAX_W);
    fly({ cx: view.cx, cy: view.cy, w: nw }, animated ? 320 : 0);
  }

  // ── Gestos: arrastrar, pellizcar, rueda, doble clic y teclado ──
  const ptr = new Map(); let drag = null, pinch = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    flyId++; touched = true; root.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr.size === 1) drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
    else if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: view.w }; drag = null; }
    el.classList.add('grab');
  });
  root.addEventListener('pointermove', (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr.size === 2 && pinch) {
      const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, clamp(pinch.w * (pinch.d / d), MIN_W, MAX_W) / view.w);
    } else if (drag) {
      const kk = k(); view.cx = drag.cx - (e.clientX - drag.x) * kk; view.cy = drag.cy - (e.clientY - drag.y) * kk; apply(true);
    }
  });
  const up = (e) => {
    ptr.delete(e.pointerId); pinch = null;
    if (ptr.size === 1) { const [p] = [...ptr.values()]; drag = { x: p.x, y: p.y, cx: view.cx, cy: view.cy }; } else { drag = null; if (!ptr.size) el.classList.remove('grab'); }
  };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  root.addEventListener('wheel', (e) => { e.preventDefault(); touched = true; zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * (e.ctrlKey ? 0.012 : 0.0017))); }, { passive: false });
  root.addEventListener('dblclick', (e) => { e.preventDefault(); touched = true; zoomAt(e.clientX, e.clientY, e.shiftKey ? 1 / 0.5 : 0.5); });
  root.addEventListener('keydown', (e) => {
    const s = view.w * 0.15;
    if (e.key === 'ArrowLeft') view.cx -= s; else if (e.key === 'ArrowRight') view.cx += s; else if (e.key === 'ArrowUp') view.cy -= s; else if (e.key === 'ArrowDown') view.cy += s;
    else if (e.key === '+' || e.key === '=') return zoomBy(0.7, true); else if (e.key === '-') return zoomBy(1 / 0.7, true); else if (e.key === '0') return api.fit(true); else return;
    e.preventDefault(); flyId++; touched = true; apply(true);
  });

  // ── Pantalla completa ──
  let isFull = false;
  const onEsc = (e) => { if (e.key === 'Escape' && isFull) toggleFull(); };
  let ph = null;
  function toggleFull() {
    isFull = !isFull; el.classList.toggle('full', isFull);
    // a pantalla completa el mapa se cuelga del body: así queda por encima de todo, sea cual sea el sitio donde estaba
    if (isFull) { ph = document.createComment('lb-map'); el.replaceWith(ph); document.body.append(el); } else if (ph) { ph.replaceWith(el); ph = null; }
    full.replaceChildren(icon(isFull ? 'shrink' : 'expand', 18));
    full.title = isFull ? T('Salir de pantalla completa', 'Exit full screen') : T('Pantalla completa', 'Full screen');
    if (isFull) document.addEventListener('keydown', onEsc); else document.removeEventListener('keydown', onEsc);
    requestAnimationFrame(() => { if (measure()) apply(); });
  }

  // ── Datos ──
  function buildPlane(a, b) {
    clear2(planeG); planeEl = null;
    if (!a || !b) return;
    const pa = xy(a), pb = xy(b);
    if (!pa || !pb || a === b) return;
    const pid = `${id}-fp${++seq}`;
    const glyph = svg('g', {}, svg('path', { d: PLANE, fill: '#fff', stroke: '#0b1236', 'stroke-width': 1, 'stroke-linejoin': 'round' }));
    const path = svg('path', { id: pid, d: arcD(pa, pb), fill: 'none', stroke: 'none' });
    if (reduce()) {
      // en movimiento reducido el avión se queda posado en el destino
      const outer = svg('g', { transform: `translate(${pb[0].toFixed(2)} ${pb[1].toFixed(2)})` }, glyph);
      planeG.append(path, outer);
    } else {
      glyph.append(svg('animateMotion', { dur: '10s', repeatCount: 'indefinite', rotate: 'auto', keyPoints: '0;1;1', keyTimes: '0;.7;1', calcMode: 'linear' }, svg('mpath', { href: `#${pid}` })));
      planeG.append(path, glyph);
    }
    planeEl = glyph;
    apply();
  }
  const clear2 = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };

  const api = {
    el,
    /** Pinta las rutas y los aeropuertos de estos vuelos (solo los aceptados). */
    set(flights, { plane = true } = {}) {
      clear2(arcsGlow); clear2(arcsG); clear2(selG); clear2(apsG); routes = []; aps = []; hasSel = false; el.classList.remove('has-sel');
      const acc = flights.filter((f) => f.ok && xy(f.dep) && xy(f.arr) && f.dep !== f.arr);
      const rm = new Map(), tm = new Map(), deps = new Map();
      for (const f of flights.filter((x) => x.ok)) {
        for (const c of [f.dep, f.arr]) if (xy(c)) tm.set(c, (tm.get(c) || 0) + 1);
        if (xy(f.dep)) deps.set(f.dep, (deps.get(f.dep) || 0) + 1);
      }
      for (const f of acc) { const key = [f.dep, f.arr].sort().join('-'); const r = rm.get(key) || { key, a: f.dep, b: f.arr, n: 0 }; r.n++; rm.set(key, r); }
      let i = 0;
      for (const r of rm.values()) {
        const pa = xy(r.a), pb = xy(r.b), d = arcD(pa, pb);
        const g = svg('path', { class: 'lb-arc', d, pathLength: 1, stroke: '#52e0ff', style: `--i:${i}` });
        const p = svg('path', { class: 'lb-arc', d, pathLength: 1, stroke: '#52e0ff', 'data-key': r.key, style: `--i:${i}` });
        p.append(svg('title', {}, `${iata(r.a)} ⇄ ${iata(r.b)} · ${r.n} ${r.n === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}`));
        arcsGlow.append(g); arcsG.append(p);
        routes.push({ ...r, p, g, s: null, d }); i++;
      }
      const hub = [...deps.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const top = new Set([...tm.entries()].sort((a, b) => b[1] - a[1]).slice(0, (box && box.w < 520) || innerWidth < 600 ? 3 : 6).map(([c]) => c));
      const latest = acc.length ? acc.reduce((b, f) => (f.when > b.when ? f : b)) : null;
      if (latest) top.add(latest.arr);
      if (hub) top.add(hub);
      for (const [c, n] of tm) {
        const isHub = c === hub, isLast = plane && latest && c === latest.arr, rr = (3.6 + Math.min(n, 12) * 0.28) * (isHub ? 1.25 : 1), col = isHub ? '#ffd773' : '#52e0ff';
        const t = svg('text', { class: 'lb-ap-t', x: rr + 4, y: -rr - 2 }, iata(c));
        const g = svg('g', { class: 'lb-ap' },
          svg('title', {}, `${iata(c)} · ${city(c)} · ${n} ${n === 1 ? T('visita', 'visit') : T('visitas', 'visits')}`),
          isLast ? svg('circle', { class: 'lb-pulse', r: rr * 3.4, fill: 'none', stroke: '#ffd773', 'stroke-width': 1.4 }) : null,
          svg('circle', { r: rr * 2.1, fill: col, 'fill-opacity': '.16' }),
          svg('circle', { r: rr, fill: '#fff', stroke: col, 'stroke-width': 1.8 }), t);
        apsG.append(g); aps.push({ icao: c, xy: xy(c), g, t, top: top.has(c) });
      }
      if (first && !reduce()) { el.classList.add('draw'); setTimeout(() => el.classList.remove('draw'), 3000); } first = false;
      buildPlane(plane && latest ? latest.dep : null, plane && latest ? latest.arr : null);
      apply();
    },
    /** Resalta una ruta (clave «A-B» ordenada) y la encuadra; null quita la selección. */
    select(key, { dep, arr, fitTo = true } = {}) {
      clear2(selG); routes.forEach((r) => { r.s = null; }); hasSel = !!key; el.classList.toggle('has-sel', hasSel); touched = true;
      if (!key) { buildPlane(null, null); return; }
      const pa = xy(dep || key.split('-')[0]), pb = xy(arr || key.split('-')[1]);
      if (!pa || !pb) return;
      const s = svg('path', { class: 'lb-arc-s', d: arcD(pa, pb), stroke: '#fff' });
      selG.append(s);
      const r = routes.find((x) => x.key === key); if (r) r.s = s;
      buildPlane(dep, arr);
      if (fitTo) { const c = ctrl(pa, pb); fly(boundsView([pa, pb, c], 2.3, 60)); }
      apply();
    },
    /** Encuadra todos los aeropuertos pintados. */
    fit(animated = true) {
      touched = false;
      const pts = aps.map((a) => a.xy);
      const to = pts.length ? boundsView(pts, 1.7, minW) : { cx: xy('LEMD')?.[0] ?? 0, cy: xy('LEMD')?.[1] ?? -60, w: 150 };
      if (animated) fly(to); else { view = to; apply(); }
    },
    destroy() { ro?.disconnect(); document.removeEventListener('keydown', onEsc); if (isFull) { el.remove(); } clearTimeout(glowTimer); flyId++; },
  };
  if (ro) ro.observe(el);
  return api;
}
