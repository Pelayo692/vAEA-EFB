import { startTranslator } from './i18n.js';
import { applyBrightness, brightnessButton } from './brightness.js';
import { CONFIG, APP_VERSION } from './config.js';
import { store } from './store.js';
import { telemetry } from './telemetry.js';
import { handleCallback, isLoggedIn, isConfigured, login, redirectUri } from './auth.js';
import * as session from './session.js';
import { h, icon, clear, fmtClock, toast, reloadButton } from './util.js';
import { note } from './ui.js';
import { APPS, HOME, PROFILE } from './apps.js';
import { avatarEl } from './avatar.js';
import { installSimGuard } from './simguard.js';
import { installSimKeys, installSimDrag, installSimSelect } from './simkeys.js';
import { needsLock, showLock } from './lock.js';

const root = document.getElementById('root');
installSimGuard();
installSimKeys();
installSimDrag();
installSimSelect();

const ROUTES = [[HOME.id, 'Inicio', 'home', HOME.load], ...APPS.map((a) => [a.id, a.label, a.icon, a.load]), [PROFILE.id, PROFILE.label, PROFILE.icon, PROFILE.load]];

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
  if (meta) meta.setAttribute('content', eff === 'day' ? '#e8eef8' : '#0a1120');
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
  const id = (location.hash.replace(/^#\/?/, '') || HOME.id).split('?')[0];
  return ROUTES.find((r) => r[0] === id) || ROUTES[0];
}

async function renderRoute(main) {
  const token = ++routeToken;
  if (cleanup) { try { cleanup(); } catch { /* vista ya desmontada */ } cleanup = null; }
  clear(main);
  const [id, , , load] = currentRoute();
  const app = document.getElementById('app');
  if (app) { app.classList.toggle('is-home', id === HOME.id); app.dataset.app = id; }
  main.classList.remove('opening'); void main.offsetWidth; main.classList.add('opening');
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
  applyTheme(); applyBrightness();
  clear(root);
  const main = h('main', { id: 'main', tabindex: '-1' });
  const chip = h('div', { class: 'flightchip', hidden: true });
  const clockZ = h('b', {}), clockL = h('small', {});
  const themeBtn = h('button', { class: 'btn icon ghost small', type: 'button', 'aria-label': 'Cambiar entre modo noche y día', onClick: () => {
    const cur = document.documentElement.getAttribute('data-theme');
    store.setSettings({ theme: cur === 'day' ? 'night' : 'day' });
  } });
  const paintTheme = () => { clear(themeBtn); themeBtn.append(icon(document.documentElement.getAttribute('data-theme') === 'day' ? 'moon' : 'sun', 20)); };

  store.subscribe?.(applyBrightness);

  const top = h('header', { class: 'top' }, brand(), chip, h('div', { class: 'clock', 'aria-label': 'Hora' }, clockZ, clockL), reloadButton(), brightnessButton(), themeBtn,
    h('a', { class: 'profile-btn', href: '#/perfil', 'aria-label': 'Perfil', title: 'Perfil' }, avatarEl(() => store.get().pilot?.name)));
  const homeBtn = h('a', { class: 'home-btn', href: `#/${HOME.id}`, 'aria-label': 'Volver a la pantalla de inicio', title: 'Inicio' }, icon('home', 26));
  root.append(h('div', { id: 'app' }, top, main, homeBtn));

  const paintChip = () => {
    const { flight } = store.get();
    clear(chip);
    chip.hidden = !flight;
    if (!flight) return;
    chip.append(h('span', { class: `dot ${telemetry.status === 'off' ? '' : telemetry.status}`, title: `Simulador: ${{ off: 'desconectado', connecting: 'conectando', live: 'en directo', lost: 'sin señal' }[telemetry.status]}` }),
      h('span', {}, flight.callsign || 'Sin indicativo'), h('span', { class: 'muted hide-sm' }, `${flight.dep.icao || '—'} → ${flight.arr.icao || '—'}`));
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
  if (needsLock()) showLock();
}

// ── Arranque ───────────────────────────────────────────────────────────────
async function init() {
  startTranslator();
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
