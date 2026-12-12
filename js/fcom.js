// Motor de despegue con las tablas del FCOM (velocidades, trim, N1 y temperatura asumida).
// Aquí solo está el cálculo; los números (las tablas) los carga cada piloto en su navegador (perfdb.js) y no se publican con la EFB.
// Método del FCOM: interpolación lineal entre filas de la tabla; las celdas vacías significan «fuera de tabla» (se fija al último valor y se avisa).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Interpola y(x) sobre puntos con xs ascendente. Fuera de rango se fija al extremo. */
function lerp1(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let i = 0; while (x > xs[i + 1]) i += 1;
  return ys[i] + ((x - xs[i]) / (xs[i + 1] - xs[i])) * (ys[i + 1] - ys[i]);
}

/** Valor de una fila con huecos (null) a la derecha según la altitud de presión (en miles de pies). */
function rowAtPa(paAxis, row, paK, flags) {
  const last = row.reduce((m, v, i) => (v === null ? m : i), 0);
  if (paK > paAxis[last] + 0.5) { if (flags) flags.outOfTable = true; return row[last]; } // hasta 500 ft de margen: se usa el valor del borde sin avisar
  return lerp1(paAxis.slice(0, last + 1), row.slice(0, last + 1), paK);
}

/** Tabla temperatura (filas de mayor a menor) × altitud de presión. Solo evalúa las dos filas que rodean la temperatura. */
function tempPa(table, paAxis, tempC, paFt, flags) {
  const asc = [...table.temps].reverse();
  if (tempC > asc[asc.length - 1]) flags.outOfTable = true;
  const t = clamp(tempC, asc[0], asc[asc.length - 1]);
  let i = 0; while (i < asc.length - 2 && t > asc[i + 1]) i += 1;
  const f = (tt) => rowAtPa(paAxis, table.rows[String(tt)], paFt / 1000, flags);
  const a = f(asc[i]); const b = f(asc[i + 1]);
  return a + ((t - asc[i]) / (asc[i + 1] - asc[i])) * (b - a);
}

/** Tabla fila (temperatura/OAT) × columna (altitud de presión…), con huecos a la derecha. */
function grid(rows, colAxis, rowVal, colVal) {
  const rk = Object.keys(rows).map(Number).sort((a, b) => a - b);
  const colAt = (key) => {
    const r = rows[String(key)]; const n = r.reduce((m, v, i) => (v === null ? m : i), 0);
    return lerp1(colAxis.slice(0, n + 1), r.slice(0, n + 1), colVal);
  };
  return lerp1(rk, rk.map(colAt), rowVal);
}

