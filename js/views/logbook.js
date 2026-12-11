// Logbook: tu historial de vuelos como un cielo que se va llenando de rutas, tus números del mundo, tus aterrizajes,
// una lista de vuelos con mapa y un pasaporte de sellos por países. Todo sale de los PIREPs de vAMSYS (en modo demostración,
// de unos vuelos de ejemplo). Los cálculos están en logbook-core.js; el mapa, en logbook-map.js.
import { h, svg, icon, clear } from '../util.js';
import { lang, locale } from '../i18n.js';
import { loadAirports, networkAirports } from '../airports.js';
import { loadAirportPos, loadAirportCities } from '../network.js';
import { loadFlights, rankProgress } from '../vamsys.js';
import { summarize, demoFlights, buildPassport, gcNm, BUTTER, SOFT } from '../logbook-core.js';
import { countryName } from '../countries.js';
import { flightMap } from './logbook-map.js';

const T = (es, en) => (lang === 'en' ? en : es);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtN = (n, d = 0) => Number(n).toLocaleString(locale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min` : `${Math.round(min)} min`);
const span = (min) => { const d = Math.floor(min / 1440), hh = Math.floor((min % 1440) / 60), m = Math.round(min % 60); return d ? `${d} d ${hh} h` : hh ? `${hh} h ${m} min` : `${m} min`; };
const fpmTxt = (f) => `−${Math.abs(Math.round(f))}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const CLS_NAME = { butter: () => T('Mantequilla', 'Butter'), good: () => T('Suave', 'Smooth'), ok: () => T('Normal', 'Normal'), hard: () => T('Dura', 'Hard') };
const EARTH_KM = 40075, MOON_KM = 384400;

let tabSel = 'resumen';
let cache = null;   // { demo, at, flights }
let maps = [];
const killMaps = () => { maps.forEach((m) => m.destroy()); maps = []; };
const track = (m) => { maps.push(m); return m; };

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
  return { S, pos, va, iata, city, P: buildPassport(S, va) };
}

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

// ── Resumen ──────────────────────────────────────────────────────────────
function hero(D) {
  const { S } = D;
  const km = S.totals.km;
  const laps = km / EARTH_KM;
  const lapTxt = km === 0 ? T('Cada vuelo aceptado dibuja aquí su ruta', 'Every accepted flight draws its route here')
    : laps >= 1 ? T(`${fmtN(laps, 1)} vueltas a la Tierra`, `${fmtN(laps, 1)} times around the Earth`)
      : T(`${fmtN(laps * 100)} % de una vuelta a la Tierra`, `${fmtN(laps * 100)} % of the way around the Earth`);
  const map = track(flightMap({ pos: D.pos, iata: D.iata, city: D.city, aspect: 2.35, fullscreen: true, hero: true }));
  map.set(S.flights, { plane: true }); map.fit(false);
  const hours = h('b', {}, '0');
  const body = h('div', { class: 'lb-sky-body' },
    h('div', { class: 'lb-hours' }, hours, h('span', {}, T('horas en el aire', 'hours in the air'))),
    h('p', { class: 'lb-laps' }, lapTxt));
  const chips = h('ul', { class: 'lb-chips' },
    [[S.totals.flights, T('vuelos', 'flights')], [S.totals.airports, T('aeropuertos', 'airports')], [S.countries.length, T('países', 'countries')]].map(([n, l]) => h('li', {}, h('b', {}, fmtN(n)), h('span', {}, l))));
  countUp(hours, S.totals.minutes / 60, { decimals: 1 });
  return h('section', { class: 'lb-sky' }, map.el, h('div', { class: 'lb-sky-fade' }), body, chips);
}

