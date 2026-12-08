// Pantalla de inicio: fondo personalizable, vuelo actual y las aplicaciones como iconos.
import { CONFIG } from '../config.js';
import { h, icon, clear, fmtClock } from '../util.js';
import { fmtZ } from '../fmt.js';
import { APPS } from '../apps.js';
import { appArt } from '../appicons.js';
import { wallpaperCss, onWallpaper } from '../wallpaper.js';

export function mount(root, ctx) {
  const { store, telemetry } = ctx;
  const home = h('div', { class: 'home' });
  home.style.background = wallpaperCss();
  root.append(home);

  const clockZ = h('b', {}), clockL = h('small', {}), dateEl = h('small', { class: 'date' });
  const date = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  const tick = () => {
    const n = Date.now();
    clockZ.textContent = `${fmtClock(n, { utc: true })}Z`;
    clockL.textContent = `Local ${fmtClock(n)}`;
    const d = date.format(n);
    dateEl.textContent = d.charAt(0).toUpperCase() + d.slice(1);
  };
  tick();
  const timer = setInterval(tick, 5000);

  const status = h('header', { class: 'home-status' },
    h('div', { class: 'brand' },
      CONFIG.va.logoUrl ? h('img', { src: CONFIG.va.logoUrl, alt: '' }) : null,
      h('span', { class: 'name' }, CONFIG.va.name)),
    h('div', { class: 'home-clock', 'aria-label': 'Hora' }, clockZ, h('span', {}, clockL, dateEl)));

  const widget = h('a', { class: 'home-widget', href: '#/vuelo' });
  function paintWidget() {
    const { flight, pilot, sb, settings, demo } = store.get();
    clear(widget);
    if (!flight) {
      widget.append(h('div', { class: 'hw-main' },
        h('b', {}, pilot?.name ? `Hola, ${pilot.name.split(' ')[0]}` : 'Sin vuelo'),
        h('small', {}, 'Reserva un vuelo en vAMSYS y despáchalo con SimBrief. Aparecerá aquí.')));
      return;
    }
    const dep = flight.depTimeMs ?? flight.ofp?.times?.schedOut;
    let planTxt = 'Plan de SimBrief cargado';
    if (!flight.ofp) planTxt = demo ? '' : !settings.simbriefUser ? 'Falta tu usuario de SimBrief' : sb?.state === 'other' ? 'El último plan es de otro vuelo' : 'Esperando el plan de SimBrief';
    widget.append(
      h('div', { class: 'hw-main' },
        h('b', {}, flight.callsign || 'Sin indicativo'),
        h('span', { class: 'hw-route' }, `${flight.dep.icao || '—'}`, icon('flight', 18), `${flight.arr.icao || '—'}`)),
      h('div', { class: 'hw-side' },
        dep ? h('span', {}, 'Salida ', h('b', {}, fmtZ(dep))) : null,
        planTxt ? h('small', {}, planTxt) : null,
        h('small', {}, h('span', { class: `dot ${telemetry.status === 'off' ? '' : telemetry.status}` }), ` Simulador: ${{ off: 'desconectado', connecting: 'conectando', live: 'en directo', lost: 'sin señal' }[telemetry.status]}`)));
  }
  paintWidget();

  const grid = h('nav', { class: 'app-grid', 'aria-label': 'Aplicaciones' }, APPS.map((a) =>
    h('a', { class: 'app-icon', href: `#/${a.id}` },
      h('span', { class: 'tile', style: { background: `linear-gradient(160deg, ${a.tint[0]}, ${a.tint[1]})` } }, appArt(a.id, a.tint)),
      h('span', { class: 'lbl' }, a.label))));

  home.append(status, widget, grid);

  const offStore = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('sb') || keys.includes('settings') || keys.includes('pilot')) paintWidget(); });
  const offWall = onWallpaper(() => { home.style.background = wallpaperCss(); });
  const offTel = telemetry.subscribe(() => paintWidget());
  return () => { clearInterval(timer); offStore(); offWall(); offTel(); };
}
