// App «Performance»: réplica del formato del OPT del 737-800 (Onboard Performance Tool): pestañas Despegue y
// Aterrizaje (despacho / en ruta). Los números salen de js/opt.js (modelo aproximado, calibrado con capturas del OPT real).
import { h, clear, toast } from '../util.js';
import * as C from '../calc.js';
import { pUnit, weightOut, fmtNum } from '../fmt.js';
import { fetchMetars, fetchAirportElevFt } from '../wx.js';
import { parseMetar } from '../metar.js';
import { lang } from '../i18n.js';
import { loadRunwayDb, importRunwayFile, clearRunwayDb, onRunwayDb, runwayMeta, lookupRunway, matchRunway } from '../rwydb.js';
import { checkTakeoff } from '../limits.js';
import { lookupProcedures, onProcedureDb } from '../procdb.js';
import { loadPerfDb, importPerfFile, onPerfDb, perfMeta, getFcom } from '../perfdb.js';
import { computeTakeoff, computeLanding, vref40, rwycc } from '../opt.js';
import { peekPerfPrefill, forgetPerfPrefill } from '../prefill.js';
import { watchXPlane } from '../xplane.js';
import { loadAirportPos } from '../network.js';
import { sunPos, dayPhase } from '../sun.js';
import { xpList, xpSocket } from '../xpapi.js';

let procOff = null; // suscripción a la base de procedimientos de la pantalla de despegue visible
let RWY = null; // base de pistas cargada por el piloto (rwydb.js)
let APOS = null; // posiciones [lat, lon] por ICAO, para saber si es de noche en el aeropuerto
loadAirportPos().then((p) => { APOS = p; }).catch(() => {});
const T = (es, en) => (lang === 'en' ? en : es);
const round = (v, d = 0) => (v === null || v === undefined || !isFinite(v) ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
const val = (el) => (el.value === '' ? NaN : Number(el.value));
const ok = (...v) => v.every((x) => Number.isFinite(x));
const weightIn = (kg, from = 'kg', u) => { if (kg === null || kg === undefined) return ''; const k = from === 'lb' ? C.conv.lbToKg(kg) : kg; return round(u === 'lb' ? C.conv.kgToLb(k) : k); };

// ───── piezas del formato OPT ─────
// Todas las celdas de valor miden lo mismo: un control que ocupa toda la celda, con la unidad dentro y, debajo, la conversión.
const inp = (value, { type = 'text', ph = '', upper = false, max = null } = {}) => h('input', { class: `opt-in${upper ? ' upper' : ''}`, type, inputmode: type === 'number' ? 'decimal' : null, step: type === 'number' ? 'any' : null, value: value ?? '', placeholder: ph, maxlength: max, autocomplete: 'off', spellcheck: 'false' });
/** Lista con número y nombre («6-DRY»); en la casilla ya elegida solo el nombre («DRY»). */
const shortCond = (sl) => {
  const lab = new Map([...sl.options].map((o) => [o.value, o.textContent]));
  const cut = (t) => t.replace(/^\d+-/, '');
  const expand = () => { for (const o of sl.options) o.textContent = lab.get(o.value); };
  const shrink = () => { for (const o of sl.options) o.textContent = o === sl.selectedOptions[0] ? cut(lab.get(o.value)) : lab.get(o.value); };
  ['focus', 'mousedown', 'touchstart'].forEach((ev) => sl.addEventListener(ev, expand, { passive: true }));
  ['change', 'blur'].forEach((ev) => sl.addEventListener(ev, shrink));
  shrink(); return sl;
};
const sel = (opts, value) => h('select', { class: 'opt-in opt-sel' }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
const cell = (ctl, unit = '', sub = null, sign = null) => h('div', { class: `opt-cell${unit ? ' has-unit' : ''}${sign ? ' has-sign' : ''}` }, h('div', { class: 'opt-box' }, ctl, sign ? h('span', { class: 'opt-unit-group' }, sign, unit) : (unit ? (typeof unit === 'string' ? h('span', { class: 'opt-unit' }, unit) : unit) : null)), sub);
const row = (label, ...ctl) => h('div', { class: 'opt-row' }, h('span', { class: 'opt-l' }, label), h('div', { class: 'opt-v' }, ...ctl.map((c) => (c?.classList?.contains('opt-cell') ? c : cell(c)))));
const rowR = (label, ...ctl) => { const r = row(label, ...ctl); r.classList.add('rev'); return r; }; // etiqueta a la derecha, como en la columna central del OPT
const wnd = (el) => parseWind(el.value) || { dir: NaN, spd: NaN, gust: NaN };

// ───── unidades: pulsando la unidad dentro de la casilla cambia viento (KT / M/S), temperatura (°C / °F) y presión (hPa / IN HG) ─────
// Todo se calcula siempre en kt, °C y hPa: la casilla solo cambia lo que se escribe y lo que se lee. La elección dura mientras la EFB esté abierta.
const UNITS = { wind: 'kt', temp: 'c', press: null }; // press null = la de ajustes (hPa por defecto)
const KT_MS = 0.514444;
const pressUnit = () => UNITS.press || (pUnit() === 'inhg' ? 'inhg' : 'hpa');
const windKt = (w) => (UNITS.wind === 'ms' ? { ...w, spd: w.spd / KT_MS, gust: w.gust / KT_MS } : w);
const wndKt = (el) => windKt(wnd(el));
const oatC = (v) => (UNITS.temp === 'f' ? C.conv.fToC(v) : v);
const qnhHpa = (v, u = pressUnit()) => (u === 'inhg' ? C.conv.inhgToHpa(v) : v);
const hpaOut = (hpa, u = pressUnit()) => (u === 'inhg' ? round(C.conv.hpaToInhg(hpa), 2) : round(hpa, 0));
const UNIT_LABEL = { wind: () => (UNITS.wind === 'ms' ? 'M/S' : 'KT'), temp: () => (UNITS.temp === 'f' ? '°F' : '°C'), press: () => (pressUnit() === 'inhg' ? 'IN HG' : 'hPa') };
function switchUnit(kind, I) {
  if (kind === 'wind') {
    const w = parseWind(I.wind.value), kt = w ? windKt(w) : null; // en kt, antes de cambiar la unidad
    UNITS.wind = UNITS.wind === 'ms' ? 'kt' : 'ms';
    if (w) I.wind.value = windText({ dir: w.dir, spd: kt.spd, gust: kt.gust || 0 });
    I.wind.dispatchEvent(new Event('input'));
  } else if (kind === 'temp') {
    const t = val(I.oat), c = ok(t) ? oatC(t) : NaN;
    UNITS.temp = UNITS.temp === 'f' ? 'c' : 'f';
    if (ok(c)) I.oat.value = round(UNITS.temp === 'f' ? C.conv.cToF(c) : c, 1);
    I.oat.dispatchEvent(new Event('input'));
  } else {
    const q = val(I.qnh), hpa = ok(q) ? qnhHpa(q) : NaN;
    UNITS.press = pressUnit() === 'hpa' ? 'inhg' : 'hpa';
    if (ok(hpa)) I.qnh.value = hpaOut(hpa);
    I.qnh.dispatchEvent(new Event('input'));
  }
}
/** Botón ± de la casilla: cambia el signo del número escrito (el teclado numérico de tabletas y móviles no trae el «−»). */
const signBtn = (el) => {
  const b = h('button', { type: 'button', class: 'opt-sign', title: T('Cambiar signo (+/−)', 'Change sign (+/−)'), 'aria-label': T('Cambiar signo (+/−)', 'Change sign (+/−)') }, '±');
  b.addEventListener('click', () => {
    const v = Number(el.value);
    if (el.value === '' || !Number.isFinite(v) || v === 0) return;
    el.value = String(-v);
    el.dispatchEvent(new Event('input'));
  });
  return b;
};
/** Unidad pulsable dentro de la casilla. */
const unitBtn = (kind, I) => {
  const b = h('button', { type: 'button', class: 'opt-unit opt-unit-btn', title: T('Cambiar unidad', 'Change unit'), 'aria-label': T('Cambiar unidad', 'Change unit') }, UNIT_LABEL[kind]());
  b.addEventListener('click', () => { switchUnit(kind, I); b.textContent = UNIT_LABEL[kind](); });
  return b;
};
const updSubs = (I, oatSub, qnhSub) => {
  const t = val(I.oat), q = val(I.qnh), u = pressUnit();
  oatSub.textContent = ok(t) ? (UNITS.temp === 'f' ? `(${round(C.conv.fToC(t), 1)} °C)` : `(${Math.round(C.conv.cToF(t))} °F)`) : '';
  qnhSub.textContent = ok(q) ? (u === 'hpa' ? `(${C.conv.hpaToInhg(q).toFixed(2)} IN HG)` : `(${Math.round(C.conv.inhgToHpa(q))} hPa)`) : '';
};
const out = (label, value, cls = '', subtext = '') => h('div', { class: `opt-o ${cls}` }, h('small', {}, label), h('b', {}, value, subtext ? h('i', {}, subtext) : null));
const vsp = (label, value) => h('div', { class: 'opt-vs' }, h('small', {}, label), h('b', {}, value, h('em', {}, ' KT')));
const subEl = () => h('small', { class: 'opt-sub' });

/** «320/8», «320/8G15» o «VRB/3» → { dir, spd, gust } (dir NaN si es variable) o null. */
export const parseWind = (t) => {
  const m = /^\s*(\d{3}|VRB)\s*\/\s*(\d{1,3}(?:\.\d)?)(?:\s*G\s*(\d{1,3}(?:\.\d)?))?\s*$/i.exec(t || '');
  return m ? { dir: m[1].toUpperCase() === 'VRB' ? NaN : Number(m[1]), spd: Number(m[2]), gust: m[3] ? Number(m[3]) : NaN } : null;
};
/** Pone la barra sola tras el tercer dígito del viento (320 → 320/); al borrar no la vuelve a poner. */
const windAuto = (el) => el.addEventListener('input', (e) => {
  if (String(e.inputType || '').startsWith('delete')) return;
  let v = el.value.toUpperCase().replace(/^(\d{3})(?=\d)/, '$1/');
  if (/^\d{3}$/.test(v)) v += '/';
  if (v !== el.value) el.value = v;
});
/** Con la presión en IN HG, pone el punto solo tras la segunda cifra (2992 → 29.92); al borrar no lo vuelve a poner. */
const qnhAuto = (el) => el.addEventListener('input', (e) => {
  if (pressUnit() !== 'inhg' || String(e.inputType || '').startsWith('delete')) return;
  const v = String(el.value);
  if (/^\d{3,}$/.test(v)) el.value = `${v.slice(0, 2)}.${v.slice(2)}`;
});
const windText = (w) => { // w en kt; se escribe en la unidad elegida
  const f = UNITS.wind === 'ms' ? (v) => Math.round(v * KT_MS * 10) / 10 : (v) => Math.round(v); // m/s con un decimal; kt enteros
  return `${Number.isFinite(w.dir) ? String(w.dir).padStart(3, '0') : 'VRB'}/${f(w.spd)}${w.gust ? `G${f(w.gust)}` : ''}`;
};

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view' });
  root.append(view);
  let active = peekPerfPrefill()?.kind || 'takeoff'; // desde Flight → Pistas se puede abrir ya en despegue o en aterrizaje
  let alive = true;
  let ready = false;
  const body = h('div', {});
  const TABS = [['takeoff', 'TAKEOFF'], ['dispatch', 'LANDING-DISPATCH'], ['enroute', 'LANDING-ENROUTE'], ['wb', 'WEIGHT & BALANCE']];

  const draw = () => {
    clear(body);
    const flight = store.get().flight;
    const settings = store.get().settings;
    if (!ready) { body.append(h('div', { class: 'opt-empty' }, '…')); return; }
    if (!runwayMeta()) body.append(dbStrip());
    // la franja CARGAR solo aparece cuando hay un perf-fcom nuevo que meter; al cargarlo, desaparece
    if (active !== 'wb' && perfStripNeeded()) body.append(perfStrip());
    const screen = active === 'takeoff' ? takeoffScreen(flight, settings) : landingScreen(flight, settings, active === 'enroute');
    body.append(screen);
  };
  const bar = h('nav', { class: 'opt-tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', disabled: id === 'wb', title: id === 'wb' ? T('Pendiente', 'Coming soon') : null, dataset: { id }, 'aria-selected': String(id === active),
    onClick: () => { forgetPerfPrefill(); active = id; [...bar.children].forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id))); draw(); },
  }, label)));
  view.append(h('div', { class: 'opt' }, body, bar));
  loadRunwayDb().then((d) => { RWY = d; ready = true; if (alive) draw(); });
  loadPerfDb().then(() => { if (alive && ready) draw(); });
  const offPerf = onPerfDb(() => { if (alive) draw(); });
  const offDb = onRunwayDb(async () => { RWY = await loadRunwayDb(); ready = true; if (alive) draw(); });
  const off = store.subscribe((_s, k) => { if (k.includes('flight')) draw(); });
  return () => { alive = false; forgetPerfPrefill(); off(); offDb(); offPerf(); procOff?.(); procOff = null; };
}

