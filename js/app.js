import { CONFIG, APP_VERSION } from './config.js';
import { store } from './store.js';
import { telemetry } from './telemetry.js';
import { handleCallback, isLoggedIn, isConfigured, login, redirectUri } from './auth.js';
import * as session from './session.js';
import { h, icon, clear, fmtClock, toast } from './util.js';
import { note } from './ui.js';

const root = document.getElementById('root');

const ROUTES = [
  ['vuelo', 'Vuelo', 'flight', () => import('./views/flight.js')],
  ['mapa', 'Mapa', 'map', () => import('./views/map.js')],
  ['tiempo', 'Tiempo', 'cloud', () => import('./views/weather.js')],
  ['calculos', 'Cálculos', 'calc', () => import('./views/perf.js')],
  ['cartas', 'Cartas', 'chart', () => import('./views/charts.js')],
  ['checklists', 'Checklists', 'check', () => import('./views/checklists.js')],
  ['ajustes', 'Ajustes', 'gear', () => import('./views/settings.js')],
];

// ── Tema y marca ───────────────────────────────────────────────────────────
function inkFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#04121c';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#04121c' : '#ffffff';
}

const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
function applyTheme() {
  const t = store.get().settings.theme;
  const eff = t === 'auto' ? (mq?.matches ? 'day' : 'night') : t;
  document.documentElement.setAttribute('data-theme', eff);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', eff === 'day' ? '#e8edf2' : '#0a121a');
  document.documentElement.style.setProperty('--accent', CONFIG.va.accent);
  document.documentElement.style.setProperty('--accent-ink', inkFor(CONFIG.va.accent));
}
mq?.addEventListener?.('change', applyTheme);
document.title = `EFB · ${CONFIG.va.name}`;

// ── Marca ──────────────────────────────────────────────────────────────────
const brand = () => h('div', { class: 'brand' },
  CONFIG.va.logoUrl ? h('img', { src: CONFIG.va.logoUrl, alt: '' }) : h('div', { class: 'mark', 'aria-hidden': 'true' }, (CONFIG.va.short || CONFIG.va.name).slice(0, 3).toUpperCase()),
  h('span', { class: 'name hide-sm' }, CONFIG.va.name));

// ── Pantalla de acceso ─────────────────────────────────────────────────────
function renderLogin(message = null) {
  clear(root);
  const busy = h('span', { class: 'spin', hidden: true });
  const btn = h('button', { class: 'btn primary', type: 'button', disabled: !isConfigured(), onClick: async () => {
    btn.disabled = true; busy.hidden = false;
    try { await login(); } catch (e) { btn.disabled = false; busy.hidden = true; toast(e.message, 'error'); }
  } }, 'Iniciar sesión con vAMSYS', busy);
  root.append(h('div', { class: 'login' }, h('div', { class: 'panel login-card' },
    brand(),
    h('div', { class: 'stack' }, h('h1', {}, `Cabina de ${CONFIG.va.name}`), h('p', { class: 'muted' }, 'Entra con tu cuenta de vAMSYS para traer tus reservas y tu plan de vuelo. Esta EFB es solo para pilotos de la aerolínea.')),
    message ? note(message, 'bad') : null,
    !isConfigured() ? note(h('span', {}, h('b', {}, 'Falta configurar vAMSYS. '), 'Pega el Client ID de tu cliente Pilot API en ', h('span', { class: 'mono' }, 'js/config.js'), ' y registra esta URL como Redirect URI: ', h('span', { class: 'mono' }, redirectUri()))) : null,
    h('div', { class: 'stack' }, btn,
      CONFIG.allowDemo ? h('button', { class: 'btn ghost', type: 'button', onClick: async () => { await session.startDemo(); start(); } }, 'Probar en modo demostración') : null),
    h('p', { class: 'muted', style: { fontSize: '13px' } }, `Versión ${APP_VERSION}`))));
}

// ── Shell ──────────────────────────────────────────────────────────────────
let cleanup = null;
let routeToken = 0;

