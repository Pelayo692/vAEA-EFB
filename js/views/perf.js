import { h, clear, toast } from '../util.js';
import { panel, field, numInput, textInput, seg, tabs, note, result, limitRow, loading } from '../ui.js';
import * as C from '../calc.js';
import { wUnit, pUnit, weightOut, fmtNum } from '../fmt.js';
import { fetchMetars } from '../wx.js';
import { parseMetar } from '../metar.js';
import { computeTakeoff, computeLanding, AUTOBRAKES, vref40, FLAPS, THRUST } from '../opt.js';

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
    const t = { despegue: takeoffTab, aterrizaje: landingTab, pesos: weightsTab, pista: runwayTab, descenso: descentTab, combustible: fuelTab, conversion: convertTab }[active];
    body.append(loading());
    const el = await t(store);
    if (!alive) return;
    clear(body); body.append(el);
  };
  view.append(tabs([['despegue', 'Despegue (OPT)'], ['aterrizaje', 'Aterrizaje (OPT)'], ['pesos', 'Pesos y centrado'], ['pista', 'Pista y velocidades'], ['descenso', 'Descenso'], ['combustible', 'Combustible'], ['conversion', 'Conversiones']], active, (id) => { active = id; draw(); }), body);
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
  const st = { flap: FLAPS.includes(flap0) ? flap0 : 5, thrust: 'AUTO', wet: false };
  const out = h('div', { class: 'stack' });
  const fmt = (v) => fmtNum(v);

  function bugCard() {
    clear(out);
    const w = val(I.w), elev = val(I.elev), runway = val(I.avail), oat = val(I.oat), qv = val(I.qnh), cg = val(I.cg);
    if (!ok(w, elev, runway, oat, qv)) { out.append(note('Rellena peso, pista (longitud), elevación, temperatura y QNH para ver la tarjeta de despegue.')); return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const hpa = pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv;
    const r = computeTakeoff({ wKg, flap: st.flap, oat, qnh: hpa, elevFt: elev, runwayM: runway, wet: st.wet, cg: ok(cg) ? cg : 26, thrust: st.thrust, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws), mtow: o?.weights?.maxTow ? weightOut(o.weights.maxTow, o.units || 'kg') && (o.units === 'lb' ? C.conv.lbToKg(o.weights.maxTow) : o.weights.maxTow) : prof?.mtow || 79015 });
    const big = (label, value, unit) => h('div', { class: 'bc-big' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const mid = (label, value, unit) => h('div', { class: 'bc-mid' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const thrustName = r.derate === 'TO' ? (r.sel ? `FLEX ${r.sel}°` : 'TO') : `R-${r.derate}`;
    out.append(h('section', { class: 'bugcard' },
      h('div', { class: 'bc-title' }, `${flight?.dep?.icao || ''} ${I.rwy.value || ''}`.trim() || 'Bug Card'),
      h('div', { class: 'bc-top' }, big('Empuje', thrustName), big(r.derate === 'TO' && !r.sel ? 'Pleno' : 'Reducido', fmt(r.n1 * 10 / 10) === '' ? '' : String(r.n1), '% N1')),
      h('div', { class: 'bc-grid' },
        mid('V1', String(r.v1), 'kt'), mid('Temp. asumida', r.sel ? String(r.sel) : '–', r.sel ? '°C' : ''),
        mid('VR', String(r.vr), 'kt'), mid('Flap', String(r.flap)),
        mid('V2', String(r.v2), 'kt'), mid('Trim', r.trim.toFixed(1)),
        mid('Vref40', flight?.ofp?.weights?.ldw ? String(vref40(o.units === 'lb' ? C.conv.lbToKg(o.weights.ldw) : o.weights.ldw)) : '–', flight?.ofp?.weights?.ldw ? 'kt' : ''), mid('CG', ok(cg) ? fmt(cg) : '26', '% MAC')),
      h('div', { class: 'bc-row' },
        h('div', {}, h('small', {}, 'Viento'), h('b', {}, ok(val(I.ws)) ? `${r.head >= 0 ? 'cara' : 'cola'} ${fmt(Math.abs(r.head))} · cruzado ${fmt(Math.abs(r.cross))} kt` : 'sin dato')),
        h('div', {}, h('small', {}, 'Temperatura / QNH'), h('b', {}, `${fmt(oat)} °C · ${pUnit() === 'inhg' ? fmt(qv, 2) : fmt(qv)}`)),
        h('div', {}, h('small', {}, 'Peso'), h('b', {}, `${fmt(w)} ${u}`)),
        h('div', {}, h('small', {}, 'Pista disponible'), h('b', {}, `${fmt(runway)} m`)),
        h('div', {}, h('small', {}, 'Pista necesaria'), h('b', { class: r.margin < 0 ? 'bad-t' : '' }, `${fmt(r.reqM)} m`)),
        h('div', {}, h('small', {}, 'Altura de aceleración'), h('b', {}, `${fmt(r.accelFt)} ft MSL`)))));
    if (r.overweight) out.append(note(`La pista no da para este peso con empuje pleno. Peso máximo estimado: ${fmt(weightOut(r.limitKg, 'kg'))} ${u}. Quita peso, usa otra pista o baja el flap a 15 si la pista es corta.`, 'bad'));
    else out.append(note(`Margen de pista con empuje pleno: ${fmt(r.margin)} m. ${r.derate === 'TO' && !r.sel ? 'No hay margen para reducir empuje.' : 'Con el empuje reducido la carrera sube, pero sigue cabiendo con un 2 % de margen.'}`));
    if (pr && pr.v1 && pr.vr && pr.v2) out.append(note(`SimBrief TLR para ${tlr.planned || pr.ident}: V1 ${pr.v1} · VR ${pr.vr} · V2 ${pr.v2}${pr.flaps ? ` · flap ${pr.flaps}` : ''}${pr.thrust ? ` · ${pr.thrust}` : ''}. Si tu OPT o el TLR dicen otra cosa, mandan ellos.`));
    out.append(h('p', { class: 'muted' }, 'Cálculo aproximado del 737-800 (CFM56-7B26) para volar con realismo. No es el OPT oficial ni sirve para vuelo real.'));
  }

  Object.values(I).forEach((el) => el.addEventListener('input', bugCard));
  const fSeg = seg(FLAPS.map((f) => [f, `Flap ${f}`]), st.flap, (v) => { st.flap = Number(v); bugCard(); }, { label: 'Flap' });
  const tSeg = seg([['AUTO', 'Auto'], ['FULL', 'Pleno'], ...Object.keys(THRUST).filter((k) => k !== 'TO').map((k) => [k, k])], st.thrust, (v) => { st.thrust = v; bugCard(); }, { label: 'Empuje' });
  const wSeg = seg([['dry', 'Seca'], ['wet', 'Mojada']], 'dry', (v) => { st.wet = v === 'wet'; bugCard(); }, { label: 'Pista' });
  const metarBtn = h('button', { class: 'btn', type: 'button', onClick: async () => {
    const icao = flight?.dep?.icao;
    if (!icao) { toast('No hay aeropuerto de salida en el vuelo actual', 'error'); return; }
    metarBtn.disabled = true;
    try {
      const raw = (await fetchMetars([icao], true))[icao];
      if (!raw) { toast(`Sin METAR de ${icao}`, 'error'); return; }
      const m = parseMetar(raw);
      if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
      if (m.qnh_hpa !== null) I.qnh.value = round(q(m.qnh_hpa), pUnit() === 'inhg' ? 2 : 0);
      if (m.temp !== null) I.oat.value = m.temp;
      bugCard(); toast(`Datos del METAR de ${icao} aplicados`, 'ok');
    } catch { toast('No se pudo descargar el METAR', 'error'); } finally { metarBtn.disabled = false; }
  } }, 'Rellenar con el METAR');
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  bugCard();
  return h('div', { class: 'stack' },
    o ? note(`Peso, pista y flap vienen del plan de SimBrief (${flight.callsign}). Cámbialos para probar otros escenarios.`) : note('Sin plan de SimBrief: introduce los datos a mano.', 'warn'),
    h('div', { class: 'row between' }, h('span'), metarBtn),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack' },
        panel('Pista y tiempo', h('div', { class: 'fields' }, f('Pista', I.rwy), f('Longitud disponible', I.avail, 'm'), f('Elevación', I.elev, 'ft'), f('Viento (dirección)', I.wd, '°'), f('Viento (velocidad)', I.ws, 'kt'), f('Temperatura', I.oat, '°C'), f('QNH', I.qnh, pUnit() === 'inhg' ? 'inHg' : 'hPa'))),
        panel('Avión', h('div', { class: 'fields' }, f('Peso de despegue', I.w, u), f('CG', I.cg, '% MAC', 'Cópialo de tu hoja de carga o del FMC')),
          )),
      h('div', { class: 'stack' },
        panel('Configuración', h('div', { class: 'stack' }, h('div', {}, h('small', { class: 'muted' }, 'Flap'), fSeg), h('div', {}, h('small', { class: 'muted' }, 'Empuje'), tSeg), h('div', {}, h('small', { class: 'muted' }, 'Pista'), wSeg))),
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
  const st = { flap: 30, ab: 'AUTO', wet: false };
  const out = h('div', { class: 'stack' });
  const fmt = (v, d = 0) => fmtNum(v, d);

  function card() {
    clear(out);
    const w = val(I.w), elev = val(I.elev), lda = val(I.avail), qv = val(I.qnh), oat = val(I.oat);
    if (!ok(w, elev, lda, qv)) { out.append(note('Rellena peso de aterrizaje, longitud de pista, elevación y QNH para ver la tarjeta de aterrizaje.')); return; }
    const wKg = u === 'lb' ? C.conv.lbToKg(w) : w;
    const r = computeLanding({ wKg, flap: st.flap, qnh: pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv, elevFt: elev, ldaM: lda, oat: ok(oat) ? oat : 15, wet: st.wet, rwy: I.rwy.value, wd: val(I.wd), ws: val(I.ws), wg: val(I.wg), ab: st.ab });
    const big = (label, value, unit) => h('div', { class: 'bc-big' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const mid = (label, value, unit) => h('div', { class: 'bc-mid' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    out.append(h('section', { class: 'bugcard' },
      h('div', { class: 'bc-title' }, `${flight?.arr?.icao || ''} ${I.rwy.value || ''}`.trim() || 'Landing card'),
      h('div', { class: 'bc-top' }, big('Vapp', String(r.vapp), 'kt'), big('Autofreno', r.ab)),
      h('div', { class: 'bc-grid' }, mid('Vref', String(r.vref), 'kt'), mid('Flap', String(r.flap)), mid('Corrección de viento', `+${fmt(r.add)}`, 'kt'), mid('Peso', fmt(w), u)),
      h('div', { class: 'bc-row' },
        h('div', {}, h('small', {}, 'Viento'), h('b', {}, ok(val(I.ws)) ? `${r.head >= 0 ? 'cara' : 'cola'} ${fmt(Math.abs(r.head))} · cruzado ${fmt(Math.abs(r.cross))} kt` : 'sin dato')),
        h('div', {}, h('small', {}, 'Pista disponible'), h('b', {}, `${fmt(lda)} m`)),
        h('div', {}, h('small', {}, 'Distancia real'), h('b', {}, `${fmt(r.real)} m`)),
        h('div', {}, h('small', {}, 'Distancia con margen'), h('b', { class: r.fits ? '' : 'bad-t' }, `${fmt(r.req)} m`)))));
    out.append(r.fits
      ? note(`Cabe con margen: sobran ${fmt(r.margin)} m con autofreno ${r.ab}.`)
      : note(`No cabe ni con autofreno MAX: faltan ${fmt(-r.margin)} m. Cambia de pista, espera mejor viento o aterriza con menos peso.`, 'bad'));
    out.append(panel('Distancia por autofreno', h('div', { class: 'results' }, r.list.map((x) => result(`Autofreno ${x.ab}`, fmt(x.req), 'm', x.req > lda ? 'bad-t' : x.ab === r.ab ? 'ok-t' : '')))));
    if (pr && pr.maxWeight) out.append(note(`SimBrief TLR para ${lr.planned || pr.ident}: peso máximo de aterrizaje ${fmt(weightOut(pr.maxWeight, o.units || 'kg'))} ${u}${pr.maxWeightWet ? ` (mojada ${fmt(weightOut(pr.maxWeightWet, o.units || 'kg'))} ${u})` : ''}.`));
    out.append(h('p', { class: 'muted' }, 'Cálculo aproximado del 737-800 para volar con realismo. No es el OPT oficial ni sirve para vuelo real.'));
  }

  Object.values(I).forEach((el) => el.addEventListener('input', card));
  const fSeg = seg([[15, 'Flap 15'], [30, 'Flap 30'], [40, 'Flap 40']], st.flap, (v) => { st.flap = Number(v); card(); }, { label: 'Flap' });
  const aSeg = seg([['AUTO', 'Auto'], ...AUTOBRAKES.map((b) => [b, b])], st.ab, (v) => { st.ab = v; card(); }, { label: 'Autofreno' });
  const wSeg = seg([['dry', 'Seca'], ['wet', 'Mojada']], 'dry', (v) => { st.wet = v === 'wet'; card(); }, { label: 'Pista' });
  const metarBtn = h('button', { class: 'btn', type: 'button', onClick: async () => {
    const icao = flight?.arr?.icao;
    if (!icao) { toast('No hay aeropuerto de llegada en el vuelo actual', 'error'); return; }
    metarBtn.disabled = true;
    try {
      const raw = (await fetchMetars([icao], true))[icao];
      if (!raw) { toast(`Sin METAR de ${icao}`, 'error'); return; }
      const m = parseMetar(raw);
      if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; I.wg.value = m.wind.gust ?? ''; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
      if (m.qnh_hpa !== null) I.qnh.value = round(q(m.qnh_hpa), pUnit() === 'inhg' ? 2 : 0);
      if (m.temp !== null) I.oat.value = m.temp;
      card(); toast(`Datos del METAR de ${icao} aplicados`, 'ok');
    } catch { toast('No se pudo descargar el METAR', 'error'); } finally { metarBtn.disabled = false; }
  } }, 'Rellenar con el METAR');
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  card();
  return h('div', { class: 'stack' },
    o ? note(`Peso, pista y longitud vienen del plan de SimBrief (${flight.callsign}). Cámbialos para probar otros escenarios.`) : note('Sin plan de SimBrief: introduce los datos a mano.', 'warn'),
    h('div', { class: 'row between' }, h('span'), metarBtn),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack' },
        panel('Pista y tiempo', h('div', { class: 'fields' }, f('Pista', I.rwy), f('Longitud disponible', I.avail, 'm'), f('Elevación', I.elev, 'ft'), f('Viento (dirección)', I.wd, '°'), f('Viento (velocidad)', I.ws, 'kt'), f('Racha', I.wg, 'kt'), f('Temperatura', I.oat, '°C'), f('QNH', I.qnh, pUnit() === 'inhg' ? 'inHg' : 'hPa'))),
        panel('Avión', h('div', { class: 'fields' }, f('Peso de aterrizaje', I.w, u)))),
      h('div', { class: 'stack' },
        panel('Configuración', h('div', { class: 'stack' }, h('div', {}, h('small', { class: 'muted' }, 'Flap'), fSeg), h('div', {}, h('small', { class: 'muted' }, 'Autofreno'), aSeg), h('div', {}, h('small', { class: 'muted' }, 'Pista'), wSeg))),
        out)));
}

// ───────────────────────── Pesos y centrado ─────────────────────────
async function weightsTab(store) {
  const { flight, settings, cgLimits } = store.get();
  const ofp = flight?.ofp;
  const prof = (await profiles()).find((p) => p.type === flight?.aircraft?.type);
  const u = settings.weight;
  const fromO = (v) => (v === null || v === undefined ? null : weightOut(v, ofp?.units || 'kg'));
  const fromP = (kg) => (kg === undefined ? null : weightOut(kg, 'kg'));
  const pax0 = ofp?.weights?.pax ?? flight?.pax ?? 0;
  const cargo0 = fromO(ofp?.weights?.cargo) ?? 0;
  const payload0 = fromO(ofp?.weights?.payload);
  const avg0 = pax0 > 0 && payload0 ? (payload0 - cargo0) / pax0 : u === 'kg' ? 100 : 220;
  const type = flight?.aircraft?.type || 'GEN';
  const lim = cgLimits[type] || {};

  const I = {
    oew: numInput(round(fromO(ofp?.weights?.oew) ?? fromP(prof?.oew))), pax: numInput(pax0), avg: numInput(round(avg0, 1)), cargo: numInput(round(cargo0)),
    block: numInput(round(fromO(ofp?.fuel?.ramp))), taxi: numInput(round(fromO(ofp?.fuel?.taxi))), trip: numInput(round(fromO(ofp?.fuel?.trip))),
    mzfw: numInput(round(fromO(ofp?.weights?.maxZfw) ?? fromP(prof?.mzfw))), mtow: numInput(round(fromO(ofp?.weights?.maxTow) ?? fromP(prof?.mtow))), mlw: numInput(round(fromO(ofp?.weights?.maxLdw) ?? fromP(prof?.mlw))),
    cg: numInput(''), cgf: numInput(lim.fwd ?? ''), cga: numInput(lim.aft ?? ''),
  };
  const out = h('div', { class: 'stack' });
  const fmt = (v) => `${fmtNum(v)} ${u}`;

  function calc() {
    clear(out);
    const v = Object.fromEntries(Object.entries(I).map(([k, el]) => [k, val(el)]));
    if (!ok(v.oew)) { out.append(note('Introduce al menos el peso en vacío operativo (OEW) para calcular.')); return; }
    const payload = (v.pax || 0) * (v.avg || 0) + (v.cargo || 0);
    const zfw = v.oew + payload, ramp = zfw + (v.block || 0), tow = ramp - (v.taxi || 0), ldw = tow - (v.trip || 0);
    out.append(h('div', { class: 'results' }, result('Carga de pago', fmtNum(payload), u), result('Peso sin combustible', fmtNum(zfw), u), result('Peso en rampa', fmtNum(ramp), u), result('Peso de despegue', fmtNum(tow), u), result('Peso de aterrizaje', fmtNum(ldw), u)));
    const rows = [['ZFW frente a MZFW', zfw, v.mzfw], ['TOW frente a MTOW', tow, v.mtow], ['LDW frente a MLW', ldw, v.mlw]].filter((r) => ok(r[2]) && r[2] > 0);
    if (rows.length) out.append(panel('Límites de peso', h('div', {}, rows.map(([l, a, m]) => limitRow(l, a, m, fmt)))));
    const over = rows.filter(([, a, m]) => a > m);
    if (over.length) out.append(note(`Sobrepeso: ${over.map(([l, a, m]) => `${l.split(' ')[0]} +${fmtNum(a - m)} ${u}`).join(', ')}. Reduce carga o combustible.`, 'bad'));
    else if (rows.length) {
      const m = [];
      if (ok(v.mtow)) m.push(`${fmtNum(v.mtow - tow)} ${u} hasta MTOW`);
      if (ok(v.mlw)) m.push(`${fmtNum(v.mlw - ldw)} ${u} hasta MLW`);
      if (ok(v.mzfw)) m.push(`${fmtNum(v.mzfw - zfw)} ${u} hasta MZFW`);
      out.append(note(`Margen: ${m.join(' · ')}.`));
    }
    if (ok(v.cg)) {
      const hasL = ok(v.cgf) && ok(v.cga);
      const inside = hasL ? v.cg >= v.cgf && v.cg <= v.cga : null;
      out.append(panel('Centro de gravedad', h('div', { class: 'stack' },
        result('CG', fmtNum(v.cg, 1), '% MAC', inside === false ? 'bad-t' : inside === true ? 'ok-t' : ''),
        hasL ? note(inside ? 'Dentro de los límites que has introducido.' : `Fuera de límites (${fmtNum(v.cgf, 1)}–${fmtNum(v.cga, 1)} % MAC). Redistribuye la carga.`, inside ? 'info' : 'bad') : note('Introduce los límites delantero y trasero de tu avión para validarlo.'))));
    }
  }
  Object.values(I).forEach((el) => el.addEventListener('input', calc));
  [I.cgf, I.cga].forEach((el) => el.addEventListener('input', () => {
    const cur = store.get().cgLimits; store.set({ cgLimits: { ...cur, [type]: { fwd: val(I.cgf), aft: val(I.cga) } } });
  }));
  calc();
  const f = (l, el, unit) => field(l, el, { unit });
  return h('div', { class: 'stack' },
    ofp ? note(`Datos cargados del plan de SimBrief (${flight.callsign}). Puedes cambiarlos para probar escenarios.`) : prof ? note(`Sin plan: se usan valores de referencia del ${prof.name}. Tu avión del simulador puede diferir.`, 'warn') : note('Sin plan ni perfil de aeronave: introduce los pesos y límites de tu avión.', 'warn'),
    h('div', { class: 'grid two' },
      panel('Pesos', h('div', { class: 'fields' }, f('Peso en vacío (OEW)', I.oew, u), f('Pasajeros', I.pax), f('Peso por pasajero', I.avg, u), f('Carga', I.cargo, u), f('Combustible en rampa', I.block, u), f('Combustible de rodaje', I.taxi, u), f('Combustible del trayecto', I.trip, u))),
      h('div', { class: 'stack' },
        panel('Límites estructurales', h('div', { class: 'fields' }, f('MZFW', I.mzfw, u), f('MTOW', I.mtow, u), f('MLW', I.mlw, u))),
        panel('Centro de gravedad', h('div', { class: 'stack' }, h('div', { class: 'fields' }, f('CG actual', I.cg, '% MAC'), f('Límite delantero', I.cgf, '% MAC'), f('Límite trasero', I.cga, '% MAC')),
          h('p', { class: 'muted' }, 'Copia el CG de la hoja de carga o del FMS de tu avión. Los límites se recuerdan por tipo de aeronave.'))))),
    out);
}

// ───────────────────────── Pista y velocidades ─────────────────────────
async function runwayTab(store) {
  const { flight } = store.get();
  const o = flight?.ofp;
  const which = { sel: 'dep' };
  const defs = () => which.sel === 'dep'
    ? { icao: flight?.dep?.icao, rwy: o?.origin?.rwy || '', elev: o?.origin?.elevFt, len: o?.tlr?.takeoff?.runways?.[0]?.lengthFt }
    : { icao: flight?.arr?.icao, rwy: o?.destination?.rwy || '', elev: o?.destination?.elevFt, len: o?.tlr?.landing?.runways?.[0]?.lengthFt };
  const d0 = defs();
  const q = (hpa) => (pUnit() === 'inhg' ? C.conv.hpaToInhg(hpa) : hpa);
  const I = {
    rwy: textInput(d0.rwy, { upper: true, maxlength: 3, placeholder: '32L' }), wd: numInput(''), ws: numInput(''), wg: numInput(''), lim: numInput(25),
    elev: numInput(round(d0.elev)), qnh: numInput(''), oat: numInput(''),
    avail: numInput(round(d0.len ? C.conv.ftToM(d0.len) : '')), req: numInput(''), margin: numInput(15),
    vref: numInput(''), add: numInput(''),
  };
  const out = h('div', { class: 'stack' });

  function calc() {
    clear(out);
    const hdg = C.runwayHeading(I.rwy.value), wd = val(I.wd), ws = val(I.ws), wg = val(I.wg), lim = val(I.lim);
    const res = [];
    if (hdg !== null && ok(wd, ws)) {
      const s = C.windComponents(wd, ws, hdg), g = ok(wg) && wg > ws ? C.windComponents(wd, wg, hdg) : null;
      const xw = Math.abs(g ? g.cross : s.cross);
      res.push(panel('Viento en pista', h('div', { class: 'results' },
        result(s.head >= 0 ? 'Viento de cara' : 'Viento de cola', fmtNum(Math.abs(s.head)), 'kt', s.head < 0 ? 'bad-t' : ''),
        result(`Cruzado (${s.side === 'R' ? 'derecha' : 'izquierda'})`, fmtNum(Math.abs(s.cross)), 'kt'),
        g ? result('Cruzado con racha', fmtNum(xw), 'kt', ok(lim) && xw > lim ? 'bad-t' : '') : null)));
      if (ok(lim) && xw > lim) res.push(note(`Viento cruzado de ${fmtNum(xw)} kt, por encima de tu límite de ${fmtNum(lim)} kt.`, 'bad'));
      if (s.head < -5) res.push(note('Viento de cola significativo: reduce el peso permitido o cambia de pista.', 'warn'));
    }
    const elev = val(I.elev), qv = val(I.qnh), oat = val(I.oat);
    if (ok(elev, qv, oat)) {
      const hpa = pUnit() === 'inhg' ? C.conv.inhgToHpa(qv) : qv;
      const dd = C.densityAlt(elev, hpa, oat);
      res.push(panel('Altitud densidad', h('div', { class: 'results' }, result('Altitud de presión', fmtNum(dd.pa), 'ft'), result('Altitud densidad', fmtNum(dd.da), 'ft', dd.da - elev > 2000 ? 'warn-t' : ''), result('Desviación ISA', `${dd.dev >= 0 ? '+' : ''}${fmtNum(dd.dev, 1)}`, '°C'))));
    }
    const av = val(I.avail), rq = val(I.req), mg = val(I.margin);
    if (ok(av, rq)) {
      const need = rq * (1 + (mg || 0) / 100), left = av - need;
      res.push(panel('Longitud de pista', h('div', { class: 'stack' }, h('div', { class: 'results' }, result('Necesaria con margen', fmtNum(need), 'm'), result('Disponible', fmtNum(av), 'm'), result(left >= 0 ? 'Sobrante' : 'Falta', fmtNum(Math.abs(left)), 'm', left >= 0 ? 'ok-t' : 'bad-t')),
        left < 0 ? note('La pista disponible no cubre la distancia necesaria con ese margen.', 'bad') : null)));
    }
    const vref = val(I.vref);
    if (ok(vref)) {
      const head = ok(wd, ws) && hdg !== null ? Math.max(0, C.windComponents(wd, ws, hdg).head) : 0;
      const gustX = ok(wg, ws) && wg > ws ? wg - ws : 0;
      const add = ok(val(I.add)) ? val(I.add) : Math.min(15, Math.max(5, head / 2 + gustX));
      res.push(panel('Velocidad de aproximación', h('div', { class: 'stack' }, h('div', { class: 'results' }, result('Corrección por viento', fmtNum(add), 'kt'), result('Vapp', fmtNum(vref + add), 'kt')),
        h('p', { class: 'muted' }, 'Regla habitual: la mitad del viento de cara más la diferencia de racha, entre 5 y 15 kt. Si tu aerolínea usa otra, escribe la corrección a mano.'))));
    }
    if (!res.length) res.push(note('Rellena los datos de arriba y verás los resultados aquí.'));
    out.append(...res);
  }

  Object.values(I).forEach((el) => el.addEventListener('input', calc));
  const metarBtn = h('button', { class: 'btn', type: 'button', onClick: async () => {
    const icao = defs().icao;
    if (!icao) { toast('No hay aeropuerto en el vuelo actual', 'error'); return; }
    metarBtn.disabled = true;
    try {
      const raw = (await fetchMetars([icao], true))[icao];
      if (!raw) { toast(`Sin METAR de ${icao}`, 'error'); return; }
      const m = parseMetar(raw);
      if (m.wind && !m.wind.vrb) { I.wd.value = m.wind.dir ?? ''; I.ws.value = m.wind.spd; I.wg.value = m.wind.gust ?? ''; } else if (m.wind) { I.wd.value = ''; I.ws.value = m.wind.spd; }
      if (m.qnh_hpa !== null) I.qnh.value = round(q(m.qnh_hpa), pUnit() === 'inhg' ? 2 : 0);
      if (m.temp !== null) I.oat.value = m.temp;
      calc(); toast(`Datos del METAR de ${icao} aplicados`, 'ok');
    } catch { toast('No se pudo descargar el METAR', 'error'); } finally { metarBtn.disabled = false; }
  } }, 'Rellenar con el METAR');
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  const selector = flight ? seg([['dep', `Salida ${flight.dep.icao || ''}`], ['arr', `Llegada ${flight.arr.icao || ''}`]], which.sel, (v) => {
    which.sel = v; const d = defs(); I.rwy.value = d.rwy; I.elev.value = round(d.elev); I.avail.value = round(d.len ? C.conv.ftToM(d.len) : ''); calc();
  }, { label: 'Aeropuerto' }) : null;
  calc();
  return h('div', { class: 'stack' },
    h('div', { class: 'row between' }, selector || h('span'), metarBtn),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack' },
        panel('Viento', h('div', { class: 'fields' }, f('Pista', I.rwy), f('Dirección', I.wd, '°'), f('Velocidad', I.ws, 'kt'), f('Racha', I.wg, 'kt'), f('Límite cruzado', I.lim, 'kt'))),
        panel('Atmósfera', h('div', { class: 'fields' }, f('Elevación', I.elev, 'ft'), f(`QNH`, I.qnh, pUnit() === 'inhg' ? 'inHg' : 'hPa'), f('Temperatura', I.oat, '°C')))),
      h('div', { class: 'stack' },
        panel('Longitud de pista', h('div', { class: 'fields' }, f('Disponible', I.avail, 'm'), f('Necesaria (FMC o informe de pista)', I.req, 'm'), f('Margen', I.margin, '%'))),
        panel('Aproximación', h('div', { class: 'fields' }, f('Vref', I.vref, 'kt'), f('Corrección (opcional)', I.add, 'kt', 'Vacío = automática'))))),
    out);
}

// ───────────────────────── Descenso ─────────────────────────
async function descentTab(store) {
  const { flight } = store.get();
  const o = flight?.ofp;
  const I = { from: numInput(o?.cruiseAlt ?? flight?.cruiseAlt ?? 35000), to: numInput(3000), gs: numInput(300), ang: numInput(3, { step: '0.1' }), dist: numInput('') };
  const out = h('div', { class: 'stack' });
  function calc() {
    clear(out);
    const a = val(I.from), b = val(I.to), gs = val(I.gs), ang = val(I.ang);
    if (ok(a, b, gs, ang) && a > b) {
      const r = C.todPlan({ altFrom: a, altTo: b, gsKt: gs, angleDeg: ang });
      out.append(panel('Punto de descenso', h('div', { class: 'results' }, result('Distancia al destino', fmtNum(r.distNm), 'NM'), result('Régimen vertical', fmtNum(r.vsFpm), 'ft/min'), result('Tiempo de descenso', fmtNum(r.timeMin), 'min'), result('Regla 3:1', fmtNum(((a - b) / 1000) * 3), 'NM'))));
    } else out.append(note('Introduce altitud inicial mayor que la final, velocidad y ángulo.'));
    const dist = val(I.dist);
    if (ok(a, b, gs, dist) && dist > 0 && a > b) {
      const angle = Math.atan((a - b) / (dist * 6076.115)) * 180 / Math.PI, vs = gs * 101.2686 * Math.tan(angle * Math.PI / 180);
      out.append(panel('Si te quedan ' + fmtNum(dist) + ' NM', h('div', { class: 'stack' }, h('div', { class: 'results' }, result('Ángulo necesario', fmtNum(angle, 1), '°', angle > 3.5 ? 'warn-t' : ''), result('Régimen necesario', fmtNum(vs), 'ft/min')),
        angle > 3.5 ? note('Más de 3,5° es un descenso empinado: usa frenos aerodinámicos o pide un rumbo más largo.', 'warn') : null)));
    }
  }
  Object.values(I).forEach((el) => el.addEventListener('input', calc));
  calc();
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  return h('div', { class: 'grid two' },
    panel('Datos', h('div', { class: 'fields' }, f('Desde', I.from, 'ft'), f('Hasta', I.to, 'ft', 'Por ejemplo IAF o altitud de aproximación'), f('Velocidad suelo media', I.gs, 'kt'), f('Ángulo de descenso', I.ang, '°'), f('Distancia disponible (opcional)', I.dist, 'NM', 'Calcula el régimen necesario'))), out);
}

// ───────────────────────── Combustible ─────────────────────────
async function fuelTab(store) {
  const { flight } = store.get();
  const o = flight?.ofp;
  const u = wUnit();
  const fo = (v) => (v === null || v === undefined ? '' : round(weightOut(v, o?.units || 'kg')));
  const flow = o?.fuel?.avgFlow ? weightOut(o.fuel.avgFlow, o.units) : '';
  const gs0 = o?.cruiseTas ? o.cruiseTas + (o.avgWindComp || 0) : 430;
  const resMin = o?.fuel?.reserve && o?.fuel?.avgFlow ? Math.round((o.fuel.reserve / o.fuel.avgFlow) * 60) : 45;
  const I = { dist: numInput(round(o?.distNm ?? '')), gs: numInput(round(gs0)), burn: numInput(round(flow)), res: numInput(resMin), cont: numInput(5), altn: numInput(fo(o?.fuel?.alternate)), taxi: numInput(fo(o?.fuel?.taxi)), onb: numInput(fo(o?.fuel?.ramp)) };
  const out = h('div', { class: 'stack' });
  function calc() {
    clear(out);
    const v = Object.fromEntries(Object.entries(I).map(([k, el]) => [k, val(el)]));
    if (!ok(v.dist, v.gs, v.burn) || v.gs <= 0) { out.append(note('Introduce distancia, velocidad suelo y consumo por hora.')); return; }
    const r = C.fuelRequired({ distNm: v.dist, gsKt: v.gs, burnPerHour: v.burn, reserveMin: v.res || 0, contingencyPct: v.cont || 0 });
    const total = r.total + (v.altn || 0) + (v.taxi || 0);
    out.append(panel('Combustible necesario', h('div', { class: 'stack' }, h('div', { class: 'results' },
      result('Trayecto', fmtNum(r.trip), u), result('Contingencia', fmtNum(r.contingency), u), result('Alternativa', fmtNum(v.altn || 0), u), result('Reserva final', fmtNum(r.reserve), u), result('Rodaje', fmtNum(v.taxi || 0), u), result('Total necesario', fmtNum(total), u)),
      h('div', { class: 'muted' }, `Tiempo de vuelo estimado: ${C.fmtHM(r.hours * 60)} h`))));
    if (ok(v.onb)) {
      const margin = v.onb - total, e = C.fuelEndurance({ fuel: v.onb - (v.taxi || 0), burnPerHour: v.burn, gsKt: v.gs });
      out.append(panel('Combustible a bordo', h('div', { class: 'stack' }, h('div', { class: 'results' }, result(margin >= 0 ? 'Margen sobre lo necesario' : 'Falta', fmtNum(Math.abs(margin)), u, margin >= 0 ? 'ok-t' : 'bad-t'), result('Autonomía', C.fmtHM(e.hours * 60), 'h'), result('Alcance', fmtNum(e.rangeNm), 'NM')),
        margin < 0 ? note(`Con ${fmtNum(v.onb)} ${u} no llegas con las reservas completas. Carga más combustible.`, 'bad') : null)));
    }
  }
  Object.values(I).forEach((el) => el.addEventListener('input', calc));
  calc();
  const f = (l, el, unit, hint) => field(l, el, { unit, hint });
  return h('div', { class: 'stack' }, o ? note('Valores iniciales tomados del plan de SimBrief; ajústalos para comparar escenarios.') : null,
    h('div', { class: 'grid two' }, panel('Datos', h('div', { class: 'fields' }, f('Distancia', I.dist, 'NM'), f('Velocidad suelo', I.gs, 'kt'), f('Consumo medio', I.burn, `${u}/h`), f('Reserva final', I.res, 'min'), f('Contingencia', I.cont, '%'), f('Alternativa', I.altn, u), f('Rodaje', I.taxi, u), f('Combustible a bordo', I.onb, u))), out));
}

// ───────────────────────── Conversiones ─────────────────────────
async function convertTab() {
  const row = (label, aU, bU, aToB, bToA, digits = 2) => {
    const a = numInput(''), b = numInput('');
    a.addEventListener('input', () => { b.value = a.value === '' ? '' : round(aToB(Number(a.value)), digits); });
    b.addEventListener('input', () => { a.value = b.value === '' ? '' : round(bToA(Number(b.value)), digits); });
    return panel(label, h('div', { class: 'fields' }, field(aU, a), field(bU, b)));
  };
  const dens = numInput(0.8, { step: '0.01' });
  const lit = numInput(''), kg = numInput('');
  lit.addEventListener('input', () => { kg.value = lit.value === '' ? '' : round(C.conv.litersToKg(Number(lit.value), Number(dens.value) || 0.8), 1); });
  kg.addEventListener('input', () => { lit.value = kg.value === '' ? '' : round(C.conv.kgToLiters(Number(kg.value), Number(dens.value) || 0.8), 1); });

  const T = { cas: numInput(280), alt: numInput(35000), oat: numInput(-54), mach: numInput(0.78, { step: '0.01' }) };
  const tout = h('div', { class: 'results' });
  const tcalc = () => {
    clear(tout);
    const cas = val(T.cas), alt = val(T.alt), oat = val(T.oat), mach = val(T.mach);
    if (ok(cas, alt, oat)) { const r = C.casToTas(cas, alt, oat); tout.append(result('TAS desde CAS', fmtNum(r.tas), 'kt'), result('Mach', fmtNum(r.mach, 3))); }
    if (ok(mach, oat)) tout.append(result('TAS desde Mach', fmtNum(C.machToTas(mach, oat)), 'kt'));
  };
  Object.values(T).forEach((el) => el.addEventListener('input', tcalc)); tcalc();

  return h('div', { class: 'grid three' },
    row('Peso', 'kg', 'lb', C.conv.kgToLb, C.conv.lbToKg, 1),
    panel('Combustible: litros y masa', h('div', { class: 'stack' }, h('div', { class: 'fields' }, field('Densidad (kg/L)', dens, { hint: 'Jet A-1 ≈ 0,80 · Avgas ≈ 0,72' }), field('Litros', lit), field('Kilos', kg)))),
    row('Presión', 'hPa', 'inHg', C.conv.hpaToInhg, C.conv.inhgToHpa, 2),
    row('Altitud', 'ft', 'm', C.conv.ftToM, C.conv.mToFt, 0),
    row('Velocidad', 'kt', 'km/h', C.conv.ktToKmh, C.conv.kmhToKt, 0),
    row('Distancia', 'NM', 'km', C.conv.nmToKm, C.conv.kmToNm, 1),
    row('Temperatura', '°C', '°F', C.conv.cToF, C.conv.fToC, 1),
    panel('Velocidad verdadera', h('div', { class: 'stack' }, h('div', { class: 'fields' }, field('CAS', T.cas, { unit: 'kt' }), field('Altitud de presión', T.alt, { unit: 'ft' }), field('Temperatura exterior', T.oat, { unit: '°C' }), field('Mach', T.mach)), tout)));
}
