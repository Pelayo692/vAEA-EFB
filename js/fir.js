// A qué FIR (centro de control) pertenece un aeropuerto y con qué indicativos se conectan sus controladores _CTR.
// Sale de los datos públicos de VATSpy; se descargan una vez (≈1 MB), se guardan comprimidos y se renuevan cada 30 días.
const URL_DAT = 'https://raw.githubusercontent.com/vatsimnetwork/vatspy-data-project/master/VATSpy.dat';
const KEY = 'efb.fir.v1';
const TTL = 30 * 864e5;

/** Texto de VATSpy.dat → { apt: { ICAO: FIR }, pref: { FIR: [prefijos de indicativo] } } */
export function parseVatspy(text) {
  const apt = {}, pref = {};
  let sec = '';
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[')) { sec = line; continue; }
    const f = line.split('|');
    if (sec === '[Airports]' && f[0] && f[5]) apt[f[0]] = f[5];
    else if (sec === '[FIRs]' && f[0]) {
      const fir = f[0].split('-')[0];
      const set = (pref[fir] ||= new Set([fir]));
      const p = String(f[2] || '').split('_')[0];
      if (p) set.add(p.toUpperCase());
    }
  }
  const out = {};
  for (const k of Object.keys(pref)) out[k] = [...pref[k]];
  return { apt, pref: out };
}

let mem = null;
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && Date.now() - v.t < TTL ? v : null; } catch { return null; } };

export async function loadFirTable() {
  if (mem) return mem;
  const c = read();
  if (c) return (mem = c);
  const r = await fetch(URL_DAT);
  if (!r.ok) throw new Error(String(r.status));
  const t = parseVatspy(await r.text());
  mem = { t: Date.now(), apt: t.apt, pref: t.pref };
  try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* sin espacio: se usa solo en memoria */ }
  return mem;
}

/** Prefijos de indicativo (LECM, LEMD…) de los _CTR que cubren este aeropuerto. */
export function ctrPrefixes(table, icao) {
  const fir = table?.apt?.[icao];
  return fir ? new Set(table.pref[fir] || [fir]) : new Set();
}