function worldStats(D) {
  const { S } = D;
  if (!S.totals.flights) return null;
  const km = S.totals.km, laps = km / EARTH_KM, moon = km / MOON_KM;
  const earthTxt = laps >= 1 ? T(`${fmtN(laps, 1)} vueltas a la Tierra`, `${fmtN(laps, 1)} times around the Earth`) : T(`${fmtN(laps * 100)} % de una vuelta a la Tierra`, `${fmtN(laps * 100)} % of the way around the Earth`);
  const moonTxt = moon >= 1 ? T(`${fmtN(moon, 1)} veces la distancia a la Luna`, `${fmtN(moon, 1)} times the distance to the Moon`) : T(`${fmtN(moon * 100, 1)} % del camino a la Luna`, `${fmtN(moon * 100, 1)} % of the way to the Moon`);
  const cs = S.countries.slice().sort((a, b) => b.touches - a.touches);
  const loc = locale();
  const netCountries = D.P.countries.filter((c) => c.all.length).length;
  const tile = (cls, label, big, ...sub) => h('article', { class: `lb-tile ${cls}` }, h('h3', {}, label), h('div', { class: 'lb-tile-n' }, big), sub.map((t) => (typeof t === 'string' ? h('p', {}, t) : t)));
  const tiles = h('div', { class: 'lb-tiles' },
    tile('dist', T('Distancia recorrida', 'Distance flown'), [h('b', {}, fmtN(km)), h('small', {}, 'km')], earthTxt, moonTxt),
    tile('time', T('Tiempo en el aire', 'Time in the air'), h('b', {}, span(S.totals.minutes)), `${fmtN(S.totals.minutes / 60, 1)} ${T('horas', 'hours')}`),
    tile('ctry', T('Países', 'Countries'), [h('b', {}, fmtN(cs.length)), h('small', {}, T(`de ${netCountries}`, `of ${netCountries}`))],
      h('div', { class: 'lb-pills' }, cs.slice(0, 5).map((c) => h('span', {}, countryName(c.code, loc))), cs.length > 5 ? h('span', { class: 'more' }, `+${cs.length - 5}`) : null)),
    tile('avg', T('Vuelo medio', 'Average flight'), h('b', {}, hm(S.avg.minutes)), `${fmtN(S.avg.nm)} nm · ${fmtN(Math.round(S.avg.nm * 1.852))} km`));
  const list = (title, rows) => (rows.length ? h('section', { class: 'lb-top' }, h('h3', {}, title), h('ol', {}, rows)) : null);
  const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const tops = h('div', { class: 'lb-tops' },
    list(T('Tus aeropuertos', 'Your airports'), S.topAirports.map((a) => h('li', {}, h('b', { class: 'code' }, D.iata(a.icao)), h('span', { class: 'nm' }, D.city(a.icao)), h('em', {}, times(a.touches, T('visita', 'visit'), T('visitas', 'visits')))))),
    list(T('Tus rutas', 'Your routes'), S.topRoutes.map((r) => h('li', {}, h('b', { class: 'code' }, `${D.iata(r.a)} ⇄ ${D.iata(r.b)}`), h('span', { class: 'nm' }, `${D.city(r.a)} · ${D.city(r.b)}`), h('em', {}, times(r.count, T('vuelo', 'flight'), T('vuelos', 'flights')))))),
    list(T('Tus aviones', 'Your aircraft'), S.topFleet.map((a) => h('li', {}, h('b', { class: 'code' }, a.name), h('span', { class: 'nm' }, a.type && a.type !== a.name ? a.type : ''), h('em', {}, times(a.count, T('vuelo', 'flight'), T('vuelos', 'flights')))))));
  return h('section', { class: 'lb-sec' }, h('h2', {}, T('Tu mundo en cifras', 'Your world in numbers')), tiles, tops);
}

