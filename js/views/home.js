// Pantalla de inicio: fondo personalizable con la marca de la VA, hora y fecha, y las aplicaciones como iconos.
import { locale } from '../i18n.js';
import { h, icon, clear, fmtClock, reloadButton } from '../util.js';
import { brightnessButton } from '../brightness.js';
import { APPS } from '../apps.js';
import { avatarEl } from '../avatar.js';
import { appArt } from '../appicons.js';
import { appLogo } from '../applogos.js';
import { appImage } from '../appimages.js';
import { wallpaperCss, getWallpaper, onWallpaper } from '../wallpaper.js';

export function mount(root, ctx) {
  const { store, telemetry } = ctx;
  const home = h('div', { class: 'home' });
  home.style.background = wallpaperCss();
  root.append(home);

  const clockL = h('b', {}), clockZ = h('small', {}), dateEl = h('small', { class: 'date' });
  const date = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const tick = () => {
    const n = Date.now();
    clockL.textContent = fmtClock(n);
    clockZ.textContent = `${fmtClock(n, { utc: true })}Z`;
    const d = date.format(n);
    dateEl.textContent = d.charAt(0).toUpperCase() + d.slice(1);
  };
  tick();
  const timer = setInterval(tick, 5000);

  // Chip de estado (vuelo actual y simulador), arriba a la derecha
  const chip = h('a', { class: 'home-chip', href: '#/vuelo' });
  function paintChip() {
    const { flight, pilot } = store.get();
    clear(chip);
    const st = telemetry.status;
    const simTxt = { off: 'Simulador desconectado', connecting: 'Conectando…', live: 'Simulador en directo', lost: 'Sin señal del simulador' }[st];
    chip.append(
      flight
        ? h('span', { class: 'chip-flight' }, h('b', {}, flight.callsign || 'Vuelo'), ` ${flight.dep.icao || '—'} `, icon('flight', 14), ` ${flight.arr.icao || '—'}`)
        : h('span', { class: 'chip-flight' }, pilot?.name ? `Hola, ${pilot.name.split(' ')[0]}` : 'Sin vuelo'),
      h('span', { class: 'chip-sim', title: simTxt }, h('span', { class: `dot ${st === 'off' ? '' : st}` })));
  }
  paintChip();

  const status = h('header', { class: 'home-status' },
    h('div', { class: 'home-clock', 'aria-label': 'Hora' }, clockL, h('span', {}, dateEl, clockZ), reloadButton('home-reload'), brightnessButton('home-reload')),
    h('div', { class: 'home-right' }, chip, h('a', { class: 'profile-btn', href: '#/perfil', 'aria-label': 'Perfil', title: 'Perfil' }, avatarEl(() => store.get().pilot?.name))));

  const grid = h('nav', { class: 'app-grid', 'aria-label': 'Aplicaciones' }, APPS.map((a) =>
    h('a', { class: 'app-icon', href: `#/${a.id}` },
      (() => { const img = appImage(a.id); if (img) return h('span', { class: 'tile logo-tile' }, h('img', { class: 'logo', src: img, alt: '' })); const logo = appLogo(a.id); return logo ? h('span', { class: 'tile logo-tile' }, logo) : h('span', { class: 'tile', style: { background: `linear-gradient(160deg, ${a.tint[0]}, ${a.tint[1]})` } }, appArt(a.id, a.tint)); })(),
      h('span', { class: 'lbl' }, a.label))));

  home.append(status, grid);

  const offStore = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('pilot')) paintChip(); });
  const paintBg = () => { home.style.background = wallpaperCss(); home.classList.toggle('has-mark', getWallpaper().kind !== 'image'); };
  paintBg();
  const offWall = onWallpaper(paintBg);
  const offTel = telemetry.subscribe(() => paintChip());
  return () => { clearInterval(timer); offStore(); offWall(); offTel(); };
}