function makeRating({ speeds: sp0, speedsWet: spW, trim: tr, n1atm: t }) {
  const atmOk = !!(t.atmMaxTemp && t.atmN1 && t.atmAdj);

  function base(sp, wKg, flap, flags) {
    const tab = sp.speeds[String(flap)];
    const ws = Object.keys(tab).map(Number).sort((x, y) => x - y);
    if (wKg / 1000 < ws[0] || wKg / 1000 > ws[ws.length - 1]) flags.weightOutOfTable = true;
    const w = clamp(wKg / 1000, ws[0], ws[ws.length - 1]);
    return [0, 1, 2].map((j) => lerp1(ws, ws.map((x) => tab[String(x)][j]), w));
  }
  /** Ajuste de V1 por pendiente (%) o viento (kt, + cara / − cola), según el peso. */
  function v1Adj(sp, kind, wKg, x) {
    const tb = sp[kind]; const axis = kind === 'slope' ? tb.slopes : tb.winds;
    const ws = [...tb.weights].sort((a, b) => a - b);
    return lerp1(ws, ws.map((w) => lerp1(axis, tb.rows[String(w)], x)), clamp(wKg / 1000, ws[0], ws[ws.length - 1]));
  }

  /** V1/VR/V2 con las tablas sp. tempC = temperatura de las tablas (la asumida si hay ATM). headKt: + cara / − cola. */
  /** Tabla de ajuste de V1 (filas por V1 normal, columnas por x) con interpolación en las dos direcciones. */
  function v1Table(tb, v, x) {
    const vs = Object.keys(tb.rows).map(Number).sort((a, b) => a - b);
    const cols = tb.x.map((c, i) => [c, i]).sort((a, b) => a[0] - b[0]);
    const row = (k) => lerp1(cols.map((c) => c[0]), cols.map((c) => tb.rows[String(k)][c[1]]), x);
    return lerp1(vs, vs.map(row), v);
  }
  /** Ajuste de V1 por clearway y stopway (pista seca: clearway − stopway, con el tope de clearway según la pista) o solo stopway (mojada). */
  function v1Way(sp, v, cwyM, swyM, toraM) {
    if (sp.cws && sp.cws.maxCwy && (cwyM > 0 || swyM > 0)) {
      const mx = lerp1(sp.cws.maxCwy.field, sp.cws.maxCwy.cwy, toraM || 2400);
      return v1Table(sp.cws, v, Math.min(cwyM, mx) - swyM);
    }
    if (sp.sws && swyM > 0) return v1Table(sp.sws, v, Math.min(swyM, 300));
    return 0;
  }
  function speedsOf(sp, { wKg, flap, tempC, paFt, slope = 0, headKt = 0, cwyM = 0, swyM = 0, toraM = 0 }) {
    const flags = {};
    const [b1, br, b2] = base(sp, wKg, flap, flags);
    const adj = (k) => tempPa({ temps: sp.adj.temps, rows: sp.adj[k] }, sp.adj.pa, tempC, paFt, flags);
    const [d1, dr, d2] = [adj('v1'), adj('vr'), adj('v2')];
    const ds = v1Adj(sp, 'slope', wKg, slope), dw = v1Adj(sp, 'wind', wKg, headKt);
    const vr = Math.round(br + dr), v2 = Math.round(b2 + d2);
    let v1 = Math.round(b1 + d1 + ds + dw);
    v1 += Math.round(v1Way(sp, v1, cwyM, swyM, toraM)); // clearway / stopway
    const mcg = Math.round(tempPa({ temps: sp0.mcg.temps, rows: sp0.mcg.rows }, sp0.mcg.pa.map((p) => p / 1000), tempC, paFt, flags));
    if (v1 < mcg) { v1 = mcg; flags.v1RaisedToMcg = true; }
    if (v1 > vr) v1 = vr; // V1 no puede pasar de VR
    return { v1, vr, v2, mcg, flags };
  }
  const speeds = (a) => speedsOf(sp0, a);
  /** Pista mojada: V1 de las tablas de pista mojada del FPPM (VR y V2 no cambian); null si el archivo no las trae. */
  const speedsWet = spW ? (a) => speedsOf(spW, a) : null;

  /** Trim del estabilizador (unidades) por peso, flap y CG (% MAC). */
  function trim(wKg, flap, cg) {
    const b = tr.blocks[flap <= 5 ? 'f1_5' : 'f10_15_25'];
    const ws = Object.keys(b.rows).map(Number).sort((a, c) => a - c);
    return lerp1(ws, ws.map((w) => lerp1(b.cg, b.rows[String(w)], cg)), clamp(wKg / 1000, ws[0], ws[ws.length - 1]));
  }
  /** %N1 de despegue con empuje pleno de este rating, por OAT y altitud de presión. Sin aire acondicionado (packs off) se suma el ajuste de la tabla. */
  const n1Max = (oat, paFt, packsOff = false) => grid(t.n1.rows, t.n1.pa, oat, paFt) + (packsOff ? lerp1(t.n1.pa, t.n1.packsOff, paFt) : 0);
  /** Temperatura asumida máxima (tabla 1: 25 % de reducción de empuje) por OAT y altitud de presión. */
  const maxAtm = (oat, paFt) => (atmOk ? grid(t.atmMaxTemp.rows, t.atmMaxTemp.pa, oat, paFt) : NaN);
  /** Tabla 3: ajuste de %N1 según (temperatura asumida − OAT) y OAT. */
  function atmAdj(diff, oat) {
    const rows = t.atmAdj.rows; const ds = Object.keys(rows).map(Number).sort((a, b) => a - b);
    const at = (d) => {
      const r = rows[String(d)]; const idx = r.map((v, i) => (v === null ? null : i)).filter((i) => i !== null);
      return lerp1(idx.map((i) => t.atmAdj.oat[i]), idx.map((i) => r[i]), oat);
    };
    return lerp1(ds, ds.map(at), diff);
  }
  /** %N1 con temperatura asumida: tabla 2 a la temperatura asumida menos el ajuste de la tabla 3 (y +1,0 sin aire acondicionado). */
  const n1Atm = (atmT, oat, paFt, packsOff = false) => !atmOk ? n1Max(oat, paFt, packsOff) : grid(t.atmN1.rows, t.atmN1.pa, atmT, paFt) - atmAdj(atmT - oat, oat) + (packsOff ? 1.0 : 0);

  return { speeds, speedsWet, trim, n1Max, maxAtm, n1Atm, hasAtm: atmOk };
}

