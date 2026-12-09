import { h, clear, toast } from '../util.js';
import { panel, field, numInput, textInput, selectInput, seg, tabs, note, result, loading } from '../ui.js';
import * as C from '../calc.js';
import { wUnit, pUnit, weightOut, fmtNum } from '../fmt.js';
import { fetchMetars } from '../wx.js';
import { parseMetar } from '../metar.js';
import { lang } from '../i18n.js';
const T = (es, en) => (lang === 'en' ? en : es);
import { computeTakeoff, computeLanding, AUTOBRAKES, vref40, FLAPS, THRUST } from '../opt.js';

// Pistas e intersecciones: data/runways.json (cuando llegue la base de datos). Forma: { LEMD: { '18L': { lengthM: 3500, intx: [{ id: 'A5', toraM: 3100 }] } } }
let RWYDB = null;
async function runwayDb() {
  if (RWYDB) return RWYDB;
  try { RWYDB = await (await fetch('data/runways.json')).json(); } catch { RWYDB = {}; }
  return RWYDB;
}

let PROFILES = null;
async function profiles() {
  if (PROFILES) return PROFILES;
  try { PROFILES = (await (await fetch('data/aircraft.json')).json()).profiles || []; } catch { PROFILES = []; }
  return PROFILES;
}

const round = (v, d = 0) => (v === null || v === undefined || !isFinite(v) ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
const val = (el) => (el.value === '' ? NaN : Number(el.value));
const ok = (...v) => v.every((x) => Number.isFinite(x));
const wRound = (kg) => round(weightOut(kg, 'kg'));

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view' });
  root.append(view);
  let active = 'despegue';
  let alive = true;

  const body = h('div', {});
  const draw = async () => {
    clear(body);
    const t = { despegue: takeoffTab, aterrizaje: landingTab }[active];
    body.append(loading());
    const el = await t(store);
    if (!alive) return;
    clear(body); body.append(el);
    const TINT = { 'Pista y tiempo': 'blue', 'Avión': 'violet', 'Configuración': 'amber' };
    body.querySelectorAll('.panel-h h2').forEach((hh) => { const c = TINT[hh.textContent]; if (c) hh.closest('.panel')?.classList.add(`pf-${c}`); });
  };
  view.append(tabs([['despegue', 'Despegue'], ['aterrizaje', 'Aterrizaje']], active, (id) => { active = id; draw(); }), body);
  draw();
  const off = store.subscribe((_s, k) => { if (k.includes('flight')) draw(); });
  return () => { alive = false; off(); };
}


