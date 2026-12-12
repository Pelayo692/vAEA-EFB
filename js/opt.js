// Despegue del 737-800 (CFM56-7B26), estilo OPT del Zibo/Boeing. Modelo APROXIMADO para volar con realismo:
// no es certificable ni sustituye al OPT, a SimBrief TLR o al FCOM. Pesos en kg, distancias en m, velocidades en kt.
import { densityAlt, isaTempC, windComponents, runwayHeading } from './calc.js';

export const FLAPS = [1, 5, 10, 15, 25]; // flaps de despegue seleccionables; el óptimo se busca entre 1, 5 y 15
export const THRUST = { TO: { label: 'TO (26K)', f: 1 }, 'TO-1': { label: 'TO-1 (24K)', f: 0.923 }, 'TO-2': { label: 'TO-2 (22K)', f: 0.846 } };

const MTOW_REF = 79015;

/** Código de estado de pista (RWYCC, GRF): 6 seca … 1 mala. tk = factor de distancia de despegue, v1 = kt que baja V1,
 *  ld = factor de distancia de aterrizaje, k = factor de despacho. Valores aproximados. */
export const RWYCC = {
  dry: { code: 6, tk: 1, v1: 0, ld: 1, k: 1.67 },
  wet: { code: 5, tk: 1.12, v1: 4, ld: 1.3, k: 1.92 },
  4: { code: 4, tk: 1.25, v1: 8, ld: 1.5, k: 1.92 },
  3: { code: 3, tk: 1.45, v1: 12, ld: 1.8, k: 1.92 },
  2: { code: 2, tk: 1.7, v1: 16, ld: 2.2, k: 1.92 },
  1: { code: 1, tk: 2, v1: 20, ld: 2.8, k: 1.92 },
};
export const rwycc = (cond) => RWYCC[cond] || RWYCC.dry;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Empuje disponible respecto al nominal de 26K (1 = pleno) a esa temperatura y altitud de presión. */
export function thrustFactor(tempC, paFt) {
  const flat = isaTempC(paFt) + 15; // temperatura hasta la que el motor da el empuje nominal
  const t = tempC > flat ? 1 - 0.0085 * (tempC - flat) : 1;
  return t * (1 - 0.011 * (paFt / 1000));
}