// ───── base de pistas ─────
function dbStrip() {
  const file = h('input', { type: 'file', accept: '.dat,.csv,.txt', hidden: true, onChange: async () => {
    const f = file.files?.[0];
    if (!f) return;
    try { const m = await importRunwayFile(f); toast(T(`Base de pistas cargada: ${fmtNum(m.airports)} aeropuertos`, `Runway database loaded: ${fmtNum(m.airports)} airports`), 'ok'); } catch { toast(T('El fichero no tiene el formato de runway_index.dat', 'The file is not in the runway_index.dat format'), 'error'); }
  } });
  return h('div', { class: 'opt-db' },
    h('span', {}, T('No se ha podido cargar la base de pistas. Carga tu runway_index.dat para elegir pistas e intersecciones.', 'The runway database could not be loaded. Load your runway_index.dat to choose runways and intersections.')),
    h('button', { type: 'button', class: 'opt-btn', onClick: () => file.click() }, T('CARGAR', 'LOAD')), file);
}

// ───── tablas del FCOM (despegue) ─────
/** El archivo trae todo lo actual: aterrizaje, límites de los tres derates y el rating 22K. */
const tablesFull = (f) => !!(f?.landing && f.limitsOf?.('TO-1') && f.limitsOf?.('TO-2') && f.rating?.('22k') && f.vref);

const PERF_EXPECTED = '2026-12-12-enfriado-nnc-macg'; // subir esto cada vez que se pase un perf-fcom nuevo
function perfStripNeeded() {
  const fc = getFcom();
  return !perfMeta() || !fc?.cooling || !fc?.nnc || !fc?.macg;
}
function perfStrip() {
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onChange: async () => {
    const f = file.files?.[0];
    if (!f) return;
    try { await importPerfFile(f); try { localStorage.setItem('vaea-perf-ack', PERF_EXPECTED); } catch {} toast(T('Tablas cargadas (despegue y aterrizaje)', 'Tables loaded (takeoff and landing)'), 'ok'); } catch { toast(T('Ese archivo no son las tablas del FCOM (perf-fcom.json)', 'That file is not the FCOM tables (perf-fcom.json)'), 'error'); }
    file.value = '';
  } });
  const fc = getFcom();
  const falta = !fc ? null : [!fc.cooling && 'enfriado', !fc.nnc && 'NNC', !fc.macg && 'MACG'].filter(Boolean);
  const texto = !perfMeta()
    ? T('Faltan las tablas del FCOM: despegue y aterrizaje usan un modelo aproximado. Carga perf-fcom.json una sola vez en este navegador.', 'The FCOM tables are missing: takeoff and landing use an approximate model. Load perf-fcom.json once in this browser.')
    : falta?.length
      ? T(`Al perf-fcom cargado le falta: ${falta.join(', ')}. Carga el actualizado.`, `The loaded perf-fcom is missing: ${falta.join(', ')}. Load the updated one.`)
      : T('Tablas FCOM cargadas (con enfriado, NNC y MACG). Puedes cargar un perf-fcom.json nuevo cuando quieras.', 'FCOM tables loaded (with cooling, NNC and MACG). You can load a new perf-fcom.json any time.');
  return h('div', { class: 'opt-db' }, h('span', {}, texto),
    h('button', { type: 'button', class: 'opt-btn', onClick: () => file.click() }, T('CARGAR', 'LOAD')), file);
}

/** Estado de pista: código RWYCC del 6 (seca) al 1 (mala), como en el OPT. */
const CONDS = () => [['dry', '6-DRY'], ['wet', '5-GOOD (WET)'], ['4', '4-GOOD TO MEDIUM'], ['3', '3-MEDIUM'], ['2', '2-MEDIUM TO POOR'], ['1', '1-POOR']];
const sameRwy = (a, b) => { const x = String(a || '').trim().toUpperCase(); return x === String(b || '').trim().toUpperCase() || matchRunway([x], b) === x; };
const rwyOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });

// ───── pantalla común ─────
function shell(flight, kind, cols, resultEl, toolbarExtra) {
  const reg = flight?.ofp?.aircraft?.reg || flight?.aircraft?.reg || '';
  return h('div', { class: 'opt-screen' },
    h('div', { class: 'opt-toolbar' },
      h('button', { type: 'button', class: 'opt-btn', onClick: toolbarExtra.metar }, T('RELLENAR CON METAR', 'FILL WITH METAR')),
      toolbarExtra.calc ? h('button', { type: 'button', class: 'opt-btn opt-calcbtn', onClick: toolbarExtra.calc }, 'CALC') : null),
    h('div', { class: 'opt-title' }, `${reg ? `${reg} - ` : ''}737-800 26K`),
    h('div', { class: 'opt-grid' }, ...cols),
    resultEl);
}

/** Pone viento, QNH y temperatura de un METAR ya leído en las casillas (en las unidades elegidas). */
function fillWx(I, m) {
  if (m.wind) I.wind.value = windText({ dir: m.wind.vrb ? NaN : m.wind.dir, spd: m.wind.spd, gust: m.wind.gust || 0 });
  if (m.qnh_hpa !== null && m.qnh_hpa !== undefined) I.qnh.value = hpaOut(m.qnh_hpa);
  if (m.temp !== null && m.temp !== undefined) I.oat.value = UNITS.temp === 'f' ? round(C.conv.cToF(m.temp), 1) : m.temp;
}

async function metarInto(icao, I, apply) {
  if (!icao) { toast(T('Escribe un aeropuerto (ICAO) primero', 'Type an airport (ICAO) first'), 'error'); return; }
  try {
    const raw = (await fetchMetars([icao], true))[icao];
    if (!raw) { toast(T(`Sin METAR de ${icao}`, `No METAR for ${icao}`), 'error'); return; }
    fillWx(I, parseMetar(raw));
    apply(); toast(T(`Datos del METAR de ${icao} aplicados`, `${icao} METAR data applied`), 'ok');
  } catch { toast(T('No se pudo descargar el METAR', 'Could not download the METAR'), 'error'); }
}

/** ARPT editable: se rellena con el aeropuerto del plan, pero se puede escribir otro (p. ej. para calcular un alternativo). */
function airportField(planIcao, I, onAny, restore) {
  I.arpt = inp(planIcao, { upper: true, ph: 'ICAO', max: 4 });
  const cur = () => I.arpt.value.trim().toUpperCase();
  I.arpt.addEventListener('input', () => { const v = I.arpt.value.toUpperCase(); if (v !== I.arpt.value) I.arpt.value = v; });
  let last = planIcao;
  const onIcao = async () => {
    const c = cur();
    if (c === last) return;
    last = c;
    if (c === planIcao) { restore(); onAny(); return; }
    restore(true); // otro aeropuerto: se vacían pista, longitud y elevación del plan
    onAny();
    if (/^[A-Z0-9]{4}$/.test(c) && !RWY?.[c]) { // solo si no está en la base de pistas
      const e = await fetchAirportElevFt(c);
      if (cur() !== c) return;
      if (e !== null) { I.elev.value = String(e); onAny(); }
    }
  };
  I.arpt.addEventListener('change', onIcao);
  I.arpt.addEventListener('input', () => { if (I.arpt.value.trim().length === 4) onIcao(); });
  return cur;
}

const windSub = (r, has) => { // componentes en kt → unidad elegida
  if (!has) return '';
  const f = (v) => Math.abs(Math.round(UNITS.wind === 'ms' ? v * KT_MS : v));
  return `${f(r.head)} ${r.head >= 0 ? 'HW' : 'TW'}/${f(r.cross)} XW ${UNIT_LABEL.wind()}`;
};


const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Etiquetas de la tabla del OPT para cada autofreno. */
const AB_LABEL = { MANUAL: 'MAX MANUAL', 1: 'AUTO BRK 1', 2: 'AUTO BRK 2', 3: 'AUTO BRK 3', MAX: 'MAX AUTO' };
const AB_COLOR = { MANUAL: '#2ee66b', 1: '#2ec5ff', 2: '#ff4fd8', 3: '#b06bff', MAX: '#ff8a3d' };

/** Pista opuesta: 14R → 32L, 09 → 27. */
function recipRwy(id) {
  const m = String(id || '').toUpperCase().match(/^(\d{2})([LRC])?$/);
  if (!m) return '';
  const n = (Number(m[1]) + 18) % 36 || 36;
  return String(n).padStart(2, '0') + ({ L: 'R', R: 'L', C: 'C' }[m[2]] || '');
}

/** Gráfico de la pista de aterrizaje: imitación sobria de una foto de satélite — hierba seca apagada, todo el
 *  pavimento (pista y calles de salida) en una sola silueta de hormigón con los entronques curvos, la pista en
 *  asfalto algo más oscuro con sus marcas longitudinales, y en cada calle solo su línea central amarilla fina y
 *  la marca de punto de espera, sin resaltar nada. Cada autofreno tiene su carril de frenada hasta la parada
 *  real (el recomendado, con el avión) y su leyenda de colores. Las salidas son las calles de rodaje que constan
 *  en la base de pistas para la pista opuesta (sus entradas de despegue son, al aterrizar en esta, las salidas):
 *  la boca de cada conector está centrada en el punto exacto de la salida. Sin lado
 *  conocido, se marca solo la posición y la distancia. Las salidas a la misma altura y del mismo lado se agrupan
 *  en una sola marca con todos los indicativos, y las etiquetas se reparten en filas según su ancho. */
