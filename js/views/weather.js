// Weather: el tiempo de tu ruta como una ventana al cielo.
// Un dibujo hecho con el METAR (nubes a su altura, visibilidad, lluvia, sol, viento), una cinta con el TAF que se arrastra
// para ver el cielo a tu hora de llegada, las pistas con su viento, los avisos y el viento por niveles a lo largo de la ruta.
import { h, icon, clear, svg, toast, icaoOk } from '../util.js';
import { panel, field, numInput, textInput, empty, note, loading, result } from '../ui.js';
import { fetchAirportPos, fetchAirportElevFt } from '../wx.js';
import { parseMetar, decodeMetarRows, metarMs } from '../metar.js';
import { parseTaf, effectiveAt, wxText, coverWord } from '../taf.js';
import { sunPos, sunTimes, dayPhase } from '../sun.js';
import { windComponents, runwayHeading, densityAlt, fmtNum } from '../calc.js';
import { fmtPressure, fmtDeg } from '../fmt.js';
import { loadFlightLive, atisRunwayInfo } from '../flightlive.js';
import { loadRunwayDb } from '../rwydb.js';
import { sameRwy } from '../atis.js';
import { getPick } from '../rwypick.js';
import { lang } from '../i18n.js';
import { skyScene, fmtFt } from './wx-sky.js';
import { forecastRibbon, ribbonLegend, zTime, CAT_COLOR } from './wx-ribbon.js';
import { routeWindGrid } from './wx-route.js';

const T = (es, en) => (lang === 'en' ? en : es);
const EN = () => lang === 'en';
const ROLE = { dep: () => T('Salida', 'Departure'), arr: () => T('Llegada', 'Arrival'), alt: () => T('Alternativo', 'Alternate'), x: () => T('Otro', 'Other') };
const HOUR = 3600e3;

const ageMin = (ms) => (ms ? Math.max(0, Math.round((Date.now() - ms) / 60000)) : null);
const ageTxt = (min) => (min === null ? '' : min < 90 ? T(`hace ${min} min`, `${min} min ago`) : T(`hace ${Math.floor(min / 60)} h ${min % 60} min`, `${Math.floor(min / 60)} h ${min % 60} min ago`));
const visTxt = (m) => (m === null || m === undefined ? '–' : m >= 9999 ? '≥ 10 km' : m >= 5000 ? `${fmtNum(m / 1000, 1)} km` : `${fmtNum(m)} m`);
const windTxt = (w) => (!w ? '–' : w.vrb ? T(`Variable ${w.spd} kt`, `Variable ${w.spd} kt`) : `${fmtDeg(w.dir)} / ${w.spd} kt${w.gust ? ` G${w.gust}` : ''}`);
const catBadge = (c) => h('span', { class: 'wk-cat', style: `--c:${CAT_COLOR[c] || CAT_COLOR.UNK}` }, c === 'UNK' ? 'N/D' : c);
const PHASE = { day: () => T('De día', 'Daylight'), golden: () => T('Sol bajo', 'Low sun'), civil: () => T('Crepúsculo', 'Twilight'), nautical: () => T('Casi de noche', 'Almost night'), night: () => T('De noche', 'Night') };

/** Componentes de viento sobre una pista (rumbo magnético aproximado por el número de pista). */
function compsFor(wind, ident) {
  const hdg = runwayHeading(ident);
  if (!wind || wind.vrb || wind.dir === null || hdg === null) return null;
  const st = windComponents(wind.dir, wind.spd, hdg), g = wind.gust ? windComponents(wind.dir, wind.gust, hdg) : null;
  return { head: st.head, cross: Math.abs(st.cross), side: st.side, gustCross: Math.abs(g ? g.cross : st.cross), gustHead: g ? g.head : st.head };
}
const compChips = (c, small = false) => {
  if (!c) return [h('span', { class: 'muted' }, '–')];
  const hd = Math.round(Math.abs(c.head)), tail = c.head < -0.5, xw = Math.round(c.cross), side = c.side === 'R' ? T('D', 'R') : T('I', 'L');
  const hc = tail ? (hd >= 10 ? 'bad' : hd > 2 ? 'warn' : '') : 'ok', xc = c.gustCross > 25 ? 'bad' : c.gustCross > 15 ? 'warn' : '';
  return [h('span', { class: `rw-c ${hc}${small ? ' sm' : ''}` }, h('b', {}, tail ? 'T' : 'H'), String(hd)), h('span', { class: `rw-c ${xc}${small ? ' sm' : ''}` }, h('b', {}, side), String(xw))];
};