/** Distancia de despegue necesaria (m) con las condiciones dadas. */
export function takeoffDistance({ wKg, flap, paFt, oat, head, cf = 1, thr = 1, slope = 0 }) {
  const flapK = { 1: 1.09, 5: 1, 10: 0.96, 15: 0.93, 25: 0.9 }[flap] ?? 1;
  const isaDev = oat - isaTempC(paFt);
  let d = 2250 * Math.pow(wKg / MTOW_REF, 2.1) * flapK * (1 + 0.075 * (paFt / 1000)) * (1 + 0.004 * Math.max(0, isaDev));
  d *= 1 + (slope >= 0 ? 0.04 : 0.02) * clamp(slope, -2, 2); // cuesta arriba alarga la carrera, abajo la acorta
  d *= 1 + 1.7 * (1 - clamp(thr, 0.5, 1)); // menos empuje, más carrera
  d *= head >= 0 ? 1 - Math.min(0.012 * head, 0.12) : 1 + Math.min(0.03 * -head, 0.3);
  d *= cf; // estado de pista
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
  const { wKg, flap: flapIn, oat, qnh, elevFt, runwayM, cond = 'dry', cg = 26, ac = 'AUTO', ai = 'OFF', slope = 0, thrust = 'OPT', rwy = '', wd = NaN, ws = NaN, mtow = 79015, fcom = null, noAtm = false, cwyM = 0, swyM = 0, toraM = 0 } = i;
  const dd = densityAlt(elevFt, qnh, oat);
  const hdg = runwayHeading(rwy);
  const wind = hdg !== null && Number.isFinite(wd) && Number.isFinite(ws) ? windComponents(wd, ws, hdg) : { head: 0, cross: 0, side: 'R' };
  const headEff = wind.head >= 0 ? wind.head * 0.5 : wind.head * 1.5; // cara al 50 %, cola al 150 %
  const cc = rwycc(cond);
  const pen = 1 - (ac === 'ON' ? 0.006 : 0) - (ai === 'ENG' ? 0.01 : ai === 'ENGWING' ? 0.02 : 0); // aire acondicionado y antihielo restan empuje
  const thrFull = thrustFactor(oat, dd.pa) * pen;
  const packsOff = ac === 'OFF';
  // Pesos límite de campo y ascenso: FPPM de cada derate (26K, 24K, 22K) para todos los flaps; si el archivo es antiguo, FCOM (solo flap 5)
  const limF = fcom?.limitsF || null;
  const lim = limF || (fcom?.limits && fcom.limits.has(cond) ? fcom.limits : null);
  const limOf = (d) => (limF ? fcom.limitsOf?.(d) || limF : lim);
  const hLimF = (f, t, d = 'TO', fm = runwayM) => limOf(d).weight({ cond, flap: f, fieldM: fm, slope, headKt: wind.head, paFt: dd.pa, oat: t, packsOff, ai });
  const flapOk = (f, d = 'TO') => !!lim && (limF ? !!limOf(d)?.has(cond, f) : f === 5);
  const limFullOf = (f, th) => (flapOk(f) ? hLimF(f, oat).min : limitWeight({ flap: f, paFt: dd.pa, oat, head: headEff, cf: cc.tk, slope, thr: th, runwayM }));
  const fcomOf = (d) => (fcom ? fcom.rating({ TO: '26k', 'TO-1': '24k', 'TO-2': '22k' }[d]) : null);
  const fullForced = ['1', '2', '3'].includes(String(cond)); // pista mala: sin empuje reducido
  // ¿Cabe el peso con el flap f, el derate d y la temperatura t (la asumida)? Con límites del FPPM: campo y ascenso de ese derate.
  // Sin ellos: modelo de distancia aproximado y, como referencia, el límite de ascenso de flap 5 para que la temperatura asumida no se dispare.
  const fitsAt = (f, d, t, th) => {
    if (flapOk(f, d)) return wKg <= hLimF(f, t, d).min;
    const dist = takeoffDistance({ ...base, flap: f, wKg, thr: th }) <= runwayM * 0.98;
    return lim ? dist && wKg <= hLimF(5, t, d).climb : dist;
  };
  /** Mejor empuje reducido con el flap f: derate fijo (TO-1/TO-2) y/o temperatura asumida (flex), el que menos %N1 pide y aún cabe. */
  const reduceFor = (f) => {
    if (thrust === 'FULL' || fullForced) return null;
    const options = thrust === 'OPT' ? ['TO-2', 'TO-1', 'TO'] : [thrust];
    const found = [];
    for (const d of options) {
      const fr = THRUST[d].f;
      const E = fcomOf(d);
      const useAtm = !noAtm && !(E && !E.hasAtm); // el 22K del FPPM no trae tablas de temperatura asumida
      const tMax = E && Number.isFinite(E.maxAtm(oat, dd.pa)) ? Math.floor(E.maxAtm(oat, dd.pa)) : 51; // con tablas manda su tabla 1; sin ellas, 51 °C (125 °F) como el OPT
      let best = null;
      for (let t = Math.ceil(oat) + (d === 'TO' ? 1 : 0); useAtm && t <= Math.min(E ? tMax : oat + 60, tMax); t += 1) {
        const th = Math.min(fr, thrustFactor(t, dd.pa)) * pen;
        if (!E && th < 0.75) break;
        if (fitsAt(f, d, t, th)) best = { t, th }; else break;
      }
      if (d !== 'TO' && !best && fitsAt(f, d, oat, Math.min(fr, thrFull))) best = { t: null, th: Math.min(fr, thrFull) };
      if (best) {
        const sel = best.t && best.t > oat ? best.t : null;
        const score = E ? (sel ? E.n1Atm(sel, oat, dd.pa, packsOff) : E.n1Max(oat, dd.pa, packsOff)) : null;
        found.push({ d, sel, th: best.th, nominal: fr, score, f });
      }
    }
    if (!found.length) return null;
    const byN1 = found.every((x) => x.score !== null);
    found.sort((x, y) => (byN1 ? x.score - y.score : x.th - y.th));
    return found[0];
  };
  const base = { paFt: dd.pa, oat, head: headEff, cf: cc.tk, slope };
  let flap;
  let pick = null;
  if (flapIn === 'OPT' || !flapIn) {
    if (lim && limF && limF.has(cond, 5)) {
      // flap óptimo, como el OPT: el que permite el menor empuje (menos %N1); si no cabe con ninguno, el que más peso permite
      const cand = [1, 5, 10, 15, 25].filter((f) => limF.has(cond, f));
      const fits = cand.filter((f) => wKg <= Math.min(limFullOf(f, thrFull), mtow));
      if (fits.length && thrust !== 'FULL' && !fullForced) {
        const rs = fits.map((f) => reduceFor(f));
        const sc = (r) => (r ? (r.score ?? r.th * 100) : Infinity);
        const best = Math.min(...rs.map(sc));
        const top = fits.filter((f, i) => Math.abs(sc(rs[i]) - best) <= 0.05 || (best === Infinity && !rs[i])).map((f) => f);
        flap = top.includes(5) ? 5 : Math.min(...top);
        pick = rs[fits.indexOf(flap)];
      } else if (fits.length) flap = fits.includes(5) ? 5 : Math.min(...fits);
      else flap = cand.map((f) => [f, limFullOf(f, thrFull)]).sort((x, y) => y[1] - x[1])[0][0];
    } else flap = lim && wKg <= hLimF(5, oat).min ? 5 : optimumFlap({ wKg, paFt: dd.pa, oat, head: headEff, cf: cc.tk, thr: thrFull, runwayM, slope });
  } else flap = flapIn;
  const useLim = flapOk(flap);
  let full = takeoffDistance({ ...base, flap, wKg, thr: thrFull });
  const limFull = limFullOf(flap, thrFull);
  const overweight = wKg > Math.min(limFull, mtow);
  let derate = 'TO', sel = null, thr = thrFull, nominal = 1;
  if (!overweight) {
    pick = pick && pick.f === flap ? pick : reduceFor(flap);
    if (pick) { derate = pick.d; sel = pick.sel; thr = pick.th; nominal = pick.nominal; }
  }
  // Longitud de campo necesaria = la pista a la que el peso límite de campo (FPPM) iguala al peso: es la distancia equilibrada (EO-GO = ACCEL-STOP)
  // con el empuje elegido, la temperatura asumida, el viento y la pendiente. Se invierte la gráfica del manual por bisección.
  let tableDist = false;
  if (useLim && flapOk(flap, derate)) {
    const tt = sel ?? oat; const wf = (L) => hLimF(flap, tt, derate, L).field;
    let lo = 600, hi = 6000;
    if (wf(hi) >= wKg) {
      if (wf(lo) >= wKg) hi = lo; else for (let k = 0; k < 28; k += 1) { const mid = (lo + hi) / 2; if (wf(mid) >= wKg) hi = mid; else lo = mid; }
      full = hi; tableDist = true;
    }
  }
  const mode = derate === 'TO' ? (sel ? 'TO' : 'TO') : `R-${derate}`;
  const effThr = thr;
  let n1 = derate === 'TO' && !sel ? n1Full(oat) : n1Full(oat) * Math.pow(Math.min(1, thr / thrFull), 0.5); // N1 reducido: el empuje relativo al pleno de hoy (calibrado con el OPT real)
  const E = fcomOf(derate);
  const spArgs = { wKg, flap, tempC: sel ?? oat, paFt: dd.pa, slope, headKt: wind.head, ...(cond === 'dry' || cond === 'wet' ? { cwyM, swyM, toraM } : {}) };
  const wetTab = !!(E && cond === 'wet' && E.speedsWet); // pista mojada: V1 de las tablas de pista mojada del FPPM
  const fc = E ? (wetTab ? E.speedsWet(spArgs) : E.speeds(spArgs)) : null; // velocidades del FCOM a la temperatura asumida (si la hay)
  // El aviso de "fuera de tablas" mira la temperatura real: la asumida sale de la propia tabla 1 y la de velocidades tiene huecos justo ahi (70 C a 2000 ft)
  const fcFlags = fc && sel != null ? { ...fc.flags, outOfTable: (wetTab ? E.speedsWet : E.speeds)({ ...spArgs, tempC: oat }).flags.outOfTable } : fc?.flags;
  if (E) n1 = sel ? E.n1Atm(sel, oat, dd.pa, packsOff) : E.n1Max(oat, dd.pa, packsOff);

  // Velocidades: calibradas con el OPT real del 737-800 (66 400 kg, flap 5 → 145/146/149; 77 500 kg → 151/153/157)
  const k = (wKg - 66400) / 11100;
  let v2 = Math.round(clamp(149 + 8 * k + ({ 1: 4, 5: 0, 10: -4, 15: -7, 25: -11 }[flap] ?? 0), 118, 175));
  let vr = v2 - Math.round(clamp(3 + k, 3, 5)) - (flap >= 15 ? 1 : 0);
  let v1 = vr - Math.round(clamp(1 + k, 1, 3));
  v1 -= cc.v1;
  v1 = Math.round(clamp(v1, 105, vr));
  let trim = Math.round(clamp(6.9 - (cg - 14) * 0.1167 - ({ 10: 0.15, 15: 0.3, 25: 0.5 }[flap] ?? 0), 2.5, 8.5) * 2) / 2;
  if (fc) { // FCOM: V1/VR/V2 y trim de las tablas; en pista no seca, V1 baja lo que dice el estado de pista sin bajar de V1(MCG)
    vr = fc.vr; v2 = Math.max(fc.v2, fc.vr + 1); /* el FMC del Zibo no acepta V2 = VR: al menos 1 kt más */ v1 = Math.min(fc.vr, Math.max(fc.mcg, fc.v1 - (wetTab ? 0 : cc.v1)));
    trim = Math.round(E.trim(wKg, flap, cg) * 10) / 10;
  }
  return {
    v1, vr, v2, fcom: !!fc, fcomLimits: useLim, fcomFlags: fc ? { ...fcFlags, ...(useLim ? hLimF(flap, sel ?? oat, derate).flags : {}) } : null, fullForced, flap, flapOpt: !(flapIn && flapIn !== 'OPT'), thrustOpt: thrust === 'OPT', trim, cg, mode, derate, sel, n1: Math.round(n1 * 10) / 10, n1Full: Math.round(n1Full(oat) * 10) / 10,
    reqM: Math.round(full), tableDist, margin: Math.round(runwayM - full), limitKg: Math.round(limFull), overweight,
    head: wind.head, cross: wind.cross, side: wind.side, pa: Math.round(dd.pa), isaDev: Math.round(dd.dev),
    accelFt: Math.round((elevFt + 800) / 10) * 10, toraM: Math.round(runwayM), headEff: Math.round(headEff),
  };
}