function landingDiagram(r, { lda, rwy, exits, night = 0, phaseLabel = '', recAb = null, dthr = 0, hdg = null }) {
  const X0 = 34, W = 572, H = 54, total = (lda + dthr) * 1.03;
  const sx = (m) => X0 + ((Math.min(Math.max(m, -dthr), lda) + dthr) / total) * W;
  const TX = sx(0); // umbral real: con umbral desplazado, el pavimento empieza antes (en X0)
  const rwyNum = String(rwy || '').toUpperCase();
  // paleta según la luz en el aeropuerto: 0 día, 1 crepúsculo, 2 noche
  const pal = [
    { grass: ['#3b3e34', '#2f322a'], conc: ['#666a6e', '#565a5e'], asph: ['#43464a', '#3a3d41'], mark: 1 },
    { grass: ['#2f322a', '#262922'], conc: ['#52565a', '#45484c'], asph: ['#383b3f', '#303338'], mark: 0.85 },
    { grass: ['#20221d', '#191b17'], conc: ['#3f4245', '#34373a'], asph: ['#2b2d30', '#232527'], mark: 0.7 },
  ][night] || { grass: ['#3b3e34', '#2f322a'], conc: ['#666a6e', '#565a5e'], asph: ['#43464a', '#3a3d41'], mark: 1 };
  const endX = sx(lda);
  // grupos de salidas por lado (L/R en el sentido de aterrizaje, o sin lado) y proximidad (75 m)
  const groupSide = (side) => {
    const list = (exits || []).filter((x) => (x.side || null) === side).sort((a, b) => a.dist - b.dist);
    const gs = [];
    for (const x of list) {
      const g = gs[gs.length - 1];
      if (g && x.dist - g.last <= 75) { g.ids.push(x.id); g.dists.push(x.dist); g.last = x.dist; }
      else gs.push({ ids: [x.id], dists: [x.dist], last: x.dist, side });
    }
    for (const g of gs) {
      g.dist = Math.round(g.dists.reduce((a, b) => a + b, 0) / g.dists.length);
      g.idText = g.ids.join(' · ');
      g.distText = `${fmtNum(g.dist)} m`;
      g.halfW = Math.max(g.idText.length * 3.4, g.distText.length * 3.0) + 5;
      g.labelX = Math.min(Math.max(sx(g.dist) + (side ? 2 : 0), g.halfW + 2), 638 - g.halfW);
    }
    return gs;
  };
  const above = groupSide('L');
  const below = [...groupSide('R'), ...groupSide(null)].sort((a, b) => a.labelX - b.labelX);
  // etiquetas: antes de subir una fila, se corre un poco a la derecha en la misma fila;
  // solo sube si ni corriéndola cabe sin pisar la anterior
  const assignRows = (gs) => {
    const right = [];
    for (const g of gs) {
      const natural = g.labelX;
      let placed = false;
      for (let row = 0; row < right.length && !placed; row++) {
        const x = Math.max(natural, right[row] + 8 + g.halfW);
        if (x + g.halfW <= 638) { g.labelX = x; g.row = row; right[row] = x + g.halfW; placed = true; }
      }
      if (!placed) { g.row = right.length; right.push(g.labelX + g.halfW); }
      g.shifted = Math.abs(g.labelX - natural) > 6;
    }
    return right.length;
  };
  const rowsAbove = assignRows(above);
  const rowsBelow = assignRows(below);
  // geometría vertical según lo que haya que dibujar encima y debajo de la pista
  const Y = rowsAbove ? 112 + (rowsAbove - 1) * 34 : 64;
  const belowBase = below.some((g) => g.side === 'R') ? 58 : 26;
  const svgH = rowsBelow ? Y + H + belowBase + (rowsBelow - 1) * 34 + 23 : Y + H + 20;
  // silueta única del pavimento: la pista con un conector perpendicular de entronques curvos por cada salida con lado conocido
  // entronques recortados a los extremos de la pista: una salida junto a la cabecera no debe pasarse del pavimento
  const cl = (v) => Math.max(X0, Math.min(endX, v));
  const lobeUp = (x0) => `L ${cl(x0 - 36)} ${Y} C ${cl(x0 - 15)} ${Y}, ${cl(x0 - 12)} ${Y - 15}, ${cl(x0 - 12)} ${Y - 42} L ${cl(x0 + 14)} ${Y - 42} C ${cl(x0 + 14)} ${Y - 15}, ${cl(x0 + 17)} ${Y}, ${cl(x0 + 36)} ${Y}`;
  const lobeDown = (x0) => `L ${cl(x0 + 36)} ${Y + H} C ${cl(x0 + 17)} ${Y + H}, ${cl(x0 + 14)} ${Y + H + 15}, ${cl(x0 + 14)} ${Y + H + 42} L ${cl(x0 - 12)} ${Y + H + 42} C ${cl(x0 - 12)} ${Y + H + 15}, ${cl(x0 - 15)} ${Y + H}, ${cl(x0 - 36)} ${Y + H}`;
  let pave = `M ${X0} ${Y}`;
  for (const g of above) pave += lobeUp(sx(g.dist));
  pave += `L ${endX} ${Y} L ${endX} ${Y + H}`;
  for (const g of below.filter((x) => x.side === 'R').sort((a, b) => b.dist - a.dist)) pave += lobeDown(sx(g.dist));
  pave += `L ${X0} ${Y + H} Z`;
  // bocas de salida en cada borde: ahí se interrumpe la línea de borde de la pista
  const mouths = { L: [], R: [] };
  for (const g of [...above, ...below]) if (g.side) mouths[g.side].push([sx(g.dist) - 20, sx(g.dist) + 20]);
  const edgeLine = (y, side) => {
    let segs = '', from = X0;
    for (const [a, b] of mouths[side].sort((p, q) => p[0] - q[0])) {
      if (a > from) segs += `<line x1="${from}" y1="${y}" x2="${Math.min(a, endX)}" y2="${y}" stroke="#fff" stroke-width="1.2" opacity=".92"/>`;
      from = Math.max(from, b);
    }
    if (from < endX) segs += `<line x1="${from}" y1="${y}" x2="${endX}" y2="${y}" stroke="#fff" stroke-width="1.2" opacity=".92"/>`;
    return segs;
  };
  // Marcas según EASA (brief de Pelayo): 12 franjas de umbral en pista de 45 m; aiming point de dos barras
  // 45x6 m con 18 m de separación interior, a la distancia de tabla según LDA; TDZ patrón B cada 150 m
  // (dos barras por lado, una sola en el último par), omitiendo el par que cae junto al aiming point.
  // En los dos extremos, porque cada sentido tiene su zona de toma. Eje con trazos 30/20.
  const aimDist = lda >= 2400 ? 400 : lda >= 1200 ? 300 : lda >= 800 ? 250 : 150;
  const keys = Array.from({ length: 12 }, (_, i) => `<rect x="${TX + 3}" y="${Y + 4 + i * 4.15}" width="14" height="2.5" fill="#fff" opacity=".92"/>`
    + `<rect x="${endX - 17}" y="${Y + 4 + i * 4.15}" width="14" height="2.5" fill="#fff" opacity=".92"/>`).join('');
  const nPairs = lda >= 2400 ? 6 : lda >= 1500 ? 4 : lda >= 1200 ? 3 : lda >= 900 ? 2 : 1;
  const tdzPos = Array.from({ length: nPairs }, (_, i) => 150 * (i + 1)).filter((m) => Math.abs(m - aimDist) > 50 && m < lda - 100);
  const tdzEnd = (flip) => {
    // secuencia número → tres barras → aiming point → resto, con los huecos de siempre en pantalla
    // aunque la escala se comprima (umbral desplazado): las separaciones se respetan en píxeles
    const pairs = tdzPos.filter((m) => m > 150);
    const items = [
      ...pairs.filter((m) => m < aimDist).map((m, i) => ({ m, w: 10, n: 3 })),
      { m: aimDist, w: 18, aim: true },
      ...pairs.filter((m) => m > aimDist).map((m, i, a) => ({ m, w: 10, n: i === a.length - 1 ? 1 : 2 })),
    ];
    let cursor = TX + 42;
    for (const it of items) {
      it.x = Math.max(sx(it.m) + (it.m >= aimDist ? 6 : 0), cursor);
      cursor = it.x + it.w + 14;
    }
    let s = '';
    for (const it of items) {
      const x = flip ? endX - (it.x - TX) - it.w : it.x;
      if (it.aim) {
        s += `<rect x="${x}" y="${Y + 9}" width="18" height="7.1" fill="#fff" opacity=".92"/><rect x="${x}" y="${Y + H - 16.1}" width="18" height="7.1" fill="#fff" opacity=".92"/>`;
      } else {
        for (let k = 0; k < it.n; k++) {
          const o = 14 - k * 4;
          s += `<rect x="${x}" y="${Y + o}" width="10" height="2.2" fill="#fff" opacity=".92"/><rect x="${x}" y="${Y + H - o - 2.2}" width="10" height="2.2" fill="#fff" opacity=".92"/>`;
        }
      }
    }
    return s;
  };
  const tdz = tdzEnd(false) + tdzEnd(true);
  let chevrons = '';
  if (dthr) {
    // flechas según la distancia desplazada: una cada ~250 m, repartidas llenando la zona
    const nA = Math.max(1, Math.round(dthr / 250));
    const zonePx = TX - X0, stepPx = zonePx / nA, shaft = Math.min(24, stepPx * 0.55);
    for (let i = 0; i < nA; i++) {
      const cx = X0 + stepPx * (i + 0.5), cy = Y + H / 2;
      chevrons += `<path d="M ${cx - shaft / 2} ${cy} L ${cx + shaft / 2} ${cy} M ${cx + shaft / 2} ${cy} L ${cx + shaft / 2 - 6} ${cy - 4.5} M ${cx + shaft / 2} ${cy} L ${cx + shaft / 2 - 6} ${cy + 4.5}" fill="none" stroke="#fff" stroke-width="1.3" opacity=".85"/>`;
    }
  }
  const center = `<line x1="${TX + 34}" y1="${Y + H / 2}" x2="${endX - 34}" y2="${Y + H / 2}" stroke="#fff" stroke-width="1.3" stroke-dasharray="18 12" opacity=".92"/>`;
  const designators = `<text transform="translate(${TX + 26} ${Y + H / 2}) rotate(90)" fill="#fff" font-size="14" font-weight="800" letter-spacing="1" text-anchor="middle" opacity="${(0.92 * pal.mark).toFixed(2)}">${esc(rwyNum) || '--'}</text>`
    + `<text transform="translate(${endX - 26} ${Y + H / 2}) rotate(-90)" fill="#fff" font-size="14" font-weight="800" letter-spacing="1" text-anchor="middle" opacity="${(0.92 * pal.mark).toFixed(2)}">${esc(recipRwy(rwyNum))}</text>`;
  // el tramo de frenada recomendado, ligeramente teñido
  const recLane = r.list.find((x) => x.ab === r.ab);
  const overlay = recLane ? `<rect x="${TX}" y="${Y}" width="${Math.max(0, sx(recLane.real) - TX)}" height="${H}" fill="${AB_COLOR[r.ab]}" opacity=".08"/>` : '';
  // carriles de frenada: uno por autofreno, del umbral a su parada real; el recomendado, con el avión
  // parada de cada autofreno: triangulito sobre la pista señalando el punto, con guía casi invisible
  const lanes = r.list.map((x) => {
    const col = AB_COLOR[x.ab], rec = x.ab === r.ab, fits = x.real <= lda, px = sx(x.real);
    const s = rec ? 6 : 4.5;
    return `<path d="M${px - s},${Y - 10} L${px + s},${Y - 10} L${px},${Y - 2.5} Z" fill="${col}" stroke="${rec ? '#ffffff' : fits ? 'none' : '#ff4d4d'}" stroke-width="${rec ? 1.4 : 1.8}" opacity="${fits ? 1 : 0.8}"/>`
      + `<line x1="${px}" y1="${Y}" x2="${px}" y2="${Y + H}" stroke="${col}" stroke-width="1" opacity="${rec ? 0.45 : 0.3}"/>`;
  }).join('');
  // leyenda de autofrenos encima de la pista, en orden de parada y con el código de colores de los carriles
  let legendX = X0;
  const legend = [...r.list].sort((a, b) => a.real - b.real).map((x) => {
    const fits = x.real <= lda, col = AB_COLOR[x.ab];
    const label = x.ab === 'MANUAL' ? 'MANUAL' : x.ab === 'MAX' ? 'MAX' : `BRK ${x.ab}`;
    const text = `${label} ${fmtNum(x.real)} m${fits ? '' : ' ✗'}`;
    const s = `<circle cx="${legendX + 4}" cy="${14.5}" r="4" fill="${col}"${fits ? '' : ' stroke="#ff4d4d" stroke-width="1.8"'}/>`
      + `<text x="${legendX + 13}" y="18" fill="${col}" font-size="11" font-weight="${x.ab === r.ab ? 800 : 700}">${esc(`${label} ${fmtNum(x.real)} m`)}${fits ? '' : '<tspan fill="#ff4d4d" font-weight="800"> ✗</tspan>'}</text>`;
    legendX += 13 + text.length * 6.7 + 18;
    return s;
  }).join('');
  // en cada calle, solo lo que se ve en la foto: línea central amarilla fina desde la línea central de la
  // pista, curvándose hasta salir, y la marca de punto de espera
  const exitLabel = (g, yId, yDist) => `<text x="${g.labelX}" y="${yId}" fill="#f2f1ea" font-size="11" font-weight="700" text-anchor="middle">${esc(g.idText)}</text>`
    + `<text x="${g.labelX}" y="${yDist}" fill="#d8d7cc" font-size="9.5" text-anchor="middle">${esc(g.distText)}</text>`;
  const sided = [...above, ...below].filter((g) => g.side);
  const taxiMarks = sided.map((g) => {
    const x0 = sx(g.dist), up = g.side === 'L', s = up ? -1 : 1, edgeY = up ? Y : Y + H;
    // la línea amarilla viene por la central de la pista y gira en un arco amplio de 90°, como en la foto:
    // tangente a la pista al empezar y perpendicular al salir por el eje del conector
    const R = 32, cy = Y + H / 2;
    const centerLine = `<path d="M ${x0 - 20 - R} ${cy} L ${x0 + 1 - R} ${cy} A ${R} ${R} 0 0 ${up ? 0 : 1} ${x0 + 1} ${cy + s * R} L ${x0 + 1} ${edgeY + s * 38}" fill="none" stroke="#d4af37" stroke-width="1.4" opacity=".8"/>`;
    const hold = [17, 23].map((o) => `<line x1="${x0 - 10}" y1="${edgeY + s * o}" x2="${x0 + 12}" y2="${edgeY + s * o}" stroke="#d4af37" stroke-width="1.6" stroke-dasharray="4 3" opacity=".7"/>`).join('');
    // doble línea amarilla continua de límite de taxiway, solo fuera de la pista y bajo las luces azules;
    // entre dos calles muy juntas desaparecen las líneas interiores, como las azules
    const same = sided.filter((o) => o.side === g.side);
    const closePrev = same.some((o) => o.dist < g.dist && sx(g.dist) - sx(o.dist) < 34);
    const closeNext = same.some((o) => o.dist > g.dist && sx(o.dist) - sx(g.dist) < 34);
    const sub = (p, t) => { // subcurva cúbica desde t hasta 1 (de Casteljau)
      const l = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const a = l(p[0], p[1]), b = l(p[1], p[2]), c = l(p[2], p[3]), d = l(a, b), e = l(b, c), f = l(d, e);
      return [f, e, c, p[3]];
    };
    let edge = '';
    const sides = [
      { p: [[cl(x0 - 36), edgeY], [cl(x0 - 15), edgeY], [cl(x0 - 12), edgeY + s * 15], [cl(x0 - 12), edgeY + s * 42]], inn: 1, omit: closePrev, flush: x0 - 36 < X0, fx: x0 - 12 },
      { p: [[cl(x0 + 36), edgeY], [cl(x0 + 17), edgeY], [cl(x0 + 14), edgeY + s * 15], [cl(x0 + 14), edgeY + s * 42]], inn: -1, omit: closeNext, flush: x0 + 36 > endX, fx: x0 + 14 },
    ];
    for (const sd of sides) {
      if (sd.omit) continue;
      for (const off of [2.2, 4.6]) {
        const o = off * sd.inn;
        if (sd.flush) edge += `<path d="M ${sd.fx + o} ${edgeY + s * 2} L ${sd.fx + o} ${edgeY + s * 42}" fill="none" stroke="#d4af37" stroke-width="1.1" opacity=".85"/>`;
        else {
          const q = sub(sd.p.map(([x, y]) => [x + o, y]), 0.38);
          edge += `<path d="M ${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)} C ${q[1][0].toFixed(1)} ${q[1][1].toFixed(1)}, ${q[2][0].toFixed(1)} ${q[2][1].toFixed(1)}, ${q[3][0].toFixed(1)} ${q[3][1].toFixed(1)}" fill="none" stroke="#d4af37" stroke-width="1.1" opacity=".85"/>`;
        }
      }
    }
    return edge + centerLine + hold;
  }).join('');
  // de noche, las luces con sus colores: borde blanco (amarillo los últimos 600 m), umbral verde, extremo
  // rojo, eje blanco (alterno rojo/blanco de 900 a 300 m del extremo y rojo en los últimos 300), calles con borde azul y eje verde, y el PAPI perpendicular a la pista a 300 m del umbral, a la izquierda
  let lights = '';
  if (night > 0) {
    const dot = (x, y, c, r = 1.15) => `<circle cx="${x}" cy="${y}" r="${(r * 2.6).toFixed(1)}" fill="${c}" opacity=".16"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
    // separaciones de la normativa (Anexo 14 / AIP): borde cada 60 m, eje cada 30 m, zona de toma cada 30 m
    for (let m = -Math.floor(dthr / 60) * 60; m <= lda; m += 60) {
      const lx = sx(m), c = m < 0 ? '#ff4d4d' : lda - m <= 600 ? '#ffd76b' : '#ffffff';
      if (!mouths.L.some(([a, b]) => lx > a - 2 && lx < b + 2)) lights += dot(lx, Y + 2.5, c);
      if (!mouths.R.some(([a, b]) => lx > a - 2 && lx < b + 2)) lights += dot(lx, Y + H - 2.5, c);
    }
    if (dthr) for (let i = 0; i < 5; i++) lights += dot(TX, Y - 5 - i * 5.5, '#2ee66b', 1.3) + dot(TX, Y + H + 5 + i * 5.5, '#2ee66b', 1.3);
    for (let i = 0; i < 10; i++) {
      const ly = Y + 4 + i * (H - 8) / 9;
      lights += dot(TX + 2, ly, '#2ee66b', 1.3) + dot(endX - 2, ly, '#ff4d4d', 1.3);
    }
    let ci = 0;
    for (let m = 30; m < lda; m += 30, ci++) {
      const rem = lda - m;
      lights += dot(sx(m), Y + H / 2, rem <= 300 ? '#ff4d4d' : rem <= 900 && ci % 2 ? '#ff4d4d' : '#ffffff', 1.0);
    }
    const blueSeen = [];
    const blueDot = (x, y) => {
      // si dos calles están tan juntas que sus luces se mezclarían, no se sobreponen: la segunda se omite
      if (blueSeen.some(([a, b]) => Math.hypot(a - x, b - y) < 8)) return '';
      blueSeen.push([x, y]);
      return dot(x.toFixed(1), y.toFixed(1), '#3b82f6', 1.2);
    };
    const bez = (p0, p1, p2, p3, t) => {
      const u = 1 - t;
      return [u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
              u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]];
    };
    for (const g of sided) {
      const x0 = sx(g.dist), up = g.side === 'L', s = up ? -1 : 1, edgeY = up ? Y : Y + H;
      // dos verdes pegadas: entre ellas no van azules, ni de una ni de la otra
      const same = sided.filter((o) => o.side === g.side && o !== g);
      const closePrev = same.some((o) => o.dist < g.dist && sx(g.dist) - sx(o.dist) < 34);
      const closeNext = same.some((o) => o.dist > g.dist && sx(o.dist) - sx(g.dist) < 34);
      // cada lado por su cuenta: curvado siguiendo el pavimento, salvo el lado que se corta a ras
      // en la cabecera, que se queda recto
      for (const t of [0.18, 0.38, 0.58, 0.78, 0.95]) {
        const o = 5 + (t - 0.18) / 0.77 * 34;
        if (closePrev) { /* coincide con la columna de la calle anterior */ }
        else if (x0 - 36 < X0) lights += blueDot(x0 - 9.5, edgeY + s * o);
        else {
          const [lx, ly] = bez([x0 - 36, edgeY], [x0 - 15, edgeY], [x0 - 12, edgeY + s * 15], [x0 - 12, edgeY + s * 42], t);
          lights += blueDot(lx + 2.5, ly);
        }
        if (!closeNext) {
          if (x0 + 36 > endX) lights += blueDot(x0 + 11.5, edgeY + s * o);
          else {
            const [rx, ry] = bez([x0 + 36, edgeY], [x0 + 17, edgeY], [x0 + 14, edgeY + s * 15], [x0 + 14, edgeY + s * 42], t);
            lights += blueDot(rx - 2.5, ry);
          }
        }
      }
      const R = 32, cy = Y + H / 2, ccx = x0 + 1 - R, ccy = cy + s * R;
      for (const deg of [82, 64, 46, 28, 10]) {
        const a = deg * Math.PI / 180;
        lights += dot((ccx + R * Math.cos(a)).toFixed(1), (ccy - s * R * Math.sin(a)).toFixed(1), '#2ee66b', 1.1);
      }
      for (const o of [17, 26, 35]) lights += dot(x0 + 1, edgeY + s * o, '#2ee66b', 1.1);
    }
    const px = sx(300);
    ['#ff4d4d', '#ff4d4d', '#ffffff', '#ffffff'].forEach((c, i) => { lights += dot(px, Y - 9 - i * 6, c, 2.1); });
  }
  const aboveSvg = above.map((g) => (g.row || g.shifted
    ? `<line x1="${g.labelX}" y1="${Y - 45 - g.row * 34}" x2="${sx(g.dist) + 1}" y2="${Y - 42}" stroke="#d8d7cc" stroke-width="1" opacity=".35"/>`
    : '') + exitLabel(g, Y - 63 - g.row * 34, Y - 49 - g.row * 34)).join('');
  const belowSvg = below.map((g) => {
    const yId = Y + H + belowBase + g.row * 34;
    if (g.side === 'R') return (g.row || g.shifted
      ? `<line x1="${g.labelX}" y1="${yId - 14}" x2="${sx(g.dist) + 1}" y2="${Y + H + 42}" stroke="#d8d7cc" stroke-width="1" opacity=".35"/>`
      : '') + exitLabel(g, yId, yId + 13);
    const x0 = sx(g.dist);
    const ghost = `<rect x="${x0 - 12}" y="${Y - 34}" width="26" height="34" fill="${pal.conc[1]}" opacity=".4" stroke="#d8d7cc" stroke-width="1" stroke-dasharray="4 3"/>`
      + `<rect x="${x0 - 12}" y="${Y + H}" width="26" height="34" fill="${pal.conc[1]}" opacity=".4" stroke="#d8d7cc" stroke-width="1" stroke-dasharray="4 3"/>`;
    return ghost + `<line x1="${x0}" y1="${Y + H + 34}" x2="${x0}" y2="${yId - 11}" stroke="#d8d7cc" stroke-width="1.2" opacity=".5"/>`
      + exitLabel(g, yId, yId + 13);
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${svgH}" role="img" aria-label="${T('Gráfico de pista de aterrizaje', 'Landing runway graphic')}">
    <defs>
      <linearGradient id="vaeaGrassGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.grass[0]}"/><stop offset="1" stop-color="${pal.grass[1]}"/></linearGradient>
      <linearGradient id="vaeaConcGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.conc[0]}"/><stop offset="1" stop-color="${pal.conc[1]}"/></linearGradient>
      <linearGradient id="vaeaAsphGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.asph[0]}"/><stop offset="1" stop-color="${pal.asph[1]}"/></linearGradient>
      <clipPath id="vaeaPaveClip"><path d="${pave}"/></clipPath>
    </defs>
    <rect x="2" y="30" width="636" height="${svgH - 32}" rx="10" fill="url(#vaeaGrassGrad)"/>
    <path d="${pave}" fill="#000" opacity=".28" transform="translate(0 3)"/>
    <path d="${pave}" fill="url(#vaeaConcGrad)"/>
    <rect x="${X0}" y="${Y}" width="${endX - X0}" height="${H}" fill="url(#vaeaAsphGrad)"/>
    ${overlay}<g opacity="${pal.mark}">${edgeLine(Y, 'L')}${edgeLine(Y + H, 'R')}${chevrons}${keys}${tdz}${center}${taxiMarks}</g>
    ${lights}${lanes}${designators}${legend}${aboveSvg}${belowSvg}
  </svg>`;
  return h('div', { class: 'opt-diag' },
    h('div', { class: 'opt-dh' },
      h('div', { class: 'opt-dl' }, h('span', {}, `${T('Pista', 'Runway')} ${rwy || '–'}${hdg ? ` · ${String(hdg).padStart(3, '0')}°` : ''} · LDA ${fmtNum(lda)} m${phaseLabel ? ` · ${phaseLabel}` : ''}`)),
      h('div', { class: 'opt-dm' }, h('span', {}, T('Carril de frenada por autofreno, del umbral a la parada real', 'Braking lane per autobrake, from threshold to actual stop'))),
      h('div', { class: 'opt-dv' }, recAb && recAb !== r.ab
        ? `${T('Seleccionado', 'Selected')}: ${AB_LABEL[r.ab]} · ${T('Recomendado', 'Recommended')}: ${AB_LABEL[recAb]}`
        : `${T('Recomendado', 'Recommended')}: ${AB_LABEL[r.ab]}`)),
    h('div', { class: 'opt-dsvg' }, document.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true)));
}

