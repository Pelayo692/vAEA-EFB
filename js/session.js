// Operaciones de sesión: acceso, reservas, OFP de SimBrief, vuelo manual, modo demo y telemetría.
import { CONFIG } from './config.js';
import { store } from './store.js';
import { isLoggedIn, logout } from './auth.js';
import { loadPilot, loadBookings, checkVa } from './vamsys.js';
import { fetchOfp, normalizeOfp, flightFromOfp, mergeOfp, ofpMatches } from './simbrief.js';
import { fetchAirportPos } from './wx.js';
import { telemetry } from './telemetry.js';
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
  await refreshBookings({ silent: true });
}

export async function refreshBookings({ silent = false } = {}) {
  try {
    const bookings = await loadBookings();
    store.set({ bookings });
    const cur = store.get().flight;
    if (!cur && bookings.length) await selectBooking(bookings[0], { silent: true });
    else if (cur?.source === 'vamsys') {
      const same = bookings.find((b) => b.id && b.id === cur.id);
      if (same) store.set({ flight: { ...same, ofp: cur.ofp, posDep: cur.posDep, posArr: cur.posArr } });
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
  if (store.get().settings.simbriefUser) await loadSimbrief({ silent: true });
  else if (!silent) toast('Indica tu usuario de SimBrief en Ajustes para cargar el plan', 'info');
  await ensurePositions();
}

/** Descarga el último OFP y lo une al vuelo actual (o crea el vuelo si no hay). */
export async function loadSimbrief({ silent = false } = {}) {
  try {
    const ofp = await fetchOfp(store.get().settings.simbriefUser);
    return applyOfp(ofp, { silent });
  } catch (e) {
    if (!silent) toast(e.message, 'error');
    return false;
  }
}

export function applyOfp(ofp, { silent = false, force = false } = {}) {
  const cur = store.get().flight;
  if (cur && !force && !ofpMatches(cur, ofp)) {
    if (!silent) toast(`El último OFP es ${ofp.origin.icao}→${ofp.destination.icao}, no ${cur.dep.icao}→${cur.arr.icao}. Genera el plan en vAMSYS (Dispatch via SimBrief) y vuelve a cargarlo.`, 'error');
    return false;
  }
  const flight = cur && !force ? mergeOfp(cur, ofp) : flightFromOfp(ofp);
  store.set({ flight });
  applyTelemetry();
  if (!silent) toast(`Plan cargado: ${flight.dep.icao} → ${flight.arr.icao}`, 'ok');
  return true;
}

export function loadOfpFromJson(text) {
  const parsed = JSON.parse(text);
  const ofp = normalizeOfp(parsed);
  if (!ofp.origin.icao || !ofp.destination.icao) throw new Error('El archivo no parece un OFP de SimBrief (faltan origen y destino)');
  return applyOfp(ofp, { force: true });
}

export function setManualFlight({ callsign, dep, arr, type, reg }) {
  store.set({ flight: { source: 'manual', id: '', callsign: (callsign || '').toUpperCase(), flightNumber: '', dep: { icao: dep.toUpperCase(), name: '' }, arr: { icao: arr.toUpperCase(), name: '' }, aircraft: { type: (type || '').toUpperCase(), reg: (reg || '').toUpperCase(), name: '' }, route: '', cruiseAlt: null, ofp: null } });
  return ensurePositions();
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
  store.set({ demo: true, flight: flightFromOfp(ofp), pilot: { name: 'Piloto de demostración', rank: 'Primer oficial', username: 'DEMO', vaVerified: false }, bookings: [] });
  store.setSettings({ telemetryMode: 'demo' });
  applyTelemetry();
}

export function endSession() {
  logout();
  telemetry.stop();
  store.set({ demo: false, pilot: null, bookings: [], flight: null });
  store.setSettings({ telemetryMode: 'off' });
}

let lastSig = '';

/** Alinea la telemetría con los ajustes actuales. Solo reinicia si cambia algo que le afecta. */
export function applyTelemetry() {
  const { settings, flight } = store.get();
  const sig = [settings.telemetryMode, settings.demoSpeed, settings.bridgeUrl, flight?.id, flight?.dep?.icao, flight?.arr?.icao, flight?.ofp?.navlog?.length ?? 0, flight?.posDep ? 1 : 0].join('|');
  if (sig === lastSig && telemetry.mode === settings.telemetryMode) return;
  lastSig = sig;
  if (settings.telemetryMode === 'demo') {
    if (!flight || !telemetry.startDemo(flight, settings.demoSpeed)) telemetry.stop();
  } else if (settings.telemetryMode === 'bridge') {
    telemetry.startBridge(settings.bridgeUrl || CONFIG.telemetry.bridgeUrl);
  } else if (telemetry.mode !== 'off') telemetry.stop();
}

export const hasSession = () => isLoggedIn() || store.get().demo;
