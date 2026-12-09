// Sección «Ground» de la app Zibo: equipos de handling del Zibo (puertas, GPU, calzos, escalera, combustible, pushback) desde la EFB.
import { h, svg, toast } from '../util.js';
import { panel, note } from '../ui.js';
import { watchXPlane, sendXPlane } from '../xplane.js';
import { lang } from '../i18n.js';

const T = (es, en) => (lang === 'en' ? en : es);
const kg = (v) => `${Math.round(v).toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES')} kg`;

// Posición de cada puerta en la vista cenital del fuselaje (viewBox 0 0 120 300; morro arriba).
const DOORS = [
  ['L1', 38, 62, T('Entrada delantera izq.', 'Forward left entry')], ['R1', 82, 62, T('Servicio delantera der.', 'Forward right service')],
  ['L2', 38, 222, T('Entrada trasera izq.', 'Aft left entry')], ['R2', 82, 222, T('Servicio trasera der.', 'Aft right service')],
  ['FwdCargo', 82, 104, T('Bodega delantera', 'Forward cargo')], ['AftCargo', 82, 176, T('Bodega trasera', 'Aft cargo')],
];

export function buildGround(flight) {
  const root = h('div', { class: 'stack gd' });
  const refs = {};
  let stop = null;

  const act = async (msg, okText) => {
    const ok = await sendXPlane(msg);
    if (ok) { if (okText) toast(okText, 'ok'); } else toast(T('El plugin de X-Plane no responde.', 'The X-Plane plugin is not responding.'), 'error');
  };

  const statusBar = h('div', { class: 'gd-status' });
  const fuselage = svg('svg', { viewBox: '0 0 120 300', class: 'gd-plane', role: 'img', 'aria-label': T('Puertas del avión', 'Aircraft doors') },
    svg('path', { d: 'M60 8c10 0 17 14 17 34v206c0 18-6 38-17 44-11-6-17-26-17-44V42c0-20 7-34 17-34z', class: 'gd-body' }),
    svg('path', { d: 'M43 120L4 156v14l39-14zM77 120l39 36v14l-39-14z', class: 'gd-wing' }),
    svg('path', { d: 'M48 262l-18 14v8l18-8zM72 262l18 14v8l-18-8z', class: 'gd-wing' }));
  const doorBtns = {};
  for (const [id, x, y, label] of DOORS) {
    const g = svg('g', { class: 'gd-door', tabindex: '0', role: 'button', 'aria-label': label, transform: `translate(${x} ${y})` },
      svg('title', {}, label), svg('rect', { x: -6, y: -9, width: 12, height: 18, rx: 3 }));
    const toggle = () => { const open = (refs.s?.doors?.[id] || 0) > 0; act({ a: open ? 'door_close' : 'door_open', door: id }); };
    g.addEventListener('click', toggle);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    doorBtns[id] = g; fuselage.append(g);
  }

  const tile = (key, title, onClick) => {
    const state = h('span', { class: 'gd-tstate' });
    const b = h('button', { class: 'gd-tile', type: 'button', onClick }, h('span', { class: 'gd-ttitle' }, title), state);
    refs[key] = { b, state }; return b;
  };

  const planFuel = flight?.ofp?.fuel?.ramp;
  const planUnit = flight?.ofp?.units === 'lb' ? 'lb' : 'kg';
  const planKg = planFuel ? (planUnit === 'lb' ? planFuel * 0.45359237 : planFuel) : null;
  refs.fuelBar = h('div', { class: 'gd-fbar' }, h('div', { class: 'gd-ffill' }), h('div', { class: 'gd-ftarget' }));
  refs.fuelTxt = h('div', { class: 'gd-ftxt' });
  refs.fuelTanks = h('div', { class: 'muted gd-ftanks' });

  root.append(
    statusBar,
    panel(T('Puertas', 'Doors'), h('div', { class: 'gd-doors' }, fuselage,
      h('div', { class: 'stack' },
        h('p', { class: 'muted' }, T('Toca una puerta del dibujo para abrirla o cerrarla.', 'Tap a door in the drawing to open or close it.')),
        refs.doorList = h('div', { class: 'gd-dlist' })))),
    panel(T('Servicios', 'Services'), h('div', { class: 'gd-tiles' },
      tile('gpu', T('Grupo de tierra (GPU)', 'Ground power (GPU)'), () => act({ a: 'gpu' })),
      tile('chocks', T('Calzos y conos', 'Chocks and cones'), () => act({ a: 'chocks' })),
      tile('stairs', T('Escalera', 'Airstairs'), () => act({ a: 'stairs' })),
      tile('asu', T('Aire de arranque', 'Air start'), () => act({ a: 'asu' })))),
    panel(T('Combustible', 'Fuel'), h('div', { class: 'stack' },
      refs.fuelTxt, refs.fuelBar, refs.fuelTanks,
      h('div', { class: 'row' },
        planKg ? h('button', { class: 'btn primary', type: 'button', onClick: () => act({ a: 'fuel', kg: planKg }, T('Camión pedido con el combustible del plan.', 'Truck requested with the planned fuel.')) }, `${T('Pedir el combustible del plan', 'Request planned fuel')} (${kg(planKg)})`) : null,
        h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'fuel_truck' }) }, T('Llamar o retirar el camión', 'Call or release the truck'))),
      planKg ? null : h('p', { class: 'muted' }, T('Sin plan de SimBrief no hay cantidad que pedir.', 'Without a SimBrief plan there is no amount to request.')))),
    panel(T('Pushback', 'Pushback'), h('div', { class: 'row gd-pb' },
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_planner' }) }, T('Planificar', 'Plan')),
      h('button', { class: 'btn primary', type: 'button', onClick: () => act({ a: 'pb_start' }) }, T('Iniciar', 'Start')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_disconnect' }) }, T('Desconectar', 'Disconnect')),
      h('button', { class: 'btn', type: 'button', onClick: () => act({ a: 'pb_reconnect' }) }, T('Reconectar', 'Reconnect')),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => act({ a: 'pb_stop' }) }, T('Parar', 'Stop')))));

  const paint = (x) => {
    const s = x.state;
    refs.s = x.online ? s : null;
    statusBar.replaceChildren(x.online
      ? h('span', { class: 'gd-ok' }, `${T('Conectado a X-Plane', 'Connected to X-Plane')} · ${String(s.acf || '').replace(/\.acf$/i, '')}`)
      : note(h('span', {}, h('b', {}, T('Sin conexión con X-Plane. ', 'No connection to X-Plane. ')), T('Instala el plugin AEA Ground en X-Plane y deja el simulador abierto en este mismo ordenador.', 'Install the AEA Ground plugin in X-Plane and keep the simulator open on this same computer.')), 'warn'));
    root.classList.toggle('gd-off', !x.online);
    if (!x.online) return;
    for (const [id] of DOORS) doorBtns[id].classList.toggle('open', (s.doors?.[id] || 0) > 0);
    refs.doorList.replaceChildren(...DOORS.map(([id, , , label]) => {
      const r = s.doors?.[id] || 0;
      return h('div', { class: 'gd-drow' }, h('span', {}, label), h('span', { class: `gd-dstate${r > 0 ? ' open' : ''}` }, r >= 0.99 ? T('Abierta', 'Open') : r > 0 ? T('Moviéndose', 'Moving') : T('Cerrada', 'Closed')));
    }));
    const set = (key, on, onTxt, offTxt) => { const t = refs[key]; t.b.classList.toggle('on', on); t.state.textContent = on ? onTxt : offTxt; };
    set('gpu', s.gpu.on, T('Conectado', 'Connected'), T('Retirado', 'Removed'));
    set('chocks', s.chocks, T('Puestos', 'In place'), T('Quitados', 'Removed'));
    set('stairs', s.stairs, T('Sacada', 'Extended'), T('Guardada', 'Stowed'));
    refs.asu.state.textContent = T('Alternar', 'Toggle');
    const f = s.fuel, max = 20800, req = f.req > 0 ? f.req : null;
    refs.fuelTxt.replaceChildren(h('b', {}, kg(f.total)), req ? h('span', { class: 'muted' }, ` → ${kg(req)} ${T('pedidos', 'requested')}`) : '', f.truck ? h('span', { class: 'gd-truck' }, ` · ${T('camión en el avión', 'truck at the aircraft')}`) : '');
    refs.fuelBar.firstChild.style.width = `${Math.min(100, (f.total / max) * 100)}%`;
    refs.fuelBar.lastChild.style.left = req ? `${Math.min(100, (req / max) * 100)}%` : '-10px';
    refs.fuelTanks.textContent = `${T('Alas', 'Wings')} ${kg(f.left)} + ${kg(f.right)} · ${T('centro', 'centre')} ${kg(f.center)}`;
  };

  stop = watchXPlane(paint);
  root.cleanup = () => stop && stop();
  return root;
}
