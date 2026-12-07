import { h, icon, clear, svg, toast, icaoOk, append } from '../util.js';
import { panel, field, numInput, textInput, seg, empty, note, loading, result } from '../ui.js';
import { fetchMetars, fetchTafs } from '../wx.js';
import { parseMetar, decodeWx, coverText, splitTaf, CATEGORY_LABEL } from '../metar.js';
import { windComponents, runwayHeading, densityAlt, fmtNum } from '../calc.js';
import { fmtPressure, fmtDeg } from '../fmt.js';

const age = (m) => {
  if (!m.day || !m.time) return null;
  const now = new Date();
  const [hh, mm] = m.time.replace('Z', '').split(':').map(Number);
  let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), m.day, hh, mm);
  if (t - now.getTime() > 12 * 3600_000) t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, m.day, hh, mm);
  return Math.max(0, Math.round((now.getTime() - t) / 60000));
};
const fmtAge = (min) => (min === null ? '' : min < 90 ? `hace ${min} min` : `hace ${Math.floor(min / 60)} h ${min % 60} min`);

function windRose(wind, rwyHdg) {
  const s = svg('svg', { class: 'wind-rose', viewBox: '-50 -50 100 100', role: 'img', 'aria-label': wind ? `Viento ${wind.vrb ? 'variable' : fmtDeg(wind.dir)} a ${wind.spd} nudos` : 'Sin viento' });
  s.append(svg('circle', { r: 44, fill: 'none', stroke: 'var(--line)', 'stroke-width': 2 }));
  ['N', 'E', 'S', 'O'].forEach((t, i) => s.append(svg('text', { x: Math.sin(i * Math.PI / 2) * 37, y: -Math.cos(i * Math.PI / 2) * 37 + 4, 'text-anchor': 'middle', fill: 'var(--muted)', style: 'font-size:11px' }, t)));
  if (rwyHdg !== null) s.append(svg('line', { x1: 0, y1: 26, x2: 0, y2: -26, stroke: 'var(--muted)', 'stroke-width': 8, 'stroke-linecap': 'round', opacity: 0.45, transform: `rotate(${rwyHdg})` }));
  if (wind && !wind.vrb && wind.dir !== null && wind.spd > 0) s.append(svg('g', { transform: `rotate(${wind.dir + 180})` }, svg('line', { x1: 0, y1: -30, x2: 0, y2: 24, stroke: 'var(--accent-fg)', 'stroke-width': 3, 'stroke-linecap': 'round' }), svg('path', { d: 'M-8 12 L0 26 L8 12 Z', fill: 'var(--accent-fg)' })));
  else if (wind?.vrb) s.append(svg('text', { x: 0, y: 5, 'text-anchor': 'middle', fill: 'var(--accent-fg)', style: 'font-size:14px;font-weight:700' }, 'VRB'));
  return s;
}

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);

  const state = { stations: [], sel: null, metars: {}, tafs: {}, loading: false, error: '', rwy: {}, xwLimit: 25, elev: {}, oat: {}, extra: [] };
  let timer = null, alive = true;

  const flightStations = () => {
    const { flight } = store.get();
    const o = flight?.ofp;
    const list = [];
    const add = (icao, role, rwy, elev) => { if (icaoOk(icao) && !list.find((s) => s.icao === icao)) list.push({ icao, role, rwy: rwy || '', elev: elev ?? null }); };
    add(flight?.dep?.icao, 'Origen', o?.origin?.rwy, o?.origin?.elevFt);
    add(flight?.arr?.icao, 'Destino', o?.destination?.rwy, o?.destination?.elevFt);
    add(o?.alternate?.icao, 'Alternativo', o?.alternate?.rwy, o?.alternate?.elevFt);
    state.extra.forEach((e) => add(e, 'Otro'));
    return list;
  };

  async function load(force = false) {
    state.stations = flightStations();
    if (!state.sel || !state.stations.find((s) => s.icao === state.sel)) state.sel = state.stations[0]?.icao || null;
    state.stations.forEach((s) => { if (state.rwy[s.icao] === undefined) state.rwy[s.icao] = s.rwy; if (state.elev[s.icao] === undefined) state.elev[s.icao] = s.elev; });
    if (!state.stations.length) { render(); return; }
    state.loading = true; state.error = ''; render();
    const ids = state.stations.map((s) => s.icao);
    try {
      const [m, t] = await Promise.all([fetchMetars(ids, force), fetchTafs(ids, force).catch(() => ({}))]);
      state.metars = m; state.tafs = t;
      // Si la API no devuelve METAR pero el OFP trae uno, se usa como reserva.
      const o = store.get().flight?.ofp;
      [['origin', o?.origin], ['destination', o?.destination], ['alternate', o?.alternate]].forEach(([, a]) => { if (a?.icao && !state.metars[a.icao] && a.metar) state.metars[a.icao] = a.metar; });
    } catch {
      state.error = 'No se pudo obtener la meteorología (¿sin conexión o bloqueo CORS?). Si tienes un proxy, configúralo en js/config.js.';
      const o = store.get().flight?.ofp;
      [o?.origin, o?.destination, o?.alternate].forEach((a) => { if (a?.icao && a.metar) state.metars[a.icao] = a.metar; });
    }
    state.loading = false;
    if (alive) render();
  }

  function stationCard(s) {
    const raw = state.metars[s.icao];
    const m = raw ? parseMetar(raw) : null;
    const taf = state.tafs[s.icao];
    if (!m) return panel('', empty(`Sin METAR de ${s.icao}`, 'Este aeropuerto no publica METAR o la fuente no lo devuelve ahora mismo.'));
    const a = age(m);
    const rwyHdg = runwayHeading(state.rwy[s.icao]);
    const w = m.wind;
    const wxTxt = m.wx.map(decodeWx).join(', ');
    const cloudTxt = m.cavok ? 'CAVOK' : m.clouds.length ? m.clouds.map((c) => `${coverText(c.cover)} ${c.base_ft === null ? '' : `${fmtNum(c.base_ft)} ft`}${c.type ? ` ${c.type}` : ''}`).join(' · ') : 'Despejado';
    const cell = (l, v) => h('div', { class: 'wx-cell' }, h('small', {}, l), h('b', {}, v));

    const xwOut = h('div', {});
    const elevIn = numInput(state.elev[s.icao], { onInput: (e) => { state.elev[s.icao] = e.target.value === '' ? null : Number(e.target.value); paintCalc(); } });
    const rwyIn = textInput(state.rwy[s.icao], { upper: true, maxlength: 3, placeholder: '32L', onInput: (e) => { state.rwy[s.icao] = e.target.value.toUpperCase(); paintCalc(); } });
    const limIn = numInput(state.xwLimit, { min: 0, onInput: (e) => { state.xwLimit = Number(e.target.value) || 0; paintCalc(); } });
    const daOut = h('div', {});

    function paintCalc() {
      clear(xwOut); clear(daOut);
      const hdg = runwayHeading(state.rwy[s.icao]);
      if (w && !w.vrb && w.dir !== null && hdg !== null) {
        const steady = windComponents(w.dir, w.spd, hdg);
        const gust = w.gust ? windComponents(w.dir, w.gust, hdg) : null;
        const xw = Math.abs(gust ? gust.cross : steady.cross);
        const cls = state.xwLimit && xw > state.xwLimit ? 'bad-t' : state.xwLimit && xw > state.xwLimit * 0.8 ? 'warn-t' : 'ok-t';
        append(xwOut, [h('div', { class: 'xw' },
          result(steady.head >= 0 ? 'Viento de cara' : 'Viento de cola', fmtNum(Math.abs(steady.head)), 'kt', steady.head < 0 ? 'bad-t' : ''),
          result(`Cruzado ${steady.side === 'R' ? 'de la derecha' : 'de la izquierda'}${gust ? ' (racha)' : ''}`, fmtNum(xw), 'kt', cls)),
          state.xwLimit && xw > state.xwLimit ? h('div', { style: { marginTop: '10px' } }, note('Viento cruzado por encima del límite que has fijado. Valora otra pista.', 'bad')) : null]);
      } else xwOut.append(h('div', { class: 'muted' }, w?.vrb ? 'Viento variable: no se calcula componente.' : 'Indica la pista para calcular viento cruzado y de cara.'));
      const e = state.elev[s.icao];
      if (e !== null && e !== undefined && m.qnh_hpa !== null && m.temp !== null) {
        const d = densityAlt(e, m.qnh_hpa, m.temp);
        daOut.append(h('div', { class: 'results' }, result('Altitud de presión', fmtNum(d.pa), 'ft'), result('Altitud densidad', fmtNum(d.da), 'ft', d.da - e > 2000 ? 'warn-t' : ''), result('Desviación ISA', `${d.dev >= 0 ? '+' : ''}${fmtNum(d.dev, 1)}`, '°C')));
      } else daOut.append(h('div', { class: 'muted' }, 'Indica la elevación del aeropuerto para calcular la altitud densidad.'));
    }

    const body = h('div', { class: 'stack' },
      h('div', { class: 'wx-head' },
        h('div', { class: 'row' }, h('h2', {}, s.icao), h('span', { class: `badge ${m.category}` }, CATEGORY_LABEL[m.category]), h('span', { class: 'muted' }, s.role)),
        h('div', { class: `muted ${a !== null && a > 90 ? 'warn-t' : ''}` }, `${m.time ? `Observación ${m.time}` : ''} ${fmtAge(a)}`.trim())),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '22px' } }, windRose(w, rwyHdg),
        h('div', { class: 'wx-grid', style: { flex: 1 } },
          cell('Viento', w ? (w.vrb ? `Variable ${w.spd} kt` : `${fmtDeg(w.dir)} / ${w.spd} kt${w.gust ? ` ráf. ${w.gust}` : ''}`) : '–'),
          cell('Visibilidad', m.vis_m === null ? '–' : m.vis_m >= 9999 ? '≥ 10 km' : m.vis_m >= 5000 ? `${fmtNum(m.vis_m / 1000, 1)} km` : `${fmtNum(m.vis_m)} m`),
          cell('Techo', m.ceiling_ft === null ? 'Sin techo' : `${fmtNum(m.ceiling_ft)} ft`),
          cell('Temp. / rocío', m.temp === null ? '–' : `${m.temp}° / ${m.dew ?? '–'}°`),
          cell('QNH', m.qnh_hpa === null ? '–' : fmtPressure(m.qnh_hpa)))),
      h('div', { class: 'muted' }, [`Nubes: ${cloudTxt}`, wxTxt && `Fenómenos: ${wxTxt}`, w?.variable && `Viento variable entre ${w.variable[0]}° y ${w.variable[1]}°`, m.trend && `Tendencia: ${m.trend}`].filter(Boolean).join(' · ')),
      h('div', { class: 'raw' }, raw));

    const calc = h('div', { class: 'grid two' },
      panel('Pista y viento', h('div', { class: 'stack' }, h('div', { class: 'fields' }, field('Pista', rwyIn), field('Límite cruzado', limIn, { unit: 'kt' })), xwOut)),
      panel('Altitud densidad', h('div', { class: 'stack' }, h('div', { class: 'fields' }, field('Elevación', elevIn, { unit: 'ft' })), daOut)));
    paintCalc();

    const tafPanel = taf ? panel('TAF', h('div', { class: 'stack' }, splitTaf(taf).map((l) => h('div', { class: 'taf-line' }, l)))) : null;
    return h('div', { class: 'stack' }, panel('', body), calc, tafPanel);
  }

  function render() {
    clear(view);
    const stations = state.stations;
    const addIn = textInput('', { upper: true, maxlength: 4, placeholder: 'ICAO' });
    const add = () => { const v = addIn.value.trim().toUpperCase(); if (!icaoOk(v)) { toast('Escribe un código ICAO de 4 letras', 'error'); return; } if (!state.extra.includes(v)) state.extra.push(v); state.sel = v; load(true); };
    addIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    view.append(h('div', { class: 'row between' },
      stations.length ? seg(stations.map((s) => [s.icao, s.icao]), state.sel, (v) => { state.sel = v; render(); }, { label: 'Aeropuerto' }) : h('span'),
      h('div', { class: 'row' }, h('div', { style: { width: '110px' } }, addIn), h('button', { class: 'btn', type: 'button', onClick: add }, icon('plus', 18), 'Añadir'),
        h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Actualizar meteorología', onClick: () => load(true) }, icon('refresh', 20)))));
    if (state.error) view.append(note(state.error, 'warn'));
    if (state.loading) { view.append(loading('Descargando METAR y TAF…')); return; }
    const sel = stations.find((s) => s.icao === state.sel);
    if (!sel) { view.append(panel('', empty('Elige un aeropuerto', 'Carga un vuelo o escribe un código ICAO arriba para ver su METAR y TAF.'))); return; }
    view.append(stationCard(sel));
  }

  load();
  timer = setInterval(() => load(true), 5 * 60_000);
  const off = store.subscribe((_s, keys) => { if (keys.includes('settings') || keys.includes('flight')) load(); });
  return () => { alive = false; clearInterval(timer); off(); };
}
