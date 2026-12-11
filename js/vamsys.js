// Cliente de la Pilot API de vAMSYS + normalizadores.
// OJO: la referencia OpenAPI vive en tu instancia (/docs/pilot). Los nombres de campo de abajo son
// candidatos tolerantes: si tu API usa otros, añade la ruta a la lista correspondiente.
import { CONFIG } from './config.js';
import { netFetch } from './net.js';
import { getAccessToken, refreshAccessToken, logout } from './auth.js';
import { airportById } from './airports.js';
import { pick, num, arr, toMs } from './util.js';

async function api(path) {
  const call = (token) => netFetch(CONFIG.vamsys.apiBase + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  let res = await call(await getAccessToken());
  if (res.status === 401) {
    // Un 401 suelto no cierra la sesión: se renueva el token y se reintenta una vez. Solo si no hay forma de renovarlo se pide entrar de nuevo.
    const fresh = await refreshAccessToken();
    if (fresh) res = await call(fresh);
    if (res.status === 401) { logout(); throw Object.assign(new Error('La sesión ha caducado'), { status: 401 }); }
  }
  if (!res.ok) throw Object.assign(new Error(`vAMSYS respondió HTTP ${res.status}`), { status: res.status });
  return res.json();
}

const unwrap = (j) => (j && typeof j === 'object' && 'data' in j ? j.data : j);

const REQ = [['hours', 'horas'], ['points', 'puntos'], ['bonus', 'bonus'], ['pireps', 'PIREPs']];
const metric = (st, k) => { const v = k === 'pireps' ? (st?.pireps ?? st?.flights) : st?.[k]; return Number.isFinite(v) ? v : 0; };

/** Rango actual, siguiente y lo que falta. Hay que cumplir todos los requisitos de un rango y se sube de uno en uno. */
export function rankProgress(st) {
  const ladder = CONFIG.va.ranks || [];
  if (!ladder.length || !st || !Number.isFinite(st.hours)) return null;
  const meets = (r) => REQ.every(([k]) => metric(st, k) >= (r[k] || 0));
  let i = 0;
  while (i + 1 < ladder.length && meets(ladder[i + 1])) i++;
  const cur = ladder[i], next = ladder[i + 1] || null;
  if (!next) return { current: cur.name, next: null, reqs: [], pct: 100 };
  const reqs = REQ.filter(([k]) => (next[k] || 0) > 0).map(([k, label]) => {
    const need = next[k], have = metric(st, k), base = cur[k] || 0;
    return { key: k, label, have, need, left: Math.max(0, need - have), pct: Math.min(100, Math.max(0, ((have - base) / Math.max(1, need - base)) * 100)) };
  });
  // El progreso global lo marca el requisito que más falta.
  return { current: cur.name, next: next.name, reqs, pct: reqs.length ? Math.min(...reqs.map((r) => r.pct)) : 100 };
}

/** Nombre del rango según los requisitos (para quien vAMSYS no da rango, p. ej. staff). */
export function rankFor(st) {
  const p = rankProgress(st);
  return p ? p.current : '';
}

/** Busca las horas de vuelo en el perfil: acepta horas, minutos o segundos según el nombre del campo. */
export function findHours(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return null;
  let best = null;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))) {
      const n = Number(v);
      if (/^(total_?)?(flight_?)?hours$|flight_?hours|hours_?flown|total_?hours|flight_?time|time_?flown/i.test(k) && !/minute|second/i.test(k)) best ??= n;
      else if (/(flight|total|hours).*minutes|minutes.*(flight|total)/i.test(k)) best ??= n / 60;
      else if (/(flight|total).*seconds|seconds.*(flight|total)/i.test(k)) best ??= n / 3600;
    }
  }
  if (best !== null) return best;
  for (const v of Object.values(obj)) { const r = findHours(v, depth + 1); if (r !== null) return r; }
  return null;
}

