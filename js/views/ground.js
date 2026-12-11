// Sección «Ground» de la app Zibo: diagrama cenital del B737-800 con puertas y equipos de handling que se pueden accionar.
import { h, svg, toast } from '../util.js';
import { panel, note } from '../ui.js';
import { watchXPlane, sendXPlane } from '../xplane.js';
import { lang } from '../i18n.js';
import { weightOut, wUnit } from '../fmt.js';
import { store } from '../store.js';

const T = (es, en) => (lang === 'en' ? en : es);
const kg = (v) => `${Math.round(v).toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES')} kg`;
const S = (tag, attrs, ...kids) => svg(tag, attrs, ...kids);

const WING_MAX = 3897.8, TOTAL_MAX = 20800, CENTER_MAX = TOTAL_MAX - 2 * WING_MAX;

// side: -1 izquierda, 1 derecha. Coordenadas sobre el fuselaje (centro x=300, morro arriba).
const DOORS = [
  ['L1', -1, 150, T('Entrada delantera izq.', 'Forward left entry')], ['R1', 1, 150, T('Servicio delantera der.', 'Forward right service')],
  ['L2', -1, 452, T('Entrada trasera izq.', 'Aft left entry')], ['R2', 1, 452, T('Servicio trasera der.', 'Aft right service')],
  ['FwdCargo', 1, 205, T('Bodega delantera', 'Forward cargo')], ['AftCargo', 1, 385, T('Bodega trasera', 'Aft cargo')],
];

const DOOR_TAG = { L1: 'L1', R1: 'R1', L2: 'L2', R2: 'R2', FwdCargo: T('Bodega', 'Cargo'), AftCargo: T('Bodega', 'Cargo') };

const FUSE = 'M300 28C320 28 329 62 329 104V478C329 520 318 552 300 580C282 552 271 520 271 478V104C271 62 280 28 300 28Z';
const WING_L = 'M271 232L58 342L50 330L56 322L66 338L271 300Z';
const WING_R = 'M329 232L542 342L550 330L544 322L534 338L329 300Z';
const WL_CLIP = 'M271 232L66 338L271 300Z';
const WR_CLIP = 'M329 232L534 338L329 300Z';
const STAB_L = 'M271 500L196 536L194 548L271 534Z';
const STAB_R = 'M329 500L404 536L406 548L329 534Z';