/** Rosa pequeña: pistas, viento (flecha), ráfagas y variación. */
function miniRose(wind, runways, sel) {
  const S = 190, c = S / 2, R = 78, pt = (deg, r) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)];
  const g = [svg('circle', { cx: c, cy: c, r: R, class: 'wk-ro-ring' })];
  for (let d = 0; d < 360; d += 10) { const k = d % 90 === 0 ? 10 : d % 30 === 0 ? 7 : 4, [x1, y1] = pt(d, R), [x2, y2] = pt(d, R - k); g.push(svg('line', { x1, y1, x2, y2, class: d % 90 === 0 ? 'wk-ro-tk maj' : 'wk-ro-tk' })); }
  ['N', 'E', 'S', 'W'].forEach((t, i) => { const [x, y] = pt(i * 90, R + 12); g.push(svg('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'wk-ro-cd' }, t === 'W' && !EN() ? 'O' : t)); });
  const axes = new Map();
  for (const r of runways) { const hd = runwayHeading(r); if (hd !== null) { const k = Math.round(hd) % 180; if (!axes.has(k)) axes.set(k, []); axes.get(k).push(r); } }
  const selHd = sel ? runwayHeading(sel) : null;
  for (const [k] of axes) {
    const on = selHd !== null && Math.round(selHd) % 180 === k, [x1, y1] = pt(k, R - 12), [x2, y2] = pt(k + 180, R - 12);
    g.push(svg('line', { x1, y1, x2, y2, class: `wk-ro-rw${on ? ' on' : ''}` }));
  }
  if (wind && !wind.vrb && wind.dir !== null && wind.spd > 0) {
    if (wind.variable) { const [a, b] = wind.variable; const p0 = pt(a, R - 3), p1 = pt(b, R - 3), large = ((b - a + 360) % 360) > 180 ? 1 : 0; g.push(svg('path', { d: `M${p0[0]} ${p0[1]} A${R - 3} ${R - 3} 0 ${large} 1 ${p1[0]} ${p1[1]}`, class: 'wk-ro-var' })); }
    if (wind.gust) { g.push(svg('circle', { cx: c, cy: c, r: 6 + Math.min(wind.gust, 50) / 50 * 52, class: 'wk-ro-gust' })); }
    const len = 26 + Math.min(wind.spd, 40) / 40 * 40, [fx, fy] = pt(wind.dir, len + 12), [tx, ty] = pt(wind.dir, 6);
    g.push(svg('line', { x1: fx, y1: fy, x2: tx, y2: ty, class: 'wk-ro-w' }), svg('g', { transform: `translate(${tx} ${ty}) rotate(${(wind.dir + 180) % 360})` }, svg('path', { d: 'M0 4 L-7 -9 L7 -9 Z', class: 'wk-ro-wh' })));
  } else if (wind?.vrb) g.push(svg('text', { x: c + 30, y: c - 30, 'text-anchor': 'middle', class: 'wk-ro-vrb' }, 'VRB'));
  return svg('svg', { class: 'wk-rose', viewBox: `0 0 ${S} ${S}`, role: 'img', 'aria-label': T('Viento y pistas', 'Wind and runways') }, ...g);
}

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view stack wk' });
  root.append(view);

  const st = { stations: [], sel: null, t: null, live: null, loading: true, busy: false, error: '', rwy: {}, xwLimit: 25, elev: {}, pos: {}, extra: [], rdb: null, updated: 0 };
  let alive = true, timer = null;
  const memo = new Map();
  const mParse = (raw) => { if (!raw) return null; const k = `m|${raw}`; if (!memo.has(k)) memo.set(k, parseMetar(raw)); return memo.get(k); };
  const tParse = (raw) => { if (!raw) return null; const k = `t|${raw}`; if (!memo.has(k)) memo.set(k, parseTaf(raw)); return memo.get(k); };
  const refs = {};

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
  const posOf = (s) => (Number.isFinite(s.lat) && Number.isFinite(s.lon) ? { lat: s.lat, lon: s.lon } : st.pos[s.icao] || null);
  const elevOf = (s) => st.elev[s.icao] ?? s.elevFt ?? null;
  const rawMetar = (s) => st.live?.metars?.[s.icao] || s.planMetar || '';
  const rawTaf = (s) => st.live?.tafs?.[s.icao] || s.planTaf || '';
  const etaOf = (s) => {
    const tm = store.get().flight?.ofp?.times;
    if (!tm || s.role === 'x') return null;
    const v = s.role === 'dep' ? tm.estOut ?? tm.schedOut : tm.estIn ?? tm.schedIn;
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  /** Tiempo en la estación a la hora t (null = ahora, con el METAR; si no, la previsión del TAF). */
  function condAt(s, t) {
    const now = Date.now(), m = mParse(rawMetar(s)), taf = tParse(rawTaf(s));
    const metarObs = m?.day ? metarMs(m.day, m.time) : null;
    const fromMetar = () => ({ src: 'METAR', obs: metarObs, wind: m.wind, vis_m: m.vis_m, clouds: m.clouds, wx: m.wx, ceiling_ft: m.ceiling_ft, cavok: m.cavok, category: m.category, temp: m.temp, dew: m.dew, qnh: m.qnh_hpa, overlays: [], becoming: null, worst: m.category, t: null, m });
    if (t === null || t === undefined || t <= now + 25 * 60e3 || !taf) {
      if (m) return fromMetar();
      const e = taf && effectiveAt(taf, now);
      if (!e) return null;
      return { src: 'TAF', wind: e.prev.wind, vis_m: e.prev.vis_m, clouds: e.prev.clouds, wx: e.prev.wx, ceiling_ft: e.prev.ceiling_ft, cavok: e.prev.cavok, category: e.prev.category, temp: null, dew: null, qnh: null, overlays: e.overlays, becoming: e.becoming, worst: e.worst, t: now };
    }
    const e = effectiveAt(taf, t);
    if (!e) return m ? { ...fromMetar(), outside: true } : null;
    const lm = m || null;
    return { src: 'TAF', wind: e.prev.wind, vis_m: e.prev.vis_m, clouds: e.prev.clouds, wx: e.prev.wx, ceiling_ft: e.prev.ceiling_ft, cavok: e.prev.cavok, category: e.prev.category, temp: lm?.temp ?? null, dew: lm?.dew ?? null, qnh: lm?.qnh_hpa ?? null, lastMetar: true, overlays: e.overlays, becoming: e.becoming, worst: e.worst, t, m: lm };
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
    if (!st.rdb) loadRunwayDb().then((d) => { if (d && alive) { st.rdb = d; paintDyn(); } }).catch(() => {});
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

  // ── piezas ───────────────────────────────────────────────────────────────────────────────────────────────────────
  function stationChip(s) {
    const m = mParse(rawMetar(s)), cat = m?.category || 'UNK', w = m?.wind;
    return h('button', { type: 'button', class: `wk-st${s.icao === st.sel ? ' on' : ''}`, 'aria-pressed': String(s.icao === st.sel), style: `--c:${CAT_COLOR[cat]}`, onClick: () => { st.sel = s.icao; st.t = null; render(); } },
      h('i', { class: 'wk-dot' }), h('b', {}, s.icao), h('small', {}, ROLE[s.role]()),
      m ? h('span', { class: 'wk-st-w' }, m.temp !== null ? `${m.temp}°` : '', w && !w.vrb && w.dir !== null && w.spd > 0 ? h('span', { class: 'wk-st-a', style: `transform:rotate(${(w.dir + 180) % 360}deg)` }, '↑') : '', w ? `${w.spd}` : '') : h('span', { class: 'muted' }, '–'));
  }
  function bar() {
    const addIn = textInput('', { upper: true, maxlength: 4, placeholder: 'ICAO' });
    const add = () => { const v = addIn.value.trim().toUpperCase(); if (!icaoOk(v)) { toast(T('Escribe un código ICAO de 4 letras', 'Type a 4-letter ICAO code'), 'error'); return; } if (!st.extra.includes(v) && !st.stations.find((s) => s.icao === v)) st.extra.push(v); st.sel = v; st.t = null; load(true); };
    addIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    refs.refresh = h('button', { class: `btn icon${st.busy ? ' spin-btn' : ''}`, type: 'button', 'aria-label': T('Actualizar meteorología', 'Refresh weather'), onClick: () => load(true) }, icon('refresh', 20));
    refs.upd = h('small', { class: 'muted wk-upd' }, st.updated ? `${T('Actualizado', 'Updated')} ${zTime(st.updated)}` : '');
    return h('div', { class: 'wk-bar' },
      h('div', { class: 'wk-sts' }, ...st.stations.map(stationChip)),
      h('div', { class: 'wk-add' }, h('div', { class: 'wk-icao' }, addIn), h('button', { class: 'btn', type: 'button', onClick: add }, icon('plus', 18), T('Añadir', 'Add')), refs.refresh, refs.upd));
  }
  function paintBar() { if (refs.refresh) refs.refresh.classList.toggle('spin-btn', st.busy); }

  // Sol en el aeropuerto a la hora t
  const sunAt = (s, t) => { const p = posOf(s); return p ? { ...sunPos(p.lat, p.lon, t), p } : null; };

  function hero(s, c) {
    const t = st.t ?? Date.now(), sun = sunAt(s, t), narrow = window.innerWidth < 640;
    const forecast = c.src === 'TAF' && st.t !== null;
    const scene = skyScene({ cond: c, sun, W: narrow ? 420 : 960, H: narrow ? 440 : 380, seed: `${s.icao}`, T, narrow });
    const m = c.m, obsMin = c.obs ? ageMin(c.obs) : null;
    const eta = etaOf(s);
    const badge = forecast
      ? h('span', { class: 'wk-mode fc' }, T('PREVISIÓN', 'FORECAST'), h('b', {}, `${zTime(st.t)}`), h('em', {}, `+${Math.max(0, Math.round((st.t - Date.now()) / HOUR))} h`))
      : h('span', { class: 'wk-mode' }, c.src === 'METAR' ? 'METAR' : 'TAF', c.obs ? h('b', {}, zTime(c.obs)) : null, h('em', {}, obsMin !== null ? ageTxt(obsMin) : ''));
    const back = forecast ? h('button', { class: 'wk-ov-btn', type: 'button', onClick: () => setTime(null, true) }, T('Volver a ahora', 'Back to now')) : null;
    const goEta = eta && !forecast && tParse(rawTaf(s)) && eta > Date.now() + 25 * 60e3 && eta < (tParse(rawTaf(s)).to) ? h('button', { class: 'wk-ov-btn', type: 'button', onClick: () => setTime(Math.round(eta / 1800e3) * 1800e3, true) }, T(`Ver la hora de llegada (${zTime(eta)})`, `See arrival time (${zTime(eta)})`)) : null;
    return h('section', { class: 'wk-hero' },
      h('header', { class: 'wk-hero-head' }, badge, h('div', { class: 'wk-ov-btns' }, back, goEta)),
      h('div', { class: 'wk-scene' }, scene,
        h('div', { class: 'wk-ov' }, h('div', { class: 'wk-ov-id' }, h('b', {}, s.icao), catBadge(c.category)), h('small', {}, [s.name, ROLE[s.role]()].filter(Boolean).join(' · ')))));
  }

  function tiles(s, c) {
    const t = st.t ?? Date.now(), sun = sunAt(s, t), p = posOf(s);
    const w = c.wind, low = (c.clouds || []).filter((x) => x.base_ft !== null).sort((a, b) => a.base_ft - b.base_ft);
    const dayT = p ? sunTimes(p.lat, p.lon, t) : null;
    const tile = (cls, label, big, sub, extra) => h('div', { class: `wk-tile ${cls}` }, h('small', {}, label), h('b', {}, big), sub ? h('em', {}, sub) : null, extra || null);
    const compass = w && !w.vrb && w.dir !== null ? svg('svg', { class: 'wk-tile-ic', viewBox: '-20 -20 40 40' }, svg('circle', { r: 17, fill: 'none', stroke: 'var(--line)', 'stroke-width': 2 }), svg('text', { y: -9, 'text-anchor': 'middle', class: 'wk-ro-cd', style: 'font-size:7px' }, 'N'), svg('g', { transform: `rotate(${(w.dir + 180) % 360})` }, svg('path', { d: 'M0 -12 L5 5 L0 2 L-5 5 Z', fill: 'var(--accent)' }))) : null;
    const wxWords = (c.wx || []).map((x) => wxText(x, EN())).join(', ');
    const wnote = [w?.gust ? T(`Rachas ${w.gust} kt`, `Gusts ${w.gust} kt`) : null, w?.variable ? T(`Variable ${w.variable[0]}°–${w.variable[1]}°`, `Varying ${w.variable[0]}°–${w.variable[1]}°`) : null].filter(Boolean).join(' · ');
    const lastNote = c.lastMetar ? T('del último METAR', 'from the last METAR') : null;
    const spread = c.temp !== null && c.temp !== undefined && c.dew !== null && c.dew !== undefined ? c.temp - c.dew : null;
    const lightTxt = dayT ? [dayT.sunrise ? `${T('Sale', 'Rise')} ${zTime(dayT.sunrise)}` : null, dayT.sunset ? `${T('Se pone', 'Set')} ${zTime(dayT.sunset)}` : null].filter(Boolean).join(' · ') : '';
    return h('div', { class: 'wk-tiles' },
      h('div', { class: 'wk-tile wind' }, compass, h('div', {}, h('small', {}, T('Viento', 'Wind')), h('b', {}, w ? (w.vrb ? T('Variable', 'Variable') : fmtDeg(w.dir)) : '–', w ? h('span', { class: 'wk-u' }, ` / ${w.spd} kt`) : null), wnote ? h('em', {}, wnote) : null)),
      tile('vis', T('Visibilidad', 'Visibility'), visTxt(c.vis_m), wxWords || (c.cavok ? 'CAVOK' : null)),
      tile('cld', T('Techo', 'Ceiling'), c.ceiling_ft ? `${fmtFt(c.ceiling_ft)} ft` : T('Sin techo', 'No ceiling'), low.length ? low.map((x) => `${x.cover}${x.type ? ` ${x.type}` : ''} ${fmtFt(x.base_ft)}`).join(' · ') : (c.cavok ? 'CAVOK' : T('Cielo despejado', 'Clear sky'))),
      tile('tmp', T('Temp. / rocío', 'Temp. / dew point'), c.temp !== null && c.temp !== undefined ? `${c.temp}° / ${c.dew ?? '–'}°` : '–', [spread !== null ? T(`Diferencia ${spread}°`, `Spread ${spread}°`) : null, lastNote].filter(Boolean).join(' · ')),
      tile('qnh', 'QNH', c.qnh !== null && c.qnh !== undefined ? fmtPressure(c.qnh) : '–', c.qnh ? `${fmtNum((c.qnh / 33.8639), 2)} inHg · ${c.qnh} hPa` : lastNote),
      tile('sun', T('Luz', 'Light'), sun ? PHASE[dayPhase(sun.alt)]() : '–', lightTxt || (p ? '' : T('Sin posición del aeropuerto', 'Airport position unknown'))));
  }

  /** Avisos: lo que conviene mirar con este tiempo (y con la pista elegida). */
  function flags(s, c, rwy) {
    const out = [], add = (sev, text) => out.push({ sev, text });
    const vis = c.vis_m;
    if (vis !== null && vis !== undefined) { if (vis < 800) add('bad', T(`Visibilidad muy baja: ${visTxt(vis)}`, `Very low visibility: ${visTxt(vis)}`)); else if (vis < 3000) add('warn', T(`Visibilidad reducida: ${visTxt(vis)}`, `Reduced visibility: ${visTxt(vis)}`)); }
    if (c.ceiling_ft !== null && c.ceiling_ft !== undefined) { if (c.ceiling_ft < 300) add('bad', T(`Techo muy bajo: ${fmtFt(c.ceiling_ft)} ft`, `Very low ceiling: ${fmtFt(c.ceiling_ft)} ft`)); else if (c.ceiling_ft < 1000) add('warn', T(`Techo bajo: ${fmtFt(c.ceiling_ft)} ft`, `Low ceiling: ${fmtFt(c.ceiling_ft)} ft`)); }
    const wx = c.wx || [];
    if (wx.some((x) => /TS/.test(x))) add('bad', T('Tormenta en el aeropuerto', 'Thunderstorm at the airport'));
    else if ((c.clouds || []).some((x) => x.type === 'CB')) add('warn', T('Cumulonimbos (CB) en la zona', 'Cumulonimbus (CB) around'));
    if (wx.some((x) => /FZ/.test(x))) add('bad', T('Precipitación o niebla engelante', 'Freezing precipitation or fog'));
    if (wx.some((x) => /^\+/.test(x) && /RA|SN|GR/.test(x))) add('warn', T('Precipitación fuerte', 'Heavy precipitation'));
    if (wx.some((x) => /SN|GR|GS|PL|SG/.test(x))) add('warn', T('Nieve o granizo: pista posiblemente contaminada', 'Snow or hail: runway possibly contaminated'));
    const w = c.wind;
    if (w && w.spd >= 25) add('warn', T(`Viento fuerte: ${w.spd} kt`, `Strong wind: ${w.spd} kt`));
    if (w?.gust && w.gust - w.spd >= 10) add('warn', T(`Rachas hasta ${w.gust} kt`, `Gusts up to ${w.gust} kt`));
    const k = rwy ? compsFor(w, rwy) : null;
    if (k) {
      const lim = st.xwLimit || 0, xw = Math.round(k.gustCross);
      if (lim && xw > lim) add('bad', T(`Viento cruzado de ${xw} kt en la ${rwy}: pasa tu límite (${lim} kt)`, `${xw} kt crosswind on ${rwy}: above your limit (${lim} kt)`));
      else if (lim && xw > lim * 0.8) add('warn', T(`Viento cruzado ${xw} kt en pista ${rwy}: cerca del límite (${lim} kt)`, `${xw} kt crosswind on ${rwy}: close to your limit (${lim} kt)`));
      const tl = Math.round(-k.head);
      if (tl >= 10) add('bad', T(`Viento de cola de ${tl} kt en la ${rwy}`, `${tl} kt tailwind on ${rwy}`)); else if (tl >= 5) add('warn', T(`Viento de cola de ${tl} kt en la ${rwy}`, `${tl} kt tailwind on ${rwy}`));
    }
    if (c.temp !== null && c.temp !== undefined && c.dew !== null && c.dew !== undefined) {
      const sp = c.temp - c.dew;
      if (sp <= 2 && c.temp <= 15 && !wx.some((x) => /FG|BR/.test(x))) add('warn', T(`Temperatura y rocío casi iguales (${sp}°): riesgo de niebla o nubes bajas`, `Temperature and dew point almost equal (${sp}°): fog or low cloud risk`));
      if (c.temp <= 3 && (sp <= 3 || wx.length)) add('warn', T(`Cerca de 0 °C con humedad: posible hielo en tierra (${c.temp}°)`, `Near 0 °C with moisture: possible ground icing (${c.temp}°)`));
    }
    if (c.becoming) add('info', T(`Cambio gradual hasta ${zTime(c.becoming.to)}`, `Gradual change until ${zTime(c.becoming.to)}`));
    for (const o of c.overlays || []) {
      const worse = o.conds.category !== c.category;
      add(worse ? 'warn' : 'info', `${o.type} ${zTime(o.from)}–${zTime(o.to)}: ${o.raw}${worse ? ` → ${o.conds.category}` : ''}`);
    }
    if (c.lastMetar) add('info', T('Temperatura y QNH vienen del último METAR: el TAF no los trae.', 'Temperature and QNH come from the last METAR: the TAF does not carry them.'));
    if (c.outside) add('info', T('Hora fuera del TAF: se muestra el METAR.', 'That time is outside the TAF validity: showing the METAR.'));
    if (!out.some((x) => x.sev !== 'info')) out.unshift({ sev: 'ok', text: T('Sin avisos: condiciones tranquilas', 'No warnings: calm conditions') });
    return out;
  }
  const flagsCard = (list) => panel(T('Avisos', 'Warnings'), h('div', { class: 'wk-flags' }, ...list.map((f) => h('div', { class: `wk-flag ${f.sev}` }, h('i', {}, f.sev === 'ok' ? '✓' : f.sev === 'info' ? 'i' : '!'), h('span', {}, f.text)))));

  function runwayCard(s, c) {
    const { list, atis, atisCode } = runwaysOf(s), flight = store.get().flight;
    const pick = flight ? getPick(flight, s.icao) : null;
    const sel = defaultRwy(s, c);
    const k = sel ? compsFor(c.wind, sel) : null;
    const chips = list.map((r) => h('button', { type: 'button', class: `wk-rwy${sameRwy(r, sel) ? ' on' : ''}`, 'aria-pressed': String(sameRwy(r, sel)), onClick: () => { st.rwy[s.icao] = r; paintDyn(); } },
      h('b', {}, r), ...compChips(compsFor(c.wind, r), true),
      h('span', { class: 'wk-rwy-t' }, ...[atis.some((a) => sameRwy(a, r)) ? 'ATIS' : null, s.planRwy && sameRwy(s.planRwy, r) ? 'PLAN' : null, pick && sameRwy(pick, r) ? T('ELEGIDA', 'MY PICK') : null].filter(Boolean).map((x) => h('i', {}, x)))));
    const limIn = numInput(st.xwLimit, { min: 0, onInput: (e) => { st.xwLimit = Number(e.target.value) || 0; paintCards(); } });
    const big = k ? h('div', { class: 'wk-bigs' },
      result(k.head >= 0 ? T('Viento de cara', 'Headwind') : T('Viento de cola', 'Tailwind'), fmtNum(Math.abs(Math.round(k.head))), 'kt', k.head < -0.5 ? 'bad-t' : ''),
      result(`${T('Cruzado', 'Crosswind')} ${k.side === 'R' ? T('derecha', 'right') : T('izquierda', 'left')}${c.wind?.gust ? T(' (racha)', ' (gust)') : ''}`, fmtNum(Math.round(k.gustCross)), 'kt', st.xwLimit && k.gustCross > st.xwLimit ? 'bad-t' : st.xwLimit && k.gustCross > st.xwLimit * 0.8 ? 'warn-t' : 'ok-t'))
      : h('div', { class: 'muted' }, c.wind?.vrb ? T('Viento variable: no se calculan componentes.', 'Variable wind: no components calculated.') : sel ? T('Sin viento.', 'No wind.') : T('Elige una pista para ver los componentes.', 'Pick a runway to see the components.'));
    return panel(T('Pista y viento', 'Runway and wind'), h('div', { class: 'stack' },
      list.length ? h('div', { class: 'wk-rwys' }, ...chips) : h('div', { class: 'muted' }, T('No hay pistas de este aeropuerto en la base de datos: escribe una.', 'No runways for this airport in the database: type one.'), ' ',
        textInput(st.rwy[s.icao] || '', { upper: true, maxlength: 3, placeholder: '32L', onInput: (e) => { st.rwy[s.icao] = e.target.value.toUpperCase(); paintCards(); } })),
      h('div', { class: 'wk-rwbody' }, miniRose(c.wind, list.length ? list : sel ? [sel] : [], sel), h('div', { class: 'stack' }, big, h('div', { class: 'fields' }, field(T('Tu límite de viento cruzado', 'Your crosswind limit'), limIn, { unit: 'kt' }))))));
  }

  function densityCard(s, c) {
    const e = elevOf(s);
    const out = h('div', { class: 'wk-bigs' });
    const elevIn = numInput(e, { onInput: (ev) => { st.elev[s.icao] = ev.target.value === '' ? null : Number(ev.target.value); paintDA(); } });
    const paintDA = () => {
      clear(out);
      const el = elevOf(s), temp = c.src === 'METAR' ? c.temp : c.temp, qnh = c.qnh;
      if (el !== null && el !== undefined && qnh !== null && qnh !== undefined && temp !== null && temp !== undefined) {
        const d = densityAlt(el, qnh, temp);
        out.append(result(T('Altitud de presión', 'Pressure altitude'), fmtNum(d.pa), 'ft'), result(T('Altitud densidad', 'Density altitude'), fmtNum(d.da), 'ft', d.da - el > 2000 ? 'warn-t' : ''), result(T('Desviación ISA', 'ISA deviation'), `${d.dev >= 0 ? '+' : ''}${fmtNum(d.dev, 0)}`, '°C'));
      } else out.append(h('div', { class: 'muted' }, el === null || el === undefined ? T('Indica la elevación del aeropuerto.', 'Enter the airport elevation.') : T('Falta temperatura o QNH.', 'Temperature or QNH missing.')));
    };
    paintDA();
    return panel(T('Altitud densidad', 'Density altitude'), h('div', { class: 'stack' }, h('div', { class: 'fields' }, field(T('Elevación', 'Elevation'), elevIn, { unit: 'ft' })), out));
  }

  function details(s) {
    const rawM = rawMetar(s), rawT = rawTaf(s), taf = tParse(rawT);
    const kids = [];
    if (rawM) kids.push(h('details', { class: 'wx-det wk-det' }, h('summary', {}, 'METAR'), h('div', { class: 'stack' }, h('div', { class: 'raw' }, rawM), h('div', { class: 'wx-dec' }, ...decodeMetarRows(rawM, EN()).map(([k, v]) => h('div', { class: 'wx-dr' }, h('code', {}, k), h('span', {}, v)))))));
    if (rawT) {
      const rows = taf ? taf.periods.map((p) => {
        const c = p.type === 'BASE' || p.type === 'FM' ? null : p.change;
        const ch = p.change, bits = [ch.wind ? windTxt(ch.wind) : null, ch.cavok ? 'CAVOK' : ch.vis_m !== null && ch.vis_m !== undefined ? visTxt(ch.vis_m) : null, (ch.wx || []).map((x) => wxText(x, EN())).join(', ') || null, (ch.clouds || []).map((x) => `${coverWord(x.cover, EN())} ${x.base_ft !== null ? fmtFt(x.base_ft) : ''} ft${x.type ? ` ${x.type}` : ''}`).join(' · ') || null].filter(Boolean);
        return h('div', { class: 'wk-tafr' }, h('span', { class: `wk-tt ${p.type.split(' ')[0]}` }, p.type), h('span', { class: 'wk-tz' }, p.type === 'FM' ? `${zTime(p.from)}` : `${zTime(p.from)} → ${zTime(p.to)}`), h('span', { class: 'wk-tx' }, bits.join(' · ') || p.raw), c ? null : null);
      }) : [];
      kids.push(h('details', { class: 'wx-det wk-det', open: true }, h('summary', {}, 'TAF'), h('div', { class: 'stack' }, h('div', { class: 'raw' }, rawT), ...rows)));
    }
    if (s.planMetar && st.live?.metars?.[s.icao] && s.planMetar !== st.live.metars[s.icao]) kids.push(h('details', { class: 'wx-det wk-det' }, h('summary', {}, T('METAR del plan de SimBrief', 'METAR in the SimBrief plan')), h('div', { class: 'raw' }, s.planMetar)));
    return kids.length ? panel(T('METAR y TAF en bruto', 'Raw METAR and TAF'), h('div', { class: 'stack' }, ...kids)) : null;
  }

  // ── pintado ──────────────────────────────────────────────────────────────────────────────────────────────────────
  function paintDyn() { paintHero(); paintCards(); }
  function paintHero() {
    const s = cur(); if (!s || !refs.hero) return;
    const c = condAt(s, st.t);
    clear(refs.hero);
    if (c) refs.hero.append(hero(s, c));
  }
  function paintCards() {
    const s = cur(); if (!s || !refs.cards) return;
    const c = condAt(s, st.t);
    clear(refs.cards);
    if (!c) return;
    const rwy = defaultRwy(s, c);
    refs.cards.append(tiles(s, c), h('div', { class: 'wk-split' }, runwayCard(s, c), h('div', { class: 'stack' }, flagsCard(flags(s, c, rwy)), densityCard(s, c))));
  }
  function setTime(t, moveRibbon) {
    st.t = t;
    if (moveRibbon && refs.rib) refs.rib.setSel(t);
    if (refs.ribRead) paintRibRead();
    if (refs.raf) cancelAnimationFrame(refs.raf);
    refs.raf = requestAnimationFrame(paintDyn);
  }
  function paintRibRead() {
    const s = cur(); if (!s || !refs.ribRead) return;
    const taf = tParse(rawTaf(s)), t = st.t ?? Date.now(), now = st.t === null, c = now ? condAt(s, null) : null, e = taf && effectiveAt(taf, t);
    const p = now ? c : e && e.prev;
    refs.ribRead.replaceChildren(...[h('b', {}, now ? `${T('Ahora', 'Now')} · ${c?.src || ''}` : `${zTime(st.t)} · TAF`), p ? catBadge(p.category) : null,
      p ? h('span', {}, windTxt(p.wind), ' · ', visTxt(p.vis_m), ' · ', p.ceiling_ft ? `${T('techo', 'ceiling')} ${fmtFt(p.ceiling_ft)} ft` : T('sin techo', 'no ceiling')) : h('span', { class: 'muted' }, T('Sin previsión para esa hora', 'No forecast for that time')),
      !now && e && e.worst !== e.prev.category ? h('span', { class: 'wk-worse' }, `⚠ ${T('puede ser', 'may be')} ${e.worst}`) : null].filter(Boolean));
  }

  function ribbonBlock(s) {
    const taf = tParse(rawTaf(s));
    if (!taf) return panel(T('Previsión', 'Forecast'), h('div', { class: 'muted' }, T('No hay TAF de este aeropuerto: solo se muestra el METAR.', 'No TAF for this airport: only the METAR is shown.')));
    const eta = etaOf(s), pos = posOf(s), narrow = window.innerWidth < 640;
    const marks = eta ? [{ t: eta, label: `${s.role === 'dep' ? T('Salida', 'Departure') : T('Llegada', 'Arrival')} ${zTime(eta)}`, kind: 'eta' }] : [];
    const rb = forecastRibbon({ taf, now: Date.now(), marks, pos, onPick: (t) => setTime(t, false), T, lang, narrow });
    if (!rb) return panel(T('Previsión', 'Forecast'), h('div', { class: 'muted' }, T('El TAF de este aeropuerto ya no está vigente.', 'The TAF for this airport is no longer valid.')));
    refs.rib = rb; refs.ribRead = h('div', { class: 'wk-ribread' });
    rb.setSel(st.t);
    paintRibRead();
    return panel(T('Previsión: próximas horas', 'Forecast: coming hours'), h('div', { class: 'stack' }, h('p', { class: 'wk-hint' }, T('Arrastra por la cinta: el cielo, el viento y los avisos de arriba se ponen a esa hora.', 'Drag along the ribbon: the sky, wind and warnings above switch to that time.')), rb.el, ribbonLegend(T), refs.ribRead));
  }

  function routeBlock() {
    const flight = store.get().flight;
    if (!flight?.ofp) return null;
    const g = routeWindGrid(flight, { T, narrow: window.innerWidth < 640 });
    if (!g) return null;
    return panel(T('Viento en ruta', 'Wind along the route'), h('div', { class: 'stack' }, h('p', { class: 'wk-hint' }, T('Cada celda es el viento de cola (verde) o de cara (naranja) que habría en ese punto y nivel. La línea blanca es el perfil que vuela tu plan.', 'Each cell is the tailwind (green) or headwind (orange) you would get at that point and level. The white line is the profile your plan flies.')), g.el, g.legend, g.read));
  }

  function render() {
    clear(view);
    for (const k of ['hero', 'cards', 'rib', 'ribRead']) refs[k] = null;
    view.append(bar());
    if (st.error) view.append(note(st.error, 'warn'));
    if (st.loading) { view.append(loading(T('Descargando METAR y TAF…', 'Downloading METAR and TAF…'))); return; }
    const s = cur();
    if (!s) { view.append(panel('', empty(T('Elige un aeropuerto', 'Pick an airport'), T('Carga un vuelo o escribe un código ICAO arriba para ver su tiempo.', 'Load a flight or type an ICAO code above to see its weather.')))); return; }
    const c = condAt(s, null);
    if (!c) { view.append(panel('', empty(`${T('Sin METAR ni TAF de', 'No METAR or TAF for')} ${s.icao}`, T('Este aeropuerto no publica METAR o la fuente no lo devuelve ahora mismo.', 'This airport does not publish a METAR or the source is not returning it right now.')))); return; }
    refs.hero = h('div', { class: 'wk-hero-wrap' });
    refs.cards = h('div', { class: 'stack' });
    view.append(refs.hero, ribbonBlock(s), refs.cards);
    paintHero(); paintCards();
    const d = details(s); if (d) view.append(d);
    const rb = routeBlock(); if (rb) view.append(rb);
  }

  load();
  timer = setInterval(() => load(true), 5 * 60_000);
  const off = store.subscribe((_s, keys) => { if (keys.includes('settings') || keys.includes('flight')) load(); });
  return () => { alive = false; clearInterval(timer); off(); if (refs.raf) cancelAnimationFrame(refs.raf); };
}
