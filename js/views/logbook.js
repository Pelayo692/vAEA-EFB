// Logbook: tu historial de vuelos como un cielo que se va llenando de rutas, tarjetas de embarque y un pasaporte de sellos.
// Todo sale de los PIREPs de vAMSYS (en modo demostración, de unos vuelos de ejemplo). Los cálculos están en logbook-core.js.
import { h, svg, icon, clear } from '../util.js';
import { lang, locale } from '../i18n.js';
import { loadAirports, networkAirports } from '../airports.js';
import { loadAirportPos, loadAirportCities } from '../network.js';
import { loadFlights, rankProgress } from '../vamsys.js';
import { WORLD_PATH, WORLD_BOUNDS } from '../world.js';
import { summarize, demoFlights, project, landingClass, BUTTER, SOFT } from '../logbook-core.js';

const T = (es, en) => (lang === 'en' ? en : es);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtN = (n, d = 0) => Number(n).toLocaleString(locale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min` : `${Math.round(min)} min`);
const fpmTxt = (f) => `−${Math.abs(Math.round(f))}`;
const CLS_NAME = { butter: () => T('Mantequilla', 'Butter'), good: () => T('Suave', 'Smooth'), ok: () => T('Normal', 'Normal'), hard: () => T('Dura', 'Hard') };
const EARTH_KM = 40075;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

let tabSel = 'resumen';
let cache = null;   // { demo, at, flights }

// ── Datos ────────────────────────────────────────────────────────────────
async function getData(store, force) {
  const demo = !!store.get().demo;
  const [pos, cities] = await Promise.all([loadAirportPos(), loadAirportCities(), loadAirports()]);
  const va = networkAirports();
  let flights;
  if (!force && cache && cache.demo === demo && Date.now() - cache.at < 5 * 60000) flights = cache.flights;
  else {
    flights = demo ? demoFlights({ now: Date.now(), pos, va }) : await loadFlights();
    cache = { demo, at: Date.now(), flights };
  }
  const S = summarize(flights, { va, pos, now: Date.now() });
  const iata = (i) => va[i]?.iata || i;
  const city = (i) => cities[i] || (va[i]?.name || '').replace(/\s+(International\s+)?Airport$/i, '') || i;
  return { S, pos, va, iata, city };
}

// ── Pequeños elementos ───────────────────────────────────────────────────
function countUp(el, to, { decimals = 0, ms = 1100 } = {}) {
  if (reduce() || !Number.isFinite(to) || to === 0) { el.textContent = fmtN(to, decimals); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
    el.textContent = fmtN(to * e, decimals);
    if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = fmtN(to, decimals);
  };
  requestAnimationFrame(step);
}

const PLANE = 'M6 0 L2.2 -1.1 L-.5 -5.2 L-2.1 -5.2 L-.9 -1.3 L-4.2 -1 L-5.4 -2.6 L-6.6 -2.6 L-5.9 0 L-6.6 2.6 L-5.4 2.6 L-4.2 1 L-.9 1.3 L-2.1 5.2 L-.5 5.2 L2.2 1.1 Z';
const ctrl = (a, b, k = 0.27) => {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  let nx = -dy / d, ny = dx / d;
  if (ny > 0) { nx = -nx; ny = -ny; }   // el arco siempre se curva hacia arriba (norte), como en un mapa de rutas
  return [mx + nx * d * k, my + ny * d * k];
};
const arcD = (a, b) => { const c = ctrl(a, b); return `M${a[0].toFixed(2)} ${a[1].toFixed(2)} Q${c[0].toFixed(2)} ${c[1].toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`; };

// ── Mapa: «tu cielo» ─────────────────────────────────────────────────────
function skyMap(D) {
  const { S, pos, iata, city } = D;
  const ASPECT = 2.35;
  const pts = S.stamps.filter((s) => pos[s.icao]).map((s) => ({ ...s, xy: project(pos[s.icao][0], pos[s.icao][1]) }));
  const home = pos[S.hub] || pos.LEMD || [40.47, -3.56];
  let cx, cy, w;
  if (pts.length) {
    const xs = pts.map((p) => p.xy[0]), ys = pts.map((p) => p.xy[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
    w = Math.max((x1 - x0) * 1.7, (y1 - y0) * 1.7 * ASPECT, 80);
  } else { [cx, cy] = project(home[0], home[1]); w = 150; }
  w = Math.min(w, WORLD_BOUNDS[1][0] * 2);
  const hh = w / ASPECT;
  const vb = [cx - w / 2, cy - hh / 2, w, hh];
  const u = w / 260;                                   // unidad de dibujo: se escala con el zoom del mapa
  const pitch = w / 72;
  const routes = new Map();
  for (const f of S.flights) {
    if (!f.ok || !pos[f.dep] || !pos[f.arr] || f.dep === f.arr) continue;
    const key = [f.dep, f.arr].sort().join('-');
    const r = routes.get(key) || { a: pos[f.dep], b: pos[f.arr], n: 0, gold: false };
    r.n++; if (f.cls === 'butter') r.gold = true;
    routes.set(key, r);
  }
  const arcs = [...routes.values()].map((r) => ({ ...r, p: project(r.a[0], r.a[1]), q: project(r.b[0], r.b[1]) }));
  const mk = (cls, extra = {}) => arcs.map((r, i) => svg('path', { class: cls, d: arcD(r.p, r.q), pathLength: 1, style: `--i:${i}`, stroke: r.gold ? '#ffd773' : '#52e0ff', 'stroke-width': (0.55 + Math.min(r.n, 8) * 0.09) * u, ...extra }));

  const latest = S.flights.find((f) => f.ok && pos[f.dep] && pos[f.arr] && f.dep !== f.arr);
  const lp = latest ? [project(pos[latest.dep][0], pos[latest.dep][1]), project(pos[latest.arr][0], pos[latest.arr][1])] : null;
  const top = new Set([...pts].sort((a, b) => b.touches - a.touches).slice(0, 6).map((p) => p.icao));
  if (S.hub) top.add(S.hub);
  if (latest) top.add(latest.arr);

  const dots = pts.map((p) => {
    const isHub = p.icao === S.hub, isLast = latest && p.icao === latest.arr;
    const r = (0.95 + Math.min(p.touches, 12) * 0.07) * u * (isHub ? 1.35 : 1);
    return svg('g', { class: 'lb-ap' },
      svg('title', {}, `${iata(p.icao)} · ${city(p.icao)} · ${p.touches} ${p.touches === 1 ? T('visita', 'visit') : T('visitas', 'visits')}`),
      isLast ? svg('circle', { class: 'lb-pulse', cx: p.xy[0], cy: p.xy[1], r: r * 2.6, fill: 'none', stroke: '#ffd773', 'stroke-width': 0.35 * u }) : null,
      svg('circle', { cx: p.xy[0], cy: p.xy[1], r: r * 1.9, fill: isHub ? '#ffd773' : '#52e0ff', 'fill-opacity': '.18' }),
      svg('circle', { cx: p.xy[0], cy: p.xy[1], r, fill: '#fff', stroke: isHub ? '#ffd773' : '#52e0ff', 'stroke-width': 0.5 * u }),
      top.has(p.icao) ? svg('text', { class: 'lb-ap-t', x: p.xy[0] + r * 1.7, y: p.xy[1] - r * 1.5, 'font-size': 3.3 * u }, iata(p.icao)) : null);
  });

  const plane = lp && svg('g', { class: 'lb-plane' },
    svg('path', { id: 'lb-flight-path', d: arcD(lp[0], lp[1]), fill: 'none', stroke: 'none' }),
    svg('g', { transform: `scale(${0.62 * u})` }, [
      svg('path', { d: PLANE, fill: '#fff', stroke: '#0b1236', 'stroke-width': 0.9, 'stroke-linejoin': 'round' }),
      reduce() ? null : svg('animateMotion', { dur: '10s', repeatCount: 'indefinite', rotate: 'auto', keyPoints: '0;1;1', keyTimes: '0;.7;1', calcMode: 'linear' }, svg('mpath', { href: '#lb-flight-path' })),
    ]));
  // en movimiento reducido el avión se queda posado en el destino
  if (plane && reduce()) plane.lastChild.setAttribute('transform', `translate(${lp[1][0]} ${lp[1][1]}) scale(${0.62 * u})`);

  const [bx, by] = [WORLD_BOUNDS[0][0], WORLD_BOUNDS[0][1]];
  return svg('svg', { class: 'lb-sky-svg', viewBox: vb.map((n) => n.toFixed(2)).join(' '), preserveAspectRatio: 'xMidYMid slice', role: 'img', 'aria-label': T('Mapa con las rutas que has volado', 'Map of the routes you have flown') },
    svg('defs', {},
      svg('path', { id: 'lb-world', d: WORLD_PATH }),
      svg('clipPath', { id: 'lb-land' }, svg('use', { href: '#lb-world' })),
      svg('pattern', { id: 'lb-dots', width: pitch, height: pitch, patternUnits: 'userSpaceOnUse' }, svg('circle', { cx: pitch / 2, cy: pitch / 2, r: pitch * 0.2, fill: '#9fb6ff' })),
      svg('radialGradient', { id: 'lb-sea', cx: '50%', cy: '55%', r: '75%' }, svg('stop', { offset: 0, 'stop-color': '#17265f' }), svg('stop', { offset: 1, 'stop-color': '#060b22' })),
      svg('filter', { id: 'lb-glow', filterUnits: 'userSpaceOnUse', x: vb[0], y: vb[1], width: vb[2], height: vb[3] }, svg('feGaussianBlur', { stdDeviation: 1.5 * u }))),
    svg('rect', { x: vb[0] - 2, y: vb[1] - 2, width: vb[2] + 4, height: vb[3] + 4, fill: 'url(#lb-sea)' }),
    svg('use', { href: '#lb-world', fill: '#5d78d6', 'fill-opacity': '.18' }),
    svg('rect', { x: vb[0] - 2, y: vb[1] - 2, width: vb[2] + 4, height: vb[3] + 4, fill: 'url(#lb-dots)', 'clip-path': 'url(#lb-land)', opacity: '.8' }),
    svg('g', { class: 'lb-arcs-glow', filter: 'url(#lb-glow)', opacity: '.75' }, mk('lb-arc', { 'stroke-linecap': 'round', fill: 'none' })),
    svg('g', { class: 'lb-arcs', fill: 'none', 'stroke-linecap': 'round' }, mk('lb-arc')),
    ...dots, plane);
}

// ── Resumen ──────────────────────────────────────────────────────────────
function hero(D) {
  const { S } = D;
  const km = S.totals.km;
  const laps = km / EARTH_KM;
  const lapTxt = km === 0 ? T('Cada vuelo aceptado dibuja aquí su ruta', 'Every accepted flight draws its route here')
    : laps >= 1 ? T(`${fmtN(laps, 1)} vueltas al mundo`, `${fmtN(laps, 1)} times around the world`)
      : T(`${fmtN(laps * 100)} % de una vuelta al mundo`, `${fmtN(laps * 100)} % of the way around the world`);
  const hours = h('b', {}, '0');
  const body = h('div', { class: 'lb-sky-body' },
    h('div', { class: 'lb-hours' }, hours, h('span', {}, T('horas en el aire', 'hours in the air'))),
    h('p', { class: 'lb-laps' }, lapTxt));
  const chips = h('ul', { class: 'lb-chips' },
    [[S.totals.flights, T('vuelos', 'flights')], [S.totals.airports, T('aeropuertos', 'airports')], [km, 'km']].map(([n, l]) => h('li', {}, h('b', {}, fmtN(n)), h('span', {}, l))));
  const legend = h('div', { class: 'lb-legend', 'aria-hidden': 'true' }, h('i', { class: 'c' }), T('ruta', 'route'), h('i', { class: 'g' }), T('con aterrizaje de mantequilla', 'with a butter landing'));
  countUp(hours, S.totals.minutes / 60, { decimals: 1 });
  return h('section', { class: 'lb-sky' }, skyMap(D), h('div', { class: 'lb-sky-fade' }), body, chips, S.totals.flights ? legend : null);
}

function medal(f, D) {
  const { iata, city } = D;
  const date = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(f.when);
  return h('article', { class: 'lb-card lb-medal' },
    h('div', { class: 'lb-medal-badge', 'aria-hidden': 'true' },
      svg('svg', { viewBox: '0 0 120 120' },
        svg('defs', {}, svg('linearGradient', { id: 'lb-mg', x1: 0, y1: 0, x2: 1, y2: 1 }, svg('stop', { offset: 0, 'stop-color': '#fff0b8' }), svg('stop', { offset: .45, 'stop-color': '#ffcf5c' }), svg('stop', { offset: 1, 'stop-color': '#c98512' }))),
        svg('circle', { cx: 60, cy: 60, r: 56, fill: 'url(#lb-mg)' }),
        svg('circle', { cx: 60, cy: 60, r: 47, fill: 'none', stroke: '#fff', 'stroke-opacity': '.65', 'stroke-width': 1.4, 'stroke-dasharray': '2 4.4' }),
        svg('circle', { cx: 60, cy: 60, r: 40, fill: '#10173a' }),
        ...Array.from({ length: 12 }, (_, i) => svg('path', { d: 'M60 8 L62.4 14 L57.6 14 Z', fill: '#fff', 'fill-opacity': '.85', transform: `rotate(${i * 30} 60 60)` }))),
      h('div', { class: 'lb-medal-num' }, h('b', {}, fpmTxt(f.landing)), h('small', {}, 'fpm'))),
    h('div', { class: 'lb-medal-txt' },
      h('h3', {}, T('Tu aterrizaje más suave', 'Your smoothest landing')),
      h('p', { class: 'lb-medal-r' }, `${iata(f.dep)} → ${iata(f.arr)}`, h('span', {}, city(f.arr))),
      h('small', {}, date),
      Math.abs(f.landing) <= BUTTER ? h('em', { class: 'lb-tag gold' }, T('Mantequilla', 'Butter')) : null));
}

function streakCard(D) {
  const { S } = D;
  const last = S.flights.filter((f) => f.ok && f.cls).slice(0, 14).reverse();
  const cur = S.streak.current, best = S.streak.best;
  const msg = cur === 0 ? T('Tu último aterrizaje fue firme. El próximo suave empieza una racha nueva.', 'Your last landing was firm. The next smooth one starts a new streak.')
    : cur >= best && cur > 1 ? T('¡Es tu mejor racha de siempre!', 'It is your best streak ever!')
      : T(`Tu mejor racha: ${best}. Aterriza por debajo de ${SOFT} fpm para seguir sumando.`, `Your best streak: ${best}. Land under ${SOFT} fpm to keep it going.`);
  return h('article', { class: `lb-card lb-streak${cur >= 3 ? ' hot' : ''}` },
    h('h3', {}, T('Racha de aterrizajes suaves', 'Smooth-landing streak')),
    h('div', { class: 'lb-streak-n' }, icon('bolt', 30), h('b', {}, fmtN(cur)), h('span', {}, cur === 1 ? T('seguido', 'in a row') : T('seguidos', 'in a row'))),
    h('div', { class: 'lb-chain', 'aria-hidden': 'true' }, last.map((f) => h('i', { class: f.cls, title: `${fpmTxt(f.landing)} fpm` }))),
    h('p', { class: 'muted' }, msg));
}

function statCard(cls, title, big, sub, extra) {
  return h('article', { class: `lb-card lb-stat ${cls}` }, h('h3', {}, title), h('div', { class: 'lb-stat-n' }, big), sub ? h('p', { class: 'lb-stat-s' }, sub) : null, extra || null);
}

function bestSection(D) {
  const { S, iata } = D;
  const cards = [];
  if (S.bestLanding) cards.push(medal(S.bestLanding, D));
  if (S.landings) cards.push(streakCard(D));
  if (S.longest) cards.push(statCard('long', T('Vuelo más largo', 'Longest flight'), h('b', {}, hm(S.longest.minutes)), `${iata(S.longest.dep)} → ${iata(S.longest.arr)}`));
  if (S.farthest && S.farthest.distNm) cards.push(statCard('far', T('Más lejos', 'Furthest'), [h('b', {}, fmtN(S.farthest.distNm)), h('small', {}, 'nm')], `${iata(S.farthest.dep)} → ${iata(S.farthest.arr)}`));
  if (S.landings) {
    const pct = Math.round((S.butter / S.landings) * 100);
    cards.push(statCard('butter', T('Aterrizajes de mantequilla', 'Butter landings'), h('b', {}, fmtN(S.butter)), T(`de ${S.landings} · ${pct} %`, `of ${S.landings} · ${pct} %`), h('div', { class: 'lb-mini', 'aria-hidden': 'true' }, h('i', { style: `--w:${pct}%` }))));
  }
  if (S.bestScore) cards.push(statCard('score', T('Mejor puntuación', 'Best score'), h('b', {}, fmtN(S.bestScore.score)), `${iata(S.bestScore.dep)} → ${iata(S.bestScore.arr)}`));
  if (!cards.length) return null;
  return h('section', { class: 'lb-sec' }, h('h2', {}, T('Lo mejor de ti', 'Your best')), h('div', { class: 'lb-best' }, cards));
}

function landingWall(D) {
  const { S } = D;
  const list = S.flights.filter((f) => f.ok && f.cls).slice(0, 40).reverse();
  if (list.length < 2) return null;
  const soft = Math.round((list.filter((f) => f.cls === 'butter' || f.cls === 'good').length / list.length) * 100);
  const avg = Math.round(list.reduce((s, f) => s + Math.abs(f.landing), 0) / list.length);
  const hOf = (f) => 0.1 + 0.9 * (1 - Math.min(Math.abs(f.landing), 600) / 600);
  const line = 0.1 + 0.9 * (1 - SOFT / 600);
  const dateFmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' });
  return h('section', { class: 'lb-sec' },
    h('div', { class: 'lb-sec-h' }, h('h2', {}, T('Tus aterrizajes', 'Your landings')), h('p', { class: 'muted' }, T('Cuanto más alta la barra, más suave el toque', 'The taller the bar, the softer the touchdown'))),
    h('div', { class: 'lb-wall' },
      h('div', { class: 'lb-bars', style: `--line:${line * 100}%` },
        list.map((f, i) => h('div', { class: `lb-bar ${f.cls}`, style: `--h:${hOf(f) * 100}%;--d:${i * 22}ms`, title: `${dateFmt.format(f.when)} · ${D.iata(f.arr)} · ${fpmTxt(f.landing)} fpm` }, f.cls === 'butter' ? icon('star', 11) : null)),
        h('span', { class: 'lb-line' }, h('em', {}, `${SOFT} fpm`))),
      h('div', { class: 'lb-wall-foot' },
        h('span', {}, T('Media', 'Average'), ' ', h('b', {}, `${avg} fpm`)),
        h('span', {}, h('b', {}, `${soft} %`), ' ', T('suaves', 'smooth')),
        h('ul', { class: 'lb-key' }, ['butter', 'good', 'ok', 'hard'].map((c) => h('li', { class: c }, CLS_NAME[c]()))))));
}

function consistency(D) {
  const { S } = D;
  const dow = lang === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  const now = new Date(); const todayIdx = (now.getDay() + 6) % 7;
  const thisWeek = S.weeks[11].days.some(Boolean);
  const st = S.weekStreak;
  const msg = st === 0 && !thisWeek ? T('Un vuelo esta semana y arrancas una racha nueva.', 'One flight this week and you start a new streak.')
    : thisWeek ? T(`¡Semana cumplida! Llevas ${st} ${st === 1 ? 'semana' : 'semanas'} seguidas volando.`, `Week done! ${st} ${st === 1 ? 'week' : 'weeks'} in a row.`)
      : T(`Vuela esta semana y tu racha llega a ${st + 1}.`, `Fly this week and your streak reaches ${st + 1}.`);
  const grid = h('div', { class: 'lb-heat', role: 'img', 'aria-label': T('Vuelos de las últimas 12 semanas', 'Flights in the last 12 weeks') },
    h('div', { class: 'lb-heat-dow' }, dow.map((d) => h('span', {}, d))),
    S.weeks.map((wk, wi) => h('div', { class: 'lb-heat-col' }, wk.days.map((n, di) => {
      const future = wi === 11 && di > todayIdx, today = wi === 11 && di === todayIdx;
      const d = new Date(wk.start); d.setDate(d.getDate() + di);
      return h('i', { class: `${n >= 3 ? 'l3' : n === 2 ? 'l2' : n === 1 ? 'l1' : ''}${future ? ' fut' : ''}${today ? ' today' : ''}`, title: `${new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(d)}${n ? ` · ${n} ${n === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}` : ''}` });
    }))));
  return h('section', { class: 'lb-sec lb-half' },
    h('h2', {}, T('Constancia', 'Consistency')),
    h('div', { class: 'lb-panel' },
      h('div', { class: 'lb-weeks' }, icon('bolt', 22), h('b', {}, fmtN(st)), h('span', {}, st === 1 ? T('semana seguida', 'week in a row') : T('semanas seguidas', 'weeks in a row'))),
      grid, h('p', { class: 'muted' }, msg)));
}

function ring(pct, big, label, sub, cls) {
  const R = 38, C = 2 * Math.PI * R, p = Math.max(0, Math.min(1, pct));
  return h('div', { class: `lb-ring ${cls || ''}` },
    svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
      svg('circle', { cx: 50, cy: 50, r: R, fill: 'none', 'stroke-width': 9, class: 'bg' }),
      svg('circle', { cx: 50, cy: 50, r: R, fill: 'none', 'stroke-width': 9, class: 'fg', 'stroke-linecap': 'round', transform: 'rotate(-90 50 50)', 'stroke-dasharray': C.toFixed(1), style: `--c:${C.toFixed(1)};--to:${(C * (1 - p)).toFixed(1)}` })),
    h('b', {}, big),
    h('div', { class: 'lb-ring-t' }, h('strong', {}, label), h('small', {}, sub)));
}

function goals(D, pilot) {
  const { S } = D;
  const rings = [ring(S.vaTotal ? S.vaVisited / S.vaTotal : 0, `${S.vaVisited}/${S.vaTotal}`, T('Pasaporte', 'Passport'), T(`Te faltan ${S.vaTotal - S.vaVisited} destinos`, `${S.vaTotal - S.vaVisited} destinations to go`), 'gold')];
  const rp = rankProgress(pilot);
  if (rp?.next) rings.push(ring((rp.pct || 0) / 100, `${Math.round(rp.pct || 0)}%`, T(`Rumbo a ${rp.next}`, `On the way to ${rp.next}`), T('Siguiente rango', 'Next rank'), 'cyan'));
  if (S.landings) {
    const soft = S.flights.filter((f) => f.ok && (f.cls === 'butter' || f.cls === 'good')).length;
    rings.push(ring(soft / S.landings, `${Math.round((soft / S.landings) * 100)}%`, T('Aterrizajes suaves', 'Smooth landings'), T(`${soft} de ${S.landings} a ${SOFT} fpm o menos`, `${soft} of ${S.landings} at ${SOFT} fpm or less`), 'green'));
  }
  return h('section', { class: 'lb-sec lb-half' }, h('h2', {}, T('Metas', 'Goals')), h('div', { class: 'lb-panel lb-rings' }, rings));
}

function suggestion(D, go) {
  const { S, iata, city } = D;
  const sg = S.suggestion;
  if (!sg) return null;
  const mins = Math.round(sg.nm / 7.4 + 24);
  return h('button', { type: 'button', class: 'lb-suggest', onClick: () => go('pasaporte', sg.icao) },
    h('div', { class: 'lb-ghost', 'aria-hidden': 'true' }, h('b', {}, iata(sg.icao)), h('span', {}, '?')),
    h('div', { class: 'lb-suggest-t' },
      h('h3', {}, T('¿Y si vuelas a…?', 'How about flying to…?')),
      h('p', {}, h('b', {}, `${city(sg.icao)} (${iata(sg.icao)})`), ' ', T('todavía no tiene sello en tu pasaporte.', 'has no stamp in your passport yet.')),
      h('small', {}, `${iata(sg.from)} → ${iata(sg.icao)} · ${fmtN(sg.nm)} nm · ≈ ${hm(mins)}`)),
    icon('flight', 26));
}

function summaryTab(D, ctx, go) {
  if (!D.S.totals.flights && !D.S.totals.pending) {
    return h('div', {}, hero(D), h('div', { class: 'lb-empty' }, h('h2', {}, T('Tu cielo está en blanco', 'Your sky is blank')), h('p', { class: 'muted' }, T('Cuando se acepte tu primer vuelo, aquí aparecerán la ruta, tu aterrizaje y el primer sello del pasaporte.', 'Once your first flight is accepted, its route, your landing and your first passport stamp will show up here.'))), suggestion(D, go));
  }
  return h('div', {}, hero(D), bestSection(D), landingWall(D), h('div', { class: 'lb-two' }, consistency(D), goals(D, ctx.store.get().pilot)), suggestion(D, go));
}

// ── Vuelos: tarjetas de embarque ─────────────────────────────────────────
function miniArc() {
  return svg('svg', { class: 'lb-t-arc', viewBox: '0 0 120 34', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('path', { d: 'M4 28 Q60 -14 116 28', fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-dasharray': '1 6', class: 'dash' }),
    svg('circle', { cx: 4, cy: 28, r: 3, class: 'end' }), svg('circle', { cx: 116, cy: 28, r: 3, class: 'end' }),
    svg('path', { d: PLANE, transform: 'translate(60 6.5) scale(1.25)', class: 'pl' }));
}

function ticket(f, D) {
  const { iata, city } = D;
  const d = new Date(f.when);
  const cls = f.ok ? (f.cls || 'none') : 'none';
  const state = f.status === 'rejected' ? 'rejected' : f.ok ? '' : 'pending';
  const dMonth = new Intl.DateTimeFormat(locale(), { month: 'short' }).format(d).replace('.', '');
  return h('article', { class: `lb-ticket c-${cls}${state ? ` ${state}` : ''}${f.isNew ? ' is-new' : ''}` },
    f.isNew ? h('span', { class: 'lb-ribbon' }, T('Nuevo destino', 'New destination')) : null,
    h('div', { class: 'lb-t-main' },
      h('div', { class: 'lb-t-date' }, h('b', {}, f.when ? d.getDate() : '—'), h('span', {}, f.when ? dMonth : '')),
      h('div', { class: 'lb-t-body' },
        h('div', { class: 'lb-t-route' },
          h('div', { class: 'lb-t-ap' }, h('b', {}, iata(f.dep) || '—'), h('small', {}, city(f.dep))),
          miniArc(),
          h('div', { class: 'lb-t-ap r' }, h('b', {}, iata(f.arr) || '—'), h('small', {}, city(f.arr)))),
        h('div', { class: 'lb-t-meta' },
          f.callsign || f.flight ? h('span', {}, f.callsign || f.flight) : null,
          f.minutes ? h('span', {}, hm(f.minutes)) : null,
          f.distNm ? h('span', {}, `${fmtN(f.distNm)} nm`) : null,
          f.ok && f.points ? h('span', { class: 'pts' }, `${fmtN(f.points)} pts`) : null,
          f.type || f.reg ? h('span', {}, [f.type, f.reg].filter(Boolean).join(' ')) : null))),
    h('div', { class: 'lb-t-stub' },
      f.ok && f.cls ? [h('b', {}, fpmTxt(f.landing)), h('small', {}, 'fpm'), h('em', {}, CLS_NAME[f.cls]())]
        : state === 'rejected' ? h('em', {}, T('Rechazado', 'Rejected'))
          : state === 'pending' ? h('em', {}, T('En revisión', 'In review')) : h('em', {}, '—')));
}

function flightsTab(D, st, redraw) {
  const { S } = D;
  const f = st.filter;
  const counts = { all: S.flights.length, butter: S.flights.filter((x) => x.cls === 'butter').length, fresh: S.flights.filter((x) => x.isNew).length, pend: S.flights.filter((x) => x.status !== 'accepted').length };
  const chips = [['all', T('Todos', 'All')], ['butter', T('Mantequilla', 'Butter')], ['fresh', T('Destinos nuevos', 'New destinations')], ['pend', T('Pendientes', 'Pending')]].filter(([k]) => k === 'all' || counts[k] > 0);
  const bar = h('div', { class: 'lb-filter', role: 'group', 'aria-label': T('Filtrar vuelos', 'Filter flights') },
    chips.map(([k, l]) => h('button', { type: 'button', class: `lb-fchip${f === k ? ' on' : ''} k-${k}`, 'aria-pressed': f === k ? 'true' : 'false', onClick: () => { st.filter = k; redraw(); } }, l, h('b', {}, counts[k]))));
  const shown = S.flights.filter((x) => (f === 'butter' ? x.cls === 'butter' : f === 'fresh' ? x.isNew : f === 'pend' ? x.status !== 'accepted' : true));
  const groups = new Map();
  for (const x of shown) {
    const d = new Date(x.when), key = x.when ? `${d.getFullYear()}-${d.getMonth()}` : 'x';
    const g = groups.get(key) || { d, items: [] };
    g.items.push(x); groups.set(key, g);
  }
  const mFmt = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });
  const body = shown.length ? [...groups.values()].map((g) => {
    const mins = g.items.filter((x) => x.ok).reduce((s, x) => s + x.minutes, 0);
    return h('section', { class: 'lb-month' },
      h('header', {}, h('h3', {}, g.d.getTime() ? cap(mFmt.format(g.d)) : '—'), h('span', {}, `${g.items.length} ${g.items.length === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}${mins ? ` · ${fmtN(mins / 60, 1)} h` : ''}`)),
      g.items.map((x) => ticket(x, D)));
  }) : h('p', { class: 'lb-none muted' }, T('Ningún vuelo con este filtro.', 'No flights match this filter.'));
  return h('div', {}, bar, body);
}

// ── Pasaporte: sellos ────────────────────────────────────────────────────
const INKS = ['#2f7de0', '#e04848', '#8b5cf0', '#12a87d', '#e68a10', '#d63f9d', '#0fa3b4'];
const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };

function stampSvg(code, name, dateTxt, visited, ink) {
  const label = name.toUpperCase();
  const fs = label.length > 15 ? 6.4 : label.length > 11 ? 7.6 : 9;
  if (!visited) {
    return svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
      svg('circle', { cx: 50, cy: 50, r: 45, fill: 'none', class: 'empty-ring', 'stroke-width': 2, 'stroke-dasharray': '3 5' }),
      svg('text', { x: 50, y: 49, 'text-anchor': 'middle', class: 'empty-q', 'font-size': 34 }, '?'),
      svg('text', { x: 50, y: 69, 'text-anchor': 'middle', class: 'empty-c', 'font-size': 12 }, code));
  }
  const id = `lbs-${code}`;
  return svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true', style: `color:${ink}` },
    svg('defs', {},
      svg('path', { id: `${id}-t`, d: 'M13 50 A37 37 0 0 1 87 50' }),
      svg('path', { id: `${id}-b`, d: 'M10 50 A40 40 0 0 0 90 50' })),
    svg('g', { class: 'ink', fill: 'currentColor', stroke: 'currentColor' },
      svg('circle', { cx: 50, cy: 50, r: 47, fill: 'none', 'stroke-width': 3 }),
      svg('circle', { cx: 50, cy: 50, r: 41.5, fill: 'none', 'stroke-width': 1 }),
      svg('circle', { cx: 50, cy: 50, r: 26.5, fill: 'none', 'stroke-width': 1, 'stroke-opacity': '.55' }),
      svg('text', { 'font-size': fs, 'font-weight': 700, 'letter-spacing': 1.1, 'text-anchor': 'middle', stroke: 'none' }, svg('textPath', { href: `#${id}-t`, startOffset: '50%' }, label)),
      svg('text', { 'font-size': 7.2, 'font-weight': 600, 'letter-spacing': 1, 'text-anchor': 'middle', stroke: 'none' }, svg('textPath', { href: `#${id}-b`, startOffset: '50%' }, dateTxt)),
      svg('text', { x: 50, y: 56.5, 'font-size': 21, 'font-weight': 800, 'letter-spacing': 1, 'text-anchor': 'middle', stroke: 'none' }, code),
      svg('path', { d: 'M10.5 47 l1.3 2.6 2.8.4 -2 2 .5 2.8 -2.6-1.3 -2.6 1.3 .5-2.8 -2-2 2.8-.4z', stroke: 'none', transform: 'translate(-1 -1)' }),
      svg('path', { d: 'M10.5 47 l1.3 2.6 2.8.4 -2 2 .5 2.8 -2.6-1.3 -2.6 1.3 .5-2.8 -2-2 2.8-.4z', stroke: 'none', transform: 'translate(78 -1)' })));
}

