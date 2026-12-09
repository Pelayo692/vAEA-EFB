// App «Performance»: réplica del formato del OPT del 737-800 (Onboard Performance Tool): pestañas Despegue y
// Aterrizaje (despacho / en ruta). Los números salen de js/opt.js (modelo aproximado, calibrado con capturas del OPT real).
import { h, clear, toast } from '../util.js';
import * as C from '../calc.js';
import { pUnit, weightOut, fmtNum } from '../fmt.js';
import { fetchMetars, fetchAirportElevFt } from '../wx.js';
import { parseMetar } from '../metar.js';
import { lang } from '../i18n.js';
import { loadRunwayDb, importRunwayFile, clearRunwayDb, onRunwayDb, runwayMeta, lookupRunway, matchRunway } from '../rwydb.js';
import { computeTakeoff, computeLanding, vref40, rwycc } from '../opt.js';

let RWY = null; // base de pistas cargada por el piloto (rwydb.js)
const T = (es, en) => (lang === 'en' ? en : es);
const round = (v, d = 0) => (v === null || v === undefined || !isFinite(v) ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
const val = (el) => (el.value === '' ? NaN : Number(el.value));
const ok = (...v) => v.every((x) => Number.isFinite(x));
const weightIn = (kg, from = 'kg', u) => { if (kg === null || kg === undefined) return ''; const k = from === 'lb' ? C.conv.lbToKg(kg) : kg; return round(u === 'lb' ? C.conv.kgToLb(k) : k); };

// ───── piezas del formato OPT ─────
const inp = (value, { type = 'text', ph = '', upper = false, w = '' } = {}) => h('input', { class: `opt-in${upper ? ' upper' : ''}`, type, inputmode: type === 'number' ? 'decimal' : null, step: type === 'number' ? 'any' : null, value: value ?? '', placeholder: ph, maxlength: upper ? 4 : null, autocomplete: 'off', spellcheck: 'false', style: w ? { width: w } : null });
const sel = (opts, value) => h('select', { class: 'opt-in opt-sel' }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
const row = (label, ...ctl) => h('div', { class: 'opt-row' }, h('span', { class: 'opt-l' }, label), h('div', { class: 'opt-v' }, ...ctl));
const sub = (el) => h('small', { class: 'opt-sub' }, el);
const out = (label, value, cls = '') => h('div', { class: `opt-o ${cls}` }, h('small', {}, label), h('b', {}, value));
const vsp = (label, value) => h('div', { class: 'opt-vs' }, h('small', {}, label), h('b', {}, value, h('em', {}, ' KT')));

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view' });
  root.append(view);
  let active = 'takeoff';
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
    const screen = active === 'takeoff' ? takeoffScreen(flight, settings) : landingScreen(flight, settings, active === 'enroute');
    body.append(screen);
  };
  const bar = h('nav', { class: 'opt-tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', disabled: id === 'wb', title: id === 'wb' ? T('Pendiente', 'Coming soon') : null, dataset: { id }, 'aria-selected': String(id === active),
    onClick: () => { active = id; [...bar.children].forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id))); draw(); },
  }, label)));
  view.append(h('div', { class: 'opt' }, body, bar));
  loadRunwayDb().then((d) => { RWY = d; ready = true; if (alive) draw(); });
  const offDb = onRunwayDb(async () => { RWY = await loadRunwayDb(); ready = true; if (alive) draw(); });
  const off = store.subscribe((_s, k) => { if (k.includes('flight')) draw(); });
  return () => { alive = false; off(); offDb(); };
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

/** Estado de pista: código RWYCC del 6 (seca) al 1 (mala), como en el OPT. */
const CONDS = () => [['dry', '6-DRY'], ['wet', '5-GOOD (WET)'], ['skid', T('5-GOOD (MOJADA ANTIDESLIZANTE)', '5-GOOD (WET SKID RESISTANT)')], ['4', '4-GOOD TO MEDIUM'], ['3', '3-MEDIUM'], ['2', '2-MEDIUM TO POOR'], ['1', '1-POOR']];
const sameRwy = (a, b) => { const x = String(a || '').trim().toUpperCase(); return x === String(b || '').trim().toUpperCase() || matchRunway([x], b) === x; };
const rwyOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const dbInfoText = (r, kind) => (r ? (kind === 'ldg' ? `LDA ${fmtNum(r.lda)} m` : `TORA ${fmtNum(r.tora)} · CWY ${fmtNum(Math.max(0, r.toda - r.tora))} · SWY ${fmtNum(Math.max(0, r.asda - r.tora))} m`) + ` · ELEV ${fmtNum(r.elev)} ft · SLOPE ${r.slope > 0 ? '+' : ''}${r.slope}%` : '');

