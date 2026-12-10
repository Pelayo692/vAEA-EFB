// Tablas del FCOM para el despegue (perf-fcom.json). Como la base de pistas: cada piloto las carga una vez en su navegador
// (se guardan en IndexedDB) y no se publican con la EFB. Si el archivo estuviera en data/perf-fcom.json, se usa ese.
import { makeFcom } from './fcom.js';

const DB = 'aea-efb-perfdb', STORE = 'kv', KEY = 'perf_fcom';
let eng = null, meta = null;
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
async function idbSet(v) { try { const d = await idb(); await new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); if (v === null) t.objectStore(STORE).delete(KEY); else t.objectStore(STORE).put(v, KEY); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch { /* sin almacenamiento: queda en memoria */ } }

/** Texto JSON → motor. Lanza si no es un archivo de tablas válido. */
function build(text) {
  const b = JSON.parse(text);
  if (b?.format !== 'vaea-perf-fcom' || !b.ratings?.['26k']) throw new Error('formato');
  return { engine: makeFcom(b), meta: { ratings: Object.keys(b.ratings), source: b.source || '' } };
}

let loading = null;
export function loadPerfDb() {
  if (eng) return Promise.resolve(eng);
  if (!loading) {
    loading = (async () => {
      let raw = null;
      try { const r = await fetch('data/perf-fcom.json'); if (r.ok) raw = await r.text(); } catch { /* sin fichero incluido */ }
      for (const src of [raw, raw ? null : await idbGet()]) {
        if (!src) continue;
        try { const b = build(src); eng = b.engine; meta = b.meta; break; } catch { /* siguiente origen */ }
      }
      loading = null;
      return eng;
    })();
  }
  return loading;
}
export const getFcom = () => eng;
export const perfMeta = () => meta;
export const onPerfDb = (f) => { subs.add(f); return () => subs.delete(f); };
const notify = () => subs.forEach((f) => { try { f(); } catch { /* una vista rota no para a las demás */ } });

export async function importPerfFile(file) {
  const text = await file.text();
  const b = build(text);
  await idbSet(text);
  eng = b.engine; meta = b.meta; notify();
  return meta;
}
export async function clearPerfDb() { await idbSet(null); eng = null; meta = null; notify(); }
