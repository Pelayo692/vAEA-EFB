// Despegue del 737-800 (CFM56-7B26), estilo OPT del Zibo/Boeing. Modelo APROXIMADO para volar con realismo:
// no es certificable ni sustituye al OPT, a SimBrief TLR o al FCOM. Pesos en kg, distancias en m, velocidades en kt.
import { densityAlt, isaTempC, windComponents, runwayHeading } from './calc.js';

export const FLAPS = [1, 5, 15];
export const THRUST = { TO: { label: 'TO (26K)', f: 1 }, 'TO-1': { label: 'TO-1 (24K)', f: 0.923 }, 'TO-2': { label: 'TO-2 (22K)', f: 0.846 } };

const MTOW_REF = 79015;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Empuje disponible respecto al nominal de 26K (1 = pleno) a esa temperatura y altitud de presión. */
export function thrustFactor(tempC, paFt) {
  const flat = isaTempC(paFt) + 15; // temperatura hasta la que el motor da el empuje nominal
  const t = tempC > flat ? 1 - 0.0085 * (tempC - flat) : 1;
  return t * (1 - 0.011 * (paFt / 1000));
}

/** Distancia de despegue necesaria (m) con las condiciones dadas. */
export function takeoffDistance({ wKg, flap, paFt, oat, head, wet, skid = false, thr = 1, slope = 0 }) {
  const flapK = { 1: 1.09, 5: 1, 15: 0.93 }[flap] ?? 1;
  const isaDev = oat - isaTempC(paFt);
  let d = 2250 * Math.pow(wKg / MTOW_REF, 2.1) * flapK * (1 + 0.075 * (paFt / 1000)) * (1 + 0.004 * Math.max(0, isaDev));
  d *= 1 + (slope >= 0 ? 0.04 : 0.02) * clamp(slope, -2, 2); // cuesta arriba alarga la carrera, abajo la acorta
  d *= 1 + 1.7 * (1 - clamp(thr, 0.5, 1)); // menos empuje, más carrera
  d *= head >= 0 ? 1 - Math.min(0.012 * head, 0.12) : 1 + Math.min(0.03 * -head, 0.3);
  if (wet) d *= 1.12; else if (skid) d *= 1.05; // mojada / mojada con firme antideslizante (ranurado o PFC)
  return d;
}

/** Peso máximo (kg) que cabe en la pista con empuje dado (bisección). */
export function limitWeight(p) {
  let lo = 40000, hi = 90000;
  if (takeoffDistance({ ...p, wKg: lo }) > p.runwayM) return lo;
  for (let i = 0; i < 30; i += 1) { const m = (lo + hi) / 2; if (takeoffDistance({ ...p, wKg: m }) <= p.runwayM) lo = m; else hi = m; }
  return lo;
}

export const n1Full = (tempC) => Math.min(104, 96.4 * Math.sqrt((tempC + 273.15) / 288.15));

/** Flap óptimo: el 5 si la pista da; si no, el que más peso admita. */
function optimumFlap(args) {
  const fits = (f) => takeoffDistance({ ...args, flap: f }) <= args.runwayM * 0.98;
  if (fits(5)) return 5;
  if (fits(15)) return 15;
  return [1, 5, 15].map((f) => [f, limitWeight({ ...args, flap: f })]).sort((a, b) => b[1] - a[1])[0][0];
}

