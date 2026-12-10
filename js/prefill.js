// Datos que otra app (p. ej. Flight → Pistas) deja puestos para que Performance abra ya con el aeropuerto y la pista elegidos.
// Se leen sin borrarlos (Performance se repinta varias veces al cargar sus bases) y se borran al salir de Performance o a los pocos segundos.
let pending = null, timer = null;

/** kind: 'takeoff' | 'dispatch' (aterrizaje, despacho). */
export function setPerfPrefill(p) {
  pending = p ? { ...p } : null;
  clearTimeout(timer);
  if (pending) timer = setTimeout(() => { pending = null; }, 6000);
}
export const peekPerfPrefill = () => pending;
export const forgetPerfPrefill = () => { pending = null; clearTimeout(timer); };
