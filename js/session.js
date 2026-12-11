// Operaciones de sesión: acceso, reservas, OFP de SimBrief, vuelo manual, modo demo y telemetría.
import { CONFIG } from './config.js';
import { store } from './store.js';
import { isLoggedIn, logout } from './auth.js';
import { loadPilot, loadBookings, checkVa, loadPilotStats, loadRankName, rankFor } from './vamsys.js';
import { fetchOfp, normalizeOfp, flightFromOfp, mergeOfp, ofpMatches } from './simbrief.js';
import { fetchAirportPos } from './wx.js';
import { telemetry } from './telemetry.js';
import { loadAirports } from './airports.js';
import { startCloudSync, stopCloudSync } from './cloud.js';
import { toast } from './util.js';

/** Tras iniciar sesión: perfil (con comprobación de VA) + reservas. */
export async function bootSession() {
  const pilot = await loadPilot();
  const va = checkVa(pilot);
  if (!va.ok) {
    logout();
    throw new Error(`Esta EFB es exclusiva de ${CONFIG.va.name}. Tu cuenta pertenece a otra aerolínea (${va.got}).`);
  }
  store.set({ pilot: { ...pilot, vaVerified: va.verified } });
  if (!store.get().settings.simbriefUser && pilot.simbriefUser) store.setSettings({ simbriefUser: pilot.simbriefUser });
  await loadAirports();
  await refreshBookings({ silent: true });
  startAutoSimbrief();
  startCloudSync(); // en segundo plano: preferencias del piloto
  loadStats(pilot); // en segundo plano: no retrasa la entrada
}

/** Horas, vuelos y rango de piloto real (también para el staff, que en vAMSYS tiene un rango honorífico). */
async function loadStats(pilot) {
  try {
    const [stats, apiRank] = await Promise.all([loadPilotStats(), pilot.rank ? '' : loadRankName(pilot.rankId)]);
    const cur = store.get().pilot;
    if (!cur) return;
    store.set({ pilot: { ...cur, hours: stats.hours, flights: stats.flights, points: stats.points, bonus: stats.bonus, distance: stats.distance, landings: stats.landings, recent: stats.recent, byMonth: stats.byMonth, rank: cur.rank || apiRank || rankFor(stats) } });
  } catch { /* sin estadísticas: el perfil muestra «—» */ }
}

export async function refreshBookings({ silent = false } = {}) {
  try {
    const hidden = (store.get().settings.hiddenBookings || []).map(String);
    const bookings = (await loadBookings()).filter((b) => !hidden.includes(String(b.id)));
    store.set({ bookings });
    const cur = store.get().flight;
    if (!cur && bookings.length) await selectBooking(bookings[0], { silent: true });
    else if (cur?.source === 'vamsys') {
      const same = bookings.find((b) => b.id && b.id === cur.id);
      if (same) {
        // Si ya hay plan de SimBrief, se vuelve a unir: la reserva de vAMSYS no trae códigos de aeropuerto.
        const base = cur.ofp ? mergeOfp(same, cur.ofp) : same;
        store.set({ flight: { ...base, posDep: cur.posDep, posArr: cur.posArr } });
      }
    }
    if (!silent) toast(bookings.length ? `${bookings.length} reserva(s) en vAMSYS` : 'No tienes reservas activas en vAMSYS', 'ok');
    return bookings;
  } catch (e) {
    if (e.status === 401) { logout(); location.reload(); return []; }
    if (!silent) toast(`No se pudieron leer las reservas: ${e.message}`, 'error');
    return [];
  }
}

export async function selectBooking(booking, { silent = false } = {}) {
  store.set({ flight: booking });
  applyTelemetry();
  pendingOfp = null;
  if (store.get().settings.simbriefUser) await syncSimbrief();
  await ensurePositions();
}

// ── SimBrief automático ────────────────────────────────────────────────────
// El plan se busca solo: al elegir la reserva, al abrir la EFB, al volver a la pestaña y cada 45 s
// mientras falta el plan (cada 3 min una vez cargado, por si el piloto lo regenera).
let sbTimer = null, sbBusy = false, sbLast = 0, pendingOfp = null;

function setSb(next) {
  const cur = store.get().sb;
  if (JSON.stringify(cur) !== JSON.stringify(next)) store.set({ sb: next });
}

const otherSummary = (ofp) => ({ callsign: ofp.callsign || '', route: `${ofp.origin.icao}→${ofp.destination.icao}` });

