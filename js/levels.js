// Niveles de vuelo: regla semicircular estándar (este/oeste) y viento medio por nivel a partir del OFP.
const rad = (d) => (d * Math.PI) / 180;
const norm = (d) => ((d % 360) + 360) % 360;

/** 'E' (rumbo 000–179) u 'W' (180–359). */
export const hemisphere = (track) => (norm(track) < 180 ? 'E' : 'W');

/** Sentido al que pertenece un FL según la tabla estándar (con RVSM): 'E', 'W' o null si no es un nivel de la tabla. */
export function levelHemisphere(fl) {
  if (!Number.isFinite(fl) || fl % 10 !== 0 && fl <= 410) return null;
  if (fl <= 410) return (fl / 10) % 2 === 1 ? 'E' : 'W';
  if ((fl - 410) % 40 === 0) return 'E';
  if ((fl - 430) % 40 === 0) return 'W';
  return null;
}

export const levelOk = (fl, track) => levelHemisphere(fl) === hemisphere(track);

/** Niveles válidos para ese rumbo (de FL 100 a FL 510). */
export function validLevels(track) {
  const want = hemisphere(track), out = [];
  for (let fl = 100; fl <= 510; fl += 10) if (levelHemisphere(fl) === want) out.push(fl);
  for (let fl = 430; fl <= 510; fl += 20) if (levelHemisphere(fl) === want && !out.includes(fl)) out.push(fl);
  return [...new Set(out)].sort((a, b) => a - b);
}

/** El nivel válido inmediatamente por debajo y por encima. */
export function nearestLevels(track, fl) {
  const v = validLevels(track);
  return { down: [...v].reverse().find((x) => x < fl) ?? null, up: v.find((x) => x > fl) ?? null };
}

const trackOf = (f) => (Number.isFinite(f.trackMag) ? f.trackMag : f.trackTrue);

/**
 * Tramos de crucero agrupados por FIR y sentido: [{ fir, from, to, fl, hemi, ok, trkMin, trkMax, nm }].
 * El rumbo de un fijo es el del tramo que llega a él.
 */
export function levelChecks(navlog) {
  const rows = [];
  let cum = 0;
  (navlog || []).forEach((f, i, a) => {
    cum += f.distLeg || 0;
    if (!/^CRZ/i.test(f.stage || '') || !Number.isFinite(f.altFt) || f.altFt < 10000) return;
    const trk = trackOf(f);
    if (!Number.isFinite(trk)) return;
    const fl = Math.round(f.altFt / 100), hemi = hemisphere(trk), prev = a[i - 1];
    const last = rows[rows.length - 1];
    if (last && last.fir === (f.fir || '') && last.fl === fl && last.hemi === hemi) {
      last.to = f.ident; last.trkMin = Math.min(last.trkMin, trk); last.trkMax = Math.max(last.trkMax, trk); last.nm += f.distLeg || 0; last.endCum = cum;
    } else rows.push({ fir: f.fir || '', from: prev?.ident || f.ident, to: f.ident, fl, hemi, ok: levelHemisphere(fl) === hemi, trkMin: trk, trkMax: trk, nm: f.distLeg || 0, startCum: cum - (f.distLeg || 0), endCum: cum });
  });
  return rows;
}

/** Viento medio por nivel durante el crucero, ponderado por la longitud del tramo. Positivo = cola. */
export function windByLevel(navlog, planFl = null) {
  const acc = new Map();
  for (const f of navlog || []) {
    if (!/^CRZ/i.test(f.stage || '') || !f.windLevels?.length || !Number.isFinite(f.trackTrue)) continue;
    const w = Math.max(1, f.distLeg || 1);
    for (const l of f.windLevels) {
      if (!Number.isFinite(l.dir)) continue;
      const fl = Math.round(l.ft / 100), cur = acc.get(fl) || { w: 0, comp: 0, tw: 0, temp: 0 };
      cur.comp += -l.spd * Math.cos(rad(l.dir - f.trackTrue)) * w; cur.w += w;
      if (Number.isFinite(l.oat)) { cur.temp += l.oat * w; cur.tw += w; }
      acc.set(fl, cur);
    }
  }
  const rows = [...acc.entries()].map(([fl, c]) => ({ fl, comp: c.comp / c.w, temp: c.tw ? c.temp / c.tw : null, plan: fl === planFl })).sort((a, b) => b.fl - a.fl);
  const best = rows.reduce((m, r) => (r.comp > (m?.comp ?? -Infinity) ? r : m), null);
  if (best) best.best = true;
  return rows;
}

/** El OFP da la altitud/nivel de transición en pies (13000) o ya como nivel (140). Devuelve pies. */
export const transFt = (v) => (!Number.isFinite(v) || v <= 0 ? null : v < 1000 ? v * 100 : v);

/** MORA en pies. SimBrief la da ya en pies (6800); por si alguna vez viniera en centenas (68), se corrige. */
export const moraFt = (v) => (!Number.isFinite(v) || v <= 0 ? null : v < 1000 ? v * 100 : v);