/** Pesos límite de despegue (FCOM PD.10, flap 5): peso de campo (con pendiente y viento) y peso de ascenso, por OAT y altitud de presión. */
function makeLimits(L) {
  const rowsAxis = (rows) => Object.keys(rows).map(Number).sort((a, b) => a - b);
  /** Longitud de campo corregida por pendiente (%) y viento (kt, + cara / − cola). */
  function corrected(cond, fieldM, slope, headKt, flags) {
    const c = L[cond].corr;
    const bil = (rows, axis, fl, x) => {
      const ks = rowsAxis(rows);
      if (fl < ks[0] || fl > ks[ks.length - 1]) flags.fieldOutOfTable = true;
      const f = clamp(fl, ks[0], ks[ks.length - 1]);
      return lerp1(ks, ks.map((k) => lerp1(axis, rows[String(k)], x)), f);
    };
    return bil(c.wind, c.winds, bil(c.slope, c.slopes, fieldM, slope), headKt);
  }
  /**
   * @param cond 'dry'|'wet'  @param fieldM pista disponible (m)  @param slope %  @param headKt viento de cara (+) / cola (−)
   * @param oat temperatura (la asumida con ATM)  @param packsOff aire acondicionado apagado  @param ai '' | 'ENG' | 'ENGWING'
   * @returns pesos en kg: { field, climb, min }
   */
  function weight({ cond = 'dry', fieldM, slope = 0, headKt = 0, paFt, oat, packsOff = false, ai = 'OFF' }) {
    const flags = {};
    const T = L[cond]; const fl = corrected(cond, fieldM, slope, headKt, flags);
    if (oat > Math.max(...Object.values(T.blocks).map((b) => b.oat[b.oat.length - 1]))) flags.hotOutOfTable = true;
    const at = (pa) => {
      const b = T.blocks[String(pa)]; const o = clamp(oat, b.oat[0], b.oat[b.oat.length - 1]);
      const ks = rowsAxis(b.field); const f = clamp(fl, ks[0], ks[ks.length - 1]);
      return [lerp1(ks, ks.map((k) => lerp1(b.oat, b.field[String(k)], o)), f), lerp1(b.oat, b.climb, o)];
    };
    const pas = T.pa; const pa = clamp(paFt, pas[0], pas[pas.length - 1]);
    if (paFt > pas[pas.length - 1]) flags.paOutOfTable = true;
    const v = pas.map(at);
    let field = lerp1(pas, v.map((x) => x[0]), pa) * 1000, climb = lerp1(pas, v.map((x) => x[1]), pa) * 1000;
    const a = T.adj;
    if (packsOff) { field += a.packsOff[0]; climb += a.packsOff[1]; }
    if (ai === 'ENG') { field += a.engAi[0]; climb += a.engAi[1]; } else if (ai === 'ENGWING') { field += a.engWingAi[0]; climb += a.engWingAi[1]; }
    return { field, climb, min: Math.min(field, climb), flags };
  }
  return { weight, has: (cond) => !!L[cond] };
}