/** Vref40 aproximada con el peso de aterrizaje. */
export const vref40 = (wKg) => Math.round(139 + 0.00117 * (wKg - 66400)); // calibrada con el OPT real (66 400 kg → 139; 77 500 kg → 152)

// ───────────── Aterrizaje (aproximado, 737-800) ─────────────
export const AUTOBRAKES = ['1', '2', '3', 'MAX'];
const LDG_BASE = { MANUAL: 930, 1: 2050, 2: 1780, 3: 1500, MAX: 1180 }; // m, MLW 65 300 kg, flap 30, nivel del mar, pista seca (MANUAL ≈ MAX × 900/1145, del FPPM)

/** Distancia real de aterrizaje (m, de los 50 ft a parada) con el autofreno dado. */
export function landingDistance({ wKg, flap = 30, ab = '3', paFt = 0, head = 0, cf = 1, slope = 0 }) {
  let d = LDG_BASE[ab] * Math.pow(wKg / 65300, 1.6) * (flap === 40 ? 0.95 : flap === 15 ? 1.12 : 1) * (1 + 0.04 * (paFt / 1000));
  d *= head >= 0 ? 1 - Math.min(0.012 * head, 0.12) : 1 + Math.min(0.03 * -head, 0.3);
  d *= 1 - (slope >= 0 ? 0.02 : 0.04) * clamp(slope, -2, 2); // cuesta abajo alarga el aterrizaje
  return d * cf;
}