export async function syncSimbrief({ force = false } = {}) {
  const st = store.get();
  if (st.demo) return false;
  const user = st.settings.simbriefUser;
  if (!user) { setSb({ state: 'nouser' }); return false; }
  if (sbBusy) return false;
  sbBusy = true;
  try {
    const ofp = await fetchOfp(user);
    sbLast = Date.now();
    const cur = store.get().flight;
    if (!cur) {
      // Sin reserva ni vuelo manual: se usa el último plan tal cual.
      if (!store.get().bookings.length) {
        if (ofp.times?.generatedMs && ofp.times.generatedMs === store.get().settings.dismissedOfp) { setSb({ state: 'waiting' }); return false; } // el piloto lo quitó
        applyOfp(ofp, { silent: true, force: true }); setSb({ state: 'ok' }); return true;
      }
      setSb({ state: 'waiting' });
      return false;
    }
    if (ofpMatches(cur, ofp)) {
      pendingOfp = null;
      const changed = !cur.ofp || cur.ofp.v !== ofp.v || cur.ofp.times?.generatedMs !== ofp.times?.generatedMs;
      if (changed || force) {
        const first = !cur.ofp;
        applyOfp(ofp, { silent: true });
        if (first) toast(`Plan de SimBrief cargado: ${store.get().flight.dep.icao} → ${store.get().flight.arr.icao}`, 'ok');
      }
      setSb({ state: 'ok' });
      return true;
    }
    if (cur.ofp) {
      // Un plan más nuevo y de otro vuelo: no se carga solo, se ofrece "Adoptar" (o descartarlo).
      const gen = ofp.times?.generatedMs || 0;
      if (gen > (cur.ofp.times?.generatedMs || 0) && gen !== store.get().settings.dismissedNewer) {
        pendingOfp = ofp;
        setSb({ state: 'newer', other: { ...otherSummary(ofp), generatedMs: gen } });
      } else setSb({ state: 'ok' });
      return false;
    }
    pendingOfp = ofp;
    setSb({ state: 'other', other: otherSummary(ofp) });
    return false;
  } catch (e) {
    setSb({ state: 'error', msg: e.message || 'No se pudo leer SimBrief' });
    return false;
  } finally {
    sbBusy = false;
  }
}

/** Quita el vuelo actual de la EFB: no lo vuelve a cargar solo ni la reserva ni el plan de SimBrief (la reserva sigue en vAMSYS). */
export function dismissFlight() {
  const cur = store.get().flight;
  if (!cur) return;
  const st = store.get().settings, patch = {};
  if (cur.source === 'vamsys' && cur.id) patch.hiddenBookings = [...new Set([...(st.hiddenBookings || []).map(String), String(cur.id)])];
  const gen = cur.ofp?.times?.generatedMs ?? pendingOfp?.times?.generatedMs;
  if (gen) patch.dismissedOfp = gen;
  store.setSettings(patch);
  pendingOfp = null;
  store.set({ flight: null, bookings: store.get().bookings.filter((b) => !(cur.id && String(b.id) === String(cur.id))) });
  setSb({ state: 'waiting' });
  applyTelemetry();
}

/** Vuelve a mostrar las reservas que se quitaron de la EFB. */
export async function restoreHidden() {
  store.setSettings({ hiddenBookings: [], dismissedOfp: 0 });
  await refreshBookings({ silent: true });
}

/** Usa el último plan de SimBrief aunque no coincida con la reserva (el piloto lo decide). */
/** Descarta el aviso de "plan más nuevo": no vuelve a salir hasta que haya otro todavía más nuevo. */
export function dismissNewer() {
  const gen = store.get().sb?.other?.generatedMs || pendingOfp?.times?.generatedMs || 0;
  pendingOfp = null;
  store.setSettings({ dismissedNewer: gen });
  setSb({ state: 'ok' });
}

export function usePendingOfp() {
  const cur = store.get().flight;
  if (!pendingOfp || !cur) return false;
  if (store.get().sb?.state === 'newer') {
    // Adoptar un plan nuevo de otro vuelo: sustituye al vuelo actual.
    const o = pendingOfp; pendingOfp = null; setSb({ state: 'ok' });
    return applyOfp(o, { silent: true, force: true });
  }
  store.set({ flight: { ...mergeOfp(cur, pendingOfp, { override: true }), posDep: null, posArr: null } });
  pendingOfp = null;
  setSb({ state: 'ok' });
  applyTelemetry();
  ensurePositions();
  return true;
}

