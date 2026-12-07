// Formato y unidades de visualización (todo se guarda internamente en kg / hPa / ft / kt).
import { store } from './store.js';
import { conv, fmtNum } from './calc.js';

export const wUnit = () => store.get().settings.weight;
export const pUnit = () => store.get().settings.pressure;

/** Convierte un peso de la unidad `from` ('kg'|'lb') a la unidad elegida por el piloto. */
export const weightOut = (v, from = 'kg') => {
  if (v === null || v === undefined) return null;
  const kg = from === 'lb' ? conv.lbToKg(v) : v;
  return wUnit() === 'lb' ? conv.kgToLb(kg) : kg;
};
export const weightToKg = (v) => (wUnit() === 'lb' ? conv.lbToKg(v) : v);
export const fmtWeight = (v, from = 'kg') => (v === null || v === undefined ? '–' : `${fmtNum(weightOut(v, from))} ${wUnit()}`);

export const pressureOut = (hpa) => (pUnit() === 'inhg' ? conv.hpaToInhg(hpa) : hpa);
export const fmtPressure = (hpa) => (hpa === null || hpa === undefined ? '–' : pUnit() === 'inhg' ? `${fmtNum(conv.hpaToInhg(hpa), 2)} inHg` : `${fmtNum(hpa)} hPa`);

export const fmtAlt = (ft) => (ft === null || ft === undefined ? '–' : ft >= 18000 ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : `${fmtNum(ft)} ft`);

/** Segundos → "h:mm". */
export function fmtDur(s) {
  if (s === null || s === undefined || !isFinite(s)) return '–';
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export const fmtZ = (ms) => {
  if (ms === null || ms === undefined) return '–';
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
};

export const fmtDeg = (v) => (v === null || v === undefined ? '–' : `${String(Math.round(((v % 360) + 360) % 360) || 360).padStart(3, '0')}°`);
export { fmtNum };