function passportTab(D, st, rerender) {
  const { S, va, iata, city } = D;
  const byIcao = new Map(S.stamps.map((s) => [s.icao, s]));
  const mfmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: '2-digit' });
  const mfull = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  const all = Object.keys(va);
  const dist = (i) => (D.pos[i] && D.pos[S.hub] ? Math.hypot(...[0, 1].map((k) => D.pos[i][k] - D.pos[S.hub][k])) : 1e9);
  const visited = all.filter((i) => byIcao.has(i)).sort((a, b) => byIcao.get(b).last - byIcao.get(a).last);
  const pending = all.filter((i) => !byIcao.has(i)).sort((a, b) => dist(a) - dist(b));
  const list = st.pass === 'seen' ? visited : st.pass === 'todo' ? pending : [...visited, ...pending];
  const pct = S.vaTotal ? S.vaVisited / S.vaTotal : 0;

  const inspector = h('div', { class: 'lb-inspect', 'aria-live': 'polite' });
  const show = (icao) => {
    st.pick = icao;
    clear(inspector);
    if (!icao) { inspector.classList.remove('on'); return; }
    inspector.classList.add('on');
    const s = byIcao.get(icao);
    inspector.append(
      h('div', {}, h('b', {}, `${city(icao)} · ${iata(icao)}`), h('small', {}, `${icao} · ${va[icao]?.name || ''}`)),
      s ? h('p', {}, T(`Primer vuelo el ${mfull.format(s.first)} · ${s.touches} ${s.touches === 1 ? 'visita' : 'visitas'} · último el ${mfull.format(s.last)}`, `First flight on ${mfull.format(s.first)} · ${s.touches} ${s.touches === 1 ? 'visit' : 'visits'} · last on ${mfull.format(s.last)}`))
        : h('p', {}, T('Aún sin sello', 'No stamp yet'), D.pos[S.hub] && D.pos[icao] ? ` · ${fmtN(Math.round(gcN(D.pos[S.hub], D.pos[icao])))} nm ${T('desde', 'from')} ${iata(S.hub)}` : ''));
  };
  const cells = list.map((icao) => {
    const s = byIcao.get(icao), hs = hash(icao);
    const ink = INKS[hs % INKS.length], rot = ((hs >> 5) % 15) - 7;
    const sug = S.suggestion?.icao === icao;
    const btn = h('button', { type: 'button', class: `lb-stamp ${s ? 'seen' : 'todo'}${sug ? ' sug' : ''}${st.pick === icao ? ' sel' : ''}`, 'data-icao': icao, style: `--rot:${rot}deg`, 'aria-label': `${city(icao)}${s ? '' : T(', sin sello', ', no stamp')}`, onClick: () => { show(icao); cellsEl.querySelectorAll('.lb-stamp.sel').forEach((e) => e.classList.remove('sel')); btn.classList.add('sel'); } },
      stampSvg(iata(icao), city(icao), s ? mfmt.format(s.first) : '', !!s, ink),
      s && s.touches > 1 ? h('span', { class: 'lb-x' }, `×${s.touches}`) : null,
      sug ? h('span', { class: 'lb-sug' }, T('Prueba este', 'Try this one')) : null);
    return btn;
  });
  const cellsEl = h('div', { class: 'lb-stamps' }, cells);
  const seg = [['all', T('Todos', 'All')], ['seen', T('Sellados', 'Stamped')], ['todo', T('Por descubrir', 'To discover')]];
  const filter = h('div', { class: 'lb-filter', role: 'group' }, seg.map(([k, l]) => h('button', { type: 'button', class: `lb-fchip${st.pass === k ? ' on' : ''}`, 'aria-pressed': st.pass === k ? 'true' : 'false', onClick: () => { st.pass = k; rerender(); } }, l)));
  const head = h('div', { class: 'lb-pass-h' },
    h('div', { class: 'lb-pass-n' }, h('b', {}, S.vaVisited), h('span', {}, `/ ${S.vaTotal}`), h('small', {}, T('destinos sellados', 'destinations stamped'))),
    h('div', { class: 'lb-pass-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': S.vaTotal, 'aria-valuenow': S.vaVisited }, h('i', { style: `--w:${(pct * 100).toFixed(1)}%` })),
    S.vaVisited === S.vaTotal && S.vaTotal ? h('p', { class: 'lb-gold-t' }, T('¡Pasaporte completo!', 'Passport complete!')) : h('p', { class: 'muted' }, T(`Cada aeropuerto nuevo de la red suma un sello. Te faltan ${S.vaTotal - S.vaVisited}.`, `Every new airport in the network adds a stamp. ${S.vaTotal - S.vaVisited} to go.`)));
  if (st.pick) show(st.pick);
  return h('div', {}, head, filter, inspector, cellsEl);
}
const gcN = (a, b) => { const r = (d) => (d * Math.PI) / 180, x = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2; return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(x))); };