export function computeTakeoff(i) {
  const { wKg, flap: flapIn, oat, qnh, elevFt, runwayM, cond = 'dry', cg = 26, ac = 'AUTO', ai = 'OFF', slope = 0, thrust = 'OPT', rwy = '', wd = NaN, ws = NaN, mtow = 79015 } = i;
  const dd = densityAlt(elevFt, qnh, oat);
  const hdg = runwayHeading(rwy);
  const wind = hdg !== null && Number.isFinite(wd) && Number.isFinite(ws) ? windComponents(wd, ws, hdg) : { head: 0, cross: 0, side: 'R' };
  const headEff = wind.head >= 0 ? wind.head * 0.5 : wind.head * 1.5; // cara al 50 %, cola al 150 %
  const wet = cond === 'wet', skid = cond === 'skid';
  const pen = 1 - (ac === 'ON' ? 0.006 : 0) - (ai === 'ENG' ? 0.01 : ai === 'ENGWING' ? 0.02 : 0); // aire acondicionado y antihielo restan empuje
  const thrFull = thrustFactor(oat, dd.pa) * pen;
  const flap = flapIn === 'OPT' || !flapIn ? optimumFlap({ wKg, paFt: dd.pa, oat, head: headEff, wet, skid, thr: thrFull, runwayM, slope }) : flapIn;
  const base = { flap, paFt: dd.pa, oat, head: headEff, wet, skid, slope };
  const full = takeoffDistance({ ...base, wKg, thr: thrFull });
  const limFull = limitWeight({ ...base, thr: thrFull, runwayM });
  const overweight = wKg > Math.min(limFull, mtow);

  // Empuje reducido: derate fijo (TO-1/TO-2) y/o temperatura asumida (flex): el menor empuje con el que sigue cabiendo
  let derate = 'TO', sel = null, thr = thrFull, nominal = 1;
  if (!overweight && thrust !== 'FULL') {
    const options = thrust === 'OPT' ? ['TO-2', 'TO-1', 'TO'] : [thrust];
    for (const d of options) {
      const f = THRUST[d].f;
      let best = null;
      for (let t = Math.ceil(oat) + (d === 'TO' ? 1 : 0); t <= Math.min(oat + 60, 51); t += 1) { // el OPT limita la temperatura asumida a 51 °C (125 °F)
        const th = Math.min(f, thrustFactor(t, dd.pa)) * pen;
        if (th < 0.75) break;
        if (takeoffDistance({ ...base, wKg, thr: th }) <= runwayM * 0.98) best = { t, th }; else break;
      }
      if (d !== 'TO' && !best && takeoffDistance({ ...base, wKg, thr: Math.min(f, thrFull) }) <= runwayM * 0.98) best = { t: null, th: Math.min(f, thrFull) };
      if (best) { derate = d; sel = best.t && best.t > oat ? best.t : null; thr = best.th; nominal = f; break; }
    }
  }
  const mode = derate === 'TO' ? (sel ? 'TO' : 'TO') : `R-${derate}`;
  const effThr = thr;
  const n1 = derate === 'TO' && !sel ? n1Full(oat) : n1Full(oat) * Math.pow(Math.min(1, thr / thrFull), 0.5); // N1 reducido: el empuje relativo al pleno de hoy (calibrado con el OPT real)

  // Velocidades: calibradas con el OPT real del 737-800 (66 400 kg, flap 5 → 145/146/149; 77 500 kg → 151/153/157)
  const k = (wKg - 66400) / 11100;
  const v2 = Math.round(clamp(149 + 8 * k + ({ 1: 4, 5: 0, 15: -7 }[flap] ?? 0), 118, 175));
  const vr = v2 - Math.round(clamp(3 + k, 3, 5)) - (flap === 15 ? 1 : 0);
  let v1 = vr - Math.round(clamp(1 + k, 1, 3));
  if (wet) v1 -= 4; else if (skid) v1 -= 2;
  v1 = Math.round(clamp(v1, 105, vr));
  const trim = Math.round(clamp(6.9 - (cg - 14) * 0.1167 - (flap === 15 ? 0.3 : 0), 2.5, 8.5) * 2) / 2;
  return {
    v1, vr, v2, flap, flapOpt: !(flapIn && flapIn !== 'OPT'), thrustOpt: thrust === 'OPT', trim, cg, mode, derate, sel, n1: Math.round(n1 * 10) / 10, n1Full: Math.round(n1Full(oat) * 10) / 10,
    reqM: Math.round(full), margin: Math.round(runwayM - full), limitKg: Math.round(limFull), overweight,
    head: wind.head, cross: wind.cross, side: wind.side, pa: Math.round(dd.pa), isaDev: Math.round(dd.dev),
    accelFt: Math.round((elevFt + 800) / 10) * 10, toraM: Math.round(runwayM), headEff: Math.round(headEff),
  };
}