export function startAutoSimbrief() {
  if (sbTimer) return;
  syncSimbrief();
  sbTimer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const waiting = !store.get().flight?.ofp;
    if (waiting || Date.now() - sbLast > 180_000) syncSimbrief();
  }, 45_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSimbrief(); });
  let lastUser = store.get().settings.simbriefUser, deb = null;
  store.subscribe((s, keys) => {
    if (!keys.includes('settings') || s.settings.simbriefUser === lastUser) return;
    lastUser = s.settings.simbriefUser;
    clearTimeout(deb);
    deb = setTimeout(() => syncSimbrief({ force: true }), 800);
  });
}

/** Para el botón de comprobación de Ajustes. */
export async function loadSimbrief() {
  await syncSimbrief({ force: true });
  const sb = store.get().sb;
  if (sb?.state === 'ok') toast('SimBrief conectado', 'ok');
  else if (sb?.state === 'other') toast(`El último plan de SimBrief es ${sb.other.route}, no el de tu reserva`, 'info');
  else if (sb?.state === 'error') toast(sb.msg, 'error');
  else if (sb?.state === 'nouser') toast('Indica tu usuario de SimBrief', 'error');
  return sb?.state === 'ok';
}

export function applyOfp(ofp, { silent = false, force = false } = {}) {
  const cur = store.get().flight;
  if (cur && !force && !ofpMatches(cur, ofp)) {
    if (!silent) toast(`El último OFP es ${ofp.origin.icao}→${ofp.destination.icao}; tu vuelo es ${cur.dep.icao}→${cur.arr.icao}.`, 'error');
    return false;
  }
  const flight = cur && !force ? mergeOfp(cur, ofp) : flightFromOfp(ofp);
  store.set({ flight });
  applyTelemetry();
  ensurePositions();
  if (!silent) toast(`Plan cargado: ${flight.dep.icao} → ${flight.arr.icao}`, 'ok');
  return true;
}

/** Para vuelos sin plan: busca las coordenadas de origen/destino y poder dibujar una línea directa. */
export async function ensurePositions() {
  const f = store.get().flight;
  if (!f || f.ofp?.navlog?.length > 1) return;
  const [posDep, posArr] = await Promise.all([f.posDep || fetchAirportPos(f.dep.icao), f.posArr || fetchAirportPos(f.arr.icao)]);
  const now = store.get().flight;
  if (now && now.dep.icao === f.dep.icao && now.arr.icao === f.arr.icao && (posDep !== now.posDep || posArr !== now.posArr)) store.set({ flight: { ...now, posDep, posArr } });
}

export async function startDemo() {
  const res = await fetch('data/demo-ofp.json');
  const ofp = normalizeOfp(await res.json());
  // Fecha de salida de demostración: dentro de 30 minutos.
  ofp.times.schedOut = Date.now() + 30 * 60_000;
  ofp.times.schedIn = ofp.times.schedOut + (ofp.times.eteS + 900) * 1000;
  store.set({ demo: true, flight: flightFromOfp(ofp), pilot: { name: 'Piloto de demostración', rank: 'Junior Officer', username: 'DEMO', vaVerified: false, hours: 72.6, flights: 66, pireps: 66, points: 5200, bonus: 300, joinDate: '2026-09-18' }, bookings: [] });
  store.setSettings({ telemetryMode: 'demo' });
  applyTelemetry();
}

export function endSession() {
  stopCloudSync();
  logout();
  telemetry.stop();
  store.set({ demo: false, pilot: null, bookings: [], flight: null });
  store.setSettings({ telemetryMode: 'off' });
}

let lastSig = '';

/** Alinea la telemetría con los ajustes actuales. Solo reinicia si cambia algo que le afecta. */
export function applyTelemetry() {
  const { settings, flight } = store.get();
  telemetry.setTrailKey(flight?.id ? String(flight.id) : null);
  const sig = [settings.telemetryMode, settings.demoSpeed, settings.bridgeUrl, flight?.id, flight?.dep?.icao, flight?.arr?.icao, flight?.ofp?.navlog?.length ?? 0, flight?.posDep ? 1 : 0].join('|');
  if (sig === lastSig && telemetry.mode === settings.telemetryMode) return;
  lastSig = sig;
  if (settings.telemetryMode === 'demo') {
    if (!flight || !telemetry.startDemo(flight, settings.demoSpeed)) telemetry.stop();
  } else if (settings.telemetryMode === 'cloud') {
    if (telemetry.mode !== 'cloud') telemetry.startCloud();
  } else if (settings.telemetryMode === 'bridge') {
    telemetry.startBridge(settings.bridgeUrl || CONFIG.telemetry.bridgeUrl);
  } else if (telemetry.mode !== 'off') telemetry.stop();
}

export const hasSession = () => isLoggedIn() || store.get().demo;
