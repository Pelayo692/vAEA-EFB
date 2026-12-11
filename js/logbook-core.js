// Logbook: cálculos puros (sin DOM) sobre la lista de vuelos del piloto. La vista los dibuja; los tests los comprueban.
import { countryOf } from './countries.js';

export const BUTTER = 150;   // ft/min: aterrizaje «mantequilla» (dorado)
export const SOFT = 200;     // suave (el mismo límite que el perfil)
export const FIRM = 400;     // por encima: aterrizaje duro

/** 'butter' | 'good' | 'ok' | 'hard' | null según la tasa de descenso (ft/min, con signo o sin él). */
export function landingClass(fpm) {
  if (fpm === null || fpm === undefined || !Number.isFinite(Number(fpm))) return null;
  const a = Math.abs(Number(fpm));
  if (a === 0) return null;
  return a <= BUTTER ? 'butter' : a <= SOFT ? 'good' : a <= FIRM ? 'ok' : 'hard';
}

const rad = (d) => (d * Math.PI) / 180;
/** Distancia ortodrómica en millas náuticas entre dos [lat, lon]. */
export function gcNm(a, b) {
  if (!a || !b) return 0;
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Proyección Natural Earth (la misma con la que se generó js/world.js): [lat, lon] → [x, y] en unidades del mapa. */
export function project(lat, lon) {
  const l = rad(lon), f = rad(lat), f2 = f * f, f4 = f2 * f2;
  return [160 * l * (0.8707 - 0.131979 * f2 + f4 * (-0.013791 + f4 * (0.003971 * f2 - 0.001529 * f4))),
    -160 * f * (1.007226 + f2 * (0.015085 + f4 * (-0.044475 + 0.028874 * f2 - 0.005916 * f4)))];
}

const DAY = 86400000;
/** Lunes 00:00 (hora local) de la semana de `ms`. */
export function weekStart(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/**
 * Resumen del logbook.
 * flights: [{ id, dep, arr, callsign, flight, when, minutes, distance, points, score, landing, status, reg, type }]
 * opts: { va: { ICAO: {iata, name} }, pos: { ICAO: [lat, lon] }, now }
 */
export function summarize(flights, { va = {}, pos = {}, now = Date.now() } = {}) {
  const sorted = [...(flights || [])].sort((a, b) => b.when - a.when);
  const chrono = [...sorted].reverse();
  const visited = new Set();
  const stamps = new Map();   // icao → { icao, touches, first, last }
  const touch = (icao, when) => {
    if (!icao) return;
    const s = stamps.get(icao) || { icao, touches: 0, first: when, last: when };
    s.touches++; s.first = Math.min(s.first, when); s.last = Math.max(s.last, when);
    stamps.set(icao, s);
  };
  const isNewById = new Map();
  for (const f of chrono) {
    if (f.status !== 'accepted') continue;
    const wasNew = !!f.arr && !visited.has(f.arr);
    isNewById.set(f.id, wasNew);
    if (f.dep) visited.add(f.dep);
    if (f.arr) visited.add(f.arr);
    touch(f.dep, f.when); touch(f.arr, f.when);
  }

  const list = sorted.map((f) => {
    const gc = gcNm(pos[f.dep], pos[f.arr]);
    let dist = f.distance > 0 ? f.distance : gc;
    if (gc && (dist < gc * 0.5 || dist > gc * 3)) dist = gc;   // por si la distancia del PIREP viene en otra unidad
    return { ...f, distNm: Math.round(dist), cls: landingClass(f.landing), ok: f.status === 'accepted', isNew: !!isNewById.get(f.id) };
  });
  const acc = list.filter((f) => f.ok);

  const minutes = acc.reduce((s, f) => s + f.minutes, 0);
  const distNm = acc.reduce((s, f) => s + f.distNm, 0);
  const points = acc.reduce((s, f) => s + f.points, 0);

  const withLanding = acc.filter((f) => f.cls);
  const bestLanding = withLanding.reduce((b, f) => (!b || Math.abs(f.landing) < Math.abs(b.landing) ? f : b), null);
  const avgLanding = withLanding.length ? Math.round(withLanding.reduce((s, f) => s + Math.abs(f.landing), 0) / withLanding.length) : null;
  const butter = withLanding.filter((f) => f.cls === 'butter').length;
  const longest = acc.reduce((b, f) => (!b || f.minutes > b.minutes ? f : b), null);
  const farthest = acc.reduce((b, f) => (!b || f.distNm > b.distNm ? f : b), null);
  const bestScore = acc.reduce((b, f) => (f.score > 0 && (!b || f.score > b.score) ? f : b), null);

  // racha de aterrizajes suaves (≤ SOFT ft/min), la actual (desde el último vuelo) y la mejor de siempre
  let current = 0, best = 0, run = 0, counting = true;
  for (const f of withLanding) {   // más reciente primero
    if (Math.abs(f.landing) <= SOFT) { run++; best = Math.max(best, run); if (counting) current = run; } else { run = 0; counting = false; }
  }

  // rutas más repetidas (en los dos sentidos) y aeropuerto base (el de más salidas)
  const routes = new Map(), deps = new Map(), fleet = new Map();
  for (const f of acc) {
    if (f.dep && f.arr && f.dep !== f.arr) { const k = [f.dep, f.arr].sort().join('-'); routes.set(k, (routes.get(k) || 0) + 1); }
    if (f.dep) deps.set(f.dep, (deps.get(f.dep) || 0) + 1);
    const air = f.reg || f.type;
    if (air) fleet.set(air, { name: air, type: f.type, count: (fleet.get(air)?.count || 0) + 1 });
  }
  const rank = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const topRoutes = rank(routes).slice(0, 5).map(([k, count]) => ({ a: k.split('-')[0], b: k.split('-')[1], count }));
  const topRoute = topRoutes[0] ? { dep: topRoutes[0].a, arr: topRoutes[0].b, count: topRoutes[0].count } : null;
  const hub = rank(deps)[0]?.[0] || '';
  const topAirports = [...stamps.values()].sort((a, b) => b.touches - a.touches || b.last - a.last).slice(0, 5);
  const topFleet = [...fleet.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const countries = new Map();
  for (const st of stamps.values()) {
    const code = countryOf(st.icao) || 'ZZ';
    const c = countries.get(code) || { code, airports: [], touches: 0, first: st.first };
    c.airports.push(st.icao); c.touches += st.touches; c.first = Math.min(c.first, st.first);
    countries.set(code, c);
  }

  // constancia: 12 semanas (lunes a domingo), la última es la actual
  const w0 = weekStart(now);
  const weeks = Array.from({ length: 12 }, (_, i) => ({ start: w0 - (11 - i) * 7 * DAY, days: [0, 0, 0, 0, 0, 0, 0] }));
  for (const f of list) {
    if (!f.when || f.status === 'rejected') continue;
    const idx = Math.floor((weekStart(f.when) - weeks[0].start) / (7 * DAY) + 0.01);
    if (idx < 0 || idx > 11) continue;
    weeks[idx].days[Math.min(6, Math.max(0, Math.round((new Date(f.when).setHours(0, 0, 0, 0) - weeks[idx].start) / DAY)))]++;
  }
  let weekStreak = 0, k = 11;
  if (!weeks[11].days.some(Boolean)) k = 10;   // la semana en curso aún puede llenarse: no rompe la racha
  while (k >= 0 && weeks[k].days.some(Boolean)) { weekStreak++; k--; }

  // pasaporte: los aeropuertos de la VA y cuáles faltan
  const network = Object.keys(va);
  const unvisited = network.filter((i) => !visited.has(i));
  const vaVisited = network.filter((i) => visited.has(i)).length;

  // sugerencia del día: un destino de la VA sin visitar, a una distancia agradable de tu base
  let suggestion = null;
  const home = pos[hub];
  if (home && unvisited.length) {
    const cand = unvisited.filter((i) => pos[i]).map((i) => ({ icao: i, nm: Math.round(gcNm(home, pos[i])) })).sort((a, b) => a.nm - b.nm);
    const nice = cand.filter((c) => c.nm >= 250 && c.nm <= 1400);
    const pool = nice.length ? nice : cand;
    if (pool.length) suggestion = { ...pool[Math.floor(now / DAY) % pool.length], from: hub };
  }

  return {
    flights: list,
    totals: { flights: acc.length, pending: list.filter((f) => f.status !== 'accepted' && f.status !== 'rejected').length, minutes, distNm, km: Math.round(distNm * 1.852), points, airports: visited.size },
    stamps: [...stamps.values()].sort((a, b) => b.last - a.last),
    bestLanding, avgLanding, butter, landings: withLanding.length, longest, farthest, bestScore,
    streak: { current, best }, topRoute, topRoutes, topAirports, topFleet, countries: [...countries.values()].sort((a, b) => a.first - b.first), hub,
    avg: { minutes: acc.length ? Math.round(minutes / acc.length) : 0, nm: acc.length ? Math.round(distNm / acc.length) : 0 },
    weeks, weekStreak, unvisited, vaVisited, vaTotal: network.length, suggestion,
  };
}

const PAGE_MAX = 3;
/**
 * Pasaporte: una página por cada 1–3 sellos, agrupadas por país. Primero el país del piloto («arriba España») y luego los demás
 * por orden de primera visita. Dentro de cada país, los sellos van por orden de fecha. También devuelve todos los países de la red
 * con sus aeropuertos (sellados o no) para el índice.
 */
export function buildPassport(S, va = {}, { home = '' } = {}) {
  const homeCode = home || countryOf(S.hub);
  const byCode = new Map();
  const slot = (code) => { if (!byCode.has(code)) byCode.set(code, { code, all: [], seen: [], first: Infinity }); return byCode.get(code); };
  for (const icao of Object.keys(va)) slot(countryOf(icao) || 'ZZ').all.push(icao);
  const stampBy = new Map(S.stamps.map((x) => [x.icao, x]));
  for (const st of S.stamps) { const c = slot(countryOf(st.icao) || 'ZZ'); c.seen.push(st); c.first = Math.min(c.first, st.first); if (!c.all.includes(st.icao)) c.all.push(st.icao); }
  const countries = [...byCode.values()];
  for (const c of countries) c.seen.sort((a, b) => a.first - b.first);
  const rank = (c) => (c.code === homeCode ? 0 : c.seen.length ? 1 : 2);
  countries.sort((a, b) => rank(a) - rank(b) || (a.first - b.first) || a.code.localeCompare(b.code));
  const pages = [];
  for (const c of countries) {
    for (let i = 0; i < c.seen.length; i += PAGE_MAX) pages.push({ country: c.code, part: Math.floor(i / PAGE_MAX) + 1, parts: Math.ceil(c.seen.length / PAGE_MAX), stamps: c.seen.slice(i, i + PAGE_MAX) });
  }
  pages.forEach((p, i) => { p.n = i + 1; });
  return { home: homeCode, countries, pages, stampBy };
}

/** Vuelos de demostración (siempre los mismos para un mismo día): unas doce semanas de vuelo desde LEMD, con un parón en medio. */
export function demoFlights({ now = Date.now(), pos = {}, va = {} } = {}) {
  let seed = 11;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const net = Object.keys(va).filter((i) => pos[i] && i !== 'LEMD').sort((a, b) => gcNm(pos.LEMD, pos[a]) - gcNm(pos.LEMD, pos[b]));
  const near = net.slice(0, 34);
  const hours = [8, 10, 13, 16, 19, 21];
  const out = [];
  let trip = 0;
  for (let back = 84; back >= 0; back--) {
    const date = new Date(now); date.setDate(date.getDate() - back); date.setHours(0, 0, 0, 0);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const pause = back >= 38 && back <= 47;
    const fly = back <= 2 ? back !== 1 : !pause && rnd() < (weekend ? 0.7 : 0.42);
    if (!fly || !near.length) continue;
    const dest = near[Math.floor(rnd() * Math.min(near.length, 4 + Math.floor(trip * 0.8)))] || near[0];
    const d = gcNm(pos.LEMD, pos[dest]);
    const mins = Math.round(d / 7.4 + 24);
    const t0 = new Date(date); t0.setHours(hours[Math.floor(rnd() * hours.length)], Math.floor(rnd() * 60), 0, 0);
    const lr = () => Math.round(42 + rnd() * rnd() * 360 + rnd() * 70);
    out.push({ id: `d${trip}a`, dep: 'LEMD', arr: dest, callsign: `AEA${100 + Math.floor(rnd() * 800)}`, flight: '', when: t0.getTime(), minutes: mins, distance: Math.round(d * 1.04), points: 80 + Math.round(d / 9), score: 70 + Math.round(rnd() * 28), landing: -lr(), status: 'accepted', reg: 'EC-LQX', type: 'B738' });
    if (rnd() < 0.62) out.push({ id: `d${trip}b`, dep: dest, arr: 'LEMD', callsign: `AEA${100 + Math.floor(rnd() * 800)}`, flight: '', when: t0.getTime() + (mins + 75) * 60000, minutes: mins + Math.round(rnd() * 6), distance: Math.round(d * 1.05), points: 80 + Math.round(d / 9), score: 68 + Math.round(rnd() * 30), landing: -lr(), status: 'accepted', reg: 'EC-LQX', type: 'B738' });
    trip++;
  }
  const done = out.filter((f) => f.when < now);
  done.slice(-4).forEach((f, i) => { f.landing = -(78 + ((i * 37) % 71)); });   // los últimos suaves: la demo muestra una racha en marcha
  if (done.length) done[done.length - 1].status = 'pending';
  return done;
}