export function normalizePilot(userJson, profileJson) {
  const u = unwrap(userJson) || {};
  const p = unwrap(profileJson) || {};
  const first = pick(p, ['first_name', 'firstName', 'user.first_name'], pick(u, ['first_name', 'firstName'], ''));
  const last = pick(p, ['last_name', 'lastName', 'user.last_name'], pick(u, ['last_name', 'lastName'], ''));
  const name = pick(p, ['name', 'full_name', 'user.name'], pick(u, ['name', 'full_name'], `${first} ${last}`.trim()));
  return {
    id: pick(p, ['id', 'pilot_id'], pick(u, ['id'], null)),
    username: pick(p, ['username', 'callsign', 'pilot.username'], pick(u, ['username'], '')),
    name: name || 'Piloto',
    // Staff: vAMSYS devuelve un rango honorífico (p. ej. "Staff"). El rango de piloto real se resuelve después.
    rank: p.rank && typeof p.rank === 'object' && p.rank.honorary_rank ? '' : pick(p, ['rank.name', 'rank', 'rank_name'], ''),
    honoraryRank: p.rank && typeof p.rank === 'object' && p.rank.honorary_rank ? (p.rank.name || p.rank.abbreviation || '') : '',
    rankId: pick(u, ['pilot.rank_id'], pick(p, ['rank_id'], null)),
    joinDate: pick(p, ['join_date'], pick(u, ['pilot.join_date'], '')),
    hours: findHours(p) ?? findHours(u),
    // Identificador de la aerolínea, si la API lo expone (para bloquear la EFB a una sola VA).
    vaId: pick(p, ['airline.identifier', 'airline.code', 'virtual_airline.identifier', 'va.identifier', 'airline_identifier', 'airline.id', 'airline_id'],
      pick(u, ['airline.identifier', 'airline.code', 'airline_identifier', 'pilot.airline_id', 'airline_id'], null)),
    vaName: pick(p, ['airline.name', 'virtual_airline.name', 'va.name'], ''),
    simbriefUser: pick(p, ['simbrief_username', 'simbrief.username', 'simbrief_id'], ''),
  };
}

/** Comprueba que el piloto pertenece a la VA configurada. Si la API no expone el dato, no puede bloquear. */
export function checkVa(pilot) {
  const want = String(CONFIG.va.vamsysId || '').trim().toUpperCase();
  if (!want) return { ok: true, verified: false };
  const got = pilot.vaId === null || pilot.vaId === undefined ? '' : String(pilot.vaId).trim().toUpperCase();
  if (!got) return { ok: true, verified: false };
  return got === want ? { ok: true, verified: true } : { ok: false, verified: true, got, want };
}

const icaoOf = (v) => {
  if (!v) return '';
  if (typeof v === 'string') return v.toUpperCase();
  return String(pick(v, ['icao', 'icao_code', 'code', 'identifier', 'ident'], '')).toUpperCase();
};

