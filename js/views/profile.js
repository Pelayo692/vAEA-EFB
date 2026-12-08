// Perfil del piloto: tarjeta con sus datos de vAMSYS, el vuelo actual y el estado de las conexiones.
import { CONFIG } from '../config.js';
import { h, icon, clear } from '../util.js';
import { telemetry } from '../telemetry.js';
import { avatarEl, getAvatar, setAvatar, clearAvatar } from '../avatar.js';
import { toast } from '../util.js';


export function mount(root, ctx) {
  const { store, session } = ctx;
  const view = h('div', { class: 'view profile' });
  const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { await setAvatar(f); draw(); toast('Foto de perfil cambiada', 'ok'); } catch (err) { toast(err.message, 'error'); }
  } });
  root.append(view);

  function draw() {
    const { pilot, flight, settings, demo, bookings } = store.get();
    const st = telemetry.status;
    clear(view);

    const hero = h('section', { class: 'pf-hero' },
      CONFIG.va.logoUrl ? h('img', { class: 'pf-mark', src: 'icons/watermark.png', alt: '' }) : null,
      h('div', { class: 'pf-photo' },
        avatarEl(() => store.get().pilot?.name, 'big'),
        h('button', { class: 'pf-photo-btn', type: 'button', 'aria-label': 'Cambiar foto de perfil', title: 'Cambiar foto de perfil', onClick: () => picker.click() }, icon('image', 18)),
        getAvatar() ? h('button', { class: 'pf-photo-btn rm', type: 'button', 'aria-label': 'Quitar foto', title: 'Quitar foto', onClick: () => { clearAvatar(); draw(); } }, icon('minus', 18)) : null),
      h('div', { class: 'pf-id' },
        h('h1', {}, pilot?.name || 'Piloto'),
        h('div', { class: 'pf-tags' },
          pilot?.rank ? h('span', { class: 'pf-tag rank' }, icon('bolt', 15), pilot.rank) : null,
          pilot?.honoraryRank ? h('span', { class: 'pf-tag' }, pilot.honoraryRank) : null,
          pilot?.username ? h('span', { class: 'pf-tag' }, pilot.username) : null,
          h('span', { class: 'pf-tag' }, CONFIG.va.name),
          demo ? h('span', { class: 'pf-tag warn' }, 'Modo demostración') : null)));

    const stat = (label, value, sub = '') => h('div', { class: 'pf-stat' }, h('small', {}, label), h('b', {}, value), sub ? h('span', {}, sub) : null);
    const stats = h('div', { class: 'pf-stats' },
      stat('Horas de vuelo', pilot?.hours ? `${Math.round(pilot.hours * 10) / 10}` : '—', pilot?.hours ? 'h' : ''),
      stat('Vuelos', pilot?.flights !== undefined ? String(pilot.flights) : '—'),
      stat('Reservas activas', String(bookings?.length ?? 0)),
      stat('Simulador', { off: 'Desconectado', connecting: 'Conectando', live: 'En directo', lost: 'Sin señal' }[st]));

    const conn = (label, ok, text) => h('div', { class: 'pf-conn' }, h('span', { class: `dot ${ok ? 'live' : ''}` }), h('span', {}, label), h('b', { class: ok ? 'ok-t' : 'muted' }, text));
    const connections = h('section', { class: 'pf-card' }, h('h2', {}, 'Conexiones'),
      conn('vAMSYS', !demo && !!pilot, demo ? 'Demostración' : 'Conectado'),
      conn('SimBrief', !!settings.simbriefUser, settings.simbriefUser ? 'Guardado' : 'Sin configurar'),
      conn('Simulador', st === 'live', { off: 'Desconectado', connecting: 'Conectando', live: 'En directo', lost: 'Sin señal' }[st]));

    const fl = h('section', { class: 'pf-card' }, h('h2', {}, 'Tu vuelo'),
      flight
        ? h('a', { class: 'pf-flight', href: '#/vuelo' },
          h('b', {}, flight.callsign || 'Sin indicativo'),
          h('span', { class: 'pf-route' }, flight.dep.icao || '—', icon('flight', 18), flight.arr.icao || '—'),
          flight.aircraft?.type ? h('small', {}, [flight.aircraft.type, flight.aircraft.reg].filter(Boolean).join(' · ')) : null)
        : h('p', { class: 'muted' }, 'Todavía no hay vuelo'));

    const out = h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', onClick: () => { session.endSession(); location.hash = ''; location.reload(); } }, demo ? 'Salir de la demostración' : 'Cerrar sesión'));
    view.append(picker, hero, stats, h('div', { class: 'pf-grid' }, fl, connections), out);
  }
  draw();
  const off = store.subscribe((_s, keys) => { if (keys.some((k) => ['pilot', 'flight', 'settings', 'bookings'].includes(k))) draw(); });
  let last = telemetry.status;
  const offT = telemetry.subscribe((_d, status) => { if (status !== last) { last = status; draw(); } });
  return () => { off(); offT(); };
}
