// Posición del sol y horas de luz sin red: fórmulas de la NOAA (precisión de ~1 minuto, de sobra para un cielo de EFB).
const RAD = Math.PI / 180;
const DAY = 86400e3;

const julian = (ms) => ms / DAY + 2440587.5;

/** { alt, az } del sol en grados (az medido desde el norte hacia el este) para una latitud/longitud y un instante. */
export function sunPos(lat, lon, ms) {
  const jd = julian(ms), n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (((gmst * 15 + lon) % 360) + 360) % 360 * RAD;
  const ha = lst - ra;
  const la = lat * RAD;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { alt: alt / RAD, az: ((az / RAD) + 360) % 360 };
}

/** Instante (ms) en que el sol cruza una altura dada (por defecto -0,833°: salida/puesta), buscando en el día UTC de `ms`. */
function crossing(lat, lon, dayStart, target, rising) {
  // La altura es continua: se busca el cambio de signo en pasos de 10 min y se afina por bisección.
  let prev = sunPos(lat, lon, dayStart).alt - target, prevT = dayStart;
  for (let t = dayStart + 600e3; t <= dayStart + DAY; t += 600e3) {
    const v = sunPos(lat, lon, t).alt - target;
    if ((rising && prev < 0 && v >= 0) || (!rising && prev >= 0 && v < 0)) {
      let a = prevT, b = t;
      for (let k = 0; k < 20; k++) { const mid = (a + b) / 2; const mv = sunPos(lat, lon, mid).alt - target; if ((mv >= 0) === rising) b = mid; else a = mid; }
      return (a + b) / 2;
    }
    prev = v; prevT = t;
  }
  return null;
}

/** Horas de luz del día UTC que contiene `ms`: { sunrise, sunset, dawn, dusk } en ms (null si no ocurre ese día, p. ej. sol de medianoche). */
export function sunTimes(lat, lon, ms) {
  // Una puesta que ocurre pasada la medianoche UTC (Oceanía, América) cae en el día UTC siguiente: se busca en una ventana centrada en el mediodía local.
  const solarNoon = ms - (((ms / DAY) % 1) * DAY) + 12 * 3600e3 - (lon / 15) * 3600e3;
  const start = solarNoon - DAY / 2;
  return {
    sunrise: crossing(lat, lon, start, -0.833, true), sunset: crossing(lat, lon, start, -0.833, false),
    dawn: crossing(lat, lon, start, -6, true), dusk: crossing(lat, lon, start, -6, false),
  };
}

/** Fase del día según la altura del sol. */
export function dayPhase(alt) {
  if (alt === null || alt === undefined) return null;
  if (alt > 6) return 'day';
  if (alt > -0.833) return 'golden';
  if (alt > -6) return 'civil';
  if (alt > -12) return 'nautical';
  return 'night';
}
