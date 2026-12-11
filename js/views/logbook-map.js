// Mapa del logbook: mapa real (mar, tierra, fronteras y nombres de países) con tus rutas en línea recta y una chincheta por aeropuerto.
// Se arrastra, se hace zoom (rueda, pellizco, doble clic o botones) y se puede ver a pantalla completa.
// Todas las rutas se dibujan igual: el color no depende del aterrizaje.
import { h, svg, icon } from '../util.js';
import { lang, locale } from '../i18n.js';
import { WORLD_PATH, BORDERS_PATH, COUNTRY_LABELS, WORLD_BOUNDS } from '../world.js';
import { countryName } from '../countries.js';
import { project } from '../logbook-core.js';

const T = (es, en) => (lang === 'en' ? en : es);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PLANE = 'M6 0 L2.2 -1.1 L-.5 -5.2 L-2.1 -5.2 L-.9 -1.3 L-4.2 -1 L-5.4 -2.6 L-6.6 -2.6 L-5.9 0 L-6.6 2.6 L-5.4 2.6 L-4.2 1 L-.9 1.3 L-2.1 5.2 L-.5 5.2 L2.2 1.1 Z';
const MIN_W = 22, MAX_W = 960;
const WX = WORLD_BOUNDS[1][0], WY = WORLD_BOUNDS[1][1];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const line = (a, b) => `M${a[0].toFixed(2)} ${a[1].toFixed(2)} L${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
const PIN = 'M0 0 C-3 -6 -8 -10 -8 -17 A8 8 0 1 1 8 -17 C8 -10 3 -6 0 0 Z';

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
  let routes = [], aps = [], planeEl = null, hasSel = false, flyId = 0, first = hero, touched = false;
  const loc = locale();
  const cns = COUNTRY_LABELS.map(([c, x, y, w]) => { const name = countryName(c, loc); return { x, y, w, est: name.length * 6.7, vis: null, t: svg('text', { class: 'lb-cn', 'text-anchor': 'middle' }, name) }; });

  const arcsG = svg('g', { class: 'lb-arcs', fill: 'none', 'stroke-linecap': 'round' });
  const selG = svg('g', { class: 'lb-arc-sel', fill: 'none', 'stroke-linecap': 'round' });
  const apsG = svg('g', { class: 'lb-aps' });
  const cnG = svg('g', { class: 'lb-cns' }, cns.map((c) => c.t));
  const planeG = svg('g', {});
  const root = svg('svg', { class: 'lb-map-svg', viewBox: '-100 -50 200 100', preserveAspectRatio: 'xMidYMid meet', role: 'img', tabindex: 0, 'aria-label': T('Mapa con las rutas que has volado. Arrastra para moverlo y usa la rueda para acercar.', 'Map of the routes you have flown. Drag to move it and use the wheel to zoom.') },
    svg('rect', { class: 'lb-sea', x: -WX - 600, y: -WY - 400, width: WX * 2 + 1200, height: WY * 2 + 800 }),
    svg('path', { class: 'lb-land', d: WORLD_PATH }),
    svg('path', { class: 'lb-borders', d: BORDERS_PATH }),
    cnG, arcsG, selG, apsG, planeG);

  const zoomIn = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Acercar', 'Zoom in'), 'aria-label': T('Acercar', 'Zoom in'), onClick: () => zoomBy(0.6, true) }, icon('plus', 18));
  const zoomOut = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Alejar', 'Zoom out'), 'aria-label': T('Alejar', 'Zoom out'), onClick: () => zoomBy(1 / 0.6, true) }, icon('minus', 18));
  const center = h('button', { type: 'button', class: 'lb-mapbtn', title: T('Centrar el mapa', 'Recentre the map'), 'aria-label': T('Centrar el mapa', 'Recentre the map'), onClick: () => api.fit(true) }, icon('target', 18));
  const full = fullscreen ? h('button', { type: 'button', class: 'lb-mapbtn', title: T('Pantalla completa', 'Full screen'), 'aria-label': T('Pantalla completa', 'Full screen'), onClick: () => toggleFull() }, icon('expand', 18)) : null;
  const el = h('div', { class: 'lb-map' }, root, h('div', { class: 'lb-mapctl' }, zoomIn, zoomOut, center, full));

  // ── Vista ──
  const k = () => view.w / box.w;                           // unidades del mapa por píxel
  function apply() {
    const kk = k(), vh = view.w * box.h / box.w;
    view.cx = clamp(view.cx, -WX, WX); view.cy = clamp(view.cy, -WY, WY);
    root.setAttribute('viewBox', `${(view.cx - view.w / 2).toFixed(3)} ${(view.cy - vh / 2).toFixed(3)} ${view.w.toFixed(3)} ${vh.toFixed(3)}`);
    for (const r of routes) { r.p.setAttribute('stroke-width', ((1.5 + Math.min(r.n, 6) * 0.4) * kk).toFixed(3)); if (r.s) r.s.setAttribute('stroke-width', (3.6 * kk).toFixed(3)); }
    const all = box.w / view.w > 7.4;
    for (const a of aps) { a.g.setAttribute('transform', `translate(${a.xy[0].toFixed(3)} ${a.xy[1].toFixed(3)}) scale(${(kk * (a.hub ? 1 : 0.8)).toFixed(4)})`); a.t.style.display = a.top || all ? '' : 'none'; }
    // los nombres de países aparecen cuando el país es lo bastante grande en pantalla para llevar su nombre
    const x0 = view.cx - view.w / 2 - 40, x1 = view.cx + view.w / 2 + 40, y0 = view.cy - vh / 2 - 10, y1 = view.cy + vh / 2 + 10;
    for (const c of cns) {
      const on = c.w / kk > c.est * 0.9 && c.x > x0 && c.x < x1 && c.y > y0 && c.y < y1;
      if (on !== c.vis) { c.vis = on; c.t.style.display = on ? '' : 'none'; }
      if (on) c.t.setAttribute('transform', `translate(${c.x} ${c.y}) scale(${kk.toFixed(4)})`);
    }
    if (planeEl) planeEl.setAttribute('transform', `scale(${(kk * 1.1).toFixed(4)})`);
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
      apply();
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
    apply();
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
      const kk = k(); view.cx = drag.cx - (e.clientX - drag.x) * kk; view.cy = drag.cy - (e.clientY - drag.y) * kk; apply();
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
    e.preventDefault(); flyId++; touched = true; apply();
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
    const glyph = svg('g', {}, svg('path', { d: PLANE, fill: '#fff', stroke: '#1a2350', 'stroke-width': 1.1, 'stroke-linejoin': 'round' }));
    const path = svg('path', { id: pid, d: line(pa, pb), fill: 'none', stroke: 'none' });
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
      clear2(arcsG); clear2(selG); clear2(apsG); routes = []; aps = []; hasSel = false; el.classList.remove('has-sel');
      const acc = flights.filter((f) => f.ok && xy(f.dep) && xy(f.arr) && f.dep !== f.arr);
      const rm = new Map(), tm = new Map(), deps = new Map();
      for (const f of flights.filter((x) => x.ok)) {
        for (const c of [f.dep, f.arr]) if (xy(c)) tm.set(c, (tm.get(c) || 0) + 1);
        if (xy(f.dep)) deps.set(f.dep, (deps.get(f.dep) || 0) + 1);
      }
      for (const f of acc) { const key = [f.dep, f.arr].sort().join('-'); const r = rm.get(key) || { key, a: f.dep, b: f.arr, n: 0 }; r.n++; rm.set(key, r); }
      let i = 0;
      for (const r of rm.values()) {
        const pa = xy(r.a), pb = xy(r.b), d = line(pa, pb);
        const p = svg('path', { class: 'lb-arc', d, pathLength: 1, 'data-key': r.key, style: `--i:${i}` });
        p.append(svg('title', {}, `${iata(r.a)} ⇄ ${iata(r.b)} · ${r.n} ${r.n === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}`));
        arcsG.append(p);
        routes.push({ ...r, p, s: null, d }); i++;
      }
      const hub = [...deps.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const top = new Set([...tm.entries()].sort((a, b) => b[1] - a[1]).slice(0, (box && box.w < 520) || innerWidth < 600 ? 3 : 6).map(([c]) => c));
      const latest = acc.length ? acc.reduce((b, f) => (f.when > b.when ? f : b)) : null;
      if (latest) top.add(latest.arr);
      if (hub) top.add(hub);
      for (const [c, n] of [...tm].sort((a, b) => xy(a[0])[1] - xy(b[0])[1])) {
        const isHub = c === hub, isLast = plane && latest && c === latest.arr;
        const t = svg('text', { class: 'lb-ap-t', x: 12, y: -13 }, iata(c));
        const g = svg('g', { class: 'lb-ap' },
          svg('title', {}, `${iata(c)} · ${city(c)} · ${n} ${n === 1 ? T('visita', 'visit') : T('visitas', 'visits')}`),
          isLast ? svg('circle', { class: 'lb-pulse', r: 16, fill: 'none', stroke: '#ea4335', 'stroke-width': 2 }) : null,
          svg('ellipse', { class: 'lb-pin-sh', cx: 0, cy: 0, rx: 5, ry: 2 }),
          svg('path', { class: `lb-pin${isHub ? ' hub' : ''}`, d: PIN }),
          svg('circle', { class: 'lb-pin-dot', cx: 0, cy: -17, r: 3.2 }), t);
        apsG.append(g); aps.push({ icao: c, xy: xy(c), g, t, hub: isHub, top: top.has(c) });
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
      const s = svg('path', { class: 'lb-arc-s', d: line(pa, pb) });
      selG.append(s);
      const r = routes.find((x) => x.key === key); if (r) r.s = s;
      buildPlane(dep, arr);
      if (fitTo) fly(boundsView([pa, pb], 2.3, 60));
      apply();
    },
    /** Encuadra todos los aeropuertos pintados. */
    fit(animated = true) {
      touched = false;
      const pts = aps.map((a) => a.xy);
      const to = pts.length ? boundsView(pts, 1.7, minW) : { cx: xy('LEMD')?.[0] ?? 0, cy: xy('LEMD')?.[1] ?? -60, w: 150 };
      if (animated) fly(to); else { view = to; apply(); }
    },
    destroy() { ro?.disconnect(); document.removeEventListener('keydown', onEsc); if (isFull) { el.remove(); } flyId++; },
  };
  if (ro) ro.observe(el);
  return api;
}
