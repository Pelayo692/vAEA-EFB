// Geometría de ruta: construye la polilínea del plan y proyecta la posición del avión sobre ella.
import { gcDistanceNm, intermediatePoint, bearingDeg, todPlan } from './calc.js';

export function buildRoute(flight) {
  const ofp = flight?.ofp;
  let pts = [];
  if (ofp?.navlog?.length) {
    pts = ofp.navlog.filter((f) => f.lat !== null && f.lon !== null)
      .map((f) => ({ ident: f.ident || '', via: f.via, lat: f.lat, lon: f.lon, altFt: f.altFt, stage: f.stage, sidstar: f.sidstar, ref: f }));
  }
  if (pts.length < 2 && flight?.posDep && flight?.posArr) {
    pts = [{ ident: flight.dep.icao, lat: flight.posDep.lat, lon: flight.posDep.lon }, { ident: flight.arr.icao, lat: flight.posArr.lat, lon: flight.posArr.lon }];
  }
  const o = ofp?.origin, d = ofp?.destination;
  if (pts.length < 2 && Number.isFinite(o?.lat) && Number.isFinite(o?.lon) && Number.isFinite(d?.lat) && Number.isFinite(d?.lon)) {
    pts = [{ ident: o.icao, lat: o.lat, lon: o.lon }, { ident: d.icao, lat: d.lat, lon: d.lon }];
  }
  let total = 0;
  pts.forEach((p, i) => {
    if (i === 0) { p.cum = 0; return; }
    total += gcDistanceNm(pts[i - 1].lat, pts[i - 1].lon, p.lat, p.lon);
    p.cum = total;
  });
  return { pts, total };
}

/** Punto sobre la ruta a `along` NM del origen. */
export function pointAt(route, along) {
  const { pts, total } = route;
  if (!pts.length) return null;
  const d = Math.max(0, Math.min(total, along));
  for (let i = 1; i < pts.length; i++) {
    if (d <= pts[i].cum || i === pts.length - 1) {
      const seg = pts[i].cum - pts[i - 1].cum;
      const f = seg > 0 ? (d - pts[i - 1].cum) / seg : 0;
      const [lat, lon] = intermediatePoint(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon, Math.max(0, Math.min(1, f)));
      return { lat, lon, hdg: bearingDeg(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon), seg: i };
    }
  }
  return null;
}

/** Proyección plana local de la posición sobre cada tramo; devuelve distancia recorrida por la ruta. */
export function progress(route, lat, lon) {
  const { pts, total } = route;
  if (pts.length < 2 || lat === null || lon === null) return null;
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
    const ax = a.lon * k * 60, ay = a.lat * 60, bx = b.lon * k * 60, by = b.lat * 60, px = lon * k * 60, py = lat * 60;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
    const dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (!best || dist < best.xtk) best = { xtk: dist, seg: i, t };
  }
  const a = pts[best.seg - 1], b = pts[best.seg];
  const along = a.cum + (b.cum - a.cum) * best.t;
  return { along, dtg: Math.max(0, total - along), xtkNm: best.xtk, nextIdx: best.t >= 1 ? Math.min(best.seg + 1, pts.length - 1) : best.seg, pct: total > 0 ? Math.min(1, along / total) : 0 };
}

/** Punto de descenso: el del plan (fix "TOD") o, si no hay, el calculado con regla de 3°. */
export function findTod(route, flight, gsKt = 430) {
  const pts = route.pts;
  const fix = pts.find((p) => /^TOD$/i.test(p.ident));
  if (fix) return { along: fix.cum, source: 'plan' };
  const alt = flight?.ofp?.cruiseAlt || flight?.cruiseAlt;
  if (!alt || !route.total) return null;
  const elev = flight?.ofp?.destination?.elevFt ?? 0;
  const { distNm } = todPlan({ altFrom: alt, altTo: elev + 1500, gsKt, angleDeg: 3 });
  const along = Math.max(0, route.total - distNm);
  return along > 0 ? { along, source: 'calculado' } : null;
}

/** Componente de viento (positivo = cola) en cada waypoint, a partir del rumbo del tramo siguiente. */
export function windProfile(route) {
  const out = [];
  route.pts.forEach((p, i) => {
    const r = p.ref;
    if (!r || r.windDir === null || r.windSpd === null) return;
    const nxt = route.pts[i + 1] || route.pts[i - 1];
    if (!nxt) return;
    const trk = i + 1 < route.pts.length ? bearingDeg(p.lat, p.lon, nxt.lat, nxt.lon) : bearingDeg(nxt.lat, nxt.lon, p.lat, p.lon);
    const a = (r.windDir - trk) * Math.PI / 180;
    out.push({ ident: p.ident, cum: p.cum, tail: -r.windSpd * Math.cos(a), spd: r.windSpd, dir: r.windDir, altFt: p.altFt });
  });
  return out;
}