// ───── pantalla común ─────
function shell(flight, kind, cols, resultEl, toolbarExtra) {
  const reg = flight?.ofp?.aircraft?.reg || flight?.aircraft?.reg || '';
  return h('div', { class: 'opt-screen' },
    h('div', { class: 'opt-toolbar' },
      h('button', { type: 'button', class: 'opt-btn', onClick: toolbarExtra.metar }, 'AIRPORT INFO'),
      ['ADD AIRPORT', 'NOTAM', 'MEL', 'CDL'].map((l) => h('button', { type: 'button', class: 'opt-btn', disabled: true, title: T('Pendiente', 'Coming soon') }, l)),
      h('button', { type: 'button', class: 'opt-btn', onClick: toolbarExtra.send }, 'SEND OUTPUT')),
    h('div', { class: 'opt-title' }, `${reg ? `${reg} - ` : ''}737-800 26K`),
    h('div', { class: 'opt-grid' }, ...cols),
    resultEl);
}

async function metarInto(icao, I, apply) {
  if (!icao) { toast(T('Escribe un aeropuerto (ICAO) primero', 'Type an airport (ICAO) first'), 'error'); return; }
  try {
    const raw = (await fetchMetars([icao], true))[icao];
    if (!raw) { toast(T(`Sin METAR de ${icao}`, `No METAR for ${icao}`), 'error'); return; }
    const m = parseMetar(raw);
    if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; if (I.wg) I.wg.value = m.wind.gust ?? ''; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
    if (m.qnh_hpa !== null) I.qnh.value = round(pUnit() === 'inhg' ? C.conv.hpaToInhg(m.qnh_hpa) : m.qnh_hpa, pUnit() === 'inhg' ? 2 : 0);
    if (m.temp !== null) I.oat.value = m.temp;
    apply(); toast(T(`Datos del METAR de ${icao} aplicados`, `${icao} METAR data applied`), 'ok');
  } catch { toast(T('No se pudo descargar el METAR', 'Could not download the METAR'), 'error'); }
}

/** ARPT editable: se rellena con el aeropuerto del plan, pero se puede escribir otro (p. ej. para calcular un alternativo). */
function airportField(planIcao, I, onAny, restore) {
  I.arpt = inp(planIcao, { upper: true, ph: 'ICAO', w: '' });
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

const windSub = (r, has) => (has ? `(${Math.abs(Math.round(r.head))} ${r.head >= 0 ? 'HW' : 'TW'} / ${Math.abs(Math.round(r.cross))} XW) KT` : '');
const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(T('Resultado copiado', 'Output copied'), 'ok'); } catch { toast(T('No se pudo copiar', 'Could not copy'), 'error'); } };


