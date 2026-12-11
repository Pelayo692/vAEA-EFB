// Perfil del piloto: tu tarjeta de tripulante, tu carrera (los rangos) y lo que te falta para el siguiente.
// El historial de vuelos, los aterrizajes y el mapa viven en el Logbook, y las conexiones en Ajustes: aquí no se repiten.
import { CONFIG } from '../config.js';
import { h, svg, icon, clear, toast } from '../util.js';
import { lang, locale } from '../i18n.js';
import { rankProgress } from '../vamsys.js';
import { avatarEl, getAvatar, setAvatar, clearAvatar } from '../avatar.js';

const T = (es, en) => (lang === 'en' ? en : es);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtN = (n, d = 0) => Number(n).toLocaleString(locale(), { maximumFractionDigits: d });
const has = (v) => v !== undefined && v !== null && Number.isFinite(Number(v));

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

const REQ_LABEL = { hours: () => T('Horas', 'Hours'), points: () => T('Puntos', 'Points'), bonus: () => 'Bonus', pireps: () => T('Vuelos', 'Flights') };

/** Anillo de un requisito del siguiente rango. */
function donut(r, i) {
  const R = 34, C = 2 * Math.PI * R, done = r.left === 0, dec = r.key === 'hours' ? 1 : 0;
  return h('div', { class: `pc-ring${done ? ' done' : ''}`, style: `--i:${i}` },
    svg('svg', { viewBox: '0 0 84 84', 'aria-hidden': 'true' },
      svg('circle', { class: 'bg', cx: 42, cy: 42, r: R }),
      svg('circle', { class: 'fg', cx: 42, cy: 42, r: R, transform: 'rotate(-90 42 42)', 'stroke-dasharray': C.toFixed(1), style: `--c:${C.toFixed(1)};--to:${(C * (1 - r.pct / 100)).toFixed(1)}` })),
    h('b', {}, done ? icon('check', 24) : `${Math.round(r.pct)}%`),
    h('strong', {}, (REQ_LABEL[r.key] || (() => r.label))()),
    h('small', {}, `${fmtN(r.have, dec)} / ${fmtN(r.need)}${r.key === 'hours' ? ' h' : ''}`),
    done ? h('em', {}, T('Cumplido', 'Done')) : h('em', {}, T(`Faltan ${fmtN(r.left, dec)}${r.key === 'hours' ? ' h' : ''}`, `${fmtN(r.left, dec)}${r.key === 'hours' ? ' h' : ''} to go`)));
}

