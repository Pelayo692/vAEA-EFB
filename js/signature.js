// Firma del briefing: vale para un plan concreto (si llega uno nuevo de SimBrief, hay que volver a firmar).
import { store, flightKey } from './store.js';

export const signKey = (flight) => `${flightKey(flight)}|${flight?.ofp?.generatedMs || flight?.ofp?.times?.schedOut || ''}`;
export const getSign = (flight = store.get().flight) => (flight ? store.get().signs?.[signKey(flight)] || null : null);

export function setSign(flight, v) {
  const signs = { ...(store.get().signs || {}) };
  const k = signKey(flight);
  if (v) signs[k] = v; else delete signs[k];
  // Solo se conservan las firmas de los últimos vuelos (la imagen ocupa unos KB).
  const keys = Object.keys(signs);
  if (keys.length > 8) for (const old of keys.filter((x) => x !== k).sort((a, b) => (signs[a].at || 0) - (signs[b].at || 0)).slice(0, keys.length - 8)) delete signs[old];
  store.set({ signs });
}