// ───── diagrama de pista (AE-GO / EO-GO / ACCEL-STOP) ─────
function diagram(r, { rwy, tora, cwy, swy, cond }) {
  const eo = r.reqM, ae = Math.round(eo * 0.952), asd = r.tableDist ? eo : Math.round(eo * 0.656 * (1 + (rwycc(cond).tk - 1) * 0.6)); // con las tablas del FPPM la V1 es equilibrada: parar = seguir
  const total = Math.max(tora + Math.max(cwy, swy), eo, ae, asd) * 1.02, X0 = 46, W = 520;
  const sx = (m) => X0 + (Math.min(m, total) / total) * W;
  const bar = (y, m, col, label) => `<line x1="${X0}" y1="${y}" x2="${sx(m)}" y2="${y}" stroke="${col}" stroke-width="3"/><line x1="${sx(m)}" y1="${y - 6}" x2="${sx(m)}" y2="${y + 6}" stroke="${col}" stroke-width="2"/><text x="${sx(m) - 6}" y="${y - 5}" fill="${col}" font-size="10" text-anchor="end">${label}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 96" role="img" aria-label="${T('Diagrama de pista', 'Runway diagram')}">
    <rect x="${X0}" y="10" width="${(tora / total) * W}" height="76" fill="#4a4d52"/>
    ${cwy > 0 ? `<rect x="${sx(tora)}" y="10" width="${(Math.min(cwy, total - tora) / total) * W}" height="76" fill="#2a3a52" opacity=".9"/>` : ''}
    ${swy > 0 ? `<rect x="${sx(tora)}" y="10" width="${(Math.min(swy, total - tora) / total) * W}" height="76" fill="url(#hatch)" opacity=".7"/>` : ''}
    <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="#d6b24a"/></pattern></defs>
    <rect x="4" y="10" width="${X0 - 6}" height="76" fill="#d9dde3"/>
    <text transform="translate(30 48) rotate(-90)" fill="#111" font-size="20" font-weight="700" text-anchor="middle">${esc(rwy) || '--'}</text>
    ${bar(28, ae, '#31d36b', 'AE-GO')}${bar(48, eo, '#f04fd2', 'EO-GO')}${bar(68, asd, '#38c5f2', 'ACCEL-STOP')}
  </svg>`;
  const m = (v) => `${fmtNum(v)} M`;
  const hw = r.head;
  return h('div', { class: 'opt-diag' },
    h('div', { class: 'opt-dh' },
      h('div', { class: 'opt-dl' }, h('span', { class: 'g' }, `AE-GO: ${m(ae)}`), h('span', { class: 'm' }, `EO-GO: ${m(eo)}`), h('span', { class: 'c' }, `ACCEL-STOP: ${m(asd)}`)),
      h('div', { class: 'opt-dm' }, h('span', {}, `TORA: ${m(tora)}`), h('span', {}, `CWY: ${m(cwy)}`), h('span', {}, `SWY: ${m(swy)}`)),
      h('div', { class: 'opt-dv' }, r.overweight ? T('V1: NO VÁLIDA', 'V1: NOT VALID') : T('V1: EQUILIBRADA', 'V1: BALANCED')),
      h('div', { class: 'opt-dw' }, h('b', {}, '⚑'), h('span', {}, `${hw >= 0 ? 'HW' : 'TW'} ${Math.abs(Math.round(hw))}`), h('span', {}, `XW ${Math.abs(Math.round(r.cross))}`))),
    h('div', { class: 'opt-dsvg' }, document.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true)));
}

