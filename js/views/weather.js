// Weather: el METAR de tu ruta como una ventana al cielo a pantalla completa.
// El dibujo (nubes a su altura, visibilidad, lluvia, sol, viento) es el fondo y la información va dentro: aeropuertos, METAR,
// baldosas con viento, visibilidad, techo, temperatura, QNH y luz. Debajo, las pistas con su viento, los avisos, la altitud
// densidad, el viento por niveles de la ruta y, al final, el METAR y el TAF en texto.
import { h, icon, clear, svg, toast, icaoOk } from '../util.js';
import { panel, field, numInput, textInput, selectInput, empty, note, loading } from '../ui.js';
import { fetchAirportPos, fetchAirportElevFt } from '../wx.js';
import { parseMetar, decodeMetarRows, metarMs, flightCategory } from '../metar.js';
import { wxText, CAT_COLOR, zTime } from '../wxwords.js';
import { sunPos, sunTimes, dayPhase } from '../sun.js';
import { windComponents, runwayHeading, densityAlt, fmtNum } from '../calc.js';
import { fmtPressure, fmtDeg } from '../fmt.js';
import { loadFlightLive, atisRunwayInfo } from '../flightlive.js';
import { loadRunwayDb } from '../rwydb.js';
import { sameRwy } from '../atis.js';
import { getPick } from '../rwypick.js';
import { lang } from '../i18n.js';
import { skyScene, fmtFt } from './wx-sky.js';
import { windScope, runwayPairs } from './wx-wind.js';
import { routeWindGrid } from './wx-route.js';
import { xwLimit, xwState, tailState, phaseOf, condFromWx, windFlags, limitNotes, STATES, TAIL_MAX } from '../windlimits.js';

const T = (es, en) => (lang === 'en' ? en : es);
const EN = () => lang === 'en';
const ROLE = { dep: () => T('Salida', 'Departure'), arr: () => T('Llegada', 'Arrival'), alt: () => T('Alternativo', 'Alternate'), x: () => T('Otro', 'Other') };

const ageMin = (ms) => (ms ? Math.max(0, Math.round((Date.now() - ms) / 60000)) : null);
const ageTxt = (min) => (min === null ? '' : min < 90 ? T(`hace ${min} min`, `${min} min ago`) : T(`hace ${Math.floor(min / 60)} h ${min % 60} min`, `${Math.floor(min / 60)} h ${min % 60} min ago`));
const visTxt = (m) => (m === null || m === undefined ? '–' : m >= 9999 ? '≥ 10 km' : m >= 5000 ? `${fmtNum(m / 1000, 1)} km` : `${fmtNum(m)} m`);
const catBadge = (c) => h('span', { class: 'wk-cat', style: `--c:${CAT_COLOR[c] || CAT_COLOR.UNK}` }, c === 'UNK' ? 'N/D' : c);
const PHASE = { day: () => T('De día', 'Daylight'), golden: () => T('Sol bajo', 'Low sun'), civil: () => T('Crepúsculo', 'Twilight'), nautical: () => T('Casi de noche', 'Almost night'), night: () => T('De noche', 'Night') };

