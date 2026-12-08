// Red online (VATSIM): controladores y pilotos conectados. Datos públicos de VATSIM.
// El feed v3 ya no trae la posición de los controladores, así que se toma de los transceptores.
const FEED = 'https://data.vatsim.net/v3/vatsim-data.json';
const TRX = 'https://data.vatsim.net/v3/transceivers-data.json';

export const FACILITY = { 1: 'FSS', 2: 'DEL', 3: 'GND', 4: 'TWR', 5: 'APP', 6: 'CTR' };

/** Convierte los dos feeds en { airports: [{icao, lat, lon, pos:[{call, kind, freq}]}], approach: [...], centers: [...], pilots: [...] }. */
export function parseVatsim(feed, trx) {
  const where = new Map();
  for (const t of Array.isArray(trx) ? trx : []) {
    const pts = (t?.transceivers || []).filter((x) => Number.isFinite(x.latDeg) && Number.isFinite(x.lonDeg));
    if (t?.callsign && pts.length) where.set(t.callsign, { lat: pts.reduce((a, x) => a + x.latDeg, 0) / pts.length, lon: pts.reduce((a, x) => a + x.lonDeg, 0) / pts.length });
  }
  const airports = new Map(), centers = [], approach = [];
  const add = (call, kind, freq, name) => {
    const at = where.get(call);
    const icao = call.split('_')[0];
    const a = airports.get(icao) || (at ? { icao, lat: at.lat, lon: at.lon, pos: [] } : null);
    if (!a) return;
    a.pos.push({ call, kind, freq: String(freq || ''), name: name || '' });
    airports.set(icao, a);
  };
  for (const c of feed?.controllers || []) {
    const kind = FACILITY[c.facility];
    if (!kind || /_OBS$/.test(c.callsign)) continue;
    const freq = String(c.frequency || '');
    if (kind === 'CTR' || kind === 'FSS') { centers.push({ call: c.callsign, kind, freq, name: c.name || '', ...(where.get(c.callsign) || {}) }); continue; }
    if (kind === 'APP') approach.push({ call: c.callsign, freq, name: c.name || '' });
    else add(c.callsign, kind, freq, c.name);
  }
  for (const a of feed?.atis || []) if (a?.callsign) add(a.callsign, 'ATIS', a.frequency);
  const order = ['DEL', 'GND', 'TWR', 'ATIS'];
  airports.forEach((a) => a.pos.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)));
  const pilots = (feed?.pilots || []).filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .map((p) => ({ call: p.callsign, lat: p.latitude, lon: p.longitude, hdg: p.heading, alt: p.altitude, gs: p.groundspeed, dep: p.flight_plan?.departure || '', arr: p.flight_plan?.arrival || '' }));
  return { airports: [...airports.values()], approach, centers, pilots };
}

// Áreas de control (datos de VATSIM: VATSpy y SimAware, ya reducidos en data/*.json). Se cargan solo cuando se piden.
let _areas = null;
export function loadAreas() {
  if (!_areas) _areas = Promise.all([fetch('data/tracons.json').then((r) => r.json()), fetch('data/firs.json').then((r) => r.json())]).then(([tr, fir]) => ({ tr, fir })).catch(() => { _areas = null; return null; });
  return _areas;
}

/** Área de aproximación/salidas para un indicativo (LEMD_APP, LEMD_E_APP, LEMD_DEP…): { polys, name } o null. */
export function traconFor(call, tracons) {
  const parts = call.split('_'); const suf = parts.pop();
  for (let n = parts.length; n >= 1; n--) {
    const prefix = parts.slice(0, n).join('_');
    const hit = tracons.find((t) => t.s === suf && t.p.includes(prefix));
    if (hit) return { polys: hit.c, name: hit.n };
  }
  return null;
}

/** Área de un centro (LECM_CTR, LIRR_SU1_CTR…): { polys, name: "Madrid Control" } o null. */
export function firFor(call, fir) {
  const parts = call.split('_'); parts.pop();
  for (let n = parts.length; n >= 1; n--) {
    const pre = parts.slice(0, n).join('_');
    // LIRR_SU1_CTR es el sector LIRR_SU: se prueba también sin el número final.
    const id = fir.map[pre] || fir.map[pre.replace(/\d+$/, '')];
    if (id) return { polys: fir.b[id], city: fir.n?.[id] || id, role: /_FSS$/.test(call) ? 'FSS' : 'CTR' };
  }
  return null;
}

let _feed = null;
/** Feed de VATSIM sin procesar, con 30 s de caché (lo usan el mapa y la pantalla de vuelo). */
export async function fetchFeed() {
  if (_feed && Date.now() - _feed.t < 30_000) return _feed.v;
  const r = await fetch(FEED);
  if (!r.ok) throw new Error(String(r.status));
  const v = await r.json();
  _feed = { t: Date.now(), v };
  return v;
}

export async function fetchVatsim() {
  const [f, t] = await Promise.all([fetch(FEED).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }), fetch(TRX).then((r) => (r.ok ? r.json() : [])).catch(() => [])]);
  return parseVatsim(f, t);
}

// Nombres de aeropuerto (VATSpy; los de la VA, con su nombre de vAMSYS). Se cargan al primer uso.
let _names = null;
export function loadAirportNames() {
  if (!_names) _names = Promise.all([fetch('data/airport-names.json').then((r) => r.json()).catch(() => ({})), fetch('data/airports.json').then((r) => r.json()).catch(() => ({}))]).then(([vs, va]) => {
    const m = { ...vs };
    Object.values(va || {}).forEach((a) => { if (a?.[0] && a[2]) m[a[0]] = String(a[2]).replace(/\s+(International\s+)?Airport$/i, '').trim(); });
    return m;
  });
  return _names;
}

let _cities = null;
export function loadAirportCities() {
  if (!_cities) _cities = fetch('data/airport-city.json').then((r) => r.json()).catch(() => ({}));
  return _cities;
}

// Posición [lat, lon] de los aeropuertos (VATSpy), para dibujar la ruta prevista sin depender de ningún servicio externo.
let _pos = null;
export function loadAirportPos() {
  if (!_pos) _pos = fetch('data/airport-pos.json').then((r) => r.json()).catch(() => ({}));
  return _pos;
}
