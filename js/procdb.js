// Procedimientos por pista (EOSID y NADP). Todavía no hay base de datos: la EFB solo los muestra, el piloto no los escribe.
// Cuando llegue la base, basta con llamar a setProcedureDb({ LEMD: { '32L': { eosid: '…', nadp: '…' } } }) y se rellenan solos.
let DB = null;
const subs = new Set();
export const setProcedureDb = (db) => { DB = db || null; subs.forEach((f) => f()); };
export const lookupProcedures = (icao, rwy) => DB?.[String(icao || '').toUpperCase()]?.[String(rwy || '').toUpperCase()] || null;
export const onProcedureDb = (f) => { subs.add(f); return () => subs.delete(f); };