export function normalizeBooking(raw) {
  const b = raw || {};
  const depAp = airportById(b.departure_id), arrAp = airportById(b.arrival_id);
  const dep = pick(b, ['departure', 'departure_airport', 'dep', 'route.departure', 'route.departure_airport', 'origin']);
  const arr_ = pick(b, ['arrival', 'arrival_airport', 'arr', 'route.arrival', 'route.arrival_airport', 'destination']);
  const ac = pick(b, ['aircraft', 'airframe']);
  const acObj = ac && typeof ac === 'object' ? ac : {};
  return {
    source: 'vamsys',
    id: String(pick(b, ['id', 'booking_id', 'uuid'], '')),
    callsign: String(pick(b, ['callsign', 'route.callsign', 'flight.callsign'], '')).toUpperCase(),
    flightNumber: String(pick(b, ['flight_number', 'route.flight_number', 'flightNumber'], '')),
    dep: { icao: icaoOf(dep) || depAp?.icao || '', name: String(pick(dep || {}, ['name', 'airport_name'], depAp?.name || '')) },
    arr: { icao: icaoOf(arr_) || arrAp?.icao || '', name: String(pick(arr_ || {}, ['name', 'airport_name'], arrAp?.name || '')) },
    aircraft: {
      reg: String(pick(acObj, ['registration', 'reg'], typeof ac === 'string' ? ac : '')).toUpperCase(),
      type: String(pick(acObj, ['type_code', 'icao', 'icao_code', 'fleet.type_code', 'fleet.icao'], pick(b, ['fleet.type_code', 'fleet.icao', 'aircraft_type'], ''))).toUpperCase(),
      name: String(pick(acObj, ['name', 'fleet.name'], pick(b, ['fleet.name'], ''))),
    },
    route: String(pick(b, ['user_route', 'route_string', 'routing', 'route.routing', 'route.route', 'flight_plan.route'], typeof b.route === 'string' ? b.route : '')),
    cruiseAlt: num(pick(b, ['altitude', 'cruise_altitude', 'route.altitude'])),
    pax: num(pick(b, ['passengers', 'pax', 'load.passengers'])),
    cargo: num(pick(b, ['cargo', 'freight', 'load.cargo'])),
    depTimeMs: toMs(pick(b, ['departure_time', 'scheduled_departure', 'sobt', 'std', 'route.departure_time'])),
    costIndex: num(pick(b, ['cost_index', 'costIndex'])),
    arrTimeMs: toMs(pick(b, ['arrival_time', 'scheduled_arrival', 'sta'])),
    network: String(pick(b, ['network'], '')),
    ids: { dep: pick(b, ['departure_id'], null), arr: pick(b, ['arrival_id'], null), fleet: pick(b, ['fleet_id'], null), aircraft: pick(b, ['aircraft_id'], null), route: pick(b, ['route_id'], null) },
    status: String(pick(b, ['status', 'state', 'type'], '')),
    ofp: null,
  };
}

export async function loadPilot() {
  const errs = [];
  const tryApi = (path) => api(path).catch((e) => { if (e.status === 401) throw e; errs.push(`${path}: ${e.status ? 'HTTP ' + e.status : 'sin respuesta (¿CORS?)'}`); return null; });
  const [user, profile] = await Promise.all([tryApi(CONFIG.vamsys.endpoints.user), tryApi(CONFIG.vamsys.endpoints.profile)]);
  if (!user && !profile) throw new Error(`No se pudo leer el perfil de vAMSYS (${errs.join('; ')}). Abre diagnostico.html para ver la respuesta.`);
  return normalizePilot(user, profile);
}

/** Horas, puntos y aterrizajes: suma los PIREPs aceptados del piloto (flight_time está en minutos). */
export async function loadPilotStats(maxPages = 40) {
  let minutes = 0, flights = 0, points = 0, bonus = 0, distance = 0, path = '/pireps';
  const landings = [];   // más reciente primero
  const recent = [];     // últimos vuelos para el perfil
  const byMonth = {};    // 'AAAA-MM' → minutos
  for (let i = 0; i < maxPages && path; i++) {
    const j = await api(path);
    for (const r of arr(pick(j, ['data'], []))) {
      if (!r || r.deleted_at) continue;
      const accepted = r.status === 'accepted';
      const when = r.departure_time || r.created_at || '';
      const ft = Number(r.flight_time) || 0;
      if (accepted) {
        minutes += ft; flights++; points += Number(r.points) || 0; distance += Number(r.distance) || 0;
        bonus += Math.max(0, (Number(r.score) || 0) - (Number(r.points) || 0));
        const lr = r.landing_rate;
        if (lr !== null && lr !== undefined && lr !== '' && Number.isFinite(Number(lr))) landings.push({ fpm: Number(lr), when });
        if (/^\d{4}-\d{2}/.test(when)) byMonth[when.slice(0, 7)] = (byMonth[when.slice(0, 7)] || 0) + ft;
      }
      if (recent.length < 12) recent.push({ id: r.id, dep: airportById(r.departure_id ?? r.departure_airport_id)?.icao || '', arr: airportById(r.arrival_id ?? r.arrival_airport_id)?.icao || '', callsign: r.callsign || '', flight: r.flight_number || '', when, minutes: ft, points: Number(r.points) || 0, score: Number(r.score) || 0, landing: r.landing_rate === null || r.landing_rate === undefined ? null : Number(r.landing_rate), status: r.status || '' });
    }
    const next = j?.meta?.next_cursor;
    path = next ? `/pireps?page%5Bcursor%5D=${encodeURIComponent(next)}` : '';
  }
  return { hours: Math.round(minutes / 6) / 10, flights, points: Math.round(points), bonus: Math.round(bonus), distance: Math.round(distance), landings, recent, byMonth };
}

