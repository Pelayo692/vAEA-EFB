// Cálculos de aviación puros (sin DOM). Todos son aproximaciones para simulación.
import { locale } from './i18n.js';
const RAD = Math.PI / 180;
const NM_PER_M = 1 / 1852;

export const norm360 = (d) => ((d % 360) + 360) % 360;

export function gcDistanceNm(lat1, lon1, lat2, lon2) {
  const R = 6371008.8; // m
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) * NM_PER_M;
}

export function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return norm360(Math.atan2(y, x) / RAD);
}

export function intermediatePoint(lat1, lon1, lat2, lon2, f) {
  const d = gcDistanceNm(lat1, lon1, lat2, lon2) * 1852 / 6371008.8;
  if (d === 0) return [lat1, lon1];
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(lat1 * RAD) * Math.cos(lon1 * RAD) + B * Math.cos(lat2 * RAD) * Math.cos(lon2 * RAD);
  const y = A * Math.cos(lat1 * RAD) * Math.sin(lon1 * RAD) + B * Math.cos(lat2 * RAD) * Math.sin(lon2 * RAD);
  const z = A * Math.sin(lat1 * RAD) + B * Math.sin(lat2 * RAD);
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}

/** Componentes de viento respecto a una pista. head>0 = viento de cara. cross>0 = desde la derecha. */
export function windComponents(windDir, windSpd, rwyHdg) {
  const a = (windDir - rwyHdg) * RAD;
  const head = windSpd * Math.cos(a);
  const cross = windSpd * Math.sin(a);
  return { head, cross, side: cross >= 0 ? 'R' : 'L' };
}

/** Rumbo aproximado de una pista a partir de su designador (p. ej. "06L" → 60). */
export function runwayHeading(ident) {
  const m = /^(\d{1,2})/.exec(String(ident || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (n < 1 || n > 36) return null;
  return n * 10;
}

// --- Atmósfera ISA ---
export const isaTempC = (altFt) => 15 - 1.98 * (altFt / 1000);

/** Altitud de presión (ft) desde elevación (ft) y QNH (hPa), con atmósfera estándar. */
export function pressureAlt(elevFt, qnhHpa) {
  const qfe = qnhHpa * Math.pow(1 - 6.8755856e-6 * elevFt, 5.2558797);
  return 145366.45 * (1 - Math.pow(qfe / 1013.25, 0.190284));
}

export function densityAlt(elevFt, qnhHpa, oatC) {
  const pa = pressureAlt(elevFt, qnhHpa);
  const isa = isaTempC(pa);
  return { pa, isa, dev: oatC - isa, da: pa + 118.8 * (oatC - isa) };
}

/** Punto de descenso. Devuelve distancia (NM) y régimen vertical (ft/min) para un ángulo dado. */
export function todPlan({ altFrom, altTo, gsKt, angleDeg = 3 }) {
  const dh = altFrom - altTo;
  if (dh <= 0 || gsKt <= 0) return { distNm: 0, vsFpm: 0, timeMin: 0 };
  const t = Math.tan(angleDeg * RAD);
  const distNm = dh / (t * 6076.115);
  const vsFpm = gsKt * 101.2686 * t;
  return { distNm, vsFpm, timeMin: (distNm / gsKt) * 60 };
}

/** CAS (kt) → TAS (kt) y Mach, con compresibilidad. */
export function casToTas(casKt, pressAltFt, oatC) {
  const a0 = 661.4786, P0 = 1013.25;
  const p = P0 * Math.pow(1 - 6.8755856e-6 * pressAltFt, 5.2558797);
  const qc = P0 * (Math.pow(1 + 0.2 * (casKt / a0) ** 2, 3.5) - 1);
  const mach = Math.sqrt(5 * (Math.pow(qc / p + 1, 2 / 7) - 1));
  const a = 38.967854 * Math.sqrt(oatC + 273.15);
  return { tas: mach * a, mach, soundKt: a };
}

/** Mach + OAT → TAS (kt) */
export function machToTas(mach, oatC) {
  return mach * 38.967854 * Math.sqrt(oatC + 273.15);
}

// --- Combustible ---
export function fuelEndurance({ fuel, burnPerHour, gsKt }) {
  if (burnPerHour <= 0) return { hours: 0, rangeNm: 0 };
  const hours = fuel / burnPerHour;
  return { hours, rangeNm: hours * (gsKt || 0) };
}

export function fuelRequired({ distNm, gsKt, burnPerHour, reserveMin = 45, contingencyPct = 5 }) {
  if (gsKt <= 0) return { trip: 0, contingency: 0, reserve: 0, total: 0, hours: 0 };
  const hours = distNm / gsKt;
  const trip = hours * burnPerHour;
  const contingency = trip * (contingencyPct / 100);
  const reserve = (reserveMin / 60) * burnPerHour;
  return { trip, contingency, reserve, total: trip + contingency + reserve, hours };
}

// --- Conversión de unidades ---
export const conv = {
  kgToLb: (v) => v * 2.2046226218,
  lbToKg: (v) => v / 2.2046226218,
  hpaToInhg: (v) => v * 0.0295299830714,
  inhgToHpa: (v) => v / 0.0295299830714,
  ftToM: (v) => v * 0.3048,
  mToFt: (v) => v / 0.3048,
  ktToKmh: (v) => v * 1.852,
  kmhToKt: (v) => v / 1.852,
  nmToKm: (v) => v * 1.852,
  kmToNm: (v) => v / 1.852,
  cToF: (v) => v * 9 / 5 + 32,
  fToC: (v) => (v - 32) * 5 / 9,
  litersToKg: (v, density = 0.8) => v * density,
  kgToLiters: (v, density = 0.8) => v / density,
};

// --- Formato ---
export function fmtHM(totalMinutes) {
  if (!isFinite(totalMinutes)) return '--:--';
  const m = Math.round(totalMinutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || v === '' || !isFinite(Number(v))) return '–';
  // Sin separador de miles: así se leen los OFP y los FMS ("59080 kg", "12000 ft") y no se mezclan formatos.
  return Number(v).toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}