/** Distancias de aterrizaje de configuración normal (tablas numéricas del FPPM): referencia a 60 000 kg, nivel del mar, ISA, sin viento
 *  ni pendiente, más ajustes lineales por peso, altitud, viento, pendiente, temperatura, velocidad y reversas. Distancia desde 50 ft. */
function makeLanding(L, strict = false) {
  const T = L.tables, REF = L.refKg || 60000;
  const row = (flap, blk, ab) => { const b = T[String(flap)]?.[blk]; return b ? (b[ab] || (ab === '1' && !strict ? b['2'] : null)) : null; };
  const BLK = { dry: ['dry'], wet: ['good'], 4: ['good', 'medium'], 3: ['medium'], 2: ['medium', 'poor'], 1: ['poor'] };
  function one(r, { wKg, paFt, headKt, slope, devC, vrefAdd, rev }) {
    let d = r.ref;
    const dw = (wKg - REF) / 5000; d += dw >= 0 ? dw * r.w[0] : -dw * r.w[1];
    const std = Math.min(Math.max(paFt, 0), 8000) / 1000, high = Math.max(paFt - 8000, 0) / 1000;
    d += std * r.alt[0] + high * r.alt[1];
    d += headKt >= 0 ? (headKt / 10) * r.head : (-headKt / 10) * r.tail;
    d += slope >= 0 ? slope * r.up : -slope * r.down; // pendiente positiva = cuesta arriba
    d += devC >= 0 ? (devC / 10) * r.tA : (-devC / 10) * r.tB;
    d += (Math.max(vrefAdd, 0) / 10) * (r.vref || 0);
    if (rev === 1) d += r.rev1; else if (rev === 0) d += r.rev0;
    return d;
  }
  /** cond: 'dry' | 'wet'(5) | 4 | 3 | 2 | 1; ab: '1' | '2' | '3' | 'MAX'; rev: undefined = ambas reversas */
  function distance({ flap, ab, cond = 'dry', wKg, paFt = 0, headKt = 0, slope = 0, devC = 0, vrefAdd = 0, rev }) {
    const key = ab === 'MAX' ? 'MAX' : String(ab);
    const rows = (BLK[cond] || BLK.dry).map((b) => row(flap, b, key));
    if (rows.some((r) => !r)) return null;
    const v = rows.map((r) => one(r, { wKg, paFt, headKt, slope, devC, vrefAdd, rev }));
    return v.reduce((a, b) => a + b, 0) / v.length; // 4 y 2: media de los dos estados vecinos
  }
  return { distance, flaps: Object.keys(T).map(Number) };
}


/** Distancias non-normal del QRH: una tabla por configuración, mismo formato que las normales. */
function makeNnc(N) {
  if (!N?.configs?.length) return null;
  const byId = {};
  for (const c of N.configs) byId[c.id] = { ...c, engine: makeLanding({ refKg: N.refKg || 65000, tables: { 15: c.tables } }, true) };
  return {
    configs: N.configs.map(({ id, name, flap, vrefBase, vrefAdd, autobrakeInoperative }) => ({ id, name, flap, vrefBase, vrefAdd, autobrakeInoperative })),
    get: (id) => byId[id] || null,
    distance: (id, a) => byId[id]?.engine.distance({ flap: 15, ...a }) ?? null,
  };
}


/** Gradiente bruto de frustrada (FPPM 1.4.9 digitalizado): peso/OAT/altitud de presión → %. */
function makeMacg(M) {
  if (!M?.grad) return null;
  return ({ wKg, oatC = 15, paFt = 0 }) => {
    const at = (wi, oi) => lerp1(M.pas, M.grad[wi][oi], paFt);
    const byOat = (wi) => lerp1(M.oats, M.oats.map((_, oi) => at(wi, oi)), oatC);
    return lerp1(M.weights, M.weights.map((_, wi) => byOat(wi)), wKg / 1000);
  };
}

/** bundle = { ratings: { '26k': { speeds, trim, n1atm }, '24k': {…}, '27k': {…} } } → { rating(nombre) } */

