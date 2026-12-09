// Sección «Ground» de la app Zibo: diagrama cenital del B737-800 con puertas y equipos de handling que se pueden accionar.
import { h, svg, toast } from '../util.js';
import { panel, note } from '../ui.js';
import { watchXPlane, sendXPlane } from '../xplane.js';
import { lang } from '../i18n.js';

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

  // Puertas
  for (const [id, side, y, label] of DOORS) {
    const x = 300 + side * 29;
    const g = S('g', { class: 'gd-door', transform: `translate(${x} ${y})` },
      S('g', { class: 'flap', transform: `translate(${side * 10} 0) rotate(${side * 26})` }, S('rect', { x: -3, y: -11, width: 6, height: 22, rx: 2 })),
      S('rect', { class: 'frame', x: -4, y: -11, width: 8, height: 22, rx: 2 }));
    refs.door[id] = clickable(g, label, () => act({ a: (refs.s?.doors?.[id] || 0) > 0 ? 'door_close' : 'door_open', door: id }));
    plane.append(refs.door[id]);
  }

  // Equipos: fantasma cuando están retirados, sólidos y conectados cuando están en el avión
  const eq = (key, x, y, label, fn, shape, link) => {
    const g = S('g', { class: 'gd-eq', transform: `translate(${x} ${y})` }, link ? S('path', { d: link, class: 'gd-link' }) : null, ...shape,
      S('text', { x: 0, y: 34, class: 'gd-eqlbl' }, label));
    refs.eq[key] = clickable(g, label, fn);
    plane.append(refs.eq[key]);
  };
  const box = (w, h2) => S('rect', { x: -w / 2, y: -h2 / 2, width: w, height: h2, rx: 5, class: 'gd-eqbody' });
  const bolt = S('path', { d: 'M2 -9L-6 2H0L-2 10L6 -2H0Z', class: 'gd-eqmark' });

  eq('gpu', 214, 84, T('GPU', 'GPU'), () => act({ a: 'gpu' }), [box(42, 26), bolt], 'M21 4C40 14 50 30 64 44');
  eq('stairs', 214, 166, T('Escalera', 'Airstairs'), () => act({ a: 'stairs' }),
    [S('path', { d: 'M-26 -10L26 -4V8L-26 14Z', class: 'gd-eqbody' }), S('path', { d: 'M-14 -8V12M-4 -6V10M6 -5V9M16 -4V8', class: 'gd-eqmark thin' })]);
  eq('asu', 506, 214, T('Aire arranque', 'Air start'), () => act({ a: 'asu' }),
    [box(44, 28), S('circle', { cx: 0, cy: 0, r: 7, class: 'gd-eqmark thin' }), S('path', { d: 'M-4 0H4M0 -4V4', class: 'gd-eqmark thin' })], 'M-24 -2C-46 -6 -58 6 -78 24');
  eq('fuel', 498, 396, T('Camión', 'Fuel truck'), () => act({ a: 'fuel_truck' }),
    [S('rect', { x: -36, y: -14, width: 54, height: 28, rx: 6, class: 'gd-eqbody' }), S('rect', { x: 20, y: -9, width: 16, height: 20, rx: 4, class: 'gd-eqbody' }),
     S('circle', { cx: -22, cy: 15, r: 5, class: 'gd-eqmark' }), S('circle', { cx: 24, cy: 15, r: 5, class: 'gd-eqmark' }), S('path', { d: 'M-27 -4Q-9 -9 9 -4', class: 'gd-eqmark thin' })],
    'M-36 -4C-80 -2 -96 -34 -108 -60');
  eq('tug', 300, -30, T('Tractor', 'Tug'), () => act({ a: refs.s?.pb?.started ? 'pb_stop' : 'pb_start' }),
    [S('rect', { x: -26, y: -11, width: 52, height: 22, rx: 7, class: 'gd-eqbody' }), S('rect', { x: -9, y: -7, width: 18, height: 14, rx: 3, class: 'gd-eqmark thin' }),
     S('circle', { cx: -16, cy: 12, r: 4, class: 'gd-eqmark' }), S('circle', { cx: 16, cy: 12, r: 4, class: 'gd-eqmark' })]);

  // Ruedas y calzos
  const wheel = (x, y) => S('rect', { x: x - 3, y: y - 9, width: 6, height: 18, rx: 2, class: 'gd-wheel' });
  plane.append(wheel(293, 122), wheel(307, 122), wheel(252, 322), wheel(262, 322), wheel(338, 322), wheel(348, 322));
  const chock = (x, y, s) => S('path', { d: `M${x} ${y}l${s * 9} 4v-8z`, class: 'gd-chock' });
  refs.chocks = S('g', { class: 'gd-eq chocks' }, chock(288, 134, -1), chock(312, 134, 1), chock(246, 338, -1), chock(354, 338, 1),
    S('text', { x: 300, y: 355, class: 'gd-eqlbl' }, ''));
  refs.eq.chocks = clickable(refs.chocks, T('Calzos y conos', 'Chocks and cones'), () => act({ a: 'chocks' }));
  plane.append(refs.eq.chocks);

  // ── Panel lateral
  refs.state = h('div', { class: 'gd-status' });
  refs.fuelTxt = h('div', { class: 'gd-ftxt' });
  refs.fuelBar = h('div', { class: 'gd-fbar' }, h('div', { class: 'gd-ffill' }), h('div', { class: 'gd-ftarget' }));
  refs.fuelSub = h('div', { class: 'muted gd-fsub' });
  const planFuel = flight?.ofp?.fuel?.ramp;
  const planKg = planFuel ? (flight?.ofp?.units === 'lb' ? planFuel * 0.45359237 : planFuel) : null;
  refs.list = h('div', { class: 'gd-legend' });

  const side = h('div', { class: 'gd-side stack' },
    panel(T('Combustible', 'Fuel'), h('div', { class: 'stack' },
      refs.fuelTxt, refs.fuelBar, refs.fuelSub,
      planKg
        ? h('button', { class: 'btn primary', type: 'button', onClick: () => act({ a: 'fuel', kg: planKg }, T('Camión pedido con el combustible del plan.', 'Truck requested with the planned fuel.')) }, `${T('Pedir el combustible del plan', 'Request planned fuel')} · ${kg(planKg)}`)
        : h('p', { class: 'muted' }, T('Sin plan de SimBrief no hay cantidad que pedir.', 'Without a SimBrief plan there is no amount to request.')))),
    panel(T('Pushback', 'Pushback'), h('div', { class: 'gd-pb' },
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_planner' }) }, T('Planificar', 'Plan')),
      h('button', { class: 'btn primary', type: 'button', onClick: () => act({ a: 'pb_start' }) }, T('Iniciar', 'Start')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_disconnect' }) }, T('Desconectar', 'Disconnect')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_reconnect' }) }, T('Reconectar', 'Reconnect')),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => act({ a: 'pb_stop' }) }, T('Parar', 'Stop')))),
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
    refs.eq.stairs.classList.toggle('on', !!s.stairs);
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
    refs.fuelBar.firstChild.style.width = `${Math.min(100, (f.total / TOTAL_MAX) * 100)}%`;
    refs.fuelBar.lastChild.style.left = f.req > 0 ? `${Math.min(100, (f.req / TOTAL_MAX) * 100)}%` : '-10px';
    refs.fuelSub.textContent = `${T('Peso total', 'Gross weight')} ${kg(s.weight)}`;
    const row = (name, on, onTxt, offTxt, warn) => h('div', { class: 'gd-lrow' }, h('span', {}, name), h('b', { class: on ? (warn ? 'w' : 'on') : '' }, on ? onTxt : offTxt));
    const open = DOORS.filter(([id]) => (s.doors?.[id] || 0) > 0).map(([, , , l]) => l);
    refs.list.replaceChildren(
      row(T('Puertas', 'Doors'), open.length > 0, `${open.length} ${T('abiertas', 'open')}`, T('Todas cerradas', 'All closed'), true),
      row(T('GPU', 'GPU'), s.gpu.on, T('Conectado', 'Connected'), T('Retirado', 'Removed')),
      row(T('Calzos y conos', 'Chocks and cones'), s.chocks, T('Puestos', 'In place'), T('Quitados', 'Removed')),
      row(T('Escalera', 'Airstairs'), s.stairs, T('Sacada', 'Extended'), T('Guardada', 'Stowed')),
      row(T('Camión de combustible', 'Fuel truck'), f.truck, T('En el avión', 'At the aircraft'), T('Retirado', 'Away')),
      row(T('Tractor de pushback', 'Pushback tug'), !!s.pb?.started, T('En marcha', 'Running'), T('Parado', 'Idle')));
  };

  stop = watchXPlane(paint);
  root.cleanup = () => stop && stop();
  return root;
}