function currentRoute() {
  const id = (location.hash.replace(/^#\/?/, '') || 'vuelo').split('?')[0];
  return ROUTES.find((r) => r[0] === id) || ROUTES[0];
}

async function renderRoute(main) {
  const token = ++routeToken;
  if (cleanup) { try { cleanup(); } catch { /* vista ya desmontada */ } cleanup = null; }
  clear(main);
  const [id, , , load] = currentRoute();
  document.querySelectorAll('.nav-item').forEach((a) => (a.getAttribute('href') === `#/${id}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  try {
    const mod = await load();
    if (token !== routeToken) return;
    main.scrollTop = 0;
    cleanup = mod.mount(main, ctx) || null;
  } catch (e) {
    console.error(e);
    main.append(h('div', { class: 'view' }, note(`No se pudo abrir esta sección: ${e.message}`, 'bad')));
  }
}

const ctx = { store, telemetry, session, go: (id) => { location.hash = `#/${id}`; } };

function start() {
  applyTheme();
  clear(root);
  const main = h('main', { id: 'main', tabindex: '-1' });
  const chip = h('div', { class: 'flightchip', hidden: true });
  const clockZ = h('b', {}), clockL = h('small', {});
  const themeBtn = h('button', { class: 'btn icon ghost small', type: 'button', 'aria-label': 'Cambiar entre modo noche y día', onClick: () => {
    const cur = document.documentElement.getAttribute('data-theme');
    store.setSettings({ theme: cur === 'day' ? 'night' : 'day' });
  } });
  const paintTheme = () => { clear(themeBtn); themeBtn.append(icon(document.documentElement.getAttribute('data-theme') === 'day' ? 'moon' : 'sun', 20)); };

  const top = h('header', { class: 'top' }, brand(), chip, h('div', { class: 'clock', 'aria-label': 'Hora' }, clockZ, clockL), themeBtn);
  const rail = h('nav', { class: 'rail', 'aria-label': 'Secciones' }, ROUTES.map(([id, label, ic]) => {
    const a = h('a', { class: 'nav-item', href: `#/${id}` }, icon(ic, 24), h('span', {}, label));
    if (id === 'ajustes') return [h('div', { class: 'spacer' }), a];
    return a;
  }));
  root.append(h('div', { id: 'app' }, top, rail, main));

  const paintChip = () => {
    const { flight } = store.get();
    clear(chip);
    chip.hidden = !flight;
    if (!flight) return;
    chip.append(h('span', { class: `dot ${telemetry.status === 'off' ? '' : telemetry.status}`, title: `Simulador: ${{ off: 'desconectado', connecting: 'conectando', live: 'en directo', lost: 'sin señal' }[telemetry.status]}` }),
      h('span', {}, flight.callsign || 'Sin indicativo'), h('span', { class: 'muted hide-sm' }, `${flight.dep.icao || '????'} → ${flight.arr.icao || '????'}`));
  };
  const tick = () => { const n = Date.now(); clockZ.textContent = `${fmtClock(n, { utc: true })}Z`; clockL.textContent = `Local ${fmtClock(n)}`; };
  tick(); setInterval(tick, 5000);
  paintChip(); paintTheme();

  store.subscribe((s, keys) => {
    if (keys.includes('flight')) paintChip();
    if (keys.includes('settings')) {
      applyTheme(); paintTheme();
      session.applyTelemetry();
    }
  });
  let lastStatus = telemetry.status;
  telemetry.subscribe((_d, status) => { if (status !== lastStatus) { lastStatus = status; paintChip(); } });

  window.addEventListener('hashchange', () => renderRoute(main));
  session.applyTelemetry();
  renderRoute(main);
}

// ── Arranque ───────────────────────────────────────────────────────────────
async function init() {
  applyTheme();
  const cb = await handleCallback();
  if (cb && cb.startsWith('error:')) { renderLogin(`No se pudo iniciar sesión: ${cb.slice(6)}`); return; }
  const needLogin = CONFIG.requireLogin && !store.get().demo;
  if (needLogin && !isLoggedIn()) { renderLogin(); return; }
  if (isLoggedIn() && !store.get().demo) {
    try { await session.bootSession(); }
    catch (e) {
      if (e.status === 401) { renderLogin('Tu sesión ha caducado. Vuelve a iniciar sesión.'); return; }
      renderLogin(e.message); return;
    }
  }
  start();
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin SW la app funciona igual, solo sin modo sin conexión */ });
}
init();