export function buildGround(flight) {
  const root = h('div', { class: 'gd' });
  const refs = { eq: {}, door: {} };
  let stop = null;

  const act = async (msg, okText) => {
    const ok = await sendXPlane(msg);
    if (ok) { if (okText) toast(okText, 'ok'); } else toast(T('El plugin de X-Plane no responde.', 'The X-Plane plugin is not responding.'), 'error');
  };
  const clickable = (g, label, fn) => {
    g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', label);
    g.append(S('title', {}, label));
    g.addEventListener('click', fn);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
    return g;
  };

  // ── Avión
  const plane = S('svg', { viewBox: '0 -60 600 700', class: 'gd-svg', role: 'group', 'aria-label': T('Diagrama del B737-800', 'B737-800 diagram') });
  const defs = S('defs', {}, S('clipPath', { id: 'gdWL' }, S('path', { d: WL_CLIP })), S('clipPath', { id: 'gdWR' }, S('path', { d: WR_CLIP })), S('clipPath', { id: 'gdFu' }, S('path', { d: FUSE })));
  refs.fillL = S('rect', { x: 66, y: 220, width: 0, height: 140, class: 'gd-fuel', 'clip-path': 'url(#gdWL)' });
  refs.fillR = S('rect', { x: 329, y: 220, width: 0, height: 140, class: 'gd-fuel', 'clip-path': 'url(#gdWR)' });
  refs.fillC = S('rect', { x: 271, y: 300, width: 58, height: 0, class: 'gd-fuel', 'clip-path': 'url(#gdFu)' });
  refs.txtL = S('text', { x: 170, y: 306, class: 'gd-ftext' }); refs.txtR = S('text', { x: 430, y: 306, class: 'gd-ftext' });
  refs.txtC = S('text', { x: 300, y: 268, class: 'gd-ftext c' });

  const engine = (x) => S('g', { class: 'gd-eng' }, S('ellipse', { cx: x, cy: 262, rx: 17, ry: 33 }), S('ellipse', { cx: x, cy: 232, rx: 11, ry: 6, class: 'gd-intake' }));
  plane.append(defs,
    S('path', { d: STAB_L, class: 'gd-skin' }), S('path', { d: STAB_R, class: 'gd-skin' }),
    S('path', { d: WING_L, class: 'gd-skin' }), S('path', { d: WING_R, class: 'gd-skin' }),
    S('path', { d: WL_CLIP, class: 'gd-tank' }), S('path', { d: WR_CLIP, class: 'gd-tank' }),
    refs.fillL, refs.fillR,
    engine(176), engine(424),
    S('path', { d: FUSE, class: 'gd-skin gd-fuse' }),
    S('rect', { x: 271, y: 300, width: 58, height: 130, class: 'gd-tank', 'clip-path': 'url(#gdFu)' }), refs.fillC,
    S('path', { d: 'M285 62Q300 54 315 62L312 78Q300 72 288 78Z', class: 'gd-glass' }),
    S('path', { d: 'M300 90V570', class: 'gd-axis' }),
    refs.txtL, refs.txtR, refs.txtC);

  // Puertas: más grandes, con su nombre al lado y una zona táctil amplia
  for (const [id, side, y, label] of DOORS) {
    const x = 300 + side * 29;
    const g = S('g', { class: 'gd-door', transform: `translate(${x} ${y})` },
      S('rect', { class: 'hit', x: -20, y: -26, width: 40, height: 52 }),
      S('g', { class: 'flap', transform: `translate(${side * 12} 0) rotate(${side * 28})` }, S('rect', { x: -4, y: -17, width: 8, height: 34, rx: 3 })),
      S('rect', { class: 'frame', x: -6, y: -17, width: 12, height: 34, rx: 3 }),
      S('text', { class: 'tag', x: side * 30, y: 5, 'text-anchor': side > 0 ? 'start' : 'end' }, DOOR_TAG[id]));
    refs.door[id] = clickable(g, label, () => act({ a: (refs.s?.doors?.[id] || 0) > 0 ? 'door_close' : 'door_open', door: id }));
    plane.append(refs.door[id]);
  }

  // Equipos: fantasma cuando están retirados, sólidos y conectados cuando están en el avión
  const eq = (key, x, y, label, fn, shape, link) => {
    const g = S('g', { class: 'gd-eq', transform: `translate(${x} ${y})` }, link ? S('path', { d: link, class: 'gd-link' }) : null, ...shape,
      S('text', { x: 0, y: 42, class: 'gd-eqlbl' }, label));
    if (fn) refs.eq[key] = clickable(g, label, fn);
    else { g.classList.add('gd-static'); g.append(S('title', {}, label)); refs.eq[key] = g; }
    plane.append(refs.eq[key]);
  };
  const wheel2 = (x, y, r = 5) => S('circle', { cx: x, cy: y, r, class: 'gd-eqwheel' });
  const bolt = (x = 0, y = 0) => S('path', { d: `M${x + 3} ${y - 11}L${x - 7} ${y + 3}H${x}L${x - 3} ${y + 12}L${x + 7} ${y - 3}H${x}Z`, class: 'gd-eqmark' });

  // GPU: carro de energía con rueda de remolque, rayo y bobina de cable
  eq('gpu', 206, 82, T('GPU', 'GPU'), () => act({ a: 'gpu' }),
    [S('rect', { x: -30, y: -17, width: 60, height: 32, rx: 6, class: 'gd-eqbody' }), bolt(-6, -1), S('rect', { x: 8, y: -10, width: 16, height: 18, rx: 3, class: 'gd-eqbody thinline' }),
     S('path', { d: 'M-30 -4H-42L-48 6', class: 'gd-eqmark thin' }), wheel2(-16, 18), wheel2(16, 18)], 'M30 -2C52 6 62 24 82 44');
  // ASU: carro con ventilador y manguera de aire a la cabina, por el lado derecho
  eq('asu', 478, 92, T('ASU', 'ASU'), () => act({ a: 'asu' }),
    [S('rect', { x: -30, y: -17, width: 60, height: 32, rx: 6, class: 'gd-eqbody' }), S('circle', { cx: -8, cy: -1, r: 11, class: 'gd-eqbody thinline' }),
     S('path', { d: 'M-8 -10V8M-17 -1H1M-14 -8L-2 6M-14 6L-2 -8', class: 'gd-eqmark thin' }), S('rect', { x: 10, y: -8, width: 14, height: 16, rx: 3, class: 'gd-eqbody thinline' }),
     wheel2(-16, 18), wheel2(16, 18)], 'M-30 -2C-70 -6 -112 2 -148 14');
  // Camión de combustible: cisterna con bandas, cabina y rueda
  eq('fuel', 504, 412, T('Camión', 'Fuel truck'), () => act({ a: 'fuel_truck' }),
    [S('rect', { x: -42, y: -17, width: 62, height: 34, rx: 15, class: 'gd-eqbody' }), S('path', { d: 'M-24 -16V16M-6 -16V16', class: 'gd-eqmark thin' }),
     S('path', { d: 'M24 -9H36L42 2V13H24Z', class: 'gd-eqbody' }), wheel2(-26, 19, 6), wheel2(2, 19, 6), wheel2(32, 19, 6)], 'M-42 0C-86 0 -104 -40 -118 -72');
  // Tractor de pushback: cuerpo bajo, cabina y barra al tren de morro
  eq('tug', 300, -26, T('Tractor', 'Pushback tug'), () => act({ a: refs.s?.pb?.started ? 'pb_stop' : 'pb_start' }),
    [S('rect', { x: -32, y: -13, width: 64, height: 26, rx: 8, class: 'gd-eqbody' }), S('rect', { x: -14, y: -9, width: 28, height: 14, rx: 4, class: 'gd-eqbody thinline' }),
     wheel2(-20, 15, 5.5), wheel2(20, 15, 5.5), S('path', { d: 'M0 13V34', class: 'gd-eqmark thin' })], null);

  // Ruedas y calzos
  const wheel = (x, y) => S('rect', { x: x - 3, y: y - 9, width: 6, height: 18, rx: 2, class: 'gd-wheel' });
  plane.append(wheel(293, 122), wheel(307, 122), wheel(252, 322), wheel(262, 322), wheel(338, 322), wheel(348, 322));
  const chock = (x, y, s) => S('path', { d: `M${x} ${y}l${s * 15} 7v-14z`, class: 'gd-chock' });
  refs.chocks = S('g', { class: 'gd-eq chocks' }, chock(288, 134, -1), chock(312, 134, 1), chock(246, 338, -1), chock(354, 338, 1),
    S('text', { x: 300, y: 362, class: 'gd-eqlbl' }, T('Calzos', 'Chocks')));
  refs.eq.chocks = clickable(refs.chocks, T('Calzos y conos', 'Chocks and cones'), () => act({ a: 'chocks' }));
  plane.append(refs.eq.chocks);

  // ── Panel lateral
  refs.state = h('div', { class: 'gd-status' });
  refs.fuelTxt = h('div', { class: 'gd-ftxt' });
  refs.fuelBar = h('div', { class: 'gd-fbar' }, h('div', { class: 'gd-ffill' }), h('div', { class: 'gd-ftarget' }));
  refs.fuelSub = h('div', { class: 'muted gd-fsub' });
  const planFuel = flight?.ofp?.fuel?.ramp;
  const planKg = planFuel ? (flight?.ofp?.units === 'lb' ? planFuel * 0.45359237 : planFuel) : null;
  const unit = wUnit();
  const toKg = (v) => (unit === 'lb' ? v * 0.45359237 : v);
  const shown = (kgv) => Math.round(weightOut(kgv));
  refs.custom = h('input', { class: 'gd-in', type: 'number', inputmode: 'numeric', min: '0', max: String(Math.round(weightOut(TOTAL_MAX))), step: '100', placeholder: String(shown(planKg || 8000)), 'aria-label': T('Combustible a pedir', 'Fuel to request') });
  const requestCustom = () => {
    const v = Number(refs.custom.value);
    if (!Number.isFinite(v) || v <= 0) { toast(T('Escribe la cantidad de combustible que quieres.', 'Enter the amount of fuel you want.'), 'error'); refs.custom.focus(); return; }
    const k = Math.min(TOTAL_MAX, toKg(v));
    act({ a: 'fuel', kg: Math.round(k) }, `${T('Camión pedido', 'Truck requested')}: ${shown(k).toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES')} ${unit}`);
  };
  refs.custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') requestCustom(); });
  refs.list = h('div', { class: 'gd-legend' });

  // ── Embarque: pasajeros y bodegas, con el plan de SimBrief o cantidades libres
  const ofpW = flight?.ofp?.weights || {};
  const toKgOfp = (v) => (flight?.ofp?.units === 'lb' ? v * 0.45359237 : v);
  const planPax = Number.isFinite(Number(flight?.pax)) && flight?.pax != null ? Math.round(Number(flight.pax)) : (ofpW.pax ?? null);
  let planHold = null;
  if (ofpW.payload != null && ofpW.pax != null && ofpW.paxWeight) planHold = Math.max(0, Math.round(toKgOfp(ofpW.payload - ofpW.pax * ofpW.paxWeight)));
  else if (ofpW.cargo != null) planHold = Math.round(toKgOfp((ofpW.cargo || 0) + (ofpW.bags || 0) * (ofpW.bagWeight || 0)));
  let speed = 'real';
  refs.bPax = h('input', { class: 'gd-in', type: 'number', inputmode: 'numeric', min: '0', max: '400', step: '1', placeholder: String(planPax ?? 150), 'aria-label': T('Pasajeros', 'Passengers') });
  refs.bCargo = h('input', { class: 'gd-in', type: 'number', inputmode: 'numeric', min: '0', step: '100', placeholder: String(shown(planHold ?? 2000)), 'aria-label': T('Carga', 'Cargo') });
  refs.bSpeed = h('div', { class: 'gd-seg', role: 'group', 'aria-label': T('Velocidad', 'Speed') }, [['real', T('Realista', 'Realistic')], ['fast', T('Rápido', 'Fast')], ['instant', T('Instantáneo', 'Instant')]].map(([v, l]) =>
    h('button', { type: 'button', class: v === speed ? 'on' : '', 'data-v': v, onClick: (e) => { speed = v; for (const b of refs.bSpeed.children) b.classList.toggle('on', b === e.currentTarget); } }, l)));
  const board = (what, pax, cargo, msg) => {
    const m = { a: 'board', what, speed };
    if (pax != null) m.pax = Math.round(pax);
    if (cargo != null) m.cargo = Math.round(cargo);
    act(m, msg);
  };
  const fromInputs = (what) => {
    const px = refs.bPax.value === '' ? planPax : Number(refs.bPax.value);
    const cg = refs.bCargo.value === '' ? planHold : toKg(Number(refs.bCargo.value));
    if ((what !== 'cargo' && !Number.isFinite(px)) || (what !== 'pax' && !Number.isFinite(cg))) { toast(T('Escribe cuántos pasajeros y cuánta carga quieres, o usa el plan de SimBrief.', 'Enter how many passengers and how much cargo you want, or use the SimBrief plan.'), 'error'); return; }
    board(what, what === 'cargo' ? null : px, what === 'pax' ? null : cg, T('Embarque en marcha.', 'Boarding started.'));
  };
  refs.bState = h('div', { class: 'gd-board' });
  refs.bBtns = h('div', { class: 'gd-bbtns' },
    planPax != null || planHold != null
      ? h('button', { class: 'btn primary', type: 'button', onClick: () => board('all', planPax ?? 0, planHold ?? 0, T('Embarque del plan en marcha.', 'Planned boarding started.')) }, `${T('Plan de SimBrief', 'SimBrief plan')} · ${planPax ?? 0} pax · ${kg(planHold ?? 0)}`)
      : h('p', { class: 'muted' }, T('Sin plan de SimBrief no hay cantidades predeterminadas.', 'Without a SimBrief plan there are no default amounts.')),
    h('div', { class: 'gd-custom' }, h('label', { class: 'gd-lab' }, T('Pasajeros', 'Passengers'), refs.bPax), h('label', { class: 'gd-lab' }, `${T('Carga', 'Cargo')} (${unit})`, refs.bCargo)),
    h('div', { class: 'gd-bgo' },
      h('button', { class: 'btn', type: 'button', onClick: () => fromInputs('all') }, T('Todo', 'All')),
      h('button', { class: 'btn', type: 'button', onClick: () => fromInputs('pax') }, T('Solo pasajeros', 'Passengers only')),
      h('button', { class: 'btn', type: 'button', onClick: () => fromInputs('cargo') }, T('Solo carga', 'Cargo only')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'catering', speed }, T('Catering en marcha: puerta R2 abierta.', 'Catering started: door R2 open.')) }, T('Catering (R2)', 'Catering (R2)')),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => board('all', 0, 0, T('Desembarcando.', 'Deboarding.')) }, T('Vaciar avión', 'Empty aircraft')),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => act({ a: 'board_stop' }, T('Embarque detenido.', 'Boarding stopped.')) }, T('Parar', 'Stop'))));
  const bar = (label, now, tgt, max, txt) => h('div', { class: 'gd-brow' }, h('div', { class: 'gd-bhead' }, h('span', {}, label), h('b', {}, txt)),
    h('div', { class: 'gd-fbar' }, h('div', { class: 'gd-ffill', style: { width: `${Math.min(100, (now / max) * 100)}%` } }), h('div', { class: 'gd-ftarget', style: { left: tgt > 0 ? `${Math.min(100, (tgt / max) * 100)}%` : '-10px' } })));
  const eta = (b) => {
    if (!b.active) return '';
    if (b.wait > 0) return `${T('Empieza en', 'Starts in')} ${b.wait} s`;
    const rp = b.speed === 'fast' ? 1.2 : b.speed === 'real' ? 0.2 : 1e9, rc = b.speed === 'fast' ? 24 : b.speed === 'real' ? 4 : 1e9;
    const sec = Math.max(Math.abs(b.paxTarget - b.pax) / rp, Math.abs(b.cargoTarget - b.cargo) / rc);
    return sec < 1.5 ? '' : `${T('Quedan', 'Remaining')} ≈ ${Math.floor(sec / 60)} min ${String(Math.round(sec % 60)).padStart(2, '0')} s`;
  };
  const paintBoard = (b) => refs.bState.replaceChildren(
    bar(T('Pasajeros', 'Passengers'), b.pax, b.active ? b.paxTarget : 0, b.paxMax, `${b.pax} / ${b.paxMax}${b.active ? ` → ${b.paxTarget}` : ''}`),
    bar(T('Carga y equipaje', 'Cargo and baggage'), b.cargo, b.active ? b.cargoTarget : 0, b.cargoMax, `${Math.round(b.cargo).toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES')} kg${b.active ? ` → ${Math.round(b.cargoTarget).toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES')}` : ''}`),
    refs.cat?.active ? h('div', { class: 'gd-truck' }, `${T('Catering: puerta R2 abierta', 'Catering: door R2 open')} · ${Math.floor(refs.cat.remain / 60)} min ${String(refs.cat.remain % 60).padStart(2, '0')} s`) : '',
    b.active ? h('div', { class: 'gd-truck' }, `${T('Embarcando…', 'Boarding…')} ${eta(b)}`) : h('div', { class: 'muted' }, T('Parado.', 'Idle.')));
  refs.paintBoard = paintBoard;

  // ── Plan en el tablet del Zibo: el plugin lo mantiene al día solo; desde el FMC se usa el UPLINK de siempre
  refs.upState = h('div', { class: 'gd-up' });
  let sentUser = '';
  const hhmm = (ms) => (ms ? new Date(ms * 1000).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'es-ES', { hour: '2-digit', minute: '2-digit' }) : '—');
  refs.paintUplink = (u) => {
    const user = (store.get().settings.simbriefUser || '').trim();
    // Se le pasa el usuario de SimBrief al plugin una vez; luego trabaja solo
    if (u && user && u.user !== user && sentUser !== user) { sentUser = user; sendXPlane({ a: 'uplink', user }); }
    const row = (k, v) => h('div', { class: 'gd-lrow' }, h('span', {}, k), h('b', {}, v));
    if (!user) { refs.upState.replaceChildren(h('p', { class: 'muted' }, T('Pon tu usuario o ID de SimBrief en Ajustes para que el Zibo reciba el plan.', 'Set your SimBrief username or ID in Settings so the Zibo gets the plan.'))); return; }
    refs.upState.replaceChildren(
      row(T('Plan', 'Plan'), u?.origin && u?.destination ? `${u.origin} → ${u.destination} · ${hhmm(u.ofpAt)}` : T('Esperando el plan de SimBrief…', 'Waiting for the SimBrief plan…')),
      row(T('Tiempo de llegada', 'Arrival weather'), u?.metarAt ? `${u.destination} · ${hhmm(u.metarAt)} · ${u.wxSrc || '—'}` : '—'),
      u?.err ? h('div', { class: 'gd-err-txt gd-fsub' }, u.err) : '',
      h('p', { class: 'muted gd-fsub' }, T('Se actualiza solo. En el avión pide el plan, los vientos y el tiempo con UPLINK en el FMC o en el tablet.', 'It updates by itself. In the aircraft request the plan, winds and weather with UPLINK on the FMC or tablet.')));
  };

  const side = h('div', { class: 'gd-side stack' },
    panel(T('Combustible', 'Fuel'), h('div', { class: 'stack' },
      refs.fuelTxt, refs.fuelBar, refs.fuelSub,
      planKg
        ? h('button', { class: 'btn primary', type: 'button', onClick: () => { refs.custom.value = String(shown(planKg)); act({ a: 'fuel', kg: planKg }, T('Camión pedido con el combustible del plan.', 'Truck requested with the planned fuel.')); } }, `${T('Combustible del plan', 'Planned fuel')} · ${kg(planKg)}`)
        : h('p', { class: 'muted' }, T('Sin plan de SimBrief no hay cantidad predeterminada.', 'Without a SimBrief plan there is no default amount.')),
      h('div', { class: 'gd-custom' }, refs.custom, h('span', { class: 'gd-unit' }, unit), h('button', { class: 'btn', type: 'button', onClick: requestCustom }, T('Pedir esta cantidad', 'Request this amount'))))),
    panel(T('Plan en el Zibo', 'Plan on the Zibo'), refs.upState),
    panel(T('Embarque', 'Boarding'), h('div', { class: 'stack' }, refs.bState, refs.bSpeed, refs.bBtns)),
    panel(T('Pushback', 'Pushback'), h('div', { class: 'gd-pb' },
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_planner' }) }, T('Planificar', 'Plan')),
      h('button', { class: 'btn primary', type: 'button', onClick: () => act({ a: 'pb_start' }) }, T('Iniciar', 'Start')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_disconnect' }) }, T('Desconectar', 'Disconnect')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_reconnect' }) }, T('Reconectar', 'Reconnect')),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => act({ a: 'pb_stop' }) }, T('Parar', 'Stop')),
      refs.chockBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', onClick: () => act({ a: 'chocks' }) }, T('Calzos y conos', 'Chocks and cones')))),
    panel(T('Estado', 'Status'), refs.list));

  root.append(refs.state, h('div', { class: 'gd-grid' }, h('section', { class: 'panel gd-stage' }, h('div', { class: 'panel-b' }, plane,
    h('p', { class: 'muted gd-hint' }, T('Toca una puerta o un equipo del dibujo para accionarlo.', 'Tap a door or a piece of equipment to operate it.')))), side));

  const paint = (x) => {
    const s = x.state;
    refs.s = x.online ? s : null;
    const hint = x.paired === false
      ? T('Este dispositivo no está emparejado. Ve a Ajustes › Simulador, copia tu código y ponlo en AEA Connect.', 'This device is not paired. Go to Settings › Simulator, copy your code and enter it in AEA Connect.')
      : T('Abre X-Plane con el plugin AEA Ground. Para usarlo desde el móvil hace falta AEA Connect instalado con tu código de la EFB.', 'Open X-Plane with the AEA Ground plugin. To use it from your phone you need AEA Connect installed with your EFB code.');
    refs.state.replaceChildren(x.online
      ? h('span', { class: 'gd-ok' }, `${T('Conectado a X-Plane', 'Connected to X-Plane')}${x.via === 'cloud' ? ` ${T('(por la nube)', '(via cloud)')}` : ''} · ${String(s.acf || '').replace(/\.acf$/i, '')}`)
      : note(h('span', {}, h('b', {}, T('Sin conexión con X-Plane. ', 'No connection to X-Plane. ')), hint), 'warn'));
    root.classList.toggle('gd-off', !x.online);
    if (!x.online) return;
    const f = s.fuel;
    for (const [id] of DOORS) {
      const r = s.doors?.[id] || 0;
      refs.door[id].classList.toggle('open', r > 0); refs.door[id].classList.toggle('moving', r > 0 && r < 0.99);
    }
    refs.eq.gpu.classList.toggle('on', !!s.gpu.on);
    refs.eq.chocks.classList.toggle('on', !!s.chocks);
    refs.chockBtn?.setAttribute('aria-pressed', String(!!s.chocks));
    if (refs.chockBtn) refs.chockBtn.textContent = s.chocks ? T('Quitar calzos y conos', 'Remove chocks and cones') : T('Poner calzos y conos', 'Place chocks and cones');
    refs.eq.asu.classList.toggle('on', !!s.asu);
    refs.eq.fuel.classList.toggle('on', !!f.truck);
    refs.eq.tug.classList.toggle('on', !!s.pb?.started);
    // Combustible dentro de las alas y el depósito central
    refs.fillL.setAttribute('width', ((Math.min(f.left, WING_MAX) / WING_MAX) * 205).toFixed(1));
    refs.fillL.setAttribute('x', (271 - (Math.min(f.left, WING_MAX) / WING_MAX) * 205).toFixed(1));
    refs.fillR.setAttribute('width', ((Math.min(f.right, WING_MAX) / WING_MAX) * 205).toFixed(1));
    const ch = (Math.min(f.center, CENTER_MAX) / CENTER_MAX) * 130;
    refs.fillC.setAttribute('y', (430 - ch).toFixed(1)); refs.fillC.setAttribute('height', ch.toFixed(1));
    refs.txtL.textContent = kg(f.left); refs.txtR.textContent = kg(f.right); refs.txtC.textContent = f.center > 1 ? kg(f.center) : '';
    refs.fuelTxt.replaceChildren(h('b', {}, kg(f.total)), f.req > 0 ? h('span', { class: 'muted' }, ` → ${kg(f.req)} ${T('pedidos', 'requested')}`) : '', f.truck ? h('span', { class: 'gd-truck' }, ` · ${T('camión en el avión', 'truck at the aircraft')}`) : '');
    refs.cat = s.catering;
    if (s.board) refs.paintBoard(s.board);
    refs.paintUplink(s.uplink);
    refs.fuelBar.firstChild.style.width = `${Math.min(100, (f.total / TOTAL_MAX) * 100)}%`;
    refs.fuelBar.lastChild.style.left = f.req > 0 ? `${Math.min(100, (f.req / TOTAL_MAX) * 100)}%` : '-10px';
    refs.fuelSub.textContent = `${T('Peso total', 'Gross weight')} ${kg(s.weight)}`;
    const row = (name, on, onTxt, offTxt, warn) => h('div', { class: 'gd-lrow' }, h('span', {}, name), h('b', { class: on ? (warn ? 'w' : 'on') : '' }, on ? onTxt : offTxt));
    const open = DOORS.filter(([id]) => (s.doors?.[id] || 0) > 0).map(([, , , l]) => l);
    refs.list.replaceChildren(
      row(T('Puertas', 'Doors'), open.length > 0, `${open.length} ${T('abiertas', 'open')}`, T('Todas cerradas', 'All closed'), true),
      row(T('GPU', 'GPU'), s.gpu.on, T('Conectado', 'Connected'), T('Retirado', 'Removed')),
      row(T('Calzos y conos', 'Chocks and cones'), s.chocks, T('Puestos', 'In place'), T('Quitados', 'Removed')),
      row(T('Aire de arranque (ASU)', 'Air start (ASU)'), !!s.asu, T('Conectado', 'Connected'), T('Retirado', 'Removed')),
      row(T('Camión de combustible', 'Fuel truck'), f.truck, T('En el avión', 'At the aircraft'), T('Retirado', 'Away')),
      row(T('Tractor de pushback', 'Pushback tug'), !!s.pb?.started, T('En marcha', 'Running'), T('Parado', 'Idle')));
  };

  stop = watchXPlane(paint);
  root.cleanup = () => stop && stop();
  return root;
}