const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ───── diagrama de pista (AE-GO / EO-GO / ACCEL-STOP) ─────
function diagram(r, { rwy, tora, cwy, swy, cond }) {
  const eo = r.reqM, ae = Math.round(eo * 0.952), asd = Math.round(eo * 0.656 * (1 + (rwycc(cond).tk - 1) * 0.6));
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
    wd: inp('', { type: 'number', ph: '°', w: '4.6em' }), ws: inp('', { type: 'number', ph: 'KT', w: '4.6em' }), oat: inp('', { type: 'number', w: '6.5em' }), qnh: inp('', { type: 'number', w: '6.5em' }),
    cg: inp(26, { type: 'number', w: '6.5em' }), w: inp(weightIn(o?.weights?.tow ?? null, o?.units || 'kg', u), { type: 'number' }),
    cwy: inp(0, { type: 'number', w: '6em' }), swy: inp(0, { type: 'number', w: '6em' }), slope: inp(0, { type: 'number', w: '6em' }),
  };
  const S = {
    intx: sel([['ALL', 'ALL'], ['MAN', T('OTRA (escribir longitud)', 'OTHER (type the length)')]], 'ALL'),
    cond: sel(CONDS(), 'dry'),
    rtg: sel([['OPT', 'OPTIMUM'], ['TO', 'TO (26K)'], ['TO-1', 'TO-1 (24K)'], ['TO-2', 'TO-2 (22K)']], 'OPT'),
    flap: sel([['OPT', 'OPTIMUM'], [1, 'FLAP 1'], [5, 'FLAP 5'], [15, 'FLAP 15']], 'OPT'),
    ac: sel([['AUTO', 'A/C AUTO'], ['ON', 'A/C ON'], ['OFF', 'A/C OFF']], 'AUTO'),
    ai: sel([['OFF', 'A/ICE OFF'], ['ENG', 'A/ICE ENG'], ['ENGWING', 'A/ICE ENG+WING']], 'OFF'),
  };
  const planTora = round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), planRwy = tlr?.planned || o?.origin?.rwy || '', planElev = round(o?.origin?.elevFt);
  let mode = 'ATM';
  let icaoNow = () => planIcao;
  const usePr = () => (icaoNow() === planIcao && sameRwy(I.rwy.value, tlr?.planned || pr?.ident) ? pr : null);
  const res = h('div', { class: 'opt-res' });
  const notes = h('div', { class: 'opt-notes' });
  let last = null;

  const calc = () => {
    clear(res); clear(notes);
    const w = val(I.w), elev = val(I.elev), oat = val(I.oat), qv = val(I.qnh), cg = val(I.cg);
    const tora = S.intx.value === 'ALL' && !(val(I.tora) > 0) ? NaN : val(I.tora);
    toraBox.style.display = S.intx.value === 'MAN' || (!rwyRec && !dbAirport() && !usePr()?.lengthFt) ? '' : 'none';
    if (!ok(w, elev, oat, qv, tora)) { res.append(h('div', { class: 'opt-empty' }, T('Rellena peso, longitud de pista (TORA), elevación, OAT y QNH y pulsa CALC.', 'Fill in weight, runway length (TORA), elevation, OAT and QNH, then press CALC.'))); last = null; return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const hpa = pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv;
    const r = computeTakeoff({ wKg, flap: S.flap.value === 'OPT' ? 'OPT' : Number(S.flap.value), oat, qnh: hpa, elevFt: elev, runwayM: tora + 0.5 * Math.max(0, val(I.cwy) || 0), cond: S.cond.value, ac: S.ac.value, ai: S.ai.value, slope: val(I.slope) || 0, cg: ok(cg) ? cg : 26, thrust: mode === 'FULL' ? 'FULL' : S.rtg.value, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws) });
    last = { r, wKg };
    const name = r.derate === 'TO' ? (r.sel ? 'FLEX' : 'TO') : `R-${r.derate}`;
    res.append(
      h('div', { class: 'opt-mark' }, mode),
      h('div', { class: 'opt-ol' },
        out('FLAP', String(r.flap)), out('ACCEL HT', `${fmtNum(r.accelFt)} ft MSL`), out('TRIM', r.trim.toFixed(1)),
        out('RWY / INTX', `${I.rwy.value || '–'}/${S.intx.value === 'ALL' ? 'FULL' : S.intx.value === 'MAN' ? 'INTX' : S.intx.value}`), out('TORA', `${fmtNum(r.toraM)} m`), out(T('PISTA NECESARIA', 'RWY REQUIRED'), `${fmtNum(r.reqM)} m`, r.margin < 0 ? 'bad' : ''),
        out('TOGW', `${fmtNum(w)} ${u.toUpperCase()}`), out(name, r.n1.toFixed(1), 'hot'), out('SEL TEMP', r.sel ? `${r.sel} C` : '–')),
      h('div', { class: 'opt-or' }, vsp('V1', r.v1), vsp('VR', r.vr), vsp('V2', r.v2), h('div', { class: 'opt-vref' }, h('small', {}, 'Vref40'), h('b', {}, `${vref40(wKg)} KT`))));
    res.append(diagram(r, { rwy: I.rwy.value, tora, cwy: Math.max(0, val(I.cwy) || 0), swy: Math.max(0, val(I.swy) || 0), cond: S.cond.value }));
    if (r.fullForced) notes.append(h('div', { class: 'opt-info' }, T('Con esta pista (código 3 o menor) no se usa empuje reducido: se calcula con empuje pleno.', 'On this runway (code 3 or lower) reduced thrust is not used: the calculation uses full thrust.')));
    if (r.overweight) notes.append(h('div', { class: 'opt-warn' }, T(`La pista no da para este peso con empuje pleno. Peso máximo estimado: ${fmtNum(weightOut(r.limitKg, 'kg'))} ${u}. Quita peso, usa otra pista o baja el flap a 15 si la pista es corta.`, `The runway is too short for this weight at full thrust. Estimated maximum weight: ${fmtNum(weightOut(r.limitKg, 'kg'))} ${u}. Reduce weight, use another runway or lower the flap to 15 if the runway is short.`)));
    if (usePr() && pr.v1 && pr.vr && pr.v2) notes.append(h('div', { class: 'opt-info' }, `SimBrief TLR ${T('para', 'for')} ${tlr.planned || pr.ident}: V1 ${pr.v1} · VR ${pr.vr} · V2 ${pr.v2}${pr.flaps ? ` · flap ${pr.flaps}` : ''}${pr.thrust ? ` · ${pr.thrust}` : ''}. ${T('Si tu OPT o el TLR dicen otra cosa, mandan ellos.', 'If your OPT or the TLR say something different, they take priority.')}`));
    notes.append(h('div', { class: 'opt-info' }, T('Cálculo aproximado del 737-800 (CFM56-7B26) para volar con realismo. No es el OPT oficial ni sirve para vuelo real.', 'Approximate 737-800 (CFM56-7B26) calculation for realistic simming. It is not the official OPT and is not for real flight.')));
  };
  const toraBox = h('span', { class: 'opt-tora' }, I.tora, h('em', {}, ' m'));
  let rwyRec = null;
  const rwySel = h('select', { class: 'opt-in opt-sel', 'aria-label': 'RWY' });
  const infoEl = h('div', { class: 'opt-dbinfo' });
  const renamedTxt = () => (planRwy && icaoNow() === planIcao && I.rwy.value !== planRwy && sameRwy(I.rwy.value, planRwy) ? `${planRwy} → ${I.rwy.value} (${T('renumerada', 'renumbered')}) · ` : '');
  const rows = {};
  const dbAirport = () => RWY?.[icaoNow()] || null;
  const syncRwyUi = () => {
    const ap = dbAirport();
    I.rwy.style.display = ap ? 'none' : '';
    rwySel.style.display = ap ? '' : 'none';
    ['elev', 'cwy', 'swy', 'slope'].forEach((k) => { if (rows[k]) rows[k].style.display = ap ? 'none' : ''; });
    if (ap) {
      const list = Object.keys(ap).sort(rwyOrder);
      rwySel.replaceChildren(...list.map((k) => h('option', { value: k }, k)));
      const cur = I.rwy.value.trim().toUpperCase();
      rwySel.value = matchRunway(list, cur) || list[0];
      if (I.rwy.value !== rwySel.value) I.rwy.value = rwySel.value;
    }
  };
  const buildIntx = () => {
    rwyRec = lookupRunway(RWY, icaoNow(), I.rwy.value);
    const keep = S.intx.value;
    S.intx.replaceChildren(h('option', { value: 'ALL' }, 'ALL'), ...(rwyRec?.intx || []).map((x) => h('option', { value: x.id }, `${x.id} · ${x.tora} m`)), ...(dbAirport() ? [] : [h('option', { value: 'MAN' }, T('OTRA (escribir longitud)', 'OTHER (type the length)'))]));
    S.intx.value = [...S.intx.options].some((o2) => o2.value === keep) ? keep : 'ALL';
    infoEl.textContent = renamedTxt() + dbInfoText(rwyRec, 'tkof');
  };
  const refreshRunway = () => { syncRwyUi(); buildIntx(); applyDb(); };
  const applyDb = () => {
    if (!rwyRec) return;
    const x = S.intx.value === 'ALL' ? rwyRec : rwyRec.intx.find((i) => i.id === S.intx.value);
    if (x) { I.tora.value = x.tora; I.cwy.value = Math.max(0, x.toda - x.tora); I.swy.value = Math.max(0, x.asda - x.tora); }
    I.elev.value = rwyRec.elev; I.slope.value = rwyRec.slope;
  };
  I.rwy.addEventListener('input', () => { buildIntx(); applyDb(); });
  rwySel.addEventListener('change', () => { I.rwy.value = rwySel.value; I.rwy.dispatchEvent(new Event('input')); });
  S.intx.addEventListener('change', applyDb);
  const windSubEl = h('small', { class: 'opt-sub' });
  const updWind = () => {
    const hdg = C.runwayHeading(I.rwy.value); const wd = val(I.wd), ws = val(I.ws);
    windSubEl.textContent = hdg !== null && ok(wd, ws) ? windSub(C.windComponents(wd, ws, hdg), true) : '';
  };
  const onAny = () => { updWind(); calc(); };
  [...Object.values(I), ...Object.values(S)].forEach((el) => { el.addEventListener('input', onAny); el.addEventListener('change', onAny); });
  const notesBox = h('textarea', { class: 'opt-proc', placeholder: T('PROCEDIMIENTO: (notas del despegue)', 'PROCEDURE: (takeoff notes)'), rows: 4 });
  const toggle = h('div', { class: 'opt-toggle' }, ['FULL', 'ATM'].map((m) => h('button', { type: 'button', 'aria-pressed': String(m === mode), dataset: { m }, onClick: () => { mode = m; [...toggle.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m))); calc(); } }, m)));
  icaoNow = airportField(planIcao, I, onAny, (blank) => { I.rwy.value = blank ? '' : planRwy; I.tora.value = blank ? '' : planTora; I.elev.value = blank ? '' : planElev; I.slope.value = 0; I.cwy.value = 0; I.swy.value = 0; refreshRunway(); });
  const icao = () => icaoNow();
  const col1 = h('div', { class: 'opt-col' },
    row('ARPT', I.arpt), (rows.elev = row('ELEV', I.elev, h('em', {}, ' ft'))), row('RWY', I.rwy, rwySel), row('INTX', S.intx, toraBox), infoEl, row('COND', S.cond),
    row('WIND', I.wd, I.ws, windSubEl),
    row('OAT', I.oat, h('em', {}, ' °C')), row('QNH', I.qnh, h('em', {}, pUnit() === 'inhg' ? ' inHg' : ' hPa')));
  const col2 = h('div', { class: 'opt-col' }, row('RTG', S.rtg), row('FLAP', S.flap), row('A/C', S.ac), row('A/I', S.ai), row('CG', I.cg, h('em', {}, ' % MAC')), (rows.cwy = row('CWY', I.cwy, h('em', {}, ' m'))), (rows.swy = row('SWY', I.swy, h('em', {}, ' m'))), (rows.slope = row('SLOPE', I.slope, h('em', {}, ' %'))));
  const col3 = h('div', { class: 'opt-col' }, row(T('Peso de despegue', 'Takeoff Weight'), I.w, h('em', {}, ` ${u.toUpperCase()}`)), h('button', { type: 'button', class: 'opt-calc', onClick: calc }, 'CALC'), notesBox, h('div', { class: 'opt-ac' }, h('span', {}, '737-800/CFM56-7B26'), toggle));
  refreshRunway();
  updWind(); calc();
  return h('div', {}, shell(flight, 'takeoff', [col1, col2, col3], res, {
    metar: () => metarInto(icao(), I, onAny),
    send: () => copy(last ? `${icao()} ${I.rwy.value} TOGW ${I.w.value}${u} FLAP ${last.r.flap} ${last.r.derate === 'TO' ? 'TO' : `R-${last.r.derate}`} N1 ${last.r.n1} SEL ${last.r.sel ?? '-'} V1 ${last.r.v1} VR ${last.r.vr} V2 ${last.r.v2} TRIM ${last.r.trim.toFixed(1)}` : ''),
  }), notes);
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
    wd: inp('', { type: 'number', ph: '°', w: '4.6em' }), ws: inp('', { type: 'number', ph: 'KT', w: '4.6em' }), wg: inp('', { type: 'number', ph: 'G', w: '4em' }), oat: inp('', { type: 'number', w: '6.5em' }), qnh: inp('', { type: 'number', w: '6.5em' }),
    w: inp(weightIn(o?.weights?.ldw ?? null, o?.units || 'kg', u), { type: 'number' }), slope: inp(0, { type: 'number', w: '6em' }),
  };
  const S = {
    cond: sel(CONDS(), 'dry'),
    flap: sel([['OPT', 'OPTIMUM'], [15, 'FLAP 15'], [30, 'FLAP 30'], [40, 'FLAP 40']], 'OPT'),
    ab: sel([['OPT', 'A/B OPTIMUM'], ['1', 'A/B 1'], ['2', 'A/B 2'], ['3', 'A/B 3'], ['MAX', 'A/B MAX']], 'OPT'),
  };
  const planLda = round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : ''), planRwy = lr?.planned || o?.destination?.rwy || '', planElev = round(o?.destination?.elevFt);
  let icaoNow = () => planIcao;
  const usePr = () => (icaoNow() === planIcao && sameRwy(I.rwy.value, lr?.planned || pr?.ident) ? pr : null);
  const res = h('div', { class: 'opt-res' });
  const notes = h('div', { class: 'opt-notes' });
  let last = null;
  const calc = () => {
    clear(res); clear(notes);
    const w = val(I.w), elev = val(I.elev), lda = val(I.lda), qv = val(I.qnh), oat = val(I.oat);
    if (!ok(w, elev, lda, qv)) { res.append(h('div', { class: 'opt-empty' }, T('Rellena peso, longitud de pista (LDA), elevación y QNH y pulsa CALC.', 'Fill in weight, runway length (LDA), elevation and QNH, then press CALC.'))); last = null; return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const r = computeLanding({ wKg, flap: S.flap.value === 'OPT' ? 'OPT' : Number(S.flap.value), qnh: pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv, elevFt: elev, ldaM: lda, oat: ok(oat) ? oat : 15, cond: S.cond.value, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws), wg: val(I.wg), ab: S.ab.value, enroute, slope: val(I.slope) || 0 });
    last = { r };
    res.append(
      h('div', { class: 'opt-mark' }, enroute ? 'ENR' : 'DISP'),
      h('div', { class: 'opt-ol' },
        out('FLAP', String(r.flap)), out('A/B', r.ab), out(T('MARGEN', 'MARGIN'), `${r.fits ? '+' : '-'}${fmtNum(Math.abs(r.margin))} m`, r.fits ? '' : 'bad'),
        out('RWY', I.rwy.value || '–'), out('LDA', `${fmtNum(lda)} m`), out(T('DIST. REAL', 'ACTUAL DIST'), `${fmtNum(r.real)} m`),
        out('LDW', `${fmtNum(w)} ${u.toUpperCase()}`), out(T('DIST. CON MARGEN', 'REQUIRED DIST'), `${fmtNum(r.req)} m`, r.fits ? 'hot' : 'bad'), out(T('CORR. VIENTO', 'WIND CORR'), `+${fmtNum(r.add)} KT`)),
      h('div', { class: 'opt-or' }, vsp('VREF', r.vref), vsp('VAPP', r.vapp), h('div', { class: 'opt-vref' }, h('small', {}, T('Autofreno', 'Autobrake')), h('b', {}, r.ab))));
    notes.append(r.fits
      ? h('div', { class: 'opt-info' }, T(`Cabe con margen: sobran ${fmtNum(r.margin)} m con autofreno ${r.ab}.`, `Fits with margin: ${fmtNum(r.margin)} m to spare with autobrake ${r.ab}.`))
      : h('div', { class: 'opt-warn' }, T(`No cabe ni con autofreno MAX: faltan ${fmtNum(-r.margin)} m. Cambia de pista, espera mejor viento o aterriza con menos peso.`, `It does not fit even with autobrake MAX: ${fmtNum(-r.margin)} m short. Change runway, wait for better wind or land at a lower weight.`)));
    notes.append(h('div', { class: 'opt-info' }, r.list.map((x) => `A/B ${x.ab}: ${fmtNum(x.req)} m`).join('  ·  ')));
    if (usePr() && pr.maxWeight) notes.append(h('div', { class: 'opt-info' }, `SimBrief TLR ${T('para', 'for')} ${lr.planned || pr.ident}: ${T('peso máximo de aterrizaje', 'maximum landing weight')} ${fmtNum(weightOut(pr.maxWeight, o.units || 'kg'))} ${u}${pr.maxWeightWet ? ` (${T('mojada', 'wet')} ${fmtNum(weightOut(pr.maxWeightWet, o.units || 'kg'))} ${u})` : ''}.`));
    notes.append(h('div', { class: 'opt-info' }, T('Cálculo aproximado del 737-800 para volar con realismo. No es el OPT oficial ni sirve para vuelo real.', 'Approximate 737-800 calculation for realistic simming. It is not the official OPT and is not for real flight.')));
  };
  const rwySel = h('select', { class: 'opt-in opt-sel', 'aria-label': 'RWY' });
  const infoEl = h('div', { class: 'opt-dbinfo' });
  const renamedTxt = () => (planRwy && icaoNow() === planIcao && I.rwy.value !== planRwy && sameRwy(I.rwy.value, planRwy) ? `${planRwy} → ${I.rwy.value} (${T('renumerada', 'renumbered')}) · ` : '');
  const rows = {};
  const dbAirport = () => RWY?.[icaoNow()] || null;
  const applyDbL = () => {
    const ap = dbAirport();
    I.rwy.style.display = ap ? 'none' : '';
    rwySel.style.display = ap ? '' : 'none';
    ['elev', 'lda', 'slope'].forEach((k) => { if (rows[k]) rows[k].style.display = ap ? 'none' : ''; });
    if (ap) {
      const list = Object.keys(ap).sort(rwyOrder);
      rwySel.replaceChildren(...list.map((k) => h('option', { value: k }, k)));
      const cur = I.rwy.value.trim().toUpperCase();
      rwySel.value = matchRunway(list, cur) || list[0];
      if (I.rwy.value !== rwySel.value) I.rwy.value = rwySel.value;
    }
    const rec = lookupRunway(RWY, icaoNow(), I.rwy.value);
    if (rec) { I.lda.value = rec.lda; I.elev.value = rec.elev; I.slope.value = rec.slope; }
    infoEl.textContent = renamedTxt() + dbInfoText(rec, 'ldg');
  };
  I.rwy.addEventListener('input', applyDbL);
  rwySel.addEventListener('change', () => { I.rwy.value = rwySel.value; I.rwy.dispatchEvent(new Event('input')); });
  const windSubEl = h('small', { class: 'opt-sub' });
  const updWind = () => { const hdg = C.runwayHeading(I.rwy.value); const wd = val(I.wd), ws = val(I.ws); windSubEl.textContent = hdg !== null && ok(wd, ws) ? windSub(C.windComponents(wd, ws, hdg), true) : ''; };
  const onAny = () => { updWind(); calc(); };
  [...Object.values(I), ...Object.values(S)].forEach((el) => { el.addEventListener('input', onAny); el.addEventListener('change', onAny); });
  icaoNow = airportField(planIcao, I, onAny, (blank) => { I.rwy.value = blank ? '' : planRwy; I.lda.value = blank ? '' : planLda; I.elev.value = blank ? '' : planElev; I.slope.value = 0; applyDbL(); });
  const icao = () => icaoNow();
  const col1 = h('div', { class: 'opt-col' }, row('ARPT', I.arpt), (rows.elev = row('ELEV', I.elev, h('em', {}, ' ft'))), row('RWY', I.rwy, rwySel), (rows.lda = row('LDA', I.lda, h('em', {}, ' m'))), infoEl, row('COND', S.cond), row('WIND', I.wd, I.ws, I.wg, windSubEl), row('OAT', I.oat, h('em', {}, ' °C')), row('QNH', I.qnh, h('em', {}, pUnit() === 'inhg' ? ' inHg' : ' hPa')));
  const col2 = h('div', { class: 'opt-col' }, row('FLAP', S.flap), row('A/B', S.ab), (rows.slope = row('SLOPE', I.slope, h('em', {}, ' %'))));
  const col3 = h('div', { class: 'opt-col' }, row(T('Peso de aterrizaje', 'Landing Weight'), I.w, h('em', {}, ` ${u.toUpperCase()}`)), h('button', { type: 'button', class: 'opt-calc', onClick: calc }, 'CALC'), h('div', { class: 'opt-ac' }, h('span', {}, '737-800/CFM56-7B26')));
  applyDbL();
  updWind(); calc();
  return h('div', {}, shell(flight, 'landing', [col1, col2, col3], res, {
    metar: () => metarInto(icao(), I, onAny),
    send: () => copy(last ? `${icao()} ${I.rwy.value} LDW ${I.w.value}${u} FLAP ${last.r.flap} A/B ${last.r.ab} VREF ${last.r.vref} VAPP ${last.r.vapp} REQ ${last.r.req}m` : ''),
  }), notes);
}