/** Tiempo de enfriado de frenos (min, en tierra y en vuelo) para un autofreno. APROXIMADO: el archivo de tablas
 *  del FCOM no trae la tabla de enfriado de frenos, así que se estima desde la energía que absorben los frenos
 *  en la toma: E = ½·m·Vapp², repartida entre los 4 frenos según el autofreno (a más frenada, más energía se
 *  llevan los frenos; con autofreno bajo, el resto lo hacen aerodinámica y reversas). Por debajo de ~20 MJ por
 *  freno no hace falta esperar; por encima, ~1,5 min por MJ extra (algo más con calor). En vuelo el aire enfría
 *  más rápido (~60 % del tiempo en tierra). No es la tabla oficial: úsese con margen. */
const COOL_SHARE = { MANUAL: 0.55, MAX: 0.5, 3: 0.42, 2: 0.33, 1: 0.25 };
export function brakeCooling({ wKg, vappKt, ab, oatC = 15 }) {
  const v = vappKt * 0.514444; // kt → m/s
  const ePerBrake = (0.5 * wKg * v * v * (COOL_SHARE[ab] ?? 0.4)) / 4 / 1e6; // MJ por freno
  const ground = Math.max(0, Math.round((ePerBrake - 20) * 1.5 + Math.max(0, oatC - 15) * 0.3));
  return { ground, inflight: Math.round(ground * 0.6) };
}

