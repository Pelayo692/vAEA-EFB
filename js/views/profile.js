// Perfil del piloto: tarjeta con sus datos de vAMSYS, el vuelo actual y el estado de las conexiones.
import { CONFIG } from '../config.js';
import { h, icon, clear } from '../util.js';
import { telemetry } from '../telemetry.js';
import { locale } from '../i18n.js';
import { rankProgress } from '../vamsys.js';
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
    const has = (v) => v !== undefined && v !== null;
    const fmtN = (n) => Number(n).toLocaleString(locale());
    const stats = h('div', { class: 'pf-stats' },
      stat('Horas de vuelo', has(pilot?.hours) ? fmtN(pilot.hours) : '—', has(pilot?.hours) ? 'h' : ''),
      stat('PIREPs completados', has(pilot?.flights) ? fmtN(pilot.flights) : '—'),
      stat('Puntos', has(pilot?.points) ? fmtN(pilot.points) : '—'),
      stat('Puntos de bonus', has(pilot?.bonus) ? fmtN(pilot.bonus) : '—'),
      stat('Media de aterrizajes', has(pilot?.avgLanding) ? fmtN(pilot.avgLanding) : '—', has(pilot?.avgLanding) ? `fpm · últimos ${pilot.landingsCounted}` : ''));

    const rp = rankProgress(pilot);
    const unit = { hours: 'h', points: '', bonus: '', pireps: '' };
    const rank = rp ? h('section', { class: 'pf-card pf-rank' },
      h('div', { class: 'pf-rank-top' },
        h('div', {}, h('small', {}, 'Rango actual'), h('b', {}, rp.current)),
        rp.next ? h('div', { class: 'r' }, h('small', {}, 'Siguiente rango'), h('b', {}, rp.next)) : h('div', { class: 'r' }, h('b', {}, 'Máximo rango'))),
      rp.next
        ? h('div', { class: 'pf-reqs' }, rp.reqs.map((r) => h('div', { class: `pf-req${r.left === 0 ? ' done' : ''}` },
          h('div', { class: 'pf-req-top' }, h('span', {}, r.label), h('b', {}, `${fmtN(Math.round(r.have * 10) / 10)} / ${fmtN(r.need)}${unit[r.key] ? ' ' + unit[r.key] : ''}`)),
          h('div', { class: 'pf-bar', role: 'progressbar', 'aria-valuenow': Math.round(r.pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': r.label }, h('i', { style: { width: `${r.pct}%` } })))))
        : null,
      rp.next
        ? h('p', { class: 'muted' }, `Para ${rp.next} te faltan: ${rp.reqs.filter((r) => r.left > 0).map((r) => `${fmtN(Math.round(r.left * 10) / 10)} ${r.key === 'hours' ? 'h' : r.label}`).join(', ') || 'nada, ya los cumples todos'}`)
        : h('p', { class: 'muted' }, 'Has alcanzado el rango más alto de la escala.')) : null;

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
    view.append(picker, hero, stats, rank, h('div', { class: 'pf-grid' }, fl, connections), out);
  }
  draw();
  const off = store.subscribe((_s, keys) => { if (keys.some((k) => ['pilot', 'flight', 'settings', 'bookings'].includes(k))) draw(); });
  let last = telemetry.status;
  const offT = telemetry.subscribe((_d, status) => { if (status !== last) { last = status; draw(); } });
  return () => { off(); offT(); };
}