// ───────────────────────── Despegue (OPT) ─────────────────────────
async function takeoffTab(store) {
  const { flight, settings } = store.get();
  const o = flight?.ofp;
  const u = settings.weight;
  const prof = (await profiles()).find((p) => p.type === 'B738');
  const tlr = o?.tlr?.takeoff;
  const pr = tlr?.runways?.find((r) => r.ident === tlr.planned) || tlr?.runways?.[0];
  const tow0 = weightOut(o?.weights?.tow ?? null, o?.units || 'kg');
  const flap0 = Number(String(pr?.flaps || '').replace(/\D/g, '')) || 5;
  const q = (hpa) => (pUnit() === 'inhg' ? C.conv.hpaToInhg(hpa) : hpa);
  const I = {
    rwy: textInput(tlr?.planned || o?.origin?.rwy || '', { upper: true, maxlength: 3, placeholder: '36L' }),
    avail: numInput(round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : '')), elev: numInput(round(o?.origin?.elevFt)),
    wd: numInput(''), ws: numInput(''), oat: numInput(''), qnh: numInput(''),
    w: numInput(round(tow0)), cg: numInput(26),
  };
  const st = { flap: 'OPT', thrust: 'OPT', cond: 'dry', ac: 'AUTO', ai: 'OFF' };
  const db = await runwayDb();
  const fullM = pr?.lengthFt ? Math.round(C.conv.ftToM(pr.lengthFt)) : NaN;
  const intxSel = h('select', { class: 'select' });
  const intxList = () => (db[flight?.dep?.icao]?.[I.rwy.value]?.intx || []);
  function intxFill() {
    const dbRwy = db[flight?.dep?.icao]?.[I.rwy.value];
    const full = Number.isFinite(fullM) && fullM > 0 ? fullM : dbRwy?.lengthM;
    const keep = intxSel.value;
    intxSel.replaceChildren(
      h('option', { value: 'full' }, `Pista completa${full ? ` · ${full} m` : ''}`),
      ...intxList().map((x) => h('option', { value: x.id }, `Intersección ${x.id} · ${x.toraM} m`)),
      h('option', { value: 'manual' }, 'Otra (escribir longitud)'));
    if ([...intxSel.options].some((o2) => o2.value === keep)) intxSel.value = keep;
  }
  function intxApply() {
    const v = intxSel.value;
    if (v === 'full') { const dbRwy = db[flight?.dep?.icao]?.[I.rwy.value]; const full = Number.isFinite(fullM) && fullM > 0 ? fullM : dbRwy?.lengthM; if (full) I.avail.value = String(full); }
    else if (v !== 'manual') { const x = intxList().find((y) => y.id === v); if (x) I.avail.value = String(x.toraM); }
    bugCard();
  }
  intxSel.addEventListener('change', intxApply);
  const out = h('div', { class: 'stack' });
  const fmt = (v) => fmtNum(v);

  function bugCard() {
    clear(out);
    const w = val(I.w), elev = val(I.elev), runway = val(I.avail), oat = val(I.oat), qv = val(I.qnh), cg = val(I.cg);
    if (!ok(w, elev, runway, oat, qv)) { out.append(note('Rellena peso, pista (longitud), elevación, temperatura y QNH para ver la tarjeta de despegue.')); return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const hpa = pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv;
    const r = computeTakeoff({ wKg, flap: st.flap, oat, qnh: hpa, elevFt: elev, runwayM: runway, cond: st.cond, ac: st.ac, ai: st.ai, cg: ok(cg) ? cg : 26, thrust: st.thrust, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws), mtow: o?.weights?.maxTow ? weightOut(o.weights.maxTow, o.units || 'kg') && (o.units === 'lb' ? C.conv.lbToKg(o.weights.maxTow) : o.weights.maxTow) : prof?.mtow || 79015 });
    const big = (label, value, unit) => h('div', { class: 'bc-big' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const mid = (label, value, unit) => h('div', { class: 'bc-mid' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const thrustName = r.derate === 'TO' ? (r.sel ? `FLEX ${r.sel}°` : 'TO') : `R-${r.derate}`;
    out.append(h('section', { class: 'bugcard' },
      h('div', { class: 'bc-title' }, `${flight?.dep?.icao || ''} ${I.rwy.value || ''}`.trim() || 'Bug Card'),
      h('div', { class: 'bc-top' }, big('Empuje', thrustName), big(r.derate === 'TO' && !r.sel ? 'Full' : 'Reducido', fmt(r.n1 * 10 / 10) === '' ? '' : String(r.n1), '% N1')),
      h('div', { class: 'bc-grid' },
        mid('V1', String(r.v1), 'kt'), mid('Temp. asumida', r.sel ? String(r.sel) : '–', r.sel ? '°C' : ''),
        mid('VR', String(r.vr), 'kt'), mid(r.flapOpt ? 'Flap (optimum)' : 'Flap', String(r.flap)),
        mid('V2', String(r.v2), 'kt'), mid('Trim', r.trim.toFixed(1)),
        mid('Vref40', String(vref40(wKg)), 'kt'), mid('CG', ok(cg) ? fmt(cg) : '26', '% MAC')),
      h('div', { class: 'bc-row' },
        h('div', {}, h('small', {}, 'Viento'), h('b', {}, ok(val(I.ws)) ? `${r.head >= 0 ? 'cara' : 'cola'} ${fmt(Math.abs(r.head))} · cruzado ${fmt(Math.abs(r.cross))} kt` : 'sin dato')),
        h('div', {}, h('small', {}, 'Temperatura / QNH'), h('b', {}, `${fmt(oat)} °C · ${pUnit() === 'inhg' ? fmt(qv, 2) : fmt(qv)}`)),
        h('div', {}, h('small', {}, 'Peso'), h('b', {}, `${fmt(w)} ${u}`)),
        h('div', {}, h('small', {}, intxSel.value === 'full' ? 'Pista disponible' : 'Desde la intersección'), h('b', {}, `${fmt(runway)} m`)),
        h('div', {}, h('small', {}, 'Pista necesaria'), h('b', { class: r.margin < 0 ? 'bad-t' : '' }, `${fmt(r.reqM)} m`)),
        h('div', {}, h('small', {}, 'Altura de aceleración'), h('b', {}, `${fmt(r.accelFt)} ft MSL`)))));
    if (r.overweight) out.append(note(T(`La pista no da para este peso con empuje pleno. Peso máximo estimado: ${fmt(weightOut(r.limitKg, 'kg'))} ${u}. Quita peso, usa otra pista o baja el flap a 15 si la pista es corta.`, `The runway is too short for this weight at full thrust. Estimated maximum weight: ${fmt(weightOut(r.limitKg, 'kg'))} ${u}. Reduce weight, use another runway or lower the flap to 15 if the runway is short.`), 'bad'));
    else out.append(note(T(`Margen de pista con empuje pleno: ${fmt(r.margin)} m. ${r.derate === 'TO' && !r.sel ? 'No hay margen para reducir empuje.' : 'Con el empuje reducido la carrera sube, pero sigue cabiendo con un 2 % de margen.'}`, `Runway margin at full thrust: ${fmt(r.margin)} m. ${r.derate === 'TO' && !r.sel ? 'There is no margin to reduce thrust.' : 'With reduced thrust the roll gets longer, but it still fits with a 2 % margin.'}`)));
    if (pr && pr.v1 && pr.vr && pr.v2) out.append(note(`SimBrief TLR ${T('para', 'for')} ${tlr.planned || pr.ident}: V1 ${pr.v1} · VR ${pr.vr} · V2 ${pr.v2}${pr.flaps ? ` · flap ${pr.flaps}` : ''}${pr.thrust ? ` · ${pr.thrust}` : ''}. ${T('Si tu OPT o el TLR dicen otra cosa, mandan ellos.', 'If your OPT or the TLR say something different, they take priority.')}`));
    out.append(h('p', { class: 'muted' }, T('Cálculo aproximado del 737-800 (CFM56-7B26) para volar con realismo. No es el OPT oficial ni sirve para vuelo real.', 'Approximate 737-800 (CFM56-7B26) calculation for realistic simming. It is not the official OPT and is not for real flight.')));
  }

  Object.values(I).forEach((el) => el.addEventListener('input', bugCard));
  I.rwy.addEventListener('input', () => { intxFill(); intxApply(); });
  intxFill();
  const fSeg = seg([['OPT', 'Optimum'], ...FLAPS.map((f) => [f, `Flap ${f}`])], st.flap, (v) => { st.flap = v === 'OPT' ? v : Number(v); bugCard(); }, { label: 'Flap' });
  const tSeg = seg([['OPT', 'Optimum'], ['FULL', 'Full'], ...Object.keys(THRUST).filter((k) => k !== 'TO').map((k) => [k, k])], st.thrust, (v) => { st.thrust = v; bugCard(); }, { label: 'Empuje' });
  const wSeg = seg([['dry', 'Seca'], ['wet', 'Mojada'], ['skid', 'Antideslizante']], 'dry', (v) => { st.cond = v; bugCard(); }, { label: 'Pista' });
  const acSeg = seg([['AUTO', 'Auto'], ['ON', 'Encendido'], ['OFF', 'Apagado']], st.ac, (v) => { st.ac = v; bugCard(); }, { label: 'A/C' });
  const aiSeg = seg([['OFF', 'Apagado'], ['ENG', 'Motor'], ['ENGWING', 'Motor + ala']], st.ai, (v) => { st.ai = v; bugCard(); }, { label: 'A/I' });
  const metarBtn = h('button', { class: 'btn', type: 'button', onClick: async () => {
    const icao = flight?.dep?.icao;
    if (!icao) { toast('No hay aeropuerto de salida en el vuelo actual', 'error'); return; }
    metarBtn.disabled = true;
    try {
      const raw = (await fetchMetars([icao], true))[icao];
      if (!raw) { toast(T(`Sin METAR de ${icao}`, `No METAR for ${icao}`), 'error'); return; }
      const m = parseMetar(raw);
      if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
      if (m.qnh_hpa !== null) I.qnh.value = round(q(m.qnh_hpa), pUnit() === 'inhg' ? 2 : 0);
      if (m.temp !== null) I.oat.value = m.temp;
      bugCard(); toast(T(`Datos del METAR de ${icao} aplicados`, `${icao} METAR data applied`), 'ok');
    } catch { toast('No se pudo descargar el METAR', 'error'); } finally { metarBtn.disabled = false; }
  } }, 'Rellenar con el METAR');
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  bugCard();
  return h('div', { class: 'stack' },
    o ? note(T(`Peso, pista y flap vienen del plan de SimBrief (${flight.callsign}). Cámbialos para probar otros escenarios.`, `Weight, runway and flap come from the SimBrief plan (${flight.callsign}). Change them to try other scenarios.`)) : note('Sin plan de SimBrief: introduce los datos a mano.', 'warn'),
    h('div', { class: 'row between' }, h('span'), metarBtn),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack' },
        panel('Pista y tiempo', h('div', { class: 'fields' }, f('Pista', I.rwy), f('Intersección', intxSel), f('Longitud desde la intersección', I.avail, 'm', db[flight?.dep?.icao] ? '' : 'Aún no hay base de datos de intersecciones: escribe la longitud si sales desde una.'), f('Elevación', I.elev, 'ft'), f('Viento (dirección)', I.wd, '°'), f('Viento (velocidad)', I.ws, 'kt'), f('Temperatura', I.oat, '°C'), f('QNH', I.qnh, pUnit() === 'inhg' ? 'inHg' : 'hPa'))),
        panel('Avión', h('div', { class: 'fields' }, f('Peso de despegue', I.w, u), f('CG', I.cg, '% MAC', 'Cópialo de tu hoja de carga o del FMC')),
          )),
      h('div', { class: 'stack' },
        panel('Configuración', h('div', { class: 'stack' }, h('div', {}, h('small', { class: 'muted' }, 'Flap'), fSeg), h('div', {}, h('small', { class: 'muted' }, 'Empuje'), tSeg), h('div', {}, h('small', { class: 'muted' }, 'Pista'), wSeg), h('div', {}, h('small', { class: 'muted' }, 'Aire acondicionado (A/C)'), acSeg), h('div', {}, h('small', { class: 'muted' }, 'Antihielo (A/I)'), aiSeg))),
        out)));
}


// ───────────────────────── Aterrizaje (OPT) ─────────────────────────
async function landingTab(store) {
  const { flight, settings } = store.get();
  const o = flight?.ofp;
  const u = settings.weight;
  const lr = o?.tlr?.landing;
  const pr = lr?.runways?.find((r) => r.ident === lr.planned) || lr?.runways?.[0];
  const q = (hpa) => (pUnit() === 'inhg' ? C.conv.hpaToInhg(hpa) : hpa);
  const I = {
    rwy: textInput(lr?.planned || o?.destination?.rwy || '', { upper: true, maxlength: 3, placeholder: '32L' }),
    avail: numInput(round(pr?.lengthFt ? C.conv.ftToM(pr.lengthFt) : '')), elev: numInput(round(o?.destination?.elevFt)),
    wd: numInput(''), ws: numInput(''), wg: numInput(''), oat: numInput(''), qnh: numInput(''),
    w: numInput(round(weightOut(o?.weights?.ldw ?? null, o?.units || 'kg'))),
  };
  const st = { flap: 'OPT', ab: 'OPT', cond: 'dry' };
  const out = h('div', { class: 'stack' });
  const fmt = (v, d = 0) => fmtNum(v, d);

  function card() {
    clear(out);
    const w = val(I.w), elev = val(I.elev), lda = val(I.avail), qv = val(I.qnh), oat = val(I.oat);
    if (!ok(w, elev, lda, qv)) { out.append(note('Rellena peso de aterrizaje, longitud de pista, elevación y QNH para ver la tarjeta de aterrizaje.')); return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const r = computeLanding({ wKg, flap: st.flap, qnh: pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv, elevFt: elev, ldaM: lda, oat: ok(oat) ? oat : 15, cond: st.cond, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws), wg: val(I.wg), ab: st.ab });
    const big = (label, value, unit) => h('div', { class: 'bc-big' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const mid = (label, value, unit) => h('div', { class: 'bc-mid' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    out.append(h('section', { class: 'bugcard' },
      h('div', { class: 'bc-title' }, `${flight?.arr?.icao || ''} ${I.rwy.value || ''}`.trim() || 'Landing card'),
      h('div', { class: 'bc-top' }, big('Vapp', String(r.vapp), 'kt'), big('Autofreno', r.ab)),
      h('div', { class: 'bc-grid' }, mid('Vref', String(r.vref), 'kt'), mid(r.flapOpt ? 'Flap (optimum)' : 'Flap', String(r.flap)), mid('Corrección de viento', `+${fmt(r.add)}`, 'kt'), mid('Peso', fmt(w), u)),
      h('div', { class: 'bc-row' },
        h('div', {}, h('small', {}, 'Viento'), h('b', {}, ok(val(I.ws)) ? `${r.head >= 0 ? 'cara' : 'cola'} ${fmt(Math.abs(r.head))} · cruzado ${fmt(Math.abs(r.cross))} kt` : 'sin dato')),
        h('div', {}, h('small', {}, 'Pista disponible'), h('b', {}, `${fmt(lda)} m`)),
        h('div', {}, h('small', {}, 'Distancia real'), h('b', {}, `${fmt(r.real)} m`)),
        h('div', {}, h('small', {}, 'Distancia con margen'), h('b', { class: r.fits ? '' : 'bad-t' }, `${fmt(r.req)} m`)))));
    out.append(r.fits
      ? note(T(`Cabe con margen: sobran ${fmt(r.margin)} m con autofreno ${r.ab}.`, `Fits with margin: ${fmt(r.margin)} m to spare with autobrake ${r.ab}.`))
      : note(T(`No cabe ni con autofreno MAX: faltan ${fmt(-r.margin)} m. Cambia de pista, espera mejor viento o aterriza con menos peso.`, `It does not fit even with autobrake MAX: ${fmt(-r.margin)} m short. Change runway, wait for better wind or land at a lower weight.`), 'bad'));
    out.append(panel('Distancia por autofreno', h('div', { class: 'results' }, r.list.map((x) => result(`Autofreno ${x.ab}`, fmt(x.req), 'm', x.req > lda ? 'bad-t' : x.ab === r.ab ? 'ok-t' : '')))));
    if (pr && pr.maxWeight) out.append(note(`SimBrief TLR ${T('para', 'for')} ${lr.planned || pr.ident}: ${T('peso máximo de aterrizaje', 'maximum landing weight')} ${fmt(weightOut(pr.maxWeight, o.units || 'kg'))} ${u}${pr.maxWeightWet ? ` (${T('mojada', 'wet')} ${fmt(weightOut(pr.maxWeightWet, o.units || 'kg'))} ${u})` : ''}.`));
    out.append(h('p', { class: 'muted' }, T('Cálculo aproximado del 737-800 para volar con realismo. No es el OPT oficial ni sirve para vuelo real.', 'Approximate 737-800 calculation for realistic simming. It is not the official OPT and is not for real flight.')));
  }

  Object.values(I).forEach((el) => el.addEventListener('input', card));
  const fSeg = seg([['OPT', 'Optimum'], [15, 'Flap 15'], [30, 'Flap 30'], [40, 'Flap 40']], st.flap, (v) => { st.flap = v === 'OPT' ? v : Number(v); card(); }, { label: 'Flap' });
  const aSeg = seg([['OPT', 'Optimum'], ...AUTOBRAKES.map((b) => [b, b])], st.ab, (v) => { st.ab = v; card(); }, { label: 'Autofreno' });
  const wSeg = seg([['dry', 'Seca'], ['wet', 'Mojada'], ['skid', 'Antideslizante']], 'dry', (v) => { st.cond = v; card(); }, { label: 'Pista' });
  const metarBtn = h('button', { class: 'btn', type: 'button', onClick: async () => {
    const icao = flight?.arr?.icao;
    if (!icao) { toast('No hay aeropuerto de llegada en el vuelo actual', 'error'); return; }
    metarBtn.disabled = true;
    try {
      const raw = (await fetchMetars([icao], true))[icao];
      if (!raw) { toast(T(`Sin METAR de ${icao}`, `No METAR for ${icao}`), 'error'); return; }
      const m = parseMetar(raw);
      if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; I.wg.value = m.wind.gust ?? ''; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
      if (m.qnh_hpa !== null) I.qnh.value = round(q(m.qnh_hpa), pUnit() === 'inhg' ? 2 : 0);
      if (m.temp !== null) I.oat.value = m.temp;
      card(); toast(T(`Datos del METAR de ${icao} aplicados`, `${icao} METAR data applied`), 'ok');
    } catch { toast('No se pudo descargar el METAR', 'error'); } finally { metarBtn.disabled = false; }
  } }, 'Rellenar con el METAR');
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  card();
  return h('div', { class: 'stack' },
    o ? note(T(`Peso, pista y longitud vienen del plan de SimBrief (${flight.callsign}). Cámbialos para probar otros escenarios.`, `Weight, runway and length come from the SimBrief plan (${flight.callsign}). Change them to try other scenarios.`)) : note('Sin plan de SimBrief: introduce los datos a mano.', 'warn'),
    h('div', { class: 'row between' }, h('span'), metarBtn),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack' },
        panel('Pista y tiempo', h('div', { class: 'fields' }, f('Pista', I.rwy), f('Longitud disponible', I.avail, 'm'), f('Elevación', I.elev, 'ft'), f('Viento (dirección)', I.wd, '°'), f('Viento (velocidad)', I.ws, 'kt'), f('Racha', I.wg, 'kt'), f('Temperatura', I.oat, '°C'), f('QNH', I.qnh, pUnit() === 'inhg' ? 'inHg' : 'hPa'))),
        panel('Avión', h('div', { class: 'fields' }, f('Peso de aterrizaje', I.w, u)))),
      h('div', { class: 'stack' },
        panel('Configuración', h('div', { class: 'stack' }, h('div', {}, h('small', { class: 'muted' }, 'Flap'), fSeg), h('div', {}, h('small', { class: 'muted' }, 'Autofreno'), aSeg), h('div', {}, h('small', { class: 'muted' }, 'Pista'), wSeg))),
        out)));
}

