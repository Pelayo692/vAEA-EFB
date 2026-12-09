// METAR: primero el servicio de VATSIM (el que usa la red, siempre al día); lo que no tenga, de aviationweather.gov (NOAA). TAF: NOAA. Sin claves.
import { getText, getJson } from './net.js';

const BASE = 'https://aviationweather.gov/api/data';
const VATSIM_METAR = 'https://metar.vatsim.net/metar.php?id=';
/** De dónde salió el último METAR de cada aeropuerto: 'VATSIM' o 'NOAA'. */
export const metarSource = {};
const cache = new Map(); // clave → { t, v }
const TTL = 60_000;

async function cached(key, fn, force) {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.t < TTL) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

const cleanIds = (ids) => [...new Set(ids.map((s) => String(s || '').trim().toUpperCase()).filter((s) => /^[A-Z0-9]{4}$/.test(s)))];

/** { ICAO: textoMETAR } — los que no tienen METAR simplemente no aparecen. */
export async function fetchMetars(ids, force = false) {
  const list = cleanIds(ids);
  if (!list.length) return {};
  return cached(`m:${list.join(',')}`, async () => {
    let out = {};
    try { out = parseMetarBlock(await getText(`${VATSIM_METAR}${list.join(',')}`)); } catch { /* sin VATSIM: seguimos con NOAA */ }
    for (const k of Object.keys(out)) metarSource[k] = 'VATSIM';
    const missing = list.filter((i) => !out[i]);
    if (missing.length) {
      try {
        const noaa = parseMetarBlock(await getText(`${BASE}/metar?ids=${missing.join(',')}&format=raw`));
        for (const k of Object.keys(noaa)) { out[k] = noaa[k]; metarSource[k] = 'NOAA'; }
      } catch (e) { if (!Object.keys(out).length) throw e; }
    }
    return out;
  }, force);
}

export function parseMetarBlock(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    const m = /^(?:METAR |SPECI )?([A-Z0-9]{4}) \d{6}Z/.exec(l);
    if (m && !out[m[1]]) out[m[1]] = l;
  }
  return out;
}

export async function fetchTafs(ids, force = false) {
  const list = cleanIds(ids);
  if (!list.length) return {};
  return cached(`t:${list.join(',')}`, async () => {
    const text = await getText(`${BASE}/taf?ids=${list.join(',')}&format=raw`);
    return parseTafBlock(text);
  }, force);
}

/** Cada TAF empieza en una línea sin sangría; las siguientes (con sangría) son continuación. */
export function parseTafBlock(text) {
  const out = {};
  let cur = null;
  const flush = () => { if (cur) { const m = /^(?:TAF )?(?:AMD |COR )?([A-Z0-9]{4}) /.exec(cur); if (m && !out[m[1]]) out[m[1]] = cur.replace(/\s+/g, ' ').trim(); } cur = null; };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) { flush(); continue; }
    if (/^\s/.test(line) && cur) cur += ' ' + line.trim();
    else { flush(); cur = line.trim(); }
  }
  flush();
  return out;
}

/** Posición de un aeropuerto (para dibujar la ruta en vuelos manuales). null si no se conoce. */
/** Elevación del aeropuerto en ft (NOAA da metros), o null si no la hay. */
export async function fetchAirportElevFt(icao) {
  try {
    const j = await cached(`a:${icao}`, () => getJson(`${BASE}/airport?ids=${encodeURIComponent(icao)}&format=json`), false);
    const a = Array.isArray(j) ? j[0] : j;
    const m = Number(a?.elev);
    return a?.elev !== undefined && a?.elev !== null && Number.isFinite(m) ? Math.round(m * 3.28084) : null;
  } catch { return null; }
}

export async function fetchAirportPos(icao) {
  try {
    const j = await cached(`a:${icao}`, () => getJson(`${BASE}/airport?ids=${encodeURIComponent(icao)}&format=json`), false);
    const a = Array.isArray(j) ? j[0] : j;
    const lat = Number(a?.lat), lon = Number(a?.lon);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  } catch { return null; }
}
