// Red online (VATSIM): controladores y pilotos conectados. Datos públicos de VATSIM.
// El feed v3 ya no trae la posición de los controladores, así que se toma de los transceptores.
const FEED = 'https://data.vatsim.net/v3/vatsim-data.json';
const TRX = 'https://data.vatsim.net/v3/transceivers-data.json';

export const FACILITY = { 1: 'FSS', 2: 'DEL', 3: 'GND', 4: 'TWR', 5: 'APP', 6: 'CTR' };

/** Convierte los dos feeds en { airports: [{icao, lat, lon, pos:[{call, kind, freq}]}], centers: [...], pilots: [...] }. */
export function parseVatsim(feed, trx) {
  const where = new Map();
  for (const t of Array.isArray(trx) ? trx : []) {
    const pts = (t?.transceivers || []).filter((x) => Number.isFinite(x.latDeg) && Number.isFinite(x.lonDeg));
    if (t?.callsign && pts.length) where.set(t.callsign, { lat: pts.reduce((a, x) => a + x.latDeg, 0) / pts.length, lon: pts.reduce((a, x) => a + x.lonDeg, 0) / pts.length });
  }
  const airports = new Map(), centers = [];
  for (const c of feed?.controllers || []) {
    const kind = FACILITY[c.facility];
    const at = where.get(c.callsign);
    if (!kind || !at || /_OBS$/.test(c.callsign)) continue;
    const freq = String(c.frequency || '');
    if (kind === 'CTR' || kind === 'FSS') { centers.push({ call: c.callsign, kind, freq, ...at }); continue; }
    const icao = c.callsign.split('_')[0];
    const a = airports.get(icao) || { icao, lat: at.lat, lon: at.lon, pos: [] };
    a.pos.push({ call: c.callsign, kind, freq });
    airports.set(icao, a);
  }
  const order = ['DEL', 'GND', 'TWR', 'APP'];
  airports.forEach((a) => a.pos.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)));
  const pilots = (feed?.pilots || []).filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .map((p) => ({ call: p.callsign, lat: p.latitude, lon: p.longitude, hdg: p.heading, alt: p.altitude, gs: p.groundspeed }));
  return { airports: [...airports.values()], centers, pilots };
}

export async function fetchVatsim() {
  const [f, t] = await Promise.all([fetch(FEED).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }), fetch(TRX).then((r) => (r.ok ? r.json() : [])).catch(() => [])]);
  return parseVatsim(f, t);
}