function medal(f, D) {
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
      h('p', { class: 'lb-medal-r' }, `${D.iata(f.dep)} → ${D.iata(f.arr)}`, h('span', {}, D.city(f.arr))),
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

function statCard(cls, title, big, sub) {
  return h('article', { class: `lb-card lb-stat ${cls}` }, h('h3', {}, title), h('div', { class: 'lb-stat-n' }, big), sub ? h('p', { class: 'lb-stat-s' }, sub) : null);
}

function bestSection(D) {
  const { S, iata } = D;
  const cards = [];
  if (S.bestLanding) cards.push(medal(S.bestLanding, D));
  if (S.landings) cards.push(streakCard(D));
  if (S.longest) cards.push(statCard('long', T('Vuelo más largo', 'Longest flight'), h('b', {}, hm(S.longest.minutes)), `${iata(S.longest.dep)} → ${iata(S.longest.arr)}`));
  if (S.farthest && S.farthest.distNm) cards.push(statCard('far', T('Más lejos', 'Furthest'), [h('b', {}, fmtN(S.farthest.distNm)), h('small', {}, 'nm')], `${iata(S.farthest.dep)} → ${iata(S.farthest.arr)}`));
  if (S.landings) cards.push(statCard('butter', T('Aterrizajes de mantequilla', 'Butter landings'), h('b', {}, fmtN(S.butter)), T(`${Math.round((S.butter / S.landings) * 100)} % de tus ${S.landings} aterrizajes`, `${Math.round((S.butter / S.landings) * 100)} % of your ${S.landings} landings`)));
  if (S.bestScore) cards.push(statCard('score', T('Mejor puntuación', 'Best score'), h('b', {}, fmtN(S.bestScore.score)), `${iata(S.bestScore.dep)} → ${iata(S.bestScore.arr)}`));
  if (!cards.length) return null;
  return h('section', { class: 'lb-sec' }, h('h2', {}, T('Lo mejor de ti', 'Your best')), h('div', { class: 'lb-best' }, cards));
}

/** Dial del aterrizaje medio: de 0 (mantequilla, a la izquierda) a 600 fpm (dura, a la derecha). */
function dial(avg) {
  const cx = 120, cy = 116, R = 96;
  const ang = (v) => Math.PI * (1 - Math.min(v, 600) / 600);
  const pt = (v) => [cx + R * Math.cos(ang(v)), cy - R * Math.sin(ang(v))];
  const arc = (a, b) => { const [x0, y0] = pt(a), [x1, y1] = pt(b); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  const zones = [[0, 148, '#ffcf5c'], [152, 198, '#3fdc8a'], [202, 398, '#7f96d6'], [402, 600, '#ff6a5c']];
  return svg('svg', { class: 'lb-dial', viewBox: '0 0 240 130', role: 'img', 'aria-label': T(`Aterrizaje medio: ${avg} pies por minuto`, `Average landing: ${avg} feet per minute`) },
    zones.map(([a, b, c]) => svg('path', { d: arc(a, b), fill: 'none', stroke: c, 'stroke-width': 17, 'stroke-linecap': 'butt' })),
    svg('g', { class: 'lb-needle', style: `--r:${(Math.min(avg, 600) / 600) * 180}deg` },
      svg('path', { d: `M${cx - 84} ${cy} L${cx} ${cy - 4.5} L${cx} ${cy + 4.5} Z`, fill: 'currentColor' })),
    svg('circle', { cx, cy, r: 9, fill: 'currentColor' }), svg('circle', { cx, cy, r: 3.4, fill: 'var(--surface)' }));
}

function landingsSection(D) {
  const { S } = D;
  const list = S.flights.filter((f) => f.ok && f.cls);
  if (!list.length) return null;
  const avg = Math.round(list.reduce((s, f) => s + Math.abs(f.landing), 0) / list.length);
  const cls = avg <= BUTTER ? 'butter' : avg <= SOFT ? 'good' : avg <= 400 ? 'ok' : 'hard';
  const soft = Math.round((list.filter((f) => f.cls === 'butter' || f.cls === 'good').length / list.length) * 100);
  const dFmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' });
  const coins = list.slice(0, 16);
  return h('section', { class: 'lb-sec' },
    h('h2', {}, T('Tus aterrizajes', 'Your landings')),
    h('div', { class: 'lb-land' },
      h('div', { class: 'lb-dialbox' },
        dial(avg),
        h('div', { class: `lb-dial-txt k-${cls}` }, h('b', {}, fmtN(avg)), h('span', {}, T('fpm de media', 'fpm on average')), h('em', {}, CLS_NAME[cls]())),
        h('p', { class: 'muted' }, T(`${soft} % de tus aterrizajes son suaves`, `${soft} % of your landings are smooth`))),
      h('div', { class: 'lb-shelf' },
        h('h3', {}, T('Los últimos', 'The latest')),
        h('div', { class: 'lb-coins' }, coins.map((f, i) => h('div', { class: `lb-coin k-${f.cls}`, style: `--d:${i * 40}ms`, title: `${dFmt.format(f.when)} · ${D.iata(f.dep)} → ${D.iata(f.arr)} · ${fpmTxt(f.landing)} fpm · ${CLS_NAME[f.cls]()}` },
          f.cls === 'butter' ? icon('star', 12) : null, h('b', {}, Math.abs(Math.round(f.landing))), h('small', {}, dFmt.format(f.when))))),
        h('ul', { class: 'lb-key' }, ['butter', 'good', 'ok', 'hard'].map((c) => h('li', { class: c }, CLS_NAME[c](), ' ', h('small', {}, c === 'butter' ? `≤ ${BUTTER}` : c === 'good' ? `≤ ${SOFT}` : c === 'ok' ? '≤ 400' : '> 400')))))));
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
    h('div', { class: 'lb-ring-t' }, h('strong', {}, label), sub ? h('small', {}, sub) : null));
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
  return h('div', {}, hero(D), worldStats(D), bestSection(D), landingsSection(D), h('div', { class: 'lb-two' }, consistency(D), goals(D, ctx.store.get().pilot)), suggestion(D, go));
}

// ── Vuelos: lista y mapa ─────────────────────────────────────────────────
function flightsTab(D, st, redraw) {
  const { S } = D;
  const years = [...new Set(S.flights.filter((f) => f.when).map((f) => new Date(f.when).getFullYear()))].sort((a, b) => b - a);
  if (st.year && !years.includes(st.year)) st.year = null;
  const inYear = S.flights.filter((f) => !st.year || (f.when && new Date(f.when).getFullYear() === st.year));
  const counts = { all: inYear.length, butter: inYear.filter((x) => x.cls === 'butter').length, fresh: inYear.filter((x) => x.isNew).length, pend: inYear.filter((x) => x.status !== 'accepted').length };
  if (st.filter !== 'all' && !counts[st.filter]) st.filter = 'all';
  const shown = inYear.filter((x) => (st.filter === 'butter' ? x.cls === 'butter' : st.filter === 'fresh' ? x.isNew : st.filter === 'pend' ? x.status !== 'accepted' : true));
  const chip = (on, label, n, onClick) => h('button', { type: 'button', class: `lb-fchip${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onClick }, label, n === undefined ? null : h('b', {}, n));
  const yearBar = years.length > 1 ? h('div', { class: 'lb-filter', role: 'group', 'aria-label': T('Año', 'Year') }, chip(!st.year, T('Todos los años', 'All years'), undefined, () => { st.year = null; st.sel = null; redraw(); }), years.map((y) => chip(st.year === y, String(y), undefined, () => { st.year = y; st.sel = null; redraw(); }))) : null;
  const kinds = [['all', T('Todos', 'All')], ['butter', T('Mantequilla', 'Butter')], ['fresh', T('Destinos nuevos', 'New destinations')], ['pend', T('Pendientes', 'Pending')]].filter(([k]) => k === 'all' || counts[k] > 0);
  const kindBar = h('div', { class: 'lb-filter', role: 'group', 'aria-label': T('Filtrar vuelos', 'Filter flights') }, kinds.map(([k, l]) => chip(st.filter === k, l, counts[k], () => { st.filter = k; st.sel = null; redraw(); })));

  const acc = shown.filter((x) => x.ok);
  const mins = acc.reduce((s, x) => s + x.minutes, 0), nm = acc.reduce((s, x) => s + x.distNm, 0);
  const sum = h('p', { class: 'lb-fsum' }, h('b', {}, `${fmtN(shown.length)} ${shown.length === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}`), mins ? ` · ${fmtN(mins / 60, 1)} h` : '', nm ? ` · ${fmtN(Math.round(nm * 1.852))} km` : '');

  const map = track(flightMap({ pos: D.pos, iata: D.iata, city: D.city, aspect: 1.2, minW: 60 }));
  map.set(shown, { plane: false }); map.fit(false);
  const dFmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const mFmt = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });
  const rows = new Map();
  const keyOf = (f) => [f.dep, f.arr].sort().join('-');
  const pickRow = (f) => {
    const was = st.sel === f.id;
    st.sel = was ? null : f.id;
    rows.forEach((el, id) => { el.classList.toggle('sel', id === st.sel); el.setAttribute('aria-pressed', id === st.sel ? 'true' : 'false'); });
    if (was || !f.ok || !D.pos[f.dep] || !D.pos[f.arr]) { map.select(null); map.fit(true); } else map.select(keyOf(f), { dep: f.dep, arr: f.arr });
  };
  const row = (f) => {
    const land = f.ok && f.landing !== null ? h('span', { class: 'l' }, fpmTxt(f.landing), ' ', h('small', {}, 'fpm'), f.cls === 'butter' ? icon('star', 12) : null)
      : h('span', { class: 'l st' }, f.status === 'rejected' ? T('Rechazado', 'Rejected') : f.ok ? '—' : T('En revisión', 'In review'));
    const el = h('button', { type: 'button', class: `lb-row${f.ok ? '' : f.status === 'rejected' ? ' rejected' : ' pending'}${st.sel === f.id ? ' sel' : ''}`, 'aria-pressed': st.sel === f.id ? 'true' : 'false', onClick: () => pickRow(f) },
      h('span', { class: 'd' }, f.when ? dFmt.format(f.when) : '—', f.isNew ? h('em', { class: 'lb-new' }, T('Nuevo destino', 'New destination')) : null),
      h('span', { class: 'f' }, f.callsign || f.flight || '—'),
      h('span', { class: 'r' }, h('b', {}, D.iata(f.dep) || '—'), h('i', {}, '→'), h('b', {}, D.iata(f.arr) || '—'), h('small', {}, `${D.city(f.dep)} · ${D.city(f.arr)}`)),
      h('span', { class: 'a' }, [f.type, f.reg].filter(Boolean).join(' · ') || '—'),
      h('span', { class: 't' }, f.minutes ? hm(f.minutes) : '—'),
      h('span', { class: 'n' }, f.distNm ? `${fmtN(f.distNm)} nm` : '—'),
      land);
    rows.set(f.id, el);
    return el;
  };
  const groups = new Map();
  for (const x of shown) {
    const d = new Date(x.when), key = x.when ? `${d.getFullYear()}-${d.getMonth()}` : 'x';
    const g = groups.get(key) || { d, items: [] };
    g.items.push(x); groups.set(key, g);
  }
  const list = shown.length ? h('div', { class: 'lb-rows' },
    h('div', { class: 'lb-row head', 'aria-hidden': 'true' }, h('span', { class: 'd' }, T('Fecha', 'Date')), h('span', { class: 'f' }, T('Vuelo', 'Flight')), h('span', { class: 'r' }, T('Ruta', 'Route')), h('span', { class: 'a' }, T('Avión', 'Aircraft')), h('span', { class: 't' }, T('Duración', 'Duration')), h('span', { class: 'n' }, T('Distancia', 'Distance')), h('span', { class: 'l' }, T('Aterrizaje', 'Landing'))),
    [...groups.values()].map((g) => {
      const gm = g.items.filter((x) => x.ok).reduce((s, x) => s + x.minutes, 0);
      return h('section', { class: 'lb-month' }, h('header', {}, h('h3', {}, g.d.getTime() ? cap(mFmt.format(g.d)) : '—'), h('span', {}, `${g.items.length} ${g.items.length === 1 ? T('vuelo', 'flight') : T('vuelos', 'flights')}${gm ? ` · ${fmtN(gm / 60, 1)} h` : ''}`)), g.items.map(row));
    })) : h('p', { class: 'lb-none muted' }, T('Ningún vuelo con este filtro.', 'No flights match this filter.'));
  if (st.sel) { const f = shown.find((x) => x.id === st.sel); if (f && f.ok) requestAnimationFrame(() => map.select(keyOf(f), { dep: f.dep, arr: f.arr, fitTo: false })); }
  return h('div', {}, yearBar, kindBar, sum, h('div', { class: 'lb-fl' }, h('div', { class: 'lb-fl-list' }, list), h('aside', { class: 'lb-fl-map' }, map.el)));
}

// ── Pasaporte: portada, páginas con 1–3 sellos por país e índice ─────────
const INKS = ['#2f7de0', '#e04848', '#8b5cf0', '#12a87d', '#e68a10', '#d63f9d', '#0fa3b4'];
const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
const SLOTS = {
  1: [{ x: 50, y: 52, s: 58, r: -5 }],
  2: [{ x: 38, y: 34, s: 46, r: -8 }, { x: 62, y: 70, s: 46, r: 6 }],
  3: [{ x: 33, y: 29, s: 37, r: -7 }, { x: 67, y: 52, s: 37, r: 5 }, { x: 36, y: 76, s: 37, r: -3 }],
};

function stampSvg(code, name, dateTxt, ink) {
  const label = name.toUpperCase();
  const fs = label.length > 15 ? 6.4 : label.length > 11 ? 7.6 : 9;
  const id = `lbs-${code}-${hash(name + dateTxt) % 9999}`;
  const star = 'M10.5 47 l1.3 2.6 2.8.4 -2 2 .5 2.8 -2.6-1.3 -2.6 1.3 .5-2.8 -2-2 2.8-.4z';
  return svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true', style: `color:${ink}` },
    svg('defs', {}, svg('path', { id: `${id}-t`, d: 'M13 50 A37 37 0 0 1 87 50' }), svg('path', { id: `${id}-b`, d: 'M10 50 A40 40 0 0 0 90 50' })),
    svg('g', { class: 'ink', fill: 'currentColor', stroke: 'currentColor' },
      svg('circle', { cx: 50, cy: 50, r: 47, fill: 'none', 'stroke-width': 3 }),
      svg('circle', { cx: 50, cy: 50, r: 41.5, fill: 'none', 'stroke-width': 1 }),
      svg('circle', { cx: 50, cy: 50, r: 26.5, fill: 'none', 'stroke-width': 1, 'stroke-opacity': '.55' }),
      svg('text', { 'font-size': fs, 'font-weight': 700, 'letter-spacing': 1.1, 'text-anchor': 'middle', stroke: 'none' }, svg('textPath', { href: `#${id}-t`, startOffset: '50%' }, label)),
      svg('text', { 'font-size': 7.2, 'font-weight': 600, 'letter-spacing': 1, 'text-anchor': 'middle', stroke: 'none' }, svg('textPath', { href: `#${id}-b`, startOffset: '50%' }, dateTxt)),
      svg('text', { x: 50, y: 56.5, 'font-size': 21, 'font-weight': 800, 'letter-spacing': 1, 'text-anchor': 'middle', stroke: 'none' }, code),
      svg('path', { d: star, stroke: 'none', transform: 'translate(-1 -1)' }), svg('path', { d: star, stroke: 'none', transform: 'translate(78 -1)' })));
}

function emblem() {
  const meridians = [-26, 0, 26].map((dx) => svg('ellipse', { cx: 50, cy: 50, rx: Math.abs(dx) || 8, ry: 30, fill: 'none', 'stroke-width': 1.1 }));
  return svg('svg', { viewBox: '0 0 100 100', class: 'lb-emblem', 'aria-hidden': 'true' },
    svg('defs', {}, svg('linearGradient', { id: 'lb-foil', x1: 0, y1: 0, x2: 1, y2: 1 }, svg('stop', { offset: 0, 'stop-color': '#fff0b8' }), svg('stop', { offset: .5, 'stop-color': '#f2b94a' }), svg('stop', { offset: 1, 'stop-color': '#c98512' }))),
    svg('g', { stroke: 'url(#lb-foil)', fill: 'none' },
      svg('circle', { cx: 50, cy: 50, r: 30, 'stroke-width': 2 }),
      ...meridians, svg('path', { d: 'M20 50h60M24 36h52M24 64h52', 'stroke-width': 1.1 }),
      svg('path', { d: 'M14 70 C 30 28 62 20 88 30', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-dasharray': '.1 5.4' })),
    svg('path', { d: 'M0 -6 L2 -1.6 L7 1.5 L7 3.3 L2 1.9 L1.6 4.6 L3.4 6 L3.4 7 L0 6.2 L-3.4 7 L-3.4 6 L-1.6 4.6 L-2 1.9 L-7 3.3 L-7 1.5 L-2 -1.6 Z', fill: 'url(#lb-foil)', transform: 'translate(88 30) rotate(70) scale(1.3)' }));
}

function passportTab(D, st, ctx) {
  const { S, P, va, iata, city } = D;
  const loc = locale();
  const wide = () => matchMedia('(min-width: 900px)').matches;
  const dFull = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric' });
  const dShort = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: '2-digit' });
  const pilot = ctx.store.get().pilot;
  const homeName = countryName(P.home || 'ES', loc);
  const seenCountries = P.countries.filter((c) => c.seen.length).length;
  const first = S.stamps.length ? Math.min(...S.stamps.map((x) => x.first)) : 0;

  // ── Inspector (detalle del sello o del aeropuerto pulsado) ──
  const inspector = h('div', { class: 'lb-inspect', 'aria-live': 'polite' });
  const show = (icao) => {
    st.pick = icao; clear(inspector);
    document.querySelectorAll('.lb-dot.sel, .lb-pstamp.sel').forEach((e) => e.classList.remove('sel'));
    if (!icao) { inspector.classList.remove('on'); return; }
    inspector.classList.add('on');
    document.querySelectorAll(`[data-icao="${icao}"]`).forEach((e) => e.classList.add('sel'));
    const s = P.stampBy.get(icao), hub = D.pos[S.hub];
    inspector.append(
      h('div', {}, h('b', {}, `${city(icao)} · ${iata(icao)}`), h('small', {}, `${icao} · ${va[icao]?.name || ''}`)),
      s ? h('p', {}, T(`Primer vuelo el ${dFull.format(s.first)} · ${s.touches} ${s.touches === 1 ? 'visita' : 'visitas'} · último el ${dFull.format(s.last)}`, `First flight on ${dFull.format(s.first)} · ${s.touches} ${s.touches === 1 ? 'visit' : 'visits'} · last on ${dFull.format(s.last)}`))
        : h('p', {}, T('Aún sin sello', 'No stamp yet'), hub && D.pos[icao] ? ` · ${fmtN(Math.round(gcNm(hub, D.pos[icao])))} nm ${T('desde', 'from')} ${iata(S.hub)}` : ''));
  };

  // ── Libro ──
  const host = h('div', { class: 'lb-book-host' });
  function pageEl(p, side, dir) {
    if (!p) return h('article', { class: `lb-page ${side} blank` }, h('span', { class: 'lb-blank' }, T('Página en blanco', 'Blank page')));
    return h('article', { class: `lb-page ${side}${dir ? ` turn-${dir}` : ''}`, 'aria-label': `${countryName(p.country, loc)} · ${p.n}` },
      h('header', {}, h('i', {}, p.country), h('b', {}, countryName(p.country, loc).toUpperCase()), h('small', {}, p.parts > 1 ? `${p.part}/${p.parts}` : '')),
      h('div', { class: 'lb-slots' }, p.stamps.map((s, i) => {
        const slot = SLOTS[p.stamps.length][i], hs = hash(s.icao);
        const x = slot.x + (hs % 7) - 3, y = slot.y + ((hs >> 4) % 5) - 2, r = slot.r + ((hs >> 8) % 7) - 3;
        return h('button', { type: 'button', class: `lb-pstamp${st.pick === s.icao ? ' sel' : ''}`, 'data-icao': s.icao, style: `left:${x}%;top:${y}%;--s:${slot.s}%;--rot:${r}deg`, 'aria-label': `${city(s.icao)}, ${dShort.format(s.first)}`, onClick: () => show(st.pick === s.icao ? null : s.icao) },
          stampSvg(iata(s.icao), city(s.icao).replace(/\s*\(.*\)/, ''), dShort.format(s.first), INKS[hash(s.icao) % INKS.length]),
          s.touches > 1 ? h('span', { class: 'lb-x' }, `×${s.touches}`) : null);
      })),
      h('footer', {}, String(p.n).padStart(3, '0')));
  }
  function drawBook(dir) {
    clear(host);
    const per = wide() ? 2 : 1, pages = P.pages;
    const last = Math.max(0, pages.length - 1);
    st.page = Math.max(0, Math.min(st.page, last));
    if (per === 2) st.page -= st.page % 2;
    const ps = per === 2 ? [pages[st.page], pages[st.page + 1]] : [pages[st.page]];
    const book = h('div', { class: `lb-book${per === 2 ? ' two' : ''}`, tabindex: 0, 'aria-label': T('Pasaporte', 'Passport') },
      per === 2 ? [pageEl(ps[0], 'l', dir === 'prev' ? 'prev' : ''), pageEl(ps[1], 'r', dir === 'next' ? 'next' : '')] : pageEl(ps[0], 'r', dir));
    const can = { prev: st.page > 0, next: st.page + per <= last };
    const label = !pages.length ? T('Sin sellos todavía', 'No stamps yet') : per === 2 ? T(`Páginas ${st.page + 1}–${Math.min(st.page + 2, pages.length)} de ${pages.length}`, `Pages ${st.page + 1}–${Math.min(st.page + 2, pages.length)} of ${pages.length}`) : T(`Página ${st.page + 1} de ${pages.length}`, `Page ${st.page + 1} of ${pages.length}`);
    const flip = (d) => { st.page += d * per; drawBook(d > 0 ? 'next' : 'prev'); };
    book.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' && can.next) flip(1); else if (e.key === 'ArrowLeft' && can.prev) flip(-1); });
    let sx = null;
    book.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    book.addEventListener('pointerup', (e) => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 70) { if (dx < 0 && can.next) flip(1); else if (dx > 0 && can.prev) flip(-1); } });
    host.append(book, h('div', { class: 'lb-flip' },
      h('button', { type: 'button', class: 'lb-fbtn', disabled: !can.prev, 'aria-label': T('Página anterior', 'Previous page'), onClick: () => flip(-1) }, icon('chev', 20)),
      h('span', {}, label),
      h('button', { type: 'button', class: 'lb-fbtn next', disabled: !can.next, 'aria-label': T('Página siguiente', 'Next page'), onClick: () => flip(1) }, icon('chev', 20))));
  }
  const mq = matchMedia('(min-width: 900px)');
  const onMq = () => drawBook('');
  mq.addEventListener?.('change', onMq);
  ctx.cleanup.push(() => mq.removeEventListener?.('change', onMq));

  // ── Portada ──
  const cover = h('div', { class: 'lb-cover', 'aria-hidden': 'true' },
    h('b', { class: 'cv-c' }, homeName.toUpperCase()), emblem(), h('em', {}, T('PASAPORTE DE VUELO', 'FLIGHT PASSPORT')), h('small', {}, 'Virtual Air Europa'));
  const pct = S.vaTotal ? S.vaVisited / S.vaTotal : 0;
  const info = h('div', { class: 'lb-pass-info' },
    h('div', { class: 'lb-pass-n' }, h('b', {}, S.vaVisited), h('span', {}, `/ ${S.vaTotal}`), h('small', {}, T('destinos sellados', 'destinations stamped'))),
    h('p', { class: 'lb-pass-sub' }, T(`${seenCountries} ${seenCountries === 1 ? 'país' : 'países'} · ${P.pages.length} ${P.pages.length === 1 ? 'página' : 'páginas'}`, `${seenCountries} ${seenCountries === 1 ? 'country' : 'countries'} · ${P.pages.length} ${P.pages.length === 1 ? 'page' : 'pages'}`)),
    h('dl', { class: 'lb-holder' },
      pilot?.name ? [h('dt', {}, T('Titular', 'Holder')), h('dd', {}, pilot.name)] : null,
      pilot?.username ? [h('dt', {}, T('N.º de piloto', 'Pilot no.')), h('dd', {}, pilot.username)] : null,
      first ? [h('dt', {}, T('Primer sello', 'First stamp')), h('dd', {}, dFull.format(first))] : null),
    S.vaVisited === S.vaTotal && S.vaTotal ? h('p', { class: 'lb-gold-t' }, T('¡Pasaporte completo!', 'Passport complete!')) : h('p', { class: 'muted' }, T(`Cada aeropuerto nuevo de la red suma un sello. Te faltan ${S.vaTotal - S.vaVisited}.`, `Every new airport in the network adds a stamp. ${S.vaTotal - S.vaVisited} to go.`)),
    ring(pct, `${Math.round(pct * 100)}%`, T('Completado', 'Completed'), '', 'gold'));

  // ── Índice por países ──
  const jump = (c) => { const i = P.pages.findIndex((p) => p.country === c.code); if (i >= 0) { const dir = i > st.page ? 'next' : 'prev'; st.page = i; drawBook(dir); host.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }); } };
  const index = h('div', { class: 'lb-countries' }, P.countries.filter((c) => c.all.length).map((c) => {
    const n = c.seen.length;
    return h('article', { class: `lb-ctry${n ? '' : ' none'}${n === c.all.length ? ' done' : ''}${c.all.length > 5 ? ' wide' : ''}` },
      h('button', { type: 'button', class: 'lb-ctry-h', disabled: !n, onClick: () => jump(c), title: n ? T('Ir a su página del pasaporte', 'Go to its passport page') : '' },
        h('b', {}, countryName(c.code, loc)), h('span', {}, `${n}/${c.all.length}`)),
      h('div', { class: 'lb-dots' }, c.all.map((i) => h('button', { type: 'button', 'data-icao': i, class: `lb-dot ${P.stampBy.has(i) ? 'seen' : 'todo'}${S.suggestion?.icao === i ? ' sug' : ''}${st.pick === i ? ' sel' : ''}`, title: `${city(i)} (${iata(i)})`, 'aria-label': `${city(i)}${P.stampBy.has(i) ? '' : T(', sin sello', ', no stamp')}`, onClick: () => show(st.pick === i ? null : i) }, iata(i)))));
  }));

  drawBook('');
  const out = h('div', {}, h('div', { class: 'lb-pass-top' }, cover, info), host, inspector, h('h2', { class: 'lb-h2' }, T('Países', 'Countries')), index);
  if (st.pick) requestAnimationFrame(() => show(st.pick));
  return out;
}

