// Nombres de estaciones ATC en el idioma de la app. Las de España van solo en español (en español);
// las de otros países, además, en inglés, que es el idioma en el que se habla allí.
// Fila de ciudades: [inglés, español, ...nombres locales]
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

export const isSpanishStation = (icaoOrCall) => /^(LE|GC|GE)/i.test(String(icaoOrCall || ''));
export const cityEn = (c) => IDX.get(norm(c))?.[0] || c;
export const cityEs = (c) => IDX.get(norm(c))?.[1] || c;

/** Nombres a mostrar: ['Madrid Torre'] (España, en español), ['Copenhague Torre', 'Copenhagen Tower'] (fuera, en español) o ['Copenhagen Tower'] (en inglés). */
export function stationNames({ city, role, qual = '', spain = false, lang = 'es' }) {
  const r = ROLES[role] || [role, role];
  const q = qual ? `${qual} ` : '';
  const en = `${cityEn(city)} ${q}${r[0]}`.replace(/\s+/g, ' ').trim();
  const es = `${cityEs(city)} ${q}${r[1]}`.replace(/\s+/g, ' ').trim();
  if (lang === 'en') return [en];
  return spain || es === en ? [es] : [es, en];
}

/** "Madrid Approach" / "Madrid Departures" → { city: 'Madrid', role: 'Approach' }. */
export function splitStation(label) {
  const w = String(label || '').trim().split(/\s+/);
  const last = w[w.length - 1];
  return ROLES[last] && w.length > 1 ? { city: w.slice(0, -1).join(' '), role: last } : { city: String(label || ''), role: 'Approach' };
}