export function mount(root, ctx) {
  const { store, session } = ctx;
  const view = h('div', { class: 'view profile' });
  root.append(view);
  const seen = new Set();
  const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { await setAvatar(f); draw(); toast(T('Foto de perfil cambiada', 'Profile photo changed'), 'ok'); } catch (err) { toast(err.message, 'error'); }
  } });

  /** La tarjeta se inclina un poco hacia el puntero y un brillo holográfico la recorre. */
  function tilt(card) {
    if (reduce()) return;
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      card.style.setProperty('--rx', `${((0.5 - y) * 7).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${((x - 0.5) * 9).toFixed(2)}deg`);
      card.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
    });
    card.addEventListener('pointerleave', () => { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); card.style.setProperty('--gx', '30%'); });
  }

  function draw() {
    const { pilot, demo } = store.get();
    const rp = rankProgress(pilot);
    const ladder = CONFIG.va.ranks || [];
    const rankName = pilot?.rank || rp?.current || '';
    clear(view);

    // ── Tarjeta de tripulante ──
    const since = pilot?.joinDate ? new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date(pilot.joinDate)) : '';
    const fact = (key, label, value, { decimals = 0, unit = '', sub = '' } = {}) => {
      const num = h('b', {}, '—');
      if (has(value)) { if (seen.has(key)) num.textContent = fmtN(value, decimals); else { seen.add(key); countUp(num, Number(value), { decimals }); } }
      return h('div', { class: 'pc-fact' }, h('div', {}, num, unit && has(value) ? h('span', {}, unit) : null), h('small', {}, label), sub ? h('em', {}, sub) : null);
    };
    const card = h('section', { class: 'pc-card' },
      h('div', { class: 'pc-guil', 'aria-hidden': 'true' }),
      h('div', { class: 'pc-holo', 'aria-hidden': 'true' }),
      h('img', { class: 'pc-mark', src: 'icons/watermark.png', alt: '' }),
      h('header', {}, h('span', {}, CONFIG.va.name), demo ? h('em', {}, T('Modo demostración', 'Demo mode')) : null),
      h('div', { class: 'pc-main' },
        h('div', { class: 'pf-photo' },
          avatarEl(() => store.get().pilot?.name, 'big'),
          h('button', { class: 'pf-photo-btn', type: 'button', 'aria-label': T('Cambiar foto de perfil', 'Change profile photo'), title: T('Cambiar foto de perfil', 'Change profile photo'), onClick: () => picker.click() }, icon('image', 18)),
          getAvatar() ? h('button', { class: 'pf-photo-btn rm', type: 'button', 'aria-label': T('Quitar foto', 'Remove photo'), title: T('Quitar foto', 'Remove photo'), onClick: () => { clearAvatar(); draw(); } }, icon('minus', 18)) : null),
        h('div', { class: 'pc-who' },
          h('h1', {}, pilot?.name || T('Piloto', 'Pilot')),
          rankName ? h('p', { class: 'pc-rank' }, icon('bolt', 16), rankName, pilot?.honoraryRank ? h('span', {}, pilot.honoraryRank) : null) : null,
          h('p', { class: 'pc-meta' }, [pilot?.username, since ? T(`desde ${since}`, `since ${since}`) : ''].filter(Boolean).join('  ·  '))),
        rankName ? h('div', { class: 'pc-ep' }, epaulette(rankName, 132)) : null),
      h('div', { class: 'pc-facts' },
        fact('hours', T('Horas de vuelo', 'Flight hours'), pilot?.hours, { decimals: 1, unit: 'h' }),
        fact('flights', T('Vuelos', 'Flights'), pilot?.flights),
        fact('points', T('Puntos', 'Points'), pilot?.points, { sub: has(pilot?.bonus) && Number(pilot.bonus) > 0 ? `+${fmtN(pilot.bonus)} bonus` : '' })));
    tilt(card);

    // ── Carrera: los rangos como una escalera ──
    const curIdx = Math.max(0, ladder.findIndex((r) => r.name === (rp?.current || rankName)));
    const steps = ladder.map((r, i) => h('li', { class: `pc-step ${i < curIdx ? 'past' : i === curIdx ? 'now' : 'next'}${rp?.next === r.name ? ' target' : ''}`, 'aria-current': i === curIdx ? 'step' : null },
      h('div', { class: 'pc-step-ep' }, epaulette(r.name, i === curIdx ? 104 : 84)),
      h('b', {}, r.name),
      h('small', {}, i === curIdx ? T('Estás aquí', 'You are here') : r.hours ? `${fmtN(r.hours)} h` : T('Inicio', 'Start')),
      i < curIdx ? h('span', { class: 'pc-tick', 'aria-hidden': 'true' }, icon('check', 14)) : null));
    const career = ladder.length ? h('section', { class: 'pc-sec' },
      h('h2', {}, T('Tu carrera', 'Your career')),
      h('ol', { class: 'pc-ladder' }, steps)) : null;

    // ── Siguiente rango ──
    const next = rp ? h('section', { class: 'pc-sec' },
      rp.next
        ? [h('h2', {}, T('Para ser ', 'To become '), h('span', { class: 'pc-gold' }, rp.next)),
          h('div', { class: 'pc-rings' }, rp.reqs.map(donut)),
          h('p', { class: 'pc-hint' }, T('Hay que cumplir todos los requisitos a la vez.', 'You need to meet every requirement at the same time.'))]
        : [h('h2', {}, T('Máximo rango', 'Top rank')), h('p', { class: 'pc-hint' }, T('Has alcanzado el rango más alto de la escala.', 'You have reached the highest rank.'))]) : null;

    const out = h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', onClick: () => { session.endSession(); location.hash = ''; location.reload(); } }, demo ? T('Salir de la demostración', 'Leave the demo') : T('Cerrar sesión', 'Sign out')));
    view.append(...[picker, card, career, next, out].filter(Boolean));
    // la escalera se abre centrada en tu rango actual
    requestAnimationFrame(() => { const l = view.querySelector('.pc-ladder'), n = view.querySelector('.pc-step.now'); if (l && n) l.scrollLeft = n.offsetLeft - (l.clientWidth - n.clientWidth) / 2; });
  }
  draw();
  const off = store.subscribe((_s, keys) => { if (keys.some((k) => ['pilot'].includes(k))) draw(); });
  return () => off();
}