/** Un PIREP de vAMSYS ya normalizado para el logbook. `distance` viene en millas náuticas; `landing` en ft/min (o null). */
export function normalizeFlight(r) {
  const when = Date.parse(r.departure_time || r.created_at || '');
  const lr = r.landing_rate;
  return {
    id: String(r.id ?? ''),
    dep: airportById(r.departure_id ?? r.departure_airport_id)?.icao || icaoOf(r.departure) || '',
    arr: airportById(r.arrival_id ?? r.arrival_airport_id)?.icao || icaoOf(r.arrival) || '',
    callsign: String(r.callsign || ''), flight: String(r.flight_number || ''),
    when: Number.isFinite(when) ? when : 0,
    minutes: Number(r.flight_time) || 0, distance: Number(r.distance) || 0,
    points: Number(r.points) || 0, score: Number(r.score) || 0,
    landing: lr === null || lr === undefined || lr === '' || !Number.isFinite(Number(lr)) ? null : Number(lr),
    status: String(r.status || ''),
    reg: String(pick(r, ['aircraft.registration', 'aircraft.reg', 'registration'], '')).toUpperCase(),
    type: String(pick(r, ['aircraft.type_code', 'aircraft.icao', 'fleet.type_code', 'fleet.icao', 'aircraft_type'], '')).toUpperCase(),
  };
}

/** Todos los PIREPs del piloto (aceptados, pendientes y rechazados), para el logbook. */
export async function loadFlights(maxPages = 60) {
  const out = [];
  let path = '/pireps';
  for (let i = 0; i < maxPages && path; i++) {
    const j = await api(path);
    for (const r of arr(pick(j, ['data'], []))) if (r && !r.deleted_at) out.push(normalizeFlight(r));
    const next = j?.meta?.next_cursor;
    path = next ? `/pireps?page%5Bcursor%5D=${encodeURIComponent(next)}` : '';
  }
  return out;
}

/** Media de los últimos n aterrizajes con dato (n = 'all' para todos). */
export function avgLanding(landings, n) {
  const list = (landings || []).slice(0, n === 'all' ? undefined : Number(n) || 10);
  if (!list.length) return { avg: null, count: 0 };
  return { avg: Math.round(list.reduce((x, l) => x + l.fpm, 0) / list.length), count: list.length };
}

/** Nombre del rango por su id, si la API lo permite (si no, se usa la escala de CONFIG.va.ranks). */
export async function loadRankName(rankId) {
  if (rankId === null || rankId === undefined) return '';
  try {
    const j = await api('/ranks');
    const hit = arr(pick(j, ['data'], j)).find((r) => String(r.id) === String(rankId));
    return hit?.name || '';
  } catch { return ''; }
}

export async function loadBookings() {
  const j = await api(CONFIG.vamsys.endpoints.bookings);
  const list = arr(pick(j, ['data', 'bookings', 'items'], j));
  return list.map(normalizeBooking).filter((b) => b.dep.icao || b.arr.icao || b.callsign);
}
