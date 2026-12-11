// Aeropuertos de la VA: la API de piloto de vAMSYS solo da el número del aeropuerto (p. ej. 908725), no el ICAO.
// data/airports.json sale de "Exportar aeropuertos" en vAMSYS (Operations → Airports): número → [ICAO, IATA, nombre].
// Cuando añadas aeropuertos nuevos a la VA, vuelve a exportar y sustituye ese archivo.
let map = {};
let loading = null;

export function loadAirports() {
  if (!loading) loading = fetch('data/airports.json').then((r) => (r.ok ? r.json() : {})).then((j) => { map = j || {}; }).catch(() => { /* sin lista: se ven los códigos que haya */ });
  return loading;
}

/** { icao, iata, name } del aeropuerto con ese número de vAMSYS, o null si no está en la lista. */
export function airportById(id) {
  const a = id === null || id === undefined ? null : map[String(id)];
  return a ? { icao: a[0], iata: a[1], name: a[2] } : null;
}

/** Toda la red de la VA como { ICAO: { iata, name } } (hay que haber esperado a loadAirports()). */
export function networkAirports() {
  const out = {};
  for (const a of Object.values(map)) if (a?.[0]) out[a[0]] = { iata: a[1] || '', name: a[2] || '' };
  return out;
}
