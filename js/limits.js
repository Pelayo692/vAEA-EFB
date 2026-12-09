// Límites de peso y centro de gravedad (CG, % MAC). Datos de la flota de Virtual Air Europa.
// Para añadir otro grupo de aviones basta con añadir otro objeto a GROUPS (con sus matrículas en `regs`).
// `takeoff`: [peso kg, límite delantero % MAC, límite trasero % MAC]; entre punto y punto se interpola en línea recta.
const GROUPS = [
  {
    regs: ['EC-LTM', 'EC-LQX', 'EC-LUT'], pax: 186, mtow: 79016,
    takeoff: [
      [36288, 12.77, 16.5], [61463, 9.57, 28.51], [62142, 9.61, 29.19], [66360, 11.29, 29.78],
      [73965, 14.33, 31.42], [78473, 15.87, 28.72], [78692, 15.94, 26.86], [78999, 17.96, 24.12],
    ],
  },
];

/** Grupo de la matrícula; si no está en ninguno se usa el primero (de momento es el único dato disponible). */
export const limitsFor = (reg) => GROUPS.find((g) => g.regs.includes(String(reg || '').toUpperCase())) || GROUPS[0];

/** Límites de CG (delantero, trasero) para un peso, por interpolación. Fuera del rango de la tabla usa el extremo. */
export function cgLimits(group, wKg) {
  const t = group.takeoff;
  if (wKg <= t[0][0]) return { fwd: t[0][1], aft: t[0][2] };
  for (let i = 1; i < t.length; i++) {
    if (wKg <= t[i][0]) {
      const [w0, f0, a0] = t[i - 1], [w1, f1, a1] = t[i], k = (wKg - w0) / (w1 - w0);
      return { fwd: f0 + k * (f1 - f0), aft: a0 + k * (a1 - a0) };
    }
  }
  return { fwd: t[t.length - 1][1], aft: t[t.length - 1][2] };
}

/** Comprueba peso y CG de despegue. Devuelve { ok, kind, wMin, wMax, fwd, aft } donde kind es 'w-high' | 'w-low' | 'cg-missing' | 'cg-low' | 'cg-high'. */
export function checkTakeoff({ wKg, cg, reg }) {
  const g = limitsFor(reg);
  const wMin = g.takeoff[0][0], wMax = g.mtow;
  const lim = cgLimits(g, Math.min(Math.max(wKg, wMin), wMax));
  const base = { wMin, wMax, fwd: lim.fwd, aft: lim.aft };
  if (wKg > wMax) return { ok: false, kind: 'w-high', ...base };
  if (wKg < wMin) return { ok: false, kind: 'w-low', ...base };
  if (!Number.isFinite(cg)) return { ok: false, kind: 'cg-missing', ...base };
  if (cg < lim.fwd) return { ok: false, kind: 'cg-low', ...base };
  if (cg > lim.aft) return { ok: false, kind: 'cg-high', ...base };
  return { ok: true, kind: 'ok', ...base };
}
