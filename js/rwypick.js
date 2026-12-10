// Pista que el piloto elige en la pestaña Pistas, aparte de la del plan y la del ATIS.
// Vale para un plan concreto: si llega otro plan de SimBrief, se vuelve a la del plan.
import { store } from './store.js';
import { signKey } from './signature.js';

export const getPick = (flight, icao) => (flight ? store.get().rwyPick?.[signKey(flight)]?.[icao] || null : null);

export function setPick(flight, icao, rwy) {
  if (!flight) return;
  const all = { ...(store.get().rwyPick || {}) }, k = signKey(flight), mine = { ...(all[k] || {}) };
  if (rwy) mine[icao] = rwy; else delete mine[icao];
  delete all[k];
  all[k] = mine;                                  // el último plan usado queda al final
  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - 8))) delete all[old];
  store.set({ rwyPick: all });
}