// ── Vista ────────────────────────────────────────────────────────────────
export function mount(root, ctx) {
  const view = h('div', { class: 'view lb' });
  root.append(view);
  const st = { filter: 'all', year: null, sel: null, pick: null, page: 0 };
  let D = null, alive = true, loadErr = '';
  const body = h('div', { class: 'lb-body' });
  const tabsEl = h('div', { class: 'lb-tabs', role: 'tablist' });
  const TABS = [['resumen', T('Resumen', 'Summary')], ['vuelos', T('Vuelos', 'Flights')], ['pasaporte', T('Pasaporte', 'Passport')]];
  const lctx = { ...ctx, cleanup: [] };
  const ink = svg('svg', { width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' },
    svg('filter', { id: 'lb-ink', x: '-5%', y: '-5%', width: '110%', height: '110%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: 1.1, numOctaves: 2, seed: 4, result: 'n' }),
      svg('feColorMatrix', { in: 'n', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -10 7.7', result: 'm' }),
      svg('feComposite', { in: 'SourceGraphic', in2: 'm', operator: 'in' })));

  const go = (tab, pick) => {
    tabSel = tab; if (pick) st.pick = pick; paint();
    if (pick) requestAnimationFrame(() => body.querySelector(`.lb-dot[data-icao="${pick}"]`)?.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }));
  };
  function paintTabs() {
    clear(tabsEl);
    TABS.forEach(([k, l]) => tabsEl.append(h('button', { type: 'button', role: 'tab', class: `lb-tab${tabSel === k ? ' on' : ''}`, 'aria-selected': tabSel === k ? 'true' : 'false', onClick: () => { tabSel = k; paint(); } }, l)));
  }
  function paint() {
    killMaps(); lctx.cleanup.splice(0).forEach((f) => f());
    paintTabs(); clear(body);
    if (loadErr) { body.append(h('div', { class: 'lb-empty' }, h('h2', {}, T('No se pudo cargar tu logbook', 'Could not load your logbook')), h('p', { class: 'muted' }, loadErr), h('button', { class: 'btn', type: 'button', onClick: () => load(true) }, T('Reintentar', 'Retry')))); return; }
    if (!D) { body.append(h('div', { class: 'lb-loading' }, h('span', { class: 'spin' }), T('Abriendo tu logbook…', 'Opening your logbook…'))); return; }
    body.append(tabSel === 'vuelos' ? flightsTab(D, st, paint) : tabSel === 'pasaporte' ? passportTab(D, st, lctx) : summaryTab(D, ctx, go));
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
  return () => { alive = false; killMaps(); lctx.cleanup.splice(0).forEach((f) => f()); };
}