/** Vref40 aproximada con el peso de aterrizaje. */
export const vref40 = (wKg) => Math.round(139 + 0.00117 * (wKg - 66400)); // calibrada con el OPT real (66 400 kg → 139; 77 500 kg → 152)

// ───────────── Aterrizaje (aproximado, 737-800) ─────────────
export const AUTOBRAKES = ['1', '2', '3', 'MAX'];
const LDG_BASE = { 1: 2050, 2: 1780, 3: 1500, MAX: 1180 }; // m, MLW 65 300 kg, flap 30, nivel del mar, pista seca

/** Distancia real de aterrizaje (m, de los 50 ft a parada) con el autofreno dado. */
export function landingDistance({ wKg, flap = 30, ab = '3', paFt = 0, head = 0, wet = false, skid = false, slope = 0 }) {
  let d = LDG_BASE[ab] * Math.pow(wKg / 65300, 1.6) * (flap === 40 ? 0.95 : flap === 15 ? 1.12 : 1) * (1 + 0.04 * (paFt / 1000));
  d *= head >= 0 ? 1 - Math.min(0.012 * head, 0.12) : 1 + Math.min(0.03 * -head, 0.3);
  d *= 1 - (slope >= 0 ? 0.02 : 0.04) * clamp(slope, -2, 2); // cuesta abajo alarga el aterrizaje
  return d * (wet ? 1.3 : skid ? 1.15 : 1);
}

export function computeLanding(i) {
  const { wKg, flap: flapIn = 'OPT', qnh, elevFt, ldaM, oat = 15, cond = 'dry', rwy = '', wd = NaN, ws = NaN, wg = NaN, ab = 'OPT', enroute = false, slope = 0 } = i;
  const wet = cond === 'wet', skid = cond === 'skid';
  const dd = densityAlt(elevFt, qnh, oat);
  const hdg = runwayHeading(rwy);
  const wind = hdg !== null && Number.isFinite(wd) && Number.isFinite(ws) ? windComponents(wd, ws, hdg) : { head: 0, cross: 0, side: 'R' };
  const headEff = wind.head >= 0 ? wind.head * 0.5 : wind.head * 1.5;
  const pa0 = dd.pa;
  const fitsAt = (f) => AUTOBRAKES.some((b) => landingDistance({ wKg, flap: f, ab: b, paFt: pa0, head: headEff, wet, skid, slope }) * (enroute ? 1.15 : wet ? 1.92 : skid ? 1.8 : 1.67) <= ldaM * 0.95);
  const flap = flapIn === 'OPT' || !flapIn ? (fitsAt(30) ? 30 : 40) : flapIn;
  const v40 = vref40(wKg), vref = { 15: v40 + 15, 30: v40 + 5, 40: v40 }[flap] ?? v40 + 5;
  const gust = Number.isFinite(wg) && Number.isFinite(ws) && wg > ws ? wg - ws : 0;
  const add = clamp(Math.max(0, wind.head) / 2 + gust, 5, 15);
  const k = enroute ? 1.15 : wet ? 1.92 : skid ? 1.8 : 1.67; // factor de despacho: 1,67 en seco; mojada lo sube (menos con firme antideslizante)
  const dist = (b) => landingDistance({ wKg, flap, ab: b, paFt: dd.pa, head: headEff, wet, skid, slope });
  const list = AUTOBRAKES.map((b) => ({ ab: b, real: Math.round(dist(b)), req: Math.round(dist(b) * k) }));
  const pick = ab === 'OPT' ? (list.find((r) => r.req <= ldaM * 0.95) || list[list.length - 1]) : list.find((r) => r.ab === ab);
  return { vref, vapp: vref + add, add, flap, flapOpt: !(flapIn && flapIn !== 'OPT'), abOpt: ab === 'OPT', ab: pick.ab, real: pick.real, req: pick.req, fits: pick.req <= ldaM, margin: Math.round(ldaM - pick.req), list, head: wind.head, cross: wind.cross, side: wind.side, pa: Math.round(dd.pa) };
}