// ── Vista ────────────────────────────────────────────────────────────────
export function mount(root, ctx) {
  const view = h('div', { class: 'view lb' });
  root.append(view);
  const st = { filter: 'all', pass: 'all', pick: null };
  let D = null, alive = true, loadErr = '';
  const body = h('div', { class: 'lb-body' });
  const tabsEl = h('div', { class: 'lb-tabs', role: 'tablist' });
  const TABS = [['resumen', T('Resumen', 'Summary')], ['vuelos', T('Vuelos', 'Flights')], ['pasaporte', T('Pasaporte', 'Passport')]];
  const ink = svg('svg', { width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' },
    svg('filter', { id: 'lb-ink', x: '-5%', y: '-5%', width: '110%', height: '110%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: 1.1, numOctaves: 2, seed: 4, result: 'n' }),
      svg('feColorMatrix', { in: 'n', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -10 7.7', result: 'm' }),
      svg('feComposite', { in: 'SourceGraphic', in2: 'm', operator: 'in' })));

  const go = (tab, pick) => { tabSel = tab; if (pick) { st.pick = pick; st.pass = 'all'; } paint(); if (pick) requestAnimationFrame(() => body.querySelector(`.lb-stamp[data-icao="${pick}"]`)?.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' })); };

  function paintTabs() {
    clear(tabsEl);
    TABS.forEach(([k, l]) => tabsEl.append(h('button', { type: 'button', role: 'tab', class: `lb-tab${tabSel === k ? ' on' : ''}`, 'aria-selected': tabSel === k ? 'true' : 'false', onClick: () => { tabSel = k; paint(); } }, l)));
  }
  function paint() {
    paintTabs();
    clear(body);
    if (loadErr) { body.append(h('div', { class: 'lb-empty' }, h('h2', {}, T('No se pudo cargar tu logbook', 'Could not load your logbook')), h('p', { class: 'muted' }, loadErr), h('button', { class: 'btn', type: 'button', onClick: () => load(true) }, T('Reintentar', 'Retry')))); return; }
    if (!D) { body.append(h('div', { class: 'lb-loading' }, h('span', { class: 'spin' }), T('Abriendo tu logbook…', 'Opening your logbook…'))); return; }
    body.append(tabSel === 'vuelos' ? flightsTab(D, st, paint) : tabSel === 'pasaporte' ? passportTab(D, st, paint) : summaryTab(D, ctx, go));
    body.dataset.tab = tabSel;
  }
  async function load(force) {
    loadErr = ''; if (force) D = null;
    paint();
    try { const d = await getData(ctx.store, force); if (!alive) return; D = d; } catch (e) { if (!alive) return; loadErr = e?.message || String(e); }
    paint();
  }

  const refresh = h('button', { type: 'button', class: 'lb-refresh', title: T('Actualizar', 'Refresh'), 'aria-label': T('Actualizar', 'Refresh'), onClick: () => load(true) }, icon('refresh', 18));
  view.append(ink, h('header', { class: 'lb-head' }, h('div', { class: 'lb-title' }, h('h1', {}, 'Logbook'), h('p', { class: 'muted' }, ctx.store.get().demo ? T('Vuelos de ejemplo del modo demostración', 'Sample flights from demo mode') : T('Tu historial de vuelos', 'Your flying history'))), tabsEl, refresh), body);
  load(false);
  return () => { alive = false; };
}
