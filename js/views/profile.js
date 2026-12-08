// Perfil del piloto: hoja de servicio con foto, rango (galones), estadísticas animadas, progreso de ascenso,
// horas por mes, historial de aterrizajes, últimos vuelos y logros. Todo sale de vAMSYS.
import { CONFIG } from '../config.js';
import { h, svg, icon, clear, toast } from '../util.js';
import { seg } from '../ui.js';
import { telemetry } from '../telemetry.js';
import { locale } from '../i18n.js';
import { rankProgress, avgLanding } from '../vamsys.js';
import { avatarEl, getAvatar, setAvatar, clearAvatar } from '../avatar.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtN = (n, d = 0) => Number(n).toLocaleString(locale(), { maximumFractionDigits: d });
const has = (v) => v !== undefined && v !== null;

// Galones como en la tabla de rangos de vAMSYS: [cantidad, color, estrella]
const SILVER = '#d7dbe3', GOLD = '#e9bf2e';
const STRIPES = {
  'Cadet': [0, SILVER], 'Junior Officer': [1, SILVER], 'Second Officer': [2, SILVER], 'First Officer': [3, SILVER],
  'Junior Captain': [1, GOLD], 'Captain': [2, GOLD], 'Senior Captain': [3, GOLD], 'Commander': [3, GOLD, true],
};

/** Hombrera con los galones del rango. */
function epaulette(rank, w = 120) {
  const [n, color, star] = STRIPES[rank] || [0, SILVER];
  const H = 46, bars = [];
  for (let i = 0; i < n; i++) bars.push(svg('rect', { x: 112 - (n - i) * 15 - 3, y: 4, width: 9, height: H - 8, rx: 1.5, fill: color }));
  return svg('svg', { class: 'epaulette', viewBox: '0 0 120 46', width: w, height: w * (H / 120), role: 'img', 'aria-label': rank },
    svg('rect', { x: 1, y: 1, width: 118, height: 44, rx: 7, fill: '#0b0e14', stroke: 'rgba(255,255,255,.25)' }),
    svg('rect', { x: 8, y: 4, width: 46, height: 38, rx: 3, fill: '#161a22' }),
    ...bars,
    star ? svg('path', { d: 'M24 12l3 7 7.5.6-5.7 4.9 1.8 7.4L24 28l-6.6 3.9 1.8-7.4-5.7-4.9 7.5-.6z', fill: GOLD, transform: 'translate(2 -1) scale(.95)' }) : null);
}

/** Cuenta animada hasta el valor final (una sola vez por dato). */
function countUp(el, to, { decimals = 0, ms = 900 } = {}) {
  if (reduce() || !Number.isFinite(to) || to === 0) { el.textContent = fmtN(to, decimals); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
    el.textContent = fmtN(to * e, decimals);
    if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = fmtN(to, decimals);
  };
  requestAnimationFrame(step);
}

const quality = (fpm) => { const a = Math.abs(fpm); return a <= 200 ? ['good', 'Suave'] : a <= 400 ? ['ok', 'Normal'] : ['hard', 'Dura']; };

/** Barras de horas de los últimos 6 meses. */
function monthsChart(byMonth) {
  const now = new Date(), months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: new Intl.DateTimeFormat(locale(), { month: 'short' }).format(d) }); }
  const vals = months.map((m) => Math.round(((byMonth?.[m.key] || 0) / 60) * 10) / 10);
  const max = Math.max(1, ...vals), W = 360, Hh = 150, bw = 38, gap = (W - bw * 6) / 7;
  if (vals.every((v) => v === 0)) return h('p', { class: 'muted' }, 'Todavía no hay horas en los últimos meses.');
  return svg('svg', { class: 'chart-mini', viewBox: `0 0 ${W} ${Hh + 26}`, role: 'img', 'aria-label': 'Horas de vuelo por mes' },
    ...vals.flatMap((v, i) => {
      const x = gap + i * (bw + gap), bh = Math.max(v > 0 ? 4 : 0, (v / max) * (Hh - 24)), y = Hh - bh;
      return [
        svg('rect', { class: 'mbar', x, y, width: bw, height: bh, rx: 6, style: `--d:${i * 70}ms` }),
        v > 0 ? svg('text', { x: x + bw / 2, y: y - 6, 'text-anchor': 'middle', class: 'val' }, fmtN(v, 1)) : null,
        svg('text', { x: x + bw / 2, y: Hh + 18, 'text-anchor': 'middle', class: 'lbl' }, months[i].label),
      ];
    }));
}

