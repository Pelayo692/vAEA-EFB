// Nombres de estaciones ATC, siempre en inglés. Fila de ciudades: [nombre en inglés, ...otros nombres (español, local)]
const CITIES = [
  ['Copenhagen', 'Copenhague', 'København'], ['Rome', 'Roma'], ['Lisbon', 'Lisboa'], ['London', 'Londres'], ['Paris', 'París'],
  ['Brussels', 'Bruselas', 'Bruxelles', 'Brussel'], ['Vienna', 'Viena', 'Wien'], ['Prague', 'Praga', 'Praha'], ['Warsaw', 'Varsovia', 'Warszawa'],
  ['Moscow', 'Moscú', 'Moskva'], ['Athens', 'Atenas', 'Athina'], ['Zurich', 'Zúrich', 'Zürich'], ['Geneva', 'Ginebra', 'Genève'],
  ['Munich', 'Múnich', 'München'], ['Cologne', 'Colonia', 'Köln'], ['Milan', 'Milán', 'Milano'], ['Naples', 'Nápoles', 'Napoli'],
  ['Venice', 'Venecia', 'Venezia'], ['Turin', 'Turín', 'Torino'], ['Florence', 'Florencia', 'Firenze'], ['Edinburgh', 'Edimburgo'],
  ['Antwerp', 'Amberes', 'Antwerpen'], ['Gothenburg', 'Gotemburgo', 'Göteborg'], ['Cairo', 'El Cairo'], ['Dublin', 'Dublín'],
  ['Brno', 'Brno'], ['Bucharest', 'Bucarest', 'București'], ['Belgrade', 'Belgrado', 'Beograd'], ['Zagreb', 'Zagreb'], ['Sofia', 'Sofía'],
  ['Kiev', 'Kiev', 'Kyiv'], ['Helsinki', 'Helsinki'], ['Stockholm', 'Estocolmo'], ['Oslo', 'Oslo'], ['Amsterdam', 'Ámsterdam'],
  ['Frankfurt', 'Fráncfort'], ['Hamburg', 'Hamburgo'], ['Berlin', 'Berlín'], ['Budapest', 'Budapest'], ['Istanbul', 'Estambul'],
  ['Marseille', 'Marsella'], ['Nice', 'Niza'], ['Lyon', 'Lyon'], ['Luxembourg', 'Luxemburgo'], ['Seville', 'Sevilla'], ['Majorca', 'Mallorca'],
  ['Palma de Mallorca', 'Palma de Mallorca'], ['Tenerife', 'Tenerife'], ['Casablanca', 'Casablanca'],
  ['Tunis', 'Túnez'], ['Algiers', 'Argel'], ['Tel Aviv', 'Tel Aviv'], ['New York', 'Nueva York'], ['Mexico City', 'Ciudad de México'],
  ['Saint Petersburg', 'San Petersburgo'], ['Krakow', 'Cracovia', 'Kraków'], ['Gdansk', 'Gdansk', 'Gdańsk'], ['Basel', 'Basilea'],
];
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const IDX = new Map();
CITIES.forEach((row) => row.forEach((n) => IDX.set(norm(n), row)));

const ROLES = {
  TWR: ['Tower', 'Torre'], GND: ['Ground', 'Tierra'], DEL: ['Delivery', 'Autorizaciones'], ATIS: ['ATIS', 'ATIS'],
  APP: ['Approach', 'Aproximación'], DEP: ['Departure', 'Salidas'], CTR: ['Control', 'Control'], FSS: ['Radio', 'Radio'],
  // nombres de aproximación que traen los datos de SimAware
  Approach: ['Approach', 'Aproximación'], Departures: ['Departure', 'Salidas'], Departure: ['Departure', 'Salidas'], Director: ['Director', 'Director'],
  Final: ['Final', 'Final'], Arrival: ['Arrival', 'Llegadas'], Arrivals: ['Arrivals', 'Llegadas'], Radar: ['Radar', 'Radar'], Control: ['Control', 'Control'],
};

export const cityEn = (c) => IDX.get(norm(c))?.[0] || c;

/** Nombre de la estación, siempre en inglés (es lo que se habla por radio): "Vitoria Tower", "Madrid N Tower". */
export function stationNames({ city, role, qual = '' }) {
  const r = ROLES[role] || [role];
  return [`${cityEn(city)} ${qual ? `${qual} ` : ''}${r[0]}`.replace(/\s+/g, ' ').trim()];
}

/** Ciudad de un aeropuerto: la del municipio si aparece en el nombre del aeropuerto (Madrid en "…Madrid-Barajas");
 *  si no (p. ej. municipio "Álava" para el aeropuerto "Vitoria"), la primera parte del nombre. */
export function airportCity(icao, name, municipality) {
  const nm = norm(name);
  if (municipality && nm.includes(norm(municipality))) return municipality;
  const first = String(name || '').split(/\s*[-–]\s*/)[0].trim();
  return first || municipality || icao;
}

/** "Madrid Approach" / "Madrid Departures" → { city: 'Madrid', role: 'Approach' }. */
export function splitStation(label) {
  const w = String(label || '').trim().split(/\s+/);
  const last = w[w.length - 1];
  return ROLES[last] && w.length > 1 ? { city: w.slice(0, -1).join(' '), role: last } : { city: String(label || ''), role: 'Approach' };
}