// ───── Despegue ─────
function takeoffScreen(flight, settings) {
  const o = flight?.ofp;
  const u = settings.weight;
  const tlr = o?.tlr?.takeoff;
  const pr = tlr?.runways?.find((r) => r.ident === tlr.planned) || tlr?.runways?.[0];
  const planIcao = flight?.dep?.icao || '';
  const I = {
    rwy: inp(tlr?.planned || o?.origin?.rwy || '', { upper: true, ph: '36L', w: '5.2em' }), elev: inp(round(o?.origin?.elevFt), { type: 'number', w: '6em' }),
    tora: inp(round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), { type: 'number', w: '6em' }),
    wind: inp('', { ph: 'HHH/SS', max: 13, upper: true }), oat: inp('', { type: 'number' }), qnh: inp('', { type: 'number' }),
    cg: inp('', { type: 'number' }), w: inp(weightIn(o?.weights?.tow ?? (o?.weights?.zfw && o?.fuel?.takeoff ? o.weights.zfw + o.fuel.takeoff : null), o?.units || 'kg', u), { type: 'number' }),
    cwy: inp(0, { type: 'number', w: '6em' }), swy: inp(0, { type: 'number', w: '6em' }), slope: inp(0, { type: 'number', w: '6em' }),
  };
  windAuto(I.wind); qnhAuto(I.qnh);
  const S = {
    intx: sel([['ALL', 'FULL']], 'ALL'), // «FULL» = pista entera; el valor interno sigue siendo 'ALL'
    cond: shortCond(sel(CONDS(), 'dry')),
    rtg: sel([['OPT', 'OPTIMUM'], ['TO', 'TO (26K)'], ['TO-1', 'TO-1 (24K)'], ['TO-2', 'TO-2 (22K)']], 'OPT'),
    flap: sel([['OPT', 'OPTIMUM'], [1, 'FLAP 1'], [5, 'FLAP 5'], [10, 'FLAP 10'], [15, 'FLAP 15'], [25, 'FLAP 25']], 'OPT'),
    ac: sel([['AUTO', 'AUTO'], ['ON', 'BLEEDS ON'], ['OFF', 'BLEEDS OFF']], 'AUTO'),
    atm: h('div', { class: 'opt-in opt-static', 'aria-disabled': 'true', title: T('Valor por defecto, no se puede cambiar', 'Default value, cannot be changed') }, 'MAX'), // ATM máximo: fijo, en blanco
    ic: sel([['OFF', 'OFF'], ['BAL', 'BALANCED'], ['MAX', 'MAX']], 'OFF'),
    rev: sel([['ON', 'ALL OP'], ['OFF', 'INOP']], 'ON'),
    ai: sel([['OFF', 'OFF'], ['ENG', 'ENGINE'], ['ENGWING', 'ENGINE + WING']], 'OFF'),
  };
  // CG de despegue del Zibo: se rellena solo cuando el embarque ha terminado (y mientras no lo hayas escrito tú)
  {
    const NAMES = ['laminar/B738/fms/calc_to_cg', 'laminar/B738/actual_cg_mac'];
    let boarded = false, auto = '', busy = false;
    const offX = watchXPlane((x) => { const b = x?.state?.board; boarded = !!b && !b.active && (Number(b.pax) > 0 || Number(b.cargo) > 0); });
    const readCg = async () => {
      const list = await xpList('datarefs');
      const ids = NAMES.map((n) => list.find((d) => d.name === n)?.id);
      const sock = xpSocket(); await sock.ready;
      try {
        const got = new Map(); const off = sock.onValues((d) => { for (const [k, v] of Object.entries(d)) got.set(Number(k), v); });
        await sock.subscribe(ids.filter((v) => v != null));
        for (let i = 0; i < 25 && !got.size; i += 1) await new Promise((r) => setTimeout(r, 100));
        off();
        for (const id of ids) { const v = Number(got.get(id)); if (Number.isFinite(v) && v > 0) return Math.round(v * 10) / 10; }
      } finally { sock.close(); }
      return null;
    };
    const tick = async () => {
      if (!document.body.contains(I.cg) && tickN > 2) { clearInterval(iv); offX(); return; }
      tickN += 1;
      if (auto !== '' && tickN % 5) return; // ya relleno: se revisa cada ~20 s
      if (busy || !boarded || (I.cg.value !== '' && I.cg.value !== auto)) return;
      busy = true;
      try { const v = await readCg(); if (v !== null && String(v) !== I.cg.value && (I.cg.value === '' || I.cg.value === auto)) { auto = String(v); I.cg.value = auto; I.cg.dispatchEvent(new Event('input', { bubbles: true })); } } catch { /* sin X-Plane: se queda como estaba */ } finally { busy = false; }
    };
    let tickN = 0;
    const iv = setInterval(tick, 4000); setTimeout(tick, 800);
  }
  const planTora = round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), planRwy = tlr?.planned || o?.origin?.rwy || '', planElev = round(o?.origin?.elevFt);
  let tmode = 'ATM'; // ATM = empuje reducido por temperatura asumida; FULL = empuje pleno
  const mode = () => tmode;
  let icaoNow = () => planIcao;
  const usePr = () => (icaoNow() === planIcao && sameRwy(I.rwy.value, tlr?.planned || pr?.ident) ? pr : null);
  const res = h('div', { class: 'opt-res' });
  const notes = h('div', { class: 'opt-notes' });
  let last = null;

  const calc = () => {
    calcEl?.classList.remove('stale');
    clear(res); clear(notes);
    const w = val(I.w), elev = val(I.elev), oat = oatC(val(I.oat)), qv = qnhHpa(val(I.qnh)), cg = val(I.cg);
    const tora = S.intx.value === 'ALL' && !(val(I.tora) > 0) ? NaN : val(I.tora);
    // Límites de peso y CG: si alguno está fuera (o falta el CG) no se calcula
    I.w.classList.remove('bad'); I.cg.classList.remove('bad');
    if (ok(w)) {
      const wk = u === 'lb' ? C.conv.lbToKg(w) : w;
      const lim = checkTakeoff({ wKg: wk, cg });
      if (!lim.ok) {
        const wu = (kg) => fmtNum(weightOut(kg, 'kg')), band = `${lim.fwd.toFixed(1)} – ${lim.aft.toFixed(1)} % MAC`;
        const msg = {
          'w-high': T(`Peso de despegue fuera de límites: el máximo es ${wu(lim.wMax)} ${u}.`, `Takeoff weight out of limits: the maximum is ${wu(lim.wMax)} ${u}.`),
          'w-low': T(`Peso de despegue fuera de límites: el mínimo es ${wu(lim.wMin)} ${u}.`, `Takeoff weight out of limits: the minimum is ${wu(lim.wMin)} ${u}.`),
          'cg-missing': T(`Introduce el CG. Con este peso debe estar entre ${band}.`, `Enter the CG. At this weight it must be between ${band}.`),
          'cg-low': T(`CG fuera de límites: con este peso debe estar entre ${band}.`, `CG out of limits: at this weight it must be between ${band}.`),
          'cg-high': T(`CG fuera de límites: con este peso debe estar entre ${band}.`, `CG out of limits: at this weight it must be between ${band}.`),
        }[lim.kind];
        if (lim.kind.startsWith('w-')) I.w.classList.add('bad'); else if (lim.kind !== 'cg-missing') I.cg.classList.add('bad');
        res.append(h('div', { class: 'opt-warn opt-lim' }, msg)); last = null; return;
      }
    }
    if (!ok(w, elev, oat, qv, tora)) { res.append(h('div', { class: 'opt-empty' }, T('Elige aeropuerto y pista de la base de datos y rellena viento, OAT y QNH. El peso viene del plan de vuelo.', 'Choose an airport and runway from the database and fill in wind, OAT and QNH. The weight comes from the flight plan.'))); last = null; return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const inp0 = { wKg, flap: S.flap.value === 'OPT' ? 'OPT' : Number(S.flap.value), oat, qnh: qv, elevFt: elev, runwayM: tora + (S.cond.value === 'dry' ? 0.5 * Math.max(0, val(I.cwy) || 0) : 0), cwyM: Math.max(0, val(I.cwy) || 0), swyM: Math.max(0, val(I.swy) || 0), toraM: tora, cond: S.cond.value, ac: S.ac.value, ai: S.ai.value, slope: val(I.slope) || 0, cg: ok(cg) ? cg : 26, rwy: I.rwy.value, wd: wndKt(I.wind).dir, ws: wndKt(I.wind).spd, fcom: getFcom() };
    const ic = { OFF: 0, BAL: 3, MAX: 6 }[S.ic.value]; // improved climb: V2 mayor (aprox.)
    // Se calculan las dos opciones a la vez (FULL y ATM); el botón FULL/ATM solo cambia cuál se ve
    const both = (thrust, noAtm = false, flap = inp0.flap) => {
      const r = computeTakeoff({ ...inp0, flap, thrust, noAtm });
      r.v1 += ic; r.vr += ic; r.v2 += ic;
      if (S.rev.value === 'OFF' && S.cond.value !== 'dry') r.v1 -= 2; // sin reversa, menos margen de parada en pista no seca
      return r;
    };
    const atm = both(S.rtg.value);
    last = {
      wKg, w, cg, tora, u, rwy: I.rwy.value, intx: S.intx.value, cwy: Math.max(0, val(I.cwy) || 0), swy: Math.max(0, val(I.swy) || 0), cond: S.cond.value,
      mfra: Math.round((elev + 1000) / 100) * 100, // altitud mínima de retracción de flaps: 1000 ft AGL
      ATM: atm, // FULL usa el mismo flap que ATM (el que se pone en el avión); con un rating reducido, FULL = ese derate a la OAT real, sin temperatura asumida
      FULL: ['TO-1', 'TO-2'].includes(S.rtg.value) ? both(S.rtg.value, true, atm.flap) : both('FULL', false, atm.flap),
    };
    show();
  };
  // Pinta el resultado del modo elegido (FULL o ATM) con los datos del último cálculo; no recalcula
  const show = () => {
    if (!last) return;
    clear(res); clear(notes);
    const { wKg, w, cg, tora, u: wu, mfra } = last, r = last[tmode];
    const name = r.derate === 'TO' ? (r.sel ? 'FLEX' : 'TO') : `R-${r.derate}`;
    res.append(
      h('div', { class: 'opt-top' },
        h('div', { class: 'opt-mark' }, mode()),
        h('div', { class: 'opt-ol' },
          out('FLAP', String(r.flap)), out('MFRA', `${fmtNum(mfra)} ft MSL`, '', '(1000 AGL)'), out('TRIM', r.trim.toFixed(1), '', ok(cg) ? `CG ${cg} %` : ''),
          out('RWY / INTX', `${last.rwy || '–'}/${last.intx === 'ALL' ? 'FULL' : last.intx}`), h('div', { class: 'opt-o' }), h('div', { class: 'opt-o' }),
          out('TOGW', `${fmtNum(w)} ${wu.toUpperCase()}`), out(name, r.n1.toFixed(1), 'hot'), out('SEL TEMP', r.sel ? `${r.sel} C` : '–')),
        h('div', { class: 'opt-or' }, vsp('V1', r.v1), vsp('VR', r.vr), vsp('V2', r.v2), h('div', { class: 'opt-vref' }, h('small', {}, 'Vref40'), h('b', {}, `${getFcom()?.vref?.(40, wKg) ?? vref40(wKg)} KT`)))));
    res.append(diagram(r, { rwy: last.rwy, tora, cwy: last.cwy, swy: last.swy, cond: last.cond }));
    if (r.fullForced) notes.append(h('div', { class: 'opt-info' }, T('Con esta pista (código 3 o menor) no se usa empuje reducido: se calcula con empuje pleno.', 'On this runway (code 3 or lower) reduced thrust is not used: the calculation uses full thrust.')));
    if (r.overweight) notes.append(h('div', { class: 'opt-warn' }, T(`La pista no da para este peso con empuje pleno. Peso máximo estimado: ${fmtNum(weightOut(r.limitKg, 'kg'))} ${wu}. Quita peso, usa otra pista o baja el flap a 15 si la pista es corta.`, `The runway is too short for this weight at full thrust. Estimated maximum weight: ${fmtNum(weightOut(r.limitKg, 'kg'))} ${wu}. Reduce weight, use another runway or lower the flap to 15 if the runway is short.`)));
    if (usePr() && pr.v1 && pr.vr && pr.v2) notes.append(h('div', { class: 'opt-info' }, `SimBrief TLR ${T('para', 'for')} ${tlr.planned || pr.ident}: V1 ${pr.v1} · VR ${pr.vr} · V2 ${pr.v2}${pr.flaps ? ` · flap ${pr.flaps}` : ''}${pr.thrust ? ` · ${pr.thrust}` : ''}. ${T('Si tu OPT o el TLR dicen otra cosa, mandan ellos.', 'If your OPT or the TLR say something different, they take priority.')}`));
    if (r.fcom) notes.append(h('div', { class: 'opt-info' }, r.fcomLimits
      ? T('Tablas Boeing (FPPM y FCOM) por rating y flap: V1, VR, V2, trim, N1, temperatura asumida y pesos límite (campo y ascenso). Distancias aproximadas en el diagrama.', 'V1, VR, V2, trim, N1, assumed temperature and weight limits (field and climb) come from the Boeing tables (FPPM and FCOM) for each rating and flap. The diagram distances are approximate.')
      : T('V1, VR, V2, trim, N1 y temperatura asumida salen del FCOM. Distancias y pesos límite son aproximados (el FCOM solo trae límites con flap 5, pista seca o mojada).', 'V1, VR, V2, trim, N1 and assumed temperature come from the FCOM tables. Distances and weight limits are approximate (the FCOM only has limits for flap 5 on dry or wet runways).')));
    if (r.fcomFlags?.outOfTable || r.fcomFlags?.weightOutOfTable) notes.append(h('div', { class: 'opt-warn' }, T('Algún dato queda fuera de las tablas del FCOM (peso, temperatura o altitud): se ha usado el valor del borde de la tabla.', 'Some input is outside the FCOM tables (weight, temperature or altitude): the table edge value was used.')));
    notes.append(h('div', { class: 'opt-info' }, T('Cálculo aproximado del 737-800 (CFM56-7B26) para volar con realismo. No es el OPT oficial ni sirve para vuelo real.', 'Approximate 737-800 (CFM56-7B26) calculation for realistic simming. It is not the official OPT and is not for real flight.')));
  };
  let rwyRec = null;
  const rwySel = h('select', { class: 'opt-in opt-sel', 'aria-label': 'RWY' });
  const rows = {};
  const dbAirport = () => RWY?.[icaoNow()] || null;
  const syncRwyUi = () => {
    const ap = dbAirport();
    I.rwy.style.display = ap ? 'none' : '';
    rwySel.style.display = ap ? '' : 'none';
    ['elev', 'cwy', 'swy', 'slope'].forEach((k) => { if (rows[k]) rows[k].style.display = ap ? 'none' : ''; });
    if (ap) {
      const list = Object.keys(ap).filter((k) => !ap[k].use || ap[k].use.includes('T')).sort(rwyOrder);
      rwySel.replaceChildren(...list.map((k) => h('option', { value: k }, k)));
      const cur = I.rwy.value.trim().toUpperCase();
      rwySel.value = matchRunway(list, cur) || list[0];
      if (I.rwy.value !== rwySel.value) I.rwy.value = rwySel.value;
    }
  };
  // INTX: la lista desplegada muestra la distancia («K3 · 1800 m»), pero en la casilla, ya elegida, solo el nombre («K3»)
  let intxLong = new Map();
  const intxExpand = () => { for (const o of S.intx.options) if (intxLong.has(o.value)) o.textContent = intxLong.get(o.value); };
  const intxShort = () => { const o = S.intx.selectedOptions[0]; if (o && intxLong.has(o.value)) o.textContent = o.value; };
  ['focus', 'mousedown', 'touchstart'].forEach((ev) => S.intx.addEventListener(ev, intxExpand, { passive: true }));
  ['change', 'blur'].forEach((ev) => S.intx.addEventListener(ev, intxShort));
  const buildIntx = () => {
    rwyRec = lookupRunway(RWY, icaoNow(), I.rwy.value);
    const keep = S.intx.value;
    const allIntx = [...(rwyRec?.intx || [])].sort((p, q) => q.tora - p.tora || p.id.localeCompare(q.id, 'en', { numeric: true }));
    const marked = allIntx.some((x) => x.use);
    const list = marked ? allIntx.filter((x) => x.use && x.use.includes('T')) : allIntx;
    intxLong = new Map(list.map((x) => [x.id, `${x.id} · ${x.tora} m`]));
    S.intx.replaceChildren(h('option', { value: 'ALL' }, 'FULL'), ...list.map((x) => h('option', { value: x.id }, intxLong.get(x.id))));
    S.intx.value = [...S.intx.options].some((o2) => o2.value === keep) ? keep : 'ALL';
    intxShort();
  };
  const refreshRunway = () => { syncRwyUi(); buildIntx(); applyDb(); };
  const applyDb = () => {
    if (!rwyRec) return;
    const x = S.intx.value === 'ALL' ? rwyRec : rwyRec.intx.find((i) => i.id === S.intx.value);
    if (x) { I.tora.value = x.tora; I.cwy.value = x.cwy ?? Math.max(0, x.toda - x.tora); I.swy.value = x.swy ?? Math.max(0, x.asda - x.tora); }
    I.elev.value = rwyRec.elev; I.slope.value = rwyRec.slope;
  };
  I.rwy.addEventListener('input', () => { buildIntx(); applyDb(); });
  rwySel.addEventListener('change', () => { I.rwy.value = rwySel.value; I.rwy.dispatchEvent(new Event('input')); });
  S.intx.addEventListener('change', applyDb);
  const windSubEl = subEl(), oatSub = subEl(), qnhSub = subEl();
  const updWind = () => {
    const hdg = C.runwayHeading(I.rwy.value); const w = wndKt(I.wind);
    windSubEl.textContent = hdg !== null && ok(w.dir, w.spd) ? windSub(C.windComponents(w.dir, w.spd, hdg), true) : '';
    updSubs(I, oatSub, qnhSub);
  };
  // Despegue: no se calcula (ni avisa) mientras se escribe; solo al pulsar CALC. Al cambiar un dato se borra el resultado anterior.
  const hint = () => h('div', { class: 'opt-empty' }, T('Pulsa CALC para calcular.', 'Press CALC to calculate.'));
  let calcEl = null; // botón CALC: resaltado mientras hay datos sin calcular
  const clearRes = () => { calcEl?.classList.add('stale'); clear(res); clear(notes); I.w.classList.remove('bad'); I.cg.classList.remove('bad'); res.append(hint()); last = null; };
  const onAny = () => { updWind(); clearRes(); };
  [...Object.values(I), ...Object.values(S)].forEach((el) => { el.addEventListener('input', onAny); el.addEventListener('change', onAny); });
  icaoNow = airportField(planIcao, I, onAny, (blank) => { I.rwy.value = blank ? '' : planRwy; I.tora.value = blank ? '' : planTora; I.elev.value = blank ? '' : planElev; I.slope.value = 0; I.cwy.value = 0; I.swy.value = 0; refreshRunway(); });
  const icao = () => icaoNow();
  const col1 = h('div', { class: 'opt-col' },
    row('ARPT', I.arpt), row('RWY', [I.rwy, rwySel]), row('INTX', S.intx), row('COND', S.cond),
    row('WIND', cell(I.wind, unitBtn('wind', I), windSubEl)),
    row('OAT', cell(I.oat, unitBtn('temp', I), oatSub, signBtn(I.oat))), row('QNH', cell(I.qnh, unitBtn('press', I), qnhSub)));
  const col2 = h('div', { class: 'opt-col' }, rowR('RTG', S.rtg), rowR('I/C', S.ic), rowR('FLAP', S.flap), rowR('A/C', S.ac), rowR('A/I', S.ai));
  const cgCell = cell(I.cg, '%'); cgCell.classList.add('pct'); // el % va dentro de la casilla, igual que las demás unidades
  const slotV = { eosid: h('div', { class: 'opt-slot-v', role: 'textbox', 'aria-readonly': 'true' }), nadp: h('div', { class: 'opt-slot-v', role: 'textbox', 'aria-readonly': 'true' }) };
  const slot = (title, tag) => h('div', { class: 'opt-slot', 'aria-label': title }, h('div', { class: 'opt-slot-h' }, h('small', {}, title), h('em', {}, tag)), slotV[tag.toLowerCase()]);
  const toggle = h('div', { class: 'opt-toggle' }, ['FULL', 'ATM'].map((m) => h('button', { type: 'button', 'aria-pressed': String(m === tmode), dataset: { m }, onClick: () => { tmode = m; [...toggle.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m))); show(); } }, m)));
  const col3 = h('div', { class: 'opt-col opt-side' },
    h('div', { class: 'opt-tw' }, h('span', { class: 'opt-l' }, T('Peso de despegue:', 'Takeoff Weight:')), cell(I.w, u.toUpperCase()), h('span', { class: 'opt-l' }, 'CG:'), cgCell),
    slot('ENGINE FAILURE PROCEDURE', 'EOSID'),
    slot('NOISE ABATEMENT', 'NADP'),
    h('div', { class: 'opt-ac' }, h('span', {}, '737-800/CFM56-7B26'), toggle));
  const updProc = () => { const p = lookupProcedures(icaoNow(), I.rwy.value); slotV.eosid.textContent = p?.eosid || ''; slotV.nadp.textContent = p?.nadp || ''; };
  I.rwy.addEventListener('input', updProc); S.intx.addEventListener('change', updProc); I.arpt.addEventListener('input', updProc);
  procOff?.(); procOff = onProcedureDb(updProc);
  refreshRunway(); updProc();
  updWind(); clearRes();
  const screen = shell(flight, 'takeoff', [col1, col2, col3], res, {
    calc: () => calc(),
    metar: () => metarInto(icao(), I, onAny),
  });
  calcEl = screen.querySelector('.opt-calcbtn'); calcEl.classList.add('stale');
  const pf = peekPerfPrefill(); // aeropuerto, pista y tiempo que deja Flight → Pistas
  if (pf?.kind === 'takeoff' && pf.icao) {
    I.arpt.value = pf.icao; I.arpt.dispatchEvent(new Event('change'));
    if (pf.rwy) I.rwy.value = pf.rwy;
    fillWx(I, pf); refreshRunway(); updProc(); onAny();
  }
  return h('div', {}, screen, notes);
}