/** Aterrizajes: puntos por vuelo (el más reciente a la derecha) y línea de la media. */
function landingsChart(list, avg) {
  const data = [...list].reverse(), W = 560, Hh = 170, padL = 36, padR = 12, top = 12, bottom = 22;
  if (!data.length) return h('p', { class: 'muted' }, 'Todavía no hay aterrizajes registrados.');
  const maxA = Math.max(500, ...data.map((d) => Math.abs(d.fpm))), y = (a) => top + (Math.min(a, maxA) / maxA) * (Hh - top - bottom);
  const x = (i) => padL + (data.length === 1 ? (W - padL - padR) / 2 : (i / (data.length - 1)) * (W - padL - padR));
  const zone = (a0, a1, cls) => svg('rect', { class: `zone ${cls}`, x: padL, y: y(a0), width: W - padL - padR, height: y(a1) - y(a0) });
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(Math.abs(d.fpm)).toFixed(1)}`).join(' ');
  return svg('svg', { class: 'chart-land', viewBox: `0 0 ${W} ${Hh}`, role: 'img', 'aria-label': 'Régimen de los últimos aterrizajes' },
    zone(0, 200, 'good'), zone(200, 400, 'ok'), zone(400, maxA, 'hard'),
    [0, 200, 400].map((a) => svg('text', { x: padL - 6, y: y(a) + 4, 'text-anchor': 'end', class: 'lbl' }, a)),
    svg('path', { class: 'line', d: path, pathLength: 100 }),
    has(avg) ? svg('line', { class: 'avg', x1: padL, x2: W - padR, y1: y(Math.abs(avg)), y2: y(Math.abs(avg)) }) : null,
    data.map((d, i) => svg('circle', { class: `dot ${quality(d.fpm)[0]}`, cx: x(i), cy: y(Math.abs(d.fpm)), r: 5 }, svg('title', {}, `${d.fpm} fpm`))));
}

const ACHIEVEMENTS = [
  ['first', 'flight', 'Primer vuelo', 'Completa tu primer PIREP', (p) => (p.flights || 0) >= 1],
  ['p10', 'check', '10 PIREPs', 'Diez vuelos aceptados', (p) => (p.flights || 0) >= 10],
  ['p100', 'check', '100 PIREPs', 'Cien vuelos aceptados', (p) => (p.flights || 0) >= 100],
  ['h10', 'clock', '10 horas', 'Diez horas de vuelo', (p) => (p.hours || 0) >= 10],
  ['h100', 'clock', '100 horas', 'Cien horas de vuelo', (p) => (p.hours || 0) >= 100],
  ['butter', 'star', 'Mantequilla', 'Un aterrizaje de 100 fpm o menos', (p) => (p.landings || []).some((l) => Math.abs(l.fpm) <= 100)],
  ['smooth', 'star', 'Mano suave', 'Media de 200 fpm o menos en tus últimos 10', (p) => { const a = avgLanding(p.landings, 10); return a.count >= 5 && Math.abs(a.avg) <= 200; }],
  ['pts10k', 'bolt', '10 000 puntos', 'Suma diez mil puntos', (p) => (p.points || 0) >= 10000],
];

export function mount(root, ctx) {
  const { store, session } = ctx;
  const view = h('div', { class: 'view profile' });
  root.append(view);
  const seen = new Set();
  const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { await setAvatar(f); draw(); toast('Foto de perfil cambiada', 'ok'); } catch (err) { toast(err.message, 'error'); }
  } });

  function draw() {
    const { pilot, flight, settings, demo } = store.get();
    const st = telemetry.status;
    const simTxt = { off: 'Desconectado', connecting: 'Conectando', live: 'En directo', lost: 'Sin señal' }[st];
    const rp = rankProgress(pilot);
    clear(view);

    // ── Cabecera ──
    const since = pilot?.joinDate ? new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date(pilot.joinDate)) : '';
    const hero = h('section', { class: 'pf-hero' },
      h('img', { class: 'pf-mark', src: 'icons/watermark.png', alt: '' }),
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
          demo ? h('span', { class: 'pf-tag warn' }, 'Modo demostración') : null),
        since ? h('p', { class: 'pf-since' }, `Con nosotros desde ${since}`) : null),
      pilot?.rank || rp ? h('div', { class: 'pf-epaulette' }, epaulette(pilot?.rank || rp?.current), h('small', {}, pilot?.rank || rp?.current)) : null);

    // ── Estadísticas animadas ──
    const avg = avgLanding(pilot?.landings, settings.landingN);
    const tile = (key, label, value, { decimals = 0, unit = '', sub = '', cls = '' } = {}) => {
      const num = h('b', {}, '—');
      if (has(value)) { if (seen.has(key)) num.textContent = fmtN(value, decimals); else { seen.add(key); countUp(num, value, { decimals }); } }
      return h('div', { class: `pf-stat ${cls}` }, h('small', {}, label), h('div', { class: 'pf-num' }, num, unit && has(value) ? h('span', {}, unit) : null), sub ? h('em', {}, sub) : null);
    };
    const [qc, ql] = has(avg.avg) ? quality(avg.avg) : ['', ''];
    const stats = h('div', { class: 'pf-stats' },
      tile('hours', 'Horas de vuelo', pilot?.hours, { decimals: 1, unit: 'h' }),
      tile('flights', 'PIREPs completados', pilot?.flights),
      tile('points', 'Puntos', pilot?.points),
      tile('bonus', 'Puntos de bonus', pilot?.bonus),
      tile('land', 'Media de aterrizajes', has(avg.avg) ? avg.avg : undefined, { unit: 'fpm', sub: has(avg.avg) ? `${ql} · ${avg.count} ${avg.count === 1 ? 'aterrizaje' : 'aterrizajes'}` : '', cls: `q-${qc}` }));

    // ── Rango ──
    const rank = rp ? h('section', { class: 'pf-card pf-rank' },
      h('div', { class: 'pf-rank-top' },
        h('div', { class: 'pf-rank-side' }, epaulette(rp.current, 92), h('div', {}, h('small', {}, 'Rango actual'), h('b', {}, rp.current))),
        rp.next ? h('div', { class: 'pf-rank-side r' }, h('div', {}, h('small', {}, 'Siguiente rango'), h('b', {}, rp.next)), epaulette(rp.next, 92)) : h('div', { class: 'r' }, h('b', {}, 'Máximo rango'))),
      rp.next
        ? h('div', { class: 'pf-reqs' }, rp.reqs.map((r) => h('div', { class: `pf-req${r.left === 0 ? ' done' : ''}` },
          h('div', { class: 'pf-req-top' }, h('span', {}, r.label), h('b', {}, `${fmtN(r.have, 1)} / ${fmtN(r.need)}${r.key === 'hours' ? ' h' : ''}`)),
          h('div', { class: 'pf-bar', role: 'progressbar', 'aria-valuenow': Math.round(r.pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': r.label }, h('i', { style: `--w:${r.pct}%` })))))
        : null,
      rp.next
        ? h('p', { class: 'muted' }, `Para ${rp.next} te faltan: ${rp.reqs.filter((r) => r.left > 0).map((r) => `${fmtN(r.left, 1)} ${r.key === 'hours' ? 'h' : r.label}`).join(', ') || 'nada, ya los cumples todos'}`)
        : h('p', { class: 'muted' }, 'Has alcanzado el rango más alto de la escala.')) : null;

    // ── Gráficas ──
    const hoursCard = h('section', { class: 'pf-card' }, h('h2', {}, 'Horas por mes'), monthsChart(pilot?.byMonth));
    const nOpts = [['5', '5'], ['10', '10'], ['20', '20'], ['all', 'Todos']];
    const landList = (pilot?.landings || []).slice(0, settings.landingN === 'all' ? undefined : Number(settings.landingN) || 10);
    const landCard = h('section', { class: 'pf-card pf-wide' },
      h('div', { class: 'pf-card-h' }, h('h2', {}, 'Aterrizajes'),
        h('div', { class: 'pf-sel' }, h('small', {}, 'Media de los últimos'), seg(nOpts, settings.landingN || '10', (v) => { store.setSettings({ landingN: v }); draw(); }, { label: 'Número de aterrizajes para la media' }))),
      h('div', { class: 'pf-land' },
        h('div', { class: `pf-avg q-${qc}` }, h('b', {}, has(avg.avg) ? fmtN(avg.avg) : '—'), h('span', {}, 'fpm de media'), has(avg.avg) ? h('em', {}, ql) : null),
        landingsChart(landList, avg.avg)));

    // ── Últimos vuelos ──
    const dateFmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' });
    const recent = (pilot?.recent || []).slice(0, 6);
    const flightsCard = h('section', { class: 'pf-card' }, h('h2', {}, 'Últimos vuelos'),
      recent.length ? h('ul', { class: 'pf-list' }, recent.map((r) => {
        const [c] = has(r.landing) ? quality(r.landing) : [''];
        const d = r.when ? dateFmt.format(new Date(r.when)) : '';
        return h('li', {},
          h('div', {}, h('b', {}, r.callsign || r.flight || 'Vuelo'), h('small', {}, [d, `${fmtN(r.minutes / 60, 1)} h`].filter(Boolean).join(' · '))),
          h('div', { class: 'pf-list-r' }, has(r.landing) ? h('span', { class: `chip ${c}` }, `${r.landing} fpm`) : null, h('span', { class: `chip st-${r.status}` }, r.status === 'accepted' ? `${fmtN(r.points)} pts` : r.status || '—')));
      })) : h('p', { class: 'muted' }, 'Todavía no hay vuelos.'));

    // ── Logros ──
    const done = ACHIEVEMENTS.filter((a) => a[4](pilot || {}));
    const ach = h('section', { class: 'pf-card pf-wide' },
      h('div', { class: 'pf-card-h' }, h('h2', {}, 'Logros'), h('small', { class: 'muted' }, `${done.length} / ${ACHIEVEMENTS.length}`)),
      h('div', { class: 'pf-ach' }, ACHIEVEMENTS.map(([id, ic, name, desc, test]) => {
        const ok = test(pilot || {});
        return h('div', { class: `pf-badge${ok ? ' on' : ''}`, title: desc }, h('span', { class: 'pf-badge-i' }, icon(ic, 22)), h('b', {}, name), h('small', {}, desc));
      })));

    // ── Vuelo y conexiones ──
    const conn = (label, ok, text) => h('div', { class: 'pf-conn' }, h('span', { class: `dot ${ok ? 'live' : ''}` }), h('span', {}, label), h('b', { class: ok ? 'ok-t' : 'muted' }, text));
    const fl = h('section', { class: 'pf-card' }, h('h2', {}, 'Tu vuelo'),
      flight
        ? h('a', { class: 'pf-flight', href: '#/vuelo' },
          h('b', {}, flight.callsign || 'Sin indicativo'),
          h('span', { class: 'pf-route' }, flight.dep.icao || '—', icon('flight', 18), flight.arr.icao || '—'),
          flight.aircraft?.type ? h('small', {}, [flight.aircraft.type, flight.aircraft.reg].filter(Boolean).join(' · ')) : null)
        : h('p', { class: 'muted' }, 'Todavía no hay vuelo'));
    const connections = h('section', { class: 'pf-card' }, h('h2', {}, 'Conexiones'),
      conn('vAMSYS', !demo && !!pilot, demo ? 'Demostración' : 'Conectado'),
      conn('SimBrief', !!settings.simbriefUser, settings.simbriefUser ? 'Guardado' : 'Sin configurar'),
      conn('Simulador', st === 'live', simTxt));

    const out = h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', onClick: () => { session.endSession(); location.hash = ''; location.reload(); } }, demo ? 'Salir de la demostración' : 'Cerrar sesión'));
    view.append(picker, hero, stats, rank, h('div', { class: 'pf-grid' }, hoursCard, flightsCard), landCard, ach, h('div', { class: 'pf-grid' }, fl, connections), out);
  }
  draw();
  const off = store.subscribe((_s, keys) => { if (keys.some((k) => ['pilot', 'flight', 'bookings'].includes(k))) draw(); });
  let last = telemetry.status;
  const offT = telemetry.subscribe((_d, status) => { if (status !== last) { last = status; draw(); } });
  return () => { off(); offT(); };
}