/** Enfriado de frenos del QRH: energía de referencia, ajuste por evento y tiempo (categoría C). */
function makeCooling(C) {
  if (!C?.ref) return null;
  return ({ wKg, oatC = 15, paFt = 0, speedKt, ab, rev = true, brakes = 4 }) => {
    const at = (wi, oi, si) => lerp1(C.pas, C.ref[wi][oi].slice(si * 3, si * 3 + 3), paFt);
    const bySpeed = (wi, oi) => lerp1(C.speeds, C.speeds.map((_, si) => at(wi, oi, si)), speedKt);
    const byOat = (wi) => lerp1(C.oats, C.oats.map((_, oi) => bySpeed(wi, oi)), oatC);
    const refE = lerp1(C.weights, C.weights.map((_, wi) => byOat(wi)), wKg / 1000);
    const adj = (rev ? C.adjRev : C.adjNoRev)[ab] || (rev ? C.adjRev : C.adjNoRev).MANUAL;
    const energy = lerp1(C.adjRef, adj, refE) * (4 / Math.max(1, brakes));
    return {
      energy: Math.round(energy * 10) / 10,
      ground: Math.round(lerp1(C.timeEnergy, C.timeGround, energy)),
      inflight: Math.round(lerp1(C.timeEnergy, C.timeInflight, energy)),
      caution: energy > 32,
    };
  };
}

export function makeFcom(bundle) {
  const cache = {};
  const limits = bundle.limits ? makeLimits(bundle.limits) : null;
  const landing = bundle.landing?.tables ? makeLanding(bundle.landing) : null;
  const cooling = makeCooling(bundle.cooling);
  const nnc = makeNnc(bundle.nnc);
  const macg = makeMacg(bundle.macg);
  // Pesos límite de despegue por flap (gráficos del FPPM): 26K (TO), 24K (TO-1) y 22K (TO-2)
  const mkF = (src) => {
    const byFlap = {};
    for (const [f, L] of Object.entries(src?.flaps || {})) byFlap[f] = makeLimits(L);
    return Object.keys(byFlap).length ? {
      flaps: Object.keys(byFlap).map(Number),
      has: (cond, flap = 5) => !!byFlap[String(flap)]?.has(cond),
      weight: (a) => byFlap[String(a.flap ?? 5)].weight(a),
    } : null;
  };
  const limitsF = mkF(bundle.limitsFlaps);
  const byRating = { TO: limitsF, 'TO-1': mkF(bundle.limitsFlaps24), 'TO-2': mkF(bundle.limitsFlaps22) };
  const vr = bundle.vref;
  /** VREF (kt) por flap (15, 30, 40) y peso (kg), de la tabla del QRH; null si el archivo no la trae. */
  const vref = vr ? (flap, wKg) => { const a = vr.flaps[String(flap)]; return a ? Math.round(lerp1(vr.weights, a, wKg / 1000)) : null; } : null;
  return {
    vref,
    /** Límites de despegue de todos los flaps (FPPM 26K) o null si el archivo no los trae. */
    limitsF,
    /** Límites del derate ('TO' 26K, 'TO-1' 24K, 'TO-2' 22K) o null si el archivo no los trae. */
    limitsOf: (d) => byRating[d] || null,
    /** Distancias de aterrizaje del FPPM o null si el archivo no las trae. */
    landing,
    /** Enfriado de frenos del QRH o null si el archivo no trae las tablas. */
    cooling,
    /** Configuraciones non-normal del QRH o null si el archivo no las trae. */
    nnc,
    /** Gradiente de frustrada o null si el archivo no lo trae. */
    macg,
    ratings: Object.keys(bundle.ratings || {}),
    /** Pesos límite de campo y ascenso (solo flap 5, tablas del 27K) o null si el archivo no las trae. */
    limits,
    /** Motor de un rating ('26k' | '24k' | '27k') o null si no hay tablas. */
    rating(name) {
      if (!name || !bundle.ratings?.[name]) return null;
      return (cache[name] ||= makeRating(bundle.ratings[name]));
    },
  };
}
