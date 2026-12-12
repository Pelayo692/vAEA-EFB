// Base de pistas e intersecciones (formato runway_index.dat):
// ICAO;RWY;HDG;TORA;TODA;ASDA;LDA;ELEV;SLOPE;CWY;SWY;DTHR;TL;SIDE
// HDG es el rumbo magnético de la pista en grados (143, 323…), rellenado a mano donde consta.
// CWY clearway, SWY stopway y DTHR umbral desplazado, en metros, rellenados a mano donde constan.
// TL es el uso de la pista: TL despegue y aterrizaje, T solo despegue, L solo aterrizaje; vacío = TL.
// Se aceptan también los formatos anteriores sin TL y con SIDE en la novena columna.
// «14L_K3» = pista 14L saliendo desde la intersección K3. SIDE es opcional y solo va en filas de intersección:
// el lado de la calle de rodaje mirando en el sentido de esa pista (L izquierda, R derecha); lo rellena a mano
// quien conoce el aeropuerto y sirve para dibujar las salidas en el gráfico de aterrizaje. Las líneas con #
// son comentarios. El fichero lo carga cada piloto en su navegador (no se publica con la EFB).
const DB = 'aea-efb-rwydb', STORE = 'kv', KEY = 'runway_index';
let mem = null, meta = null;
const subs = new Set();

function idb() {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function idbGet() { try { const d = await idb(); return await new Promise((res) => { const r = d.transaction(STORE).objectStore(STORE).get(KEY); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; } }
async function idbSet(v) { try { const d = await idb(); await new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); if (v === null) t.objectStore(STORE).delete(KEY); else t.objectStore(STORE).put(v, KEY); t.oncomplete = res; t.onerror = () => rej(t.error); }); return true; } catch { return false; } }

/** Texto del fichero → { ICAO: { RWY: { tora, toda, asda, lda, elev, slope, intx: [{ id, tora, toda, asda, lda, side? }] } } } */
export function parseRunwayIndex(text) {
  const out = {};
  let n = 0;
  for (const line of String(text).split(/\r?\n/)) {
    if (line.startsWith('#')) continue;
    const c = line.split(';');
    if (c.length < 8 || c[0] === 'ICAO') continue;
    const hasHdg = c.length >= 14;
    const [icao, key] = c;
    const [tora, toda, asda, lda, elev, slope] = hasHdg ? c.slice(3, 9) : c.slice(2, 8);
    const hdg = hasHdg && String(c[2]).trim() !== '' && Number.isFinite(+c[2]) ? +c[2] : undefined;
    const base = hasHdg ? 9 : 8;
    const oldFmt = !hasHdg && /^[LR]$/i.test(String(c[8] || '').trim());
    const side = oldFmt ? c[8] : c[base + 4] !== undefined ? c[base + 4] : c[base + 3];
    const tl = !oldFmt && c[base + 3] !== undefined ? String(c[base + 3] || '').trim().toUpperCase() : '';
    const num = (v) => (v !== undefined && String(v).trim() !== '' && Number.isFinite(+v) ? +v : undefined);
    const extra = oldFmt ? {} : { cwy: num(c[base]), swy: num(c[base + 1]), dthr: num(c[base + 2]) };
    const [rwy, ...x] = key.split('_');
    const v = { tora: +tora, toda: +toda, asda: +asda, lda: +lda, ...Object.fromEntries(Object.entries(extra).filter(([, val]) => val !== undefined)) };
    if (![v.tora, v.toda, v.asda, v.lda].every(Number.isFinite)) continue;
    const ap = out[icao] || (out[icao] = {});
    const r = ap[rwy] || (ap[rwy] = { tora: NaN, toda: NaN, asda: NaN, lda: NaN, elev: +elev, slope: +slope, intx: [] });
    if (x.length) {
      const s = String(side || '').trim().toUpperCase();
      r.intx.push({ id: x.join('_'), ...v, ...(hdg !== undefined ? { hdg } : {}), ...(s === 'L' || s === 'R' ? { side: s } : {}), ...(['TL', 'T', 'L'].includes(tl) ? { use: tl } : {}) });
    } else Object.assign(r, v, { elev: +elev, slope: +slope, ...(hdg !== undefined ? { hdg } : {}), ...(['TL', 'T', 'L'].includes(tl) ? { use: tl } : {}) });
    n += 1;
  }
  for (const ap of Object.values(out)) for (const r of Object.values(ap)) for (const x of r.intx) {
    if (x.hdg === undefined && r.hdg !== undefined) x.hdg = r.hdg;
    if (x.cwy === undefined && r.cwy !== undefined) x.cwy = r.cwy;
    if (x.swy === undefined && r.swy !== undefined) x.swy = r.swy;
  }
  return { db: out, count: n, airports: Object.keys(out).length };
}

let loading = null;
/** Carga la base: la que incluye la EFB (data/runway_index.dat) o, si no está, la que el piloto haya cargado a mano. */
export function loadRunwayDb() {
  if (mem) return Promise.resolve(mem);
  if (!loading) {
    loading = (async () => {
      let raw = null;
      try { const r = await fetch('data/runway_index.dat'); if (r.ok) raw = await r.text(); } catch { /* sin fichero incluido */ }
      if (!raw || !raw.includes(';')) raw = await idbGet();
      if (raw) { const p = parseRunwayIndex(raw); if (p.airports) { mem = p.db; meta = { airports: p.airports, count: p.count }; } }
      loading = null;
      return mem;
    })();
  }
  return loading;
}
export const runwayMeta = () => meta;
export const onRunwayDb = (f) => { subs.add(f); return () => subs.delete(f); };

export async function importRunwayFile(file) {
  const text = await file.text();
  const p = parseRunwayIndex(text);
  if (!p.airports) throw new Error('formato');
  await idbSet(text);
  mem = p.db; meta = { airports: p.airports, count: p.count };
  subs.forEach((f) => { try { f(); } catch { /* una vista rota no para a las demás */ } });
  return meta;
}
export async function clearRunwayDb() { await idbSet(null); mem = null; meta = null; subs.forEach((f) => { try { f(); } catch { /* ignorar */ } }); }

/** Datos de una pista (o de una intersección concreta) o null. */
export function lookupRunway(db, icao, rwy) {
  const r = db?.[String(icao || '').toUpperCase()]?.[String(rwy || '').toUpperCase()];
  return r || null;
}

const rwyParts = (id) => { const m = /^(\d{1,2})([LRC]?)$/i.exec(String(id || '').trim()); return m ? { n: parseInt(m[1], 10), s: m[2].toUpperCase() } : null; };
/** Las pistas se renumeran con la deriva magnética (25R pasa a 24R): busca en `list` la pista equivalente a `ident`
 *  (misma letra, número a ±2 o menos, cuenta circular de 36). Devuelve la propia si existe, o null si no hay equivalente. */
export function matchRunway(list, ident) {
  if (!list?.length) return null;
  const want = String(ident || '').trim().toUpperCase();
  if (list.includes(want)) return want;
  const w = rwyParts(want);
  if (!w) return null;
  let best = null, bd = 99;
  for (const id of list) {
    const p = rwyParts(id);
    if (!p || p.s !== w.s) continue;
    const d = Math.min((p.n - w.n + 36) % 36, (w.n - p.n + 36) % 36);
    if (d <= 2 && d < bd) { best = id; bd = d; }
  }
  return best;
}