/** Orden de la tabla del OPT: de más a menos frenada (MAX MANUAL es la más corta). */
export const LDG_ORDER = ['MANUAL', '1', '2', '3', 'MAX'];

export function computeLanding(i) {
  const { wKg, flap: flapIn = 'OPT', qnh, elevFt, ldaM, oat = 15, cond = 'dry', rwy = '', wd = NaN, ws = NaN, wg = NaN, ab = 'OPT', enroute = false, slope = 0, fcom = null, vrefAdd = 5, rev, brakes = 4, cat = 'MANUAL', nnc = null, macgReq = null, ac = 'AUTO', ai = 'OFF' } = i;
  const cc = rwycc(cond);
  const dd = densityAlt(elevFt, qnh, oat);
  const hdg = runwayHeading(rwy);
  const wind = hdg !== null && Number.isFinite(wd) && Number.isFinite(ws) ? windComponents(wd, ws, hdg) : { head: 0, cross: 0, side: 'R' };
  const headEff = wind.head >= 0 ? wind.head * 0.5 : wind.head * 1.5; // viento factorizado de despacho: cara al 50 %, cola al 150 %
  const pa0 = dd.pa;
  const L = fcom?.landing || null; // tablas del FPPM; sin ellas, modelo aproximado
  const gust = Number.isFinite(wg) && Number.isFinite(ws) && wg > ws ? wg - ws : 0;
  const add = Math.round(clamp(Math.max(0, wind.head) / 2 + gust, 5, 15)); // corrección de viento: media del viento de cara + ráfaga, entera
  const k = enroute ? 1.15 : cc.k; // factor de despacho aproximado (solo sin tablas)
  const devC = (Number.isFinite(oat) ? oat : 15) - isaTempC(pa0);
  const vrefTot = vrefAdd + add; // velocidad por encima de la Vref de tabla: lo que pone el piloto + la corrección de viento
  // Distancia real (tablas: viento real y velocidad de aproximación VREF + corrección) y distancia requerida
  const nncCfg = nnc && fcom?.nnc ? fcom.nnc.get(nnc) : null;
  const dist = (b, f, headKt) => (nncCfg
    ? fcom.nnc.distance(nnc, { ab: b, cond, wKg, paFt: pa0, headKt, slope, devC, vrefAdd: vrefTot, rev })
    : L
      ? L.distance({ flap: f, ab: b, cond, wKg, paFt: pa0, headKt, slope, devC, vrefAdd: vrefTot, rev })
      : landingDistance({ wKg, flap: f, ab: b, paFt: pa0, head: headKt >= 0 ? headKt * 0.5 : headKt * 1.5, cf: cc.ld, slope }));
  const reqOf = (b, f) => {
    if (nncCfg) { const d = dist(b, f, headEff); return enroute ? dist(b, f, wind.head) * 1.15 : cond === 'dry' ? d * 1.67 : Math.max(d * 1.15, dist(b, f, headEff) * 1.92); }
    if (!L) return landingDistance({ wKg, flap: f, ab: b, paFt: pa0, head: headEff, cf: cc.ld, slope }) * k;
    if (enroute) return dist(b, f, wind.head) * 1.15; // evaluación en vuelo: distancia real + 15 %
    const fact = L.distance({ flap: f, ab: b, cond, wKg, paFt: pa0, headKt: headEff, slope, devC, vrefAdd: vrefTot, rev });
    if (cond === 'dry') return fact * 1.67;
    // despacho en pista no seca: lo que pide la tabla de ese estado +15 %, y como mínimo la distancia seca ×1,67×1,15
    const dry = L.distance({ flap: f, ab: b, cond: 'dry', wKg, paFt: pa0, headKt: headEff, slope, devC, vrefAdd: vrefTot, rev });
    return Math.max(fact * 1.15, dry * 1.92);
  };
  // CAT III autoland (FPPM): la LDA efectiva se divide por 1,15 (frenada media o mejor) o 1,3
  const ldaEff = cat === 'CAT3' && !enroute ? ldaM / (['dry', 'good', 'medium', '6', '5', '4', '3'].includes(cond) ? 1.15 : 1.3) : ldaM;
  const fitsAt = (f) => LDG_ORDER.some((b) => reqOf(b, f) <= ldaEff * 0.95);
  const flap = nncCfg ? (nncCfg.flap || nncCfg.vrefBase || 30) : flapIn === 'OPT' || !flapIn ? (fitsAt(30) ? 30 : 40) : flapIn;
  const v40 = vref40(wKg), vrefTab = fcom?.vref?.(flap, wKg) ?? ({ 15: v40 + 15, 30: v40 + 5, 40: v40 }[flap] ?? v40 + 5);
  const vref = (nncCfg ? (fcom?.vref?.(nncCfg.vrefBase || flap, wKg) ?? vrefTab) + (nncCfg.vrefAdd || 0) : vrefTab) + Math.max(5, vrefAdd); // VREF ADD: 5 por defecto y mínimo 5
  const placard = { 15: 200, 30: 175, 40: 162 }[flap] ?? 175;
  const vapp = nncCfg && !nncCfg.flap ? vref + add : Math.min(vref + add, placard - 5); // VAPP: corrección de viento, sin pasar de Vref+15 ni de placard-5
  const order = nncCfg ? LDG_ORDER.filter((b) => dist(b, flap, wind.head) !== null) : LDG_ORDER;
  const list = order.map((b) => ({ ab: b, real: Math.round(dist(b, flap, wind.head)), req: Math.round(reqOf(b, flap)), cool: fcom?.cooling ? fcom.cooling({ wKg, oatC: oat, paFt: pa0, speedKt: vref - (wind.head >= 0 ? wind.head / 2 : wind.head * 1.5), ab: b, rev: true, brakes }) : brakeCooling({ wKg, vappKt: vapp, ab: b, oatC: oat }) }));
  // Recomendado: la frenada más suave que cabe (de menos a más: 1, 2, 3, MAX, MANUAL); si ninguna cabe, MAX MANUAL
  const pick = ab !== 'OPT' ? (list.find((r) => r.ab === ab) || list[0])
    : (['1', '2', '3', 'MAX', 'MANUAL'].map((b) => list.find((r) => r.ab === b)).filter(Boolean).find((r) => r.req <= ldaEff * 0.95) || list[0]);
  return { flapLabel: nncCfg ? (nncCfg.flap ? String(nncCfg.flap) : 'UP') : String(flap), nncName: nncCfg?.name || null,
    vref, vrefTab, vrefAdd: Math.max(5, vrefAdd), vapp, add: vapp - vref, flap, flapOpt: !(flapIn && flapIn !== 'OPT'), abOpt: ab === 'OPT', ab: pick.ab, real: pick.real, req: pick.req, fits: pick.req <= ldaEff, margin: Math.round(ldaEff - pick.req), ldaEff: Math.round(ldaEff), list, head: wind.head, tables: !!L,
cross: wind.cross, side: wind.side, pa: Math.round(dd.pa),
    macg: fcom?.macg ? (() => { const g = fcom.macg({ wKg, oatC: oat, paFt: pa0 }) + (ac === 'OFF' ? 0.2 : 0) - (ai === 'ENG' ? 0.1 : ai === 'ENGWING' ? 0.3 : 0);
      let maxW = null; for (let w = 80000; w >= 40000; w -= 250) { if (fcom.macg({ wKg: w, oatC: oat, paFt: pa0 }) + (ac === 'OFF' ? 0.2 : 0) - (ai === 'ENG' ? 0.1 : ai === 'ENGWING' ? 0.3 : 0) >= (macgReq || 2.5)) { maxW = w; break; } }
      return { grad: Math.round(g * 10) / 10, req: macgReq, ok: macgReq ? g >= macgReq : null, maxW }; })() : null };
}