/** Componentes de viento sobre una pista (rumbo magnético aproximado por el número de pista). */
function compsFor(wind, ident) {
  const hdg = runwayHeading(ident);
  if (!wind || wind.vrb || wind.dir === null || hdg === null) return null;
  const st = windComponents(wind.dir, wind.spd, hdg), g = wind.gust ? windComponents(wind.dir, wind.gust, hdg) : null;
  return { head: st.head, cross: Math.abs(st.cross), side: st.side, gustCross: Math.abs(g ? g.cross : st.cross), gustHead: g ? g.head : st.head };
}
const compChips = (c, small = false, L = null) => {
  if (!c) return [h('span', { class: 'muted' }, '–')];
  const hd = Math.round(Math.abs(c.head)), tail = c.head < -0.5, xw = Math.round(c.cross), side = c.side === 'R' ? T('D', 'R') : T('I', 'L');
  const ts = tail ? tailState(hd) : 'ok', hc = tail ? (ts === 'ok' ? '' : ts) : 'ok', xs = L ? xwState(Math.round(c.gustCross), L) : 'ok', xc = xs === 'ok' ? '' : xs;
  return [h('span', { class: `rw-c ${hc}${small ? ' sm' : ''}` }, h('b', {}, tail ? 'T' : 'H'), String(hd)), h('span', { class: `rw-c ${xc}${small ? ' sm' : ''}` }, h('b', {}, side), String(xw))];
};

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view full wk' });
  const bg = h('div', { class: 'wk-bg idle' }), scroll = h('div', { class: 'wk-scroll' });
  view.append(bg, scroll);
  root.append(view);

  const st = { stations: [], sel: null, live: null, loading: true, busy: false, error: '', rwy: {}, cond: {}, elev: {}, pos: {}, extra: [], rdb: null, updated: 0, addText: '' };
  let alive = true, timer = null, raf = 0, sceneKey = '';
  const memo = new Map();
  const mParse = (raw) => { if (!raw) return null; if (!memo.has(raw)) memo.set(raw, parseMetar(raw)); return memo.get(raw); };
  let ui = {};

  // ── estaciones ───────────────────────────────────────────────────────────────────────────────────────────────────
  const flightStations = () => {
    const { flight } = store.get();
    const o = flight?.ofp, list = [];
    const add = (icao, role, a) => {
      icao = String(icao || '').toUpperCase();
      if (!icaoOk(icao) || list.find((s) => s.icao === icao)) return;
      list.push({ icao, role, name: a?.name || '', lat: a?.lat ?? null, lon: a?.lon ?? null, elevFt: a?.elevFt ?? null, planRwy: a?.rwy || '', planMetar: a?.metar || '', planTaf: a?.taf || '' });
    };
    add(flight?.dep?.icao, 'dep', o?.origin);
    add(flight?.arr?.icao, 'arr', o?.destination);
    add(o?.alternate?.icao, 'alt', o?.alternate);
    st.extra.forEach((e) => add(e, 'x', null));
    return list;
  };
  const cur = () => st.stations.find((s) => s.icao === st.sel) || null;
  /** Estado de pista para los límites de viento: el que elijas o, por defecto, mojada si el METAR trae precipitación. */
  const condOf = (s, c) => st.cond[s.icao] ?? condFromWx(c?.wx);
  const limOf = (s, c) => xwLimit(phaseOf(s.role), condOf(s, c));
  const posOf = (s) => (Number.isFinite(s.lat) && Number.isFinite(s.lon) ? { lat: s.lat, lon: s.lon } : st.pos[s.icao] || null);
  /** Elevación del aeropuerto (ft): de la base de datos de pistas; si no está, la del plan o la de la red. */
  const elevOf = (s) => {
    const ap = st.rdb?.[s.icao], sel = st.rwy[s.icao], r = ap && ((sel && Object.entries(ap).find(([id]) => sameRwy(id, sel))?.[1]) || Object.values(ap).find((x) => Number.isFinite(x.elev)));
    return Number.isFinite(r?.elev) ? Math.round(r.elev) : st.elev[s.icao] ?? s.elevFt ?? null;
  };
  const rawMetar = (s) => st.live?.metars?.[s.icao] || s.planMetar || '';
  const rawTaf = (s) => st.live?.tafs?.[s.icao] || s.planTaf || '';

  /** Tiempo ahora en la estación: solo el METAR. */
  function cond(s) {
    const m = mParse(rawMetar(s));
    if (!m) return null;
    return { obs: m.day ? metarMs(m.day, m.time) : null, wind: m.wind, vis_m: m.vis_m, clouds: m.clouds, wx: m.wx, ceiling_ft: m.ceiling_ft, cavok: m.cavok, category: m.category, temp: m.temp, dew: m.dew, qnh: m.qnh_hpa, m };
  }

  // ── carga ────────────────────────────────────────────────────────────────────────────────────────────────────────
  async function load(force = false) {
    st.stations = flightStations();
    if (!st.sel || !st.stations.find((s) => s.icao === st.sel)) st.sel = st.stations[0]?.icao || null;
    if (!st.stations.length) { st.loading = false; render(); return; }
    const first = !st.live;
    st.busy = true; st.error = '';
    if (first) { st.loading = true; render(); } else paintBar();
    try {
      st.live = await loadFlightLive(st.stations.map((s) => s.icao), force);
      if (!st.live.wxOk && !Object.keys(st.live.metars || {}).length && !st.stations.some((s) => s.planMetar)) st.error = T('No se pudo obtener la meteorología (¿sin conexión o bloqueo CORS?). Si tienes un proxy, configúralo en js/config.js.', 'Could not get the weather (offline or CORS blocked?). If you have a proxy, set it in js/config.js.');
      st.updated = Date.now();
    } catch { st.error = T('No se pudo obtener la meteorología.', 'Could not get the weather.'); }
    st.loading = false; st.busy = false;
    if (!alive) return;
    render();
    // posición y elevación de los aeropuertos que el plan no trae (los de la lista "otro")
    for (const s of st.stations) {
      if (!posOf(s)) fetchAirportPos(s.icao).then((p) => { if (p && alive) { st.pos[s.icao] = p; if (st.sel === s.icao) paintDyn(); } });
      if (elevOf(s) === null) fetchAirportElevFt(s.icao).then((e) => { if (e !== null && alive) { st.elev[s.icao] = e; if (st.sel === s.icao) paintDyn(); } });
    }
    if (!st.rdb) loadRunwayDb().then((d) => { if (d && alive) { st.rdb = d; paintRunway(); paintCards(); } }).catch(() => {});
  }

  // ── pistas del aeropuerto ────────────────────────────────────────────────────────────────────────────────────────
  function runwaysOf(s) {
    const db = st.rdb?.[s.icao];
    const net = st.live?.net?.[s.icao], info = net ? atisRunwayInfo(net, s.role === 'dep' ? 'dep' : 'arr') : null;
    const list = db ? Object.keys(db) : [...new Set([...(info?.list || []), s.planRwy].filter(Boolean))];
    list.sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
    return { list, atis: info?.list || [], atisCode: info?.code || '' };
  }
  const defaultRwy = (s, c) => {
    const flight = store.get().flight, { list, atis } = runwaysOf(s);
    const pick = flight ? getPick(flight, s.icao) : null;
    if (st.rwy[s.icao]) return st.rwy[s.icao];
    if (pick && list.some((r) => sameRwy(r, pick))) return pick;
    if (atis[0]) return atis[0];
    if (s.planRwy) return list.find((r) => sameRwy(r, s.planRwy)) || s.planRwy;
    if (c?.wind && !c.wind.vrb && list.length) return list.map((r) => [r, compsFor(c.wind, r)]).filter((x) => x[1]).sort((a, b) => b[1].head - a[1].head)[0]?.[0] || '';
    return '';
  };

  // ── barra de aeropuertos ─────────────────────────────────────────────────────────────────────────────────────────
  function removeStation(icao) {
    st.extra = st.extra.filter((x) => x !== icao);
    delete st.rwy[icao];
    st.stations = flightStations();
    if (st.sel === icao || !st.stations.find((s) => s.icao === st.sel)) st.sel = st.stations[0]?.icao || null;
    render();
  }
  function stationChip(s) {
    const m = mParse(rawMetar(s)), cat = m?.category || 'UNK', w = m?.wind, on = s.icao === st.sel;
    return h('div', { class: `wk-st${on ? ' on' : ''}`, style: `--c:${CAT_COLOR[cat]}` },
      h('button', { type: 'button', class: 'wk-st-m', 'aria-pressed': String(on), onClick: () => { st.sel = s.icao; render(); } },
        h('i', { class: 'wk-dot' }), h('b', {}, s.icao), h('small', {}, ROLE[s.role]()),
        m ? h('span', { class: 'wk-st-w' }, m.temp !== null ? `${m.temp}°` : '', w && !w.vrb && w.dir !== null && w.spd > 0 ? h('span', { class: 'wk-st-a', style: `transform:rotate(${(w.dir + 180) % 360}deg)` }, '↑') : '', w ? `${w.spd}` : '') : h('span', { class: 'muted' }, '–')),
      s.role === 'x' ? h('button', { type: 'button', class: 'wk-st-x', 'aria-label': T(`Quitar ${s.icao}`, `Remove ${s.icao}`), title: T('Quitar', 'Remove'), onClick: () => removeStation(s.icao) }, icon('close', 16)) : null);
  }
  function bar() {
    const addIn = textInput(st.addText, { upper: true, maxlength: 4, placeholder: 'ICAO', onInput: (e) => { st.addText = e.target.value; } });
    const add = () => {
      const v = addIn.value.trim().toUpperCase();
      if (!icaoOk(v)) { toast(T('Escribe un código ICAO de 4 letras', 'Type a 4-letter ICAO code'), 'error'); return; }
      if (!st.extra.includes(v) && !st.stations.find((s) => s.icao === v)) st.extra.push(v);
      st.sel = v; st.addText = ''; load(true);
    };
    addIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    ui.refresh = h('button', { class: `btn icon${st.busy ? ' spin-btn' : ''}`, type: 'button', 'aria-label': T('Actualizar meteorología', 'Refresh weather'), onClick: () => load(true) }, icon('refresh', 20));
    return h('div', { class: 'wk-bar' },
      h('div', { class: 'wk-sts' }, ...st.stations.map(stationChip)),
      h('div', { class: 'wk-add' }, h('div', { class: 'wk-icao' }, addIn), h('button', { class: 'btn', type: 'button', onClick: add }, icon('plus', 18), T('Añadir', 'Add')), ui.refresh,
        h('small', { class: 'muted wk-upd' }, st.updated ? `${T('Actualizado', 'Updated')} ${zTime(st.updated)}` : '')));
  }
  function paintBar() { if (ui.refresh) ui.refresh.classList.toggle('spin-btn', st.busy); }

  const sunAt = (s) => { const p = posOf(s); return p ? { ...sunPos(p.lat, p.lon, Date.now()), p } : null; };

  // ── piezas de la primera pantalla ────────────────────────────────────────────────────────────────────────────────
  /** Por qué es esa categoría: qué la limita, el techo o la visibilidad. */
  function catWhy(c) {
    if (!c.category || c.category === 'VFR' || c.category === 'UNK') return '';
    const rank = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3 }, byCeil = flightCategory(99999, c.ceiling_ft ?? null), byVis = flightCategory(c.vis_m, null);
    const parts = [];
    if (rank[byCeil] >= rank[c.category] && c.ceiling_ft !== null && c.ceiling_ft !== undefined) parts.push(T(`el techo (${fmtFt(c.ceiling_ft)} ft)`, `the ceiling (${fmtFt(c.ceiling_ft)} ft)`));
    if (rank[byVis] >= rank[c.category]) parts.push(T(`la visibilidad (${visTxt(c.vis_m)})`, `the visibility (${visTxt(c.vis_m)})`));
    return parts.length ? `${c.category} ${T('por', 'because of')} ${parts.join(T(' y ', ' and '))}` : '';
  }
  function idBlock(s, c) {
    const age = c.obs ? ageMin(c.obs) : null, why = catWhy(c);
    return h('header', { class: 'wk-id' },
      h('div', { class: 'wk-id-main' }, h('b', {}, s.icao), catBadge(c.category)),
      why ? h('strong', { class: 'wk-why', style: `--c:${CAT_COLOR[c.category] || CAT_COLOR.UNK}` }, why) : null,
      h('small', {}, [s.name, ROLE[s.role]()].filter(Boolean).join(' · ')),
      h('span', { class: 'wk-mode' }, 'METAR', c.obs ? h('b', {}, zTime(c.obs)) : null, age !== null ? h('em', {}, ageTxt(age)) : null));
  }

  function tiles(s, c) {
    const sun = sunAt(s), p = posOf(s), now = Date.now();
    const w = c.wind, low = (c.clouds || []).filter((x) => x.base_ft !== null).sort((a, b) => a.base_ft - b.base_ft);
    const dayT = p ? sunTimes(p.lat, p.lon, now) : null;
    const tile = (cls, label, big, sub, extra) => h('div', { class: `wk-tile ${cls}` }, h('small', {}, label), h('b', {}, big), sub ? h('em', {}, sub) : null, extra || null);
    const compass = w && !w.vrb && w.dir !== null ? svg('svg', { class: 'wk-tile-ic', viewBox: '-20 -20 40 40' }, svg('circle', { r: 17, fill: 'none', stroke: 'var(--line)', 'stroke-width': 2 }), svg('text', { y: -9, 'text-anchor': 'middle', class: 'wk-ro-cd', style: 'font-size:7px' }, 'N'), svg('g', { transform: `rotate(${(w.dir + 180) % 360})` }, svg('path', { d: 'M0 -12 L5 5 L0 2 L-5 5 Z', fill: 'var(--accent)' }))) : null;
    const wxWords = (c.wx || []).map((x) => wxText(x, EN())).join(', ');
    const wnote = [w?.gust ? T(`Rachas ${w.gust} kt`, `Gusts ${w.gust} kt`) : null, w?.variable ? T(`Variable ${w.variable[0]}°–${w.variable[1]}°`, `Varying ${w.variable[0]}°–${w.variable[1]}°`) : null].filter(Boolean).join(' · ');
    const spread = c.temp !== null && c.temp !== undefined && c.dew !== null && c.dew !== undefined ? c.temp - c.dew : null;
    const lightTxt = dayT ? [dayT.sunrise ? `${T('Sale', 'Rise')} ${zTime(dayT.sunrise)}` : null, dayT.sunset ? `${T('Se pone', 'Set')} ${zTime(dayT.sunset)}` : null].filter(Boolean).join(' · ') : '';
    const vis = c.vis_m ?? 9999, vp = Math.sqrt(Math.min(vis, 10000) / 10000) * 100, vcol = vis < 1500 ? 'bad' : vis < 5000 ? 'warn' : 'ok';
    const vgauge = h('span', { class: 'wk-vg', 'aria-hidden': 'true' }, h('i', { class: vcol, style: `width:${vp.toFixed(1)}%` }));
    return h('div', { class: 'wk-tiles' },
      h('div', { class: 'wk-tile wind' }, compass, h('div', {}, h('small', {}, T('Viento', 'Wind')), w && !w.vrb && !w.spd ? h('b', {}, T('Calma', 'Calm')) : h('b', {}, w ? (w.vrb ? T('Variable', 'Variable') : fmtDeg(w.dir)) : '–', w ? h('span', { class: 'wk-u' }, ` / ${w.spd} kt`) : null), wnote ? h('em', {}, wnote) : null)),
      tile('vis', T('Visibilidad', 'Visibility'), visTxt(c.vis_m), wxWords || (c.cavok ? 'CAVOK' : null), vgauge),
      tile('cld', T('Techo', 'Ceiling'), c.ceiling_ft ? `${fmtFt(c.ceiling_ft)} ft` : T('Sin techo', 'No ceiling'), low.length ? low.map((x) => `${x.cover}${x.type ? ` ${x.type}` : ''} ${fmtFt(x.base_ft)}`).join(' · ') : (c.cavok ? 'CAVOK' : T('Cielo despejado', 'Clear sky'))),
      tile('tmp', T('Temp. / rocío', 'Temp. / dew point'), c.temp !== null && c.temp !== undefined ? `${c.temp}° / ${c.dew ?? '–'}°` : '–', spread !== null ? T(`Diferencia ${spread}°`, `Spread ${spread}°`) : null),
      tile('qnh', 'QNH', c.qnh !== null && c.qnh !== undefined ? fmtPressure(c.qnh) : '–', c.qnh ? `${fmtNum((c.qnh / 33.8639), 2)} inHg · ${c.qnh} hPa` : null),
      tile('sun', T('Luz', 'Light'), sun ? PHASE[dayPhase(sun.alt)]() : '–', lightTxt || (p ? '' : T('Sin posición del aeropuerto', 'Airport position unknown'))));
  }

  /** Avisos: lo que conviene mirar con este METAR (y con la pista elegida), cada uno con su porqué. */
  function flags(s, c, rwy) {
    const out = [], add = (sev, text, why) => out.push({ sev, text, why });
    const vis = c.vis_m;
    if (vis !== null && vis !== undefined) {
      if (vis < 1600) add('bad', T(`Visibilidad muy baja: ${visTxt(vis)}`, `Very low visibility: ${visTxt(vis)}`), T('Casi no ves nada fuera: despegar y aproximar es muy complicado.', 'You can hardly see outside: taking off and approaching is very hard.'));
      else if (vis < 4800) add('warn', T(`Visibilidad reducida: ${visTxt(vis)}`, `Reduced visibility: ${visTxt(vis)}`), T('Menos referencias visuales: la aproximación pide más atención.', 'Fewer visual references: the approach needs more attention.'));
    }
    if (c.ceiling_ft !== null && c.ceiling_ft !== undefined) {
      if (c.ceiling_ft < 500) add('bad', T(`Techo muy bajo: ${fmtFt(c.ceiling_ft)} ft`, `Very low ceiling: ${fmtFt(c.ceiling_ft)} ft`), T('Las nubes casi tocan el suelo: apenas ves la pista antes de tocar.', 'The clouds almost touch the ground: you barely see the runway before touchdown.'));
      else if (c.ceiling_ft < 1000) add('warn', T(`Techo bajo: ${fmtFt(c.ceiling_ft)} ft`, `Low ceiling: ${fmtFt(c.ceiling_ft)} ft`), T('Ves la pista muy tarde bajo las nubes: poco margen para aterrizar.', 'You break out of the cloud late on approach: little time to see the runway.'));
    }
    const wx = c.wx || [];
    if (wx.some((x) => /TS/.test(x))) add('bad', T('Tormenta en el aeropuerto', 'Thunderstorm at the airport'), T('Rayos, turbulencia fuerte y cizalladura posibles. Evita la zona.', 'Lightning, severe turbulence and wind shear possible. Avoid the area.'));
    else if ((c.clouds || []).some((x) => x.type === 'CB')) add('warn', T('Cumulonimbos (CB) en la zona', 'Cumulonimbus (CB) around'), T('Torres de tormenta cerca: turbulencia y rachas posibles.', 'Storm towers nearby: turbulence and gusts possible.'));
    if (wx.some((x) => /FZ/.test(x))) add('bad', T('Precipitación o niebla engelante', 'Freezing precipitation or fog'), T('Riesgo de hielo en el avión y en la pista.', 'Risk of ice on the aircraft and on the runway.'));
    if (wx.some((x) => /^\+/.test(x) && /RA|SN|GR/.test(x))) add('warn', T('Precipitación fuerte', 'Heavy precipitation'), T('Menos visibilidad y peor frenada.', 'Less visibility and poorer braking.'));
    if (wx.some((x) => /SN|GR|GS|PL|SG/.test(x))) add('warn', T('Nieve o granizo: pista posiblemente contaminada', 'Snow or hail: runway possibly contaminated'), T('Comprueba la pista y calcula bien la frenada.', 'Check the runway condition and the braking distance.'));
    const w = c.wind;
    if (w && w.spd >= 25) add('warn', T(`Viento fuerte: ${w.spd} kt`, `Strong wind: ${w.spd} kt`), T('Más carga de trabajo en el control del avión.', 'More workload to control the aircraft.'));
    if (w?.gust && w.gust - w.spd >= 10) add('warn', T(`Rachas hasta ${w.gust} kt`, `Gusts up to ${w.gust} kt`), T('La velocidad del viento cambia de golpe: vigila la velocidad de aproximación.', 'The wind speed changes suddenly: watch your approach speed.'));
    const k = rwy ? compsFor(w, rwy) : null;
    if (k) out.push(...windFlags(T, { phase: phaseOf(s.role), cond: condOf(s, c), rwy, xw: Math.round(k.gustCross), tail: Math.round(-k.head), vis }));
    if (c.temp !== null && c.temp !== undefined && c.dew !== null && c.dew !== undefined) {
      const sp = c.temp - c.dew;
      if (sp <= 2 && c.temp <= 15 && !wx.some((x) => /FG|BR/.test(x))) add('warn', T(`Temperatura y rocío casi iguales (${sp}°): riesgo de niebla o nubes bajas`, `Temperature and dew point almost equal (${sp}°): fog or low cloud risk`), T('Con esa diferencia la niebla se forma rápido.', 'With that spread, fog forms quickly.'));
      if (c.temp <= 3 && (sp <= 3 || wx.length)) add('warn', T(`Cerca de 0 °C con humedad: posible hielo en tierra (${c.temp}°)`, `Near 0 °C with moisture: possible ground icing (${c.temp}°)`), T('Plantéate el deshielo antes de despegar.', 'Consider de-icing before takeoff.'));
    }
    if (!out.length) out.push({ sev: 'ok', text: T('Sin avisos: condiciones tranquilas', 'No warnings: calm conditions') });
    return out;
  }
  const flagsCard = (list) => panel(T('Avisos', 'Warnings'), h('div', { class: 'wk-flags' }, ...list.map((f) => h('div', { class: `wk-flag ${f.sev}` }, h('i', {}, f.sev === 'ok' ? '✓' : '!'), h('span', {}, f.text, f.why ? h('em', {}, f.why) : null)))));

  /** Lo grave, a la vista dentro de la pantalla: lo peor primero y su porqué. */
  function paintHud() {
    const s = cur(), c = ui.c; if (!s || !c || !ui.alerts) return;
    const list = flags(s, c, defaultRwy(s, c)).filter((f) => f.sev === 'bad' || f.sev === 'warn').sort((a, b) => (a.sev === 'bad' ? 0 : 1) - (b.sev === 'bad' ? 0 : 1));
    clear(ui.alerts);
    const max = window.innerWidth < 640 ? 2 : 3;
    ui.alerts.append(...list.slice(0, max).map((f) => h('div', { class: `wk-alert ${f.sev}`, role: 'alert' }, h('i', {}, '!'), h('div', {}, h('b', {}, f.text), f.why ? h('small', {}, f.why) : null))));
    if (list.length > max) ui.alerts.append(h('div', { class: 'wk-more' }, T(`+${list.length - max} más en Avisos`, `+${list.length - max} more in Warnings`)));
    bg.dataset.sev = list.some((f) => f.sev === 'bad') ? 'bad' : list.length ? 'warn' : '';
    schedScene();
  }

  // ── pista y viento ───────────────────────────────────────────────────────────────────────────────────────────────
  function runwayCard(s, c) {
    const { list, atis } = runwaysOf(s), flight = store.get().flight;
    const pick = flight ? getPick(flight, s.icao) : null;
    const sel = defaultRwy(s, c);
    ui.sel = sel;
    // la cabecera con más viento de cara es la "mejor" por viento (solo con viento firme)
    let best = null;
    if (c.wind && !c.wind.vrb && c.wind.spd >= 3) for (const r of list) { const k = compsFor(c.wind, r); if (k && (!best || k.head - best.k.head > 0.5 || (Math.abs(k.head - best.k.head) <= 0.5 && k.cross < best.k.cross))) best = { r, k }; }
    const end = (r) => {
      const on = sameRwy(r, sel);
      return h('button', { type: 'button', class: `wk-end${on ? ' on' : ''}`, 'aria-pressed': String(on), onClick: () => { st.rwy[s.icao] = r; paintRunway(); } },
        h('b', {}, r), ...compChips(compsFor(c.wind, r), true, limOf(s, c)),
        h('span', { class: 'wk-rwy-t' }, ...[atis.some((a) => sameRwy(a, r)) ? 'ATIS' : null, s.planRwy && sameRwy(s.planRwy, r) ? 'PLAN' : null, pick && sameRwy(pick, r) ? T('ELEGIDA', 'MY PICK') : null, best && best.r === r ? T('MEJOR VIENTO', 'BEST WIND') : null].filter(Boolean).map((x) => h('i', {}, x))));
    };
    const pairs = runwayPairs(list).map((p) => h('div', { class: `wk-pair${p.length === 1 ? ' one' : ''}` }, end(p[0]), p[1] ? end(p[1]) : null));
    ui.scopeBox = h('div', { class: 'wk-scopebox' });
    ui.ins = h('div', { class: 'wk-ins' });
    const condIn = selectInput(STATES, condOf(s, c), (e) => { st.cond[s.icao] = e.target.value; paintLimit(); });
    ui.lims = h('div', { class: 'wk-lims' });
    const typed = h('div', { class: 'muted' }, T('No hay pistas de este aeropuerto en la base de datos: escribe una.', 'No runways for this airport in the database: type one.'), ' ',
      textInput(st.rwy[s.icao] || '', { upper: true, maxlength: 3, placeholder: '32L', onInput: (e) => { st.rwy[s.icao] = e.target.value.toUpperCase(); paintScopeIns(); paintFlags(); } }));
    const card = panel(T('Pista y viento', 'Runway and wind'), h('div', { class: 'wk-rwgrid' },
      ui.scopeBox,
      h('div', { class: 'stack' },
        list.length ? h('div', { class: 'wk-pairs' }, ...pairs) : typed,
        ui.ins,
        h('div', { class: 'fields' }, field(T('Estado de pista (límites de viento)', 'Runway state (wind limits)'), condIn)),
        ui.lims,
        h('details', { class: 'wx-det wk-lim-notes' }, h('summary', {}, T('Límites de viento del OM-B', 'OM-B wind limits')), h('ul', {}, ...limitNotes(T).map((x) => h('li', {}, x)))))));
    queueMicrotask(() => { paintLims(); paintScopeIns(); });
    return card;
  }
  function paintScopeIns() {
    const s = cur(), c = ui.c; if (!s || !c || !ui.scopeBox) return;
    const { list } = runwaysOf(s), sel = defaultRwy(s, c);
    ui.sel = sel;
    clear(ui.scopeBox); ui.scopeBox.append(windScope({ wind: c.wind, runways: list.length ? list : sel ? [sel] : [], sel, lim: limOf(s, c), T }));
    paintIns();
  }
  function paintIns() {
    const s = cur(), c = ui.c, sel = ui.sel; if (!s || !c || !ui.ins) return;
    clear(ui.ins);
    const k = sel ? compsFor(c.wind, sel) : null, L = limOf(s, c);
    if (!k) {
      ui.ins.append(h('div', { class: 'muted' }, c.wind?.vrb ? T('Viento variable: no se calculan componentes.', 'Variable wind: no components calculated.') : sel ? T('Sin viento.', 'No wind.') : T('Elige una pista para ver los componentes.', 'Pick a runway to see the components.')));
      return;
    }
    const tail = k.head < -0.5, xw = Math.round(k.gustCross), state = xwState(xw, L), tl = Math.round(-k.head);
    const max = Math.max(L.top * 1.25, k.gustCross * 1.15, 20), pc = (v) => `${Math.min(100, (v / max) * 100).toFixed(1)}%`;
    const tick = (v, cls, txt) => h('i', { class: `wk-g-lim ${cls}`, style: `left:${pc(v)}` }, txt ? h('em', {}, txt) : null);
    ui.ins.append(
      h('div', { class: `wk-in-card ${tail ? (tailState(tl) === 'bad' ? 'bad' : 'warn') : 'ok'}` }, h('small', {}, tail ? T('Viento de cola', 'Tailwind') : T('Viento de cara', 'Headwind')),
        h('b', {}, h('span', { class: 'wk-arr', 'aria-hidden': 'true' }, tail ? '↑' : '↓'), fmtNum(Math.abs(Math.round(k.head))), h('em', {}, 'kt')),
        tail ? h('small', {}, T(`Máximo ${TAIL_MAX} kt`, `Maximum ${TAIL_MAX} kt`)) : null),
      h('div', { class: `wk-in-card ${state}` }, h('small', {}, `${T('Cruzado', 'Crosswind')} ${k.side === 'R' ? T('derecha', 'right') : T('izquierda', 'left')}${c.wind?.gust ? T(' (racha)', ' (gust)') : ''}`),
        h('b', {}, fmtNum(xw), h('em', {}, 'kt')),
        h('div', { class: 'wk-gauge' }, h('i', { class: `wk-g-fill ${state}`, style: `width:${pc(k.cross)}` }), k.gustCross > k.cross + 0.5 ? h('i', { class: 'wk-g-gust', style: `left:${pc(k.cross)};width:${(Math.min(100, (k.gustCross / max) * 100) - Math.min(100, (k.cross / max) * 100)).toFixed(1)}%` }) : null,
          L.nil ? null : tick(L.lim, '', T(`límite ${L.lim}`, `limit ${L.lim}`)), L.ext ? tick(L.ext, 'ext', T(`hasta ${L.ext}`, `up to ${L.ext}`)) : null),
        L.nil ? h('small', { class: 'wk-nil' }, T('NIL: viento cruzado no permitido', 'NIL: crosswind not allowed')) : null));
  }
  /** Los límites de la pista elegida, de un vistazo: despegue, aterrizaje y cola. */
  function paintLims() {
    const s = cur(), c = ui.c; if (!s || !c || !ui.lims) return;
    clear(ui.lims);
    const cond = condOf(s, c), ph = phaseOf(s.role), lv = (L) => (L.nil ? T('No permitido', 'Not allowed') : L.ext ? `${L.lim} / ${L.ext} kt` : `${L.lim} kt`);
    const chip = (id, label, L) => h('span', { class: `wk-lim${ph === id || ph === 'min' ? ' on' : ''}` }, h('small', {}, label), h('b', {}, lv(L)));
    ui.lims.append(chip('to', T('Cruzado en despegue', 'Takeoff crosswind'), xwLimit('to', cond)), chip('ldg', T('Cruzado en aterrizaje', 'Landing crosswind'), xwLimit('ldg', cond)),
      h('span', { class: 'wk-lim on' }, h('small', {}, T('Cola máxima', 'Maximum tailwind')), h('b', {}, `${TAIL_MAX} kt`)));
  }
  const paintLimit = () => { paintLims(); paintScopeIns(); paintFlags(); };

  function densityCard(s, c) {
    const out = h('div', { class: 'stack' });
    const el = elevOf(s), temp = c.temp, qnh = c.qnh;
    if (el !== null && el !== undefined && qnh !== null && qnh !== undefined && temp !== null && temp !== undefined) {
      const d = densityAlt(el, qnh, temp), diff = d.da - el, good = diff < -300, bad = diff > 300;
      out.append(h('div', { class: 'wk-bigs' }, bigNum(T('Elevación', 'Elevation'), fmtNum(el), 'ft'), bigNum(T('Altitud de presión', 'Pressure altitude'), fmtNum(d.pa), 'ft'), bigNum(T('Altitud densidad', 'Density altitude'), fmtNum(d.da), 'ft', bad && diff > 2000 ? 'bad' : bad ? 'warn' : good ? 'ok' : ''), bigNum(T('Desviación ISA', 'ISA deviation'), `${d.dev >= 0 ? '+' : ''}${fmtNum(d.dev, 0)}`, '°C')),
        h('p', { class: `wk-da ${good ? 'ok' : bad ? 'warn' : ''}` }, good
          ? T(`La altitud densidad (${fmtNum(d.da)} ft) es menor que la elevación (${fmtNum(el)} ft): el aire es más denso que el estándar y la performance será mejor, con menos pista y más ascenso.`, `Density altitude (${fmtNum(d.da)} ft) is lower than the elevation (${fmtNum(el)} ft): the air is denser than standard and performance will be better, with a shorter run and a better climb.`)
          : bad ? T(`La altitud densidad (${fmtNum(d.da)} ft) es mayor que la elevación (${fmtNum(el)} ft): el aire es menos denso y la performance será peor, con más pista y menos ascenso.`, `Density altitude (${fmtNum(d.da)} ft) is higher than the elevation (${fmtNum(el)} ft): the air is thinner and performance will be worse, with a longer run and a poorer climb.`)
            : T('La altitud densidad es casi igual a la elevación: performance como la estándar.', 'Density altitude is close to the elevation: standard performance.')));
    } else out.append(h('div', { class: 'muted' }, el === null || el === undefined ? T('No hay elevación de este aeropuerto en la base de datos.', 'No elevation for this airport in the database.') : T('Falta temperatura o QNH.', 'Temperature or QNH missing.')));
    return panel(T('Altitud densidad', 'Density altitude'), out);
  }
  const bigNum = (label, value, unit, cls = '') => h('div', { class: `wk-in-card ${cls}` }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));

  /** METAR en texto y, más abajo, el TAF tal cual llega (solo texto). */
  function details(s) {
    const rawM = rawMetar(s), rawT = rawTaf(s), kids = [];
    if (rawM) kids.push(h('details', { class: 'wx-det wk-det', open: true }, h('summary', {}, 'METAR'), h('div', { class: 'stack' }, h('div', { class: 'raw' }, rawM), h('div', { class: 'wx-dec' }, ...decodeMetarRows(rawM, EN()).map(([k, v]) => h('div', { class: 'wx-dr' }, h('code', {}, k), h('span', {}, v)))))));
    if (s.planMetar && st.live?.metars?.[s.icao] && s.planMetar !== st.live.metars[s.icao]) kids.push(h('details', { class: 'wx-det wk-det' }, h('summary', {}, T('METAR del plan de SimBrief', 'METAR in the SimBrief plan')), h('div', { class: 'raw' }, s.planMetar)));
    if (rawT) kids.push(h('details', { class: 'wx-det wk-det' }, h('summary', {}, 'TAF'), h('div', { class: 'raw' }, rawT)));
    return kids.length ? panel(T('METAR y TAF en bruto', 'Raw METAR and TAF'), h('div', { class: 'stack' }, ...kids)) : null;
  }

  function routeBlock() {
    const flight = store.get().flight;
    if (!flight?.ofp) return null;
    const g = routeWindGrid(flight, { T, narrow: window.innerWidth < 640 });
    if (!g) return null;
    return panel(T('Viento en ruta', 'Wind along the route'), h('div', { class: 'stack' }, h('p', { class: 'wk-hint' }, T('Cada celda es el viento de cola (verde) o de cara (naranja) que habría en ese punto y nivel. La línea blanca es el perfil que vuela tu plan.', 'Each cell is the tailwind (green) or headwind (orange) you would get at that point and level. The white line is the profile your plan flies.')), g.el, g.legend, g.read));
  }

  // ── pintado ──────────────────────────────────────────────────────────────────────────────────────────────────────
  function fit() { if (ui.screen) ui.screen.style.minHeight = `${scroll.clientHeight}px`; }
  /** El fondo: la escena del tamaño de la pantalla, con la zona de arriba (aeropuertos) y la de abajo (baldosas) reservadas. */
  function paintScene() {
    const s = cur(), c = ui.c;
    if (!s || !c || !ui.tiles || !ui.hud) { clear(bg); bg.className = 'wk-bg idle'; sceneKey = ''; return; }
    const W = Math.round(bg.clientWidth), H = Math.round(bg.clientHeight);
    if (!W || !H) return;
    const r0 = bg.getBoundingClientRect(), top = Math.round(clamp01(ui.hud.getBoundingClientRect().bottom - r0.top + 16, 110, H * 0.5));
    const ground = isNarrow() ? 150 : Math.round(clamp01(H - (ui.tiles.getBoundingClientRect().top - r0.top) + 66, 130, H * 0.55));
    const sun = sunAt(s), key = `${s.icao}|${W}|${H}|${top}|${ground}|${lang}|${Math.round((sun?.alt ?? 99) * 2)}|${JSON.stringify([c.wind, c.vis_m, c.clouds, c.wx, c.ceiling_ft])}`;
    if (key === sceneKey) return;
    sceneKey = key;
    bg.className = 'wk-bg';
    bg.replaceChildren(skyScene({ cond: c, sun, W, H, seed: s.icao, T, narrow: W < 640, top, ground, lang }));
  }
  const isNarrow = () => window.innerWidth < 640;
  const clamp01 = (x, a, b) => Math.max(a, Math.min(b, x));
  const schedScene = () => { if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = 0; fit(); paintScene(); }); };
  function paintTiles() { const s = cur(); if (!s || !ui.tiles || !ui.c) return; clear(ui.tiles); ui.tiles.append(tiles(s, ui.c)); }
  function paintCards() {
    const s = cur(), c = ui.c; if (!s || !c || !ui.cards) return;
    clear(ui.cards);
    ui.rw = h('div'); ui.flagsBox = h('div');
    ui.cards.append(ui.rw, h('div', { class: 'wk-two' }, ui.flagsBox, densityCard(s, c)));
    paintRunway();
  }
  function paintRunway() {
    const s = cur(), c = ui.c; if (!s || !c || !ui.rw) return;
    clear(ui.rw); ui.rw.append(runwayCard(s, c));
    paintFlags();
  }
  function paintFlags() { const s = cur(), c = ui.c; if (!s || !c || !ui.flagsBox) return; clear(ui.flagsBox); ui.flagsBox.append(flagsCard(flags(s, c, defaultRwy(s, c)))); paintHud(); }
  function paintDyn() { paintTiles(); paintCards(); schedScene(); }

  function render() {
    const keep = scroll.scrollTop;
    clear(scroll);
    ui = {};
    ui.screen = h('div', { class: 'wk-screen' });
    const inner = h('div', { class: 'wk-in' }, ui.screen);
    ui.screen.append(bar());
    if (st.error) ui.screen.append(note(st.error, 'warn'));
    scroll.append(inner);
    const finish = () => { fit(); scroll.scrollTop = keep; schedScene(); };
    if (st.loading) { ui.screen.append(loading(T('Descargando METAR y TAF…', 'Downloading METAR and TAF…'))); finish(); return; }
    const s = cur();
    if (!s) { ui.screen.append(panel('', empty(T('Elige un aeropuerto', 'Pick an airport'), T('Carga un vuelo o escribe un código ICAO arriba para ver su tiempo.', 'Load a flight or type an ICAO code above to see its weather.')))); finish(); return; }
    const c = cond(s);
    ui.c = c;
    const rest = h('div', { class: 'wk-rest stack' });
    if (!c) {
      ui.screen.append(panel('', empty(`${T('Sin METAR de', 'No METAR for')} ${s.icao}`, T('Este aeropuerto no publica METAR o la fuente no lo devuelve ahora mismo.', 'This airport does not publish a METAR or the source is not returning it right now.'))));
    } else {
      ui.id = idBlock(s, c); ui.alerts = h('div', { class: 'wk-alerts' }); ui.hud = h('div', { class: 'wk-hud' }, ui.id, ui.alerts); ui.tiles = h('div', { class: 'wk-tiles-wrap' }); ui.cards = h('div', { class: 'stack' });
      ui.screen.append(ui.hud, h('div', { class: 'wk-sp' }));
      // en pantallas estrechas las baldosas van justo debajo del cielo, no encima: el cielo necesita sitio
      if (isNarrow()) inner.append(ui.tiles); else ui.screen.append(ui.tiles);
      rest.append(ui.cards);
    }
    const rb = routeBlock(); if (rb) rest.append(rb);
    const d = details(s); if (d) rest.append(d);
    if (rest.childNodes.length) inner.append(rest);
    if (c) { paintTiles(); paintCards(); }
    finish();
  }

  const ro = new ResizeObserver(() => schedScene());
  ro.observe(scroll);

  load();
  timer = setInterval(() => load(true), 5 * 60_000);
  const off = store.subscribe((_s, keys) => { if (keys.includes('settings') || keys.includes('flight')) load(); });
  return () => { alive = false; clearInterval(timer); off(); ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
}