// ───── Aterrizaje (despacho / en ruta) ─────
function landingScreen(flight, settings, enroute) {
  const o = flight?.ofp;
  const u = settings.weight;
  const lr = o?.tlr?.landing;
  const pr = lr?.runways?.find((r) => r.ident === lr.planned) || lr?.runways?.[0];
  const planIcao = flight?.arr?.icao || '';
  const I = {
    rwy: inp(lr?.planned || o?.destination?.rwy || '', { upper: true, ph: '32L', w: '5.2em' }), elev: inp(round(o?.destination?.elevFt), { type: 'number', w: '6em' }),
    lda: inp(round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), { type: 'number', w: '6em' }),
    wind: inp('', { ph: 'HHH/SS', max: 13, upper: true }), oat: inp('', { type: 'number' }), qnh: inp('', { type: 'number' }),
    w: inp(weightIn(o?.weights?.ldw ?? null, o?.units || 'kg', u), { type: 'number' }), slope: inp(0, { type: 'number', w: '6em' }),
    vrefAdd: inp('5', { type: 'number' }),
  };
  windAuto(I.wind); qnhAuto(I.qnh);
  const S = {
    cond: shortCond(sel(CONDS(), 'dry')),
    flap: sel([['OPT', 'OPTIMUM'], [15, 'FLAP 15'], [30, 'FLAP 30'], [40, 'FLAP 40']], 'OPT'),
    // Campos de la columna derecha del OPT: REV sí entra en el cálculo (sin reversas, más distancia);
    // A/C, A/I, BRKS, NNC y CAT de momento solo se muestran (las tablas del FPPM no los usan)
    ac: sel([['AUTO', 'AUTO'], ['ON', 'BLEEDS ON'], ['OFF', 'BLEEDS OFF']], 'AUTO'),
    ai: sel([['OFF', 'OFF'], ['ENG', 'ENGINE'], ['ENGWING', 'ENGINE + WING']], 'OFF'),
    brks: sel([['ALL', 'ALL'], ['1INOP', '1 INOP'], ['2INOP', '2 INOP']], 'ALL'),
    nnc: sel([['NONE', 'NONE'], ...(getFcom()?.nnc?.configs || []).map((c) => [c.id, c.name.toUpperCase()])], 'NONE'),
    cat: sel([['MANUAL', 'MANUAL'], ['CAT1', 'CAT I'], ['CAT2', 'CAT II'], ['CAT3', 'CAT III']], 'MANUAL'),
    rev: sel([['NOCREDIT', 'NO CREDIT'], ['BOTH', 'BOTH']], 'NOCREDIT'),
    macg: sel([['IGNORE', 'IGNORE GRADIENT'], ['2.5', '2.5 %'], ['3', '3.0 %'], ['3.5', '3.5 %'], ['4', '4.0 %'], ['5', '5.0 %']], '2.5'),
  };
  // como el OPT: en seco no se da crédito a las reversas; con pista no seca, BOTH
  S.cond.addEventListener('change', () => { S.rev.value = S.cond.value === 'dry' ? 'NOCREDIT' : 'BOTH'; });
  const planLda = round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), planRwy = lr?.planned || o?.destination?.rwy || '', planElev = round(o?.destination?.elevFt);
  let icaoNow = () => planIcao;
  const usePr = () => (icaoNow() === planIcao && sameRwy(I.rwy.value, lr?.planned || pr?.ident) ? pr : null);
  const res = h('div', { class: 'opt-res' });
  const notes = h('div', { class: 'opt-notes' });
  let last = null;
  let showRwy = true; // el botón Rwy Graphic muestra u oculta el gráfico de la pista
  let selAb = null; // autofreno seleccionado en la tabla; si no hay, manda el recomendado
  const hint = () => h('div', { class: 'opt-empty' }, T('Pulsa CALC para calcular.', 'Press CALC to calculate.'));
  let calcEl = null; // botón CALC: resaltado mientras hay datos sin calcular
  const clearRes = () => { calcEl?.classList.add('stale'); clear(res); clear(notes); res.append(hint()); last = null; };
  const calc = () => {
    calcEl?.classList.remove('stale');
    clear(res); clear(notes);
    const w = val(I.w), elev = val(I.elev), lda = val(I.lda), qv = qnhHpa(val(I.qnh)), oat = oatC(val(I.oat));
    if (!ok(w, elev, lda, qv)) {
      const miss = [[w, T('peso', 'weight')], [elev, T('elevación', 'elevation')], [lda, 'LDA'], [qv, 'QNH']].filter(([v]) => !ok(v)).map(([, n]) => n);
      res.append(h('div', { class: 'opt-empty' }, `${T('Falta', 'Missing')}: ${miss.join(', ')}. ${T('Elige aeropuerto y pista de la base de datos o escribe elevación y LDA, y rellena viento, OAT y QNH.', 'Choose an airport and runway from the database or enter elevation and LDA, and fill in wind, OAT and QNH.')}`)); return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const r = computeLanding({ wKg, flap: S.flap.value === 'OPT' ? 'OPT' : Number(S.flap.value), qnh: qv, elevFt: elev, ldaM: lda, oat: ok(oat) ? oat : 15, cond: S.cond.value, rwy: I.rwy.value, wd: wndKt(I.wind).dir, ws: wndKt(I.wind).spd, wg: wndKt(I.wind).gust, enroute, slope: val(I.slope) || 0, fcom: getFcom(), vrefAdd: Math.max(5, ok(val(I.vrefAdd)) ? val(I.vrefAdd) : 5), rev: S.rev.value === 'BOTH' ? undefined : 0, brakes: S.brks.value === '2INOP' ? 2 : S.brks.value === '1INOP' ? 3 : 4, cat: S.cat.value, nnc: S.nnc.value === 'NONE' ? null : S.nnc.value, macgReq: S.macg.value === 'IGNORE' ? null : Number(S.macg.value), ac: S.ac.value, ai: S.ai.value });
    last = { r };
    const ldgTable = (title, cols, rows) => h('div', { class: 'opt-ldg' },
      h('h3', {}, title),
      h('table', {}, h('thead', {}, h('tr', {}, ...cols.map((c) => h('th', {}, c)))),
        h('tbody', {}, ...rows)));
    // Salidas: las intersecciones de despegue de la pista opuesta son, al aterrizar en esta, las calles de rodaje
    // por las que se sale (la distancia desde este umbral es la TORA que consta para esa intersección). El lado
    // que consta en la base es mirando en el sentido de la pista opuesta, así que al aterrizar aquí va al revés.
    const recipRec = RWY?.[icaoNow()]?.[recipRwy(I.rwy.value)];
    // posición física de cada salida desde el umbral de aterrizaje: la columna LDA de la fila de
    // intersección guarda la distancia física hasta el final del pavimento; si el umbral está
    // desplazado, se resta el desplazamiento. La TORA declarada ya no sirve para esto.
    const dthrL = RWY?.[icaoNow()]?.[I.rwy.value]?.dthr || 0;
    const exits = (recipRec?.intx || []).map((x) => ({ id: x.id, dist: x.lda - dthrL, side: x.side === 'L' ? 'R' : x.side === 'R' ? 'L' : null })).filter((x) => x.dist > 0 && x.dist < lda).sort((a, b) => a.dist - b.dist);
    // Luz en el aeropuerto ahora mismo (posición + sol): de noche el gráfico enciende las luces de pista
    const apos = APOS?.[icaoNow()];
    const phase = apos ? dayPhase(sunPos(apos[0], apos[1], Date.now()).alt) : 'day';
    const night = phase === 'day' || phase === 'golden' ? 0 : phase === 'civil' ? 1 : 2;
    const phaseLabel = night === 1 ? T('crepúsculo', 'twilight') : night === 2 ? T('noche', 'night') : '';
    const sel = selAb && r.list.some((x) => x.ab === selAb) ? selAb : r.ab;
    const diag = landingDiagram({ ...r, ab: sel }, { lda, rwy: I.rwy.value, exits, night, phaseLabel, recAb: r.ab, dthr: dthrL, hdg: RWY?.[icaoNow()]?.[I.rwy.value]?.hdg || null });
    diag.style.display = showRwy ? '' : 'none';
    const rwyBtn = h('button', { class: 'opt-btn', 'aria-pressed': showRwy ? 'true' : 'false' }, 'Rwy Graphic');
    rwyBtn.addEventListener('click', () => { showRwy = !showRwy; rwyBtn.setAttribute('aria-pressed', showRwy ? 'true' : 'false'); diag.style.display = showRwy ? '' : 'none'; });
    res.append(
      h('div', { class: 'opt-res-title' },
        h('span', {}, `${enroute ? 'Enroute' : 'Dispatch'} Landing Data for ${fmtNum(w)} ${u.toUpperCase()}`),
        h('span', {}, `Vref${r.flapLabel}+${r.vrefAdd}: ${fmtNum(r.vref)} KT`)),
      r.macg ? h('div', { style: `grid-column:1/-1;font-size:13px;font-weight:700;border-radius:8px;padding:6px 10px;margin:4px 0;color:${r.macg.ok === false ? '#ffd3d3' : '#c9f5d8'};background:${r.macg.ok === false ? '#3a1c22' : '#14301f'};border:1px solid ${r.macg.ok === false ? '#7a2f3a' : '#1f6b3a'}` },
        T(`MACG ${String(r.macg.grad).replace('.', ',')} %${r.macg.req ? ` · requerido ${String(r.macg.req).replace('.', ',')} % · ${r.macg.ok ? 'CUMPLE ✓' : 'NO CUMPLE ✗'}` : ''}${r.macg.maxW ? ` · peso máx. ${fmtNum(r.macg.maxW)} kg` : ''}`,
          `MACG ${r.macg.grad} %${r.macg.req ? ` · required ${r.macg.req} % · ${r.macg.ok ? 'OK ✓' : 'NOT MET ✗'}` : ''}${r.macg.maxW ? ` · max weight ${fmtNum(r.macg.maxW)} kg` : ''}`))
        : h('div', { style: 'grid-column:1/-1;font-size:13px;border-radius:8px;padding:9px 12px;margin:6px 0;color:#ffd3d3;background:#3a1c22;border:1px solid #7a2f3a' },
          T('MACG sin datos: carga el perf-fcom.json actualizado con el botón CARGAR de arriba.', 'MACG unavailable: load the updated perf-fcom.json with the LOAD button above.')),
      h('div', { class: 'opt-ol' },
        out('FLAP', r.flapLabel), out('RWY', `${I.rwy.value || '–'}${RWY?.[icaoNow()]?.[I.rwy.value]?.hdg ? ` · ${String(RWY[icaoNow()][I.rwy.value].hdg).padStart(3, '0')}°` : ''}`), out('LDA', `${fmtNum(lda)} m`),
        out('LDW', `${fmtNum(w)} ${u.toUpperCase()}`), out(T('CORR. VIENTO', 'WIND CORR'), `+${fmtNum(r.add)} KT`), out(T('VREF ADD', 'VREF ADD'), `${fmtNum(r.vrefAdd)} KT`)),
      h('div', { class: 'opt-or' },
        h('div', { class: 'opt-vref' }, h('small', {}, 'Vapp:'), h('b', {}, `${fmtNum(r.vapp)} KT`)),
        h('div', { class: 'opt-vref' }, h('small', {}, T('Autofreno recomendado', 'Recommended autobrake')), h('b', {}, AB_LABEL[r.ab]))),
      ldgTable(T('Distancia operativa y enfriado de frenos', 'Operational distance and brake cooling'),
        [T('Autofreno', 'Autobrake'), T('Distancia real', 'Actual landing distance'), enroute ? T('Requerida operativa ×1,15', 'Required operational ×1.15') : T('Requerida factorizada', 'Required factored distance'), T('Enfriado tierra', 'Ground cooling'), T('Enfriado vuelo', 'Inflight cooling')],
        r.list.map((x) => h('tr', { class: `${x.ab === sel ? 'rec' : ''}`, title: T('Toca para ver este autofreno en la pista', 'Tap to see this autobrake on the runway'), onclick: () => { selAb = x.ab; calc(); } },
          h('td', {}, AB_LABEL[x.ab] + (x.ab === r.ab ? ' ★' : '')), h('td', {}, `${fmtNum(x.real)} m`),
          h('td', { style: `color:${x.req <= lda ? '#31d36b' : '#ff6b6b'};font-weight:700` }, `${fmtNum(x.req)} m`),
          h('td', {}, `${fmtNum(x.cool.ground)} min`), h('td', {}, `${fmtNum(x.cool.inflight)} min`)))),
      h('div', { class: 'opt-rwy' }, rwyBtn),
      diag);
    if ((S.cat.value === 'CAT2' || S.cat.value === 'CAT3') && (r.head > 25 || Math.abs(r.cross) > 20 || r.head < -(r.flap === 40 ? 15 : 12)))
      notes.append(h('div', { class: 'opt-warn' }, T('Viento fuera de límites de autoland CAT II/III (frontal 25, cruzado 20, cola 15 flap 40 / 12 flap 30).', 'Wind beyond CAT II/III autoland limits (head 25, cross 20, tail 15 flap 40 / 12 flap 30).')));
    if (S.cat.value === 'CAT3' && !enroute && r.ldaEff < lda)
      notes.append(h('div', { class: 'opt-info' }, T(`CAT III: LDA efectiva ${fmtNum(r.ldaEff)} m (factor FPPM).`, `CAT III: effective LDA ${fmtNum(r.ldaEff)} m (FPPM factor).`)));
    if (!r.tables) notes.append(h('div', { class: 'opt-warn' }, T('Faltan las tablas de aterrizaje: las distancias son aproximadas y pueden quedarse cortas. Carga el perf-fcom.json actualizado con el botón CARGAR de arriba.', 'The landing tables are missing: distances are approximate and may be too short. Load the updated perf-fcom.json with the LOAD button above.')));
    notes.append(h('div', { class: 'opt-info' }, T('Esto no es el OPT real, solo para simulación.', 'This is not the real OPT, just for simulation.')));
  };
  const rwySel = h('select', { class: 'opt-in opt-sel', 'aria-label': 'RWY' });
  const rows = {};
  const dbAirport = () => RWY?.[icaoNow()] || null;
  const applyDbL = () => {
    const ap = dbAirport();
    I.rwy.style.display = ap ? 'none' : '';
    rwySel.style.display = ap ? '' : 'none';
    ['elev', 'lda', 'slope'].forEach((k) => { if (rows[k]) rows[k].style.display = ap ? 'none' : ''; });
    if (ap) {
      const list = Object.keys(ap).filter((k) => !ap[k].use || ap[k].use.includes('L')).sort(rwyOrder);
      rwySel.replaceChildren(...list.map((k) => h('option', { value: k }, k)));
      const cur = I.rwy.value.trim().toUpperCase();
      rwySel.value = matchRunway(list, cur) || list[0];
      if (I.rwy.value !== rwySel.value) I.rwy.value = rwySel.value;
    }
    const rec = lookupRunway(RWY, icaoNow(), I.rwy.value);
    if (rec) { I.lda.value = rec.lda; I.elev.value = rec.elev; I.slope.value = rec.slope; }
  };
  I.rwy.addEventListener('input', applyDbL);
  rwySel.addEventListener('change', () => { I.rwy.value = rwySel.value; I.rwy.dispatchEvent(new Event('input')); });
  const windSubEl = subEl(), oatSub = subEl(), qnhSub = subEl();
  const updWind = () => { const hdg = C.runwayHeading(I.rwy.value); const w = wndKt(I.wind); windSubEl.textContent = hdg !== null && ok(w.dir, w.spd) ? windSub(C.windComponents(w.dir, w.spd, hdg), true) : ''; updSubs(I, oatSub, qnhSub); };
  const onAny = () => { updWind(); clearRes(); };
  [...Object.values(I), ...Object.values(S)].forEach((el) => { el.addEventListener('input', onAny); el.addEventListener('change', onAny); });
  icaoNow = airportField(planIcao, I, onAny, (blank) => { I.rwy.value = blank ? '' : planRwy; I.lda.value = blank ? '' : planLda; I.elev.value = blank ? '' : planElev; I.slope.value = 0; applyDbL(); });
  const icao = () => icaoNow();
  const col1 = h('div', { class: 'opt-col' }, row('ARPT', I.arpt), row('RWY', [I.rwy, rwySel]), row('MACG', S.macg), row('COND', S.cond), row('WIND', cell(I.wind, unitBtn('wind', I), windSubEl)), row('OAT', cell(I.oat, unitBtn('temp', I), oatSub, signBtn(I.oat))), row('QNH', cell(I.qnh, unitBtn('press', I), qnhSub)));
  const col2 = h('div', { class: 'opt-col' }, rowR('FLAP', S.flap), rowR('A/C', S.ac), rowR('A/I', S.ai), rowR('BRKS', S.brks), rowR('NNC', S.nnc), rowR('CAT', S.cat), rowR('REV', S.rev), (rows.elev = rowR('ELEV', cell(I.elev, 'ft'))), (rows.lda = rowR('LDA', cell(I.lda, 'm'))), (rows.slope = rowR('SLOPE', cell(I.slope, '%'))));
  const wide = (r) => { r.style.gridTemplateColumns = '96px 1fr'; r.firstChild.style.whiteSpace = 'nowrap'; return r; };
  const col3 = h('div', { class: 'opt-col' }, wide(row('LDW', cell(I.w, u.toUpperCase()))), wide(row('VREF ADD', cell(I.vrefAdd, 'KT'))), h('div', { class: 'opt-ac' }, h('span', {}, '737-800/CFM56-7B26')));
  const pf = peekPerfPrefill();
  if (pf?.kind === (enroute ? 'enroute' : 'dispatch') && pf.icao) {
    I.arpt.value = pf.icao; I.arpt.dispatchEvent(new Event('change'));
    if (pf.rwy) I.rwy.value = pf.rwy;
    fillWx(I, pf);
  }
  applyDbL();
  updWind(); clearRes();
  const screen = shell(flight, 'landing', [col1, col2, col3], res, {
    calc: () => calc(),
    metar: () => metarInto(icao(), I, onAny),
  });
  calcEl = screen.querySelector('.opt-calcbtn'); calcEl.classList.add('stale');
  return h('div', {}, screen, notes);
}
