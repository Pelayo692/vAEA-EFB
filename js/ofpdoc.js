/**
 * Localiza las secciones de un OFP de SimBrief en PDF: combustible, routing, flight log, NOTAMs, weather y mapas.
 * Trabaja sobre el texto de cada página, así que no depende de la maqueta exacta del plan: busca palabras de
 * cabecera y, además, los mismos datos que ya trae el plan (la ruta, los fijos, los NOTAM y los METAR/TAF).
 *
 * páginas: [{ n, items: [{ s: texto, y: posición vertical 0 (arriba) a 1 (abajo) }], img: tiene imágenes }]
 * pistas:  { idents: fijos del plan, notamIds: identificadores de NOTAM, route: ruta del plan, wx: METAR y TAF en bruto }
 * Devuelve [{ key, page, y }] ordenado por página y posición.
 */
export const SECTIONS = [
  { key: 'fuel', es: 'Combustible', en: 'Fuel' },
  { key: 'route', es: 'Routing', en: 'Routing' },
  { key: 'log', es: 'Flight log', en: 'Flight log' },
  { key: 'notam', es: 'NOTAMs', en: 'NOTAMs' },
  { key: 'wx', es: 'Weather', en: 'Weather' },
  { key: 'maps', es: 'Mapas', en: 'Maps' },
];

const norm = (s) => String(s).toUpperCase().replace(/\s+/g, ' ').trim();
const compact = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const text = (p) => norm(p.items.map((i) => i.s).join(' '));
const count = (re, s) => (s.match(re) || []).length;
const firstItem = (p, re, maxLen = 60) => p.items.find((i) => i.s.length <= maxLen && re.test(norm(i.s)));
const pos = (p, it, back = 0.012) => ({ page: p.n, y: it ? Math.max(0, it.y - back) : 0 });

function fuel(pages) {
  const companions = [/\bTRIP\b/, /\bCONT(INGENCY)?\b/, /\bALT(N|ERNATE)\b/, /\bRESERVE\b|\bFINRES\b/, /\bTAXI\b/, /\bEXTRA\b/, /\bREQ(UIRED|D)?\b/, /\bBLOCK\b|\bRAMP\b/, /\bMIN(IMUM)?\b/];
  let best = null;
  for (const p of pages) {
    const t = text(p);
    const score = Math.min(4, count(/FUEL/g, t)) + Math.min(6, companions.filter((re) => re.test(t)).length);
    if (score >= 5 && (!best || score > best.score)) best = { p, score };
  }
  if (!best) return null;
  return pos(best.p, firstItem(best.p, /^(PLAN(NED)?\s+)?FUEL\b/) || firstItem(best.p, /FUEL/, 40));
}

/** Routing: la ruta escrita (aerovías y puntos). Primero por la propia ruta del plan; si no, por la cabecera ROUTE / ROUTING. */
function routing(pages, routeStr) {
  const toks = norm(routeStr || '').split(' ').filter(Boolean);
  for (let i = 0; i + 3 <= toks.length; i++) {
    const w = toks.slice(i, i + 3);
    if (w.every((t) => t === 'DCT') || new Set(w).size < 3) continue;
    const seq = w.join(' ');
    for (const p of pages) {
      if (!text(p).includes(seq)) continue;
      const it = p.items.find((x) => norm(x.s).includes(w[0]) && norm(x.s).includes(w[1])) || p.items.find((x) => norm(x.s).includes(w[0]));
      return pos(p, it);
    }
  }
  for (const p of pages) {
    const it = firstItem(p, /^(ROUTING|ROUTE)\b/, 60);
    if (it && !/DIST|TIME|MAP|ENROUTE|ALTN|ALTERNATE/.test(norm(it.s))) return pos(p, it);
  }
  return null;
}

const LOG_HEAD = /^(FLIGHT ?LOG|FLT ?LOG|NAV ?LOG|NAVIGATION ?LOG|FLIGHT ?\/ ?NAV(IGATION)? ?LOG)\b/;
const COLUMNS = ['WAYPOINT', 'WPT', 'FIX', 'AWY', 'AIRWAY', 'DIST', 'ETE', 'ETA', 'FUEL', 'WIND', 'MORA', 'TAS', 'GS', 'TRK', 'HDG', 'FREQ', 'ISA', 'OAT', 'FREM'];

/** Flight log: la tabla con un fijo por línea (tiempo, combustible, viento). Por su cabecera o por los fijos del plan. */
function flightLog(pages, idents, routePage) {
  for (const p of pages) {
    const it = p.items.find((i) => i.s.length <= 60 && (LOG_HEAD.test(norm(i.s)) || /^(FLIGHT|NAV)(IGATION)?LOG/.test(compact(i.s))));
    if (it) return pos(p, it);
  }
  const ids = [...new Set((idents || []).map((x) => String(x).toUpperCase()).filter((x) => x.length >= 3))].slice(0, 80);
  const head = (p) => firstItem(p, /^(WAYPOINT|WPT|FIX|POINT)\b/);
  if (ids.length >= 4) {
    const set = new Set(ids);
    const scored = pages.map((p) => {
      const words = new Set(text(p).split(/[^A-Z0-9]+/));
      return { p, n: [...words].filter((t) => set.has(t)).length, cols: COLUMNS.filter((c) => words.has(c)).length };
    });
    const min = Math.min(6, Math.ceil(ids.length * 0.4));
    let cand = scored.filter((x) => x.n >= min && x.cols >= 3);
    if (!cand.length) cand = scored.filter((x) => x.n >= Math.max(min, Math.max(...scored.map((y) => y.n)) * 0.6));
    // Si la única candidata es la página de la ruta escrita y hay otra más adelante, es la otra.
    const other = cand.find((x) => x.p.n !== routePage);
    const hit = (other || cand[0])?.p;
    if (hit) {
      const h = head(hit);
      if (h) return pos(hit, h);
      const first = hit.items.find((i) => set.has(norm(i.s)));
      return pos(hit, first, 0.03);
    }
  }
  let best = null;
  for (const p of pages) { const c = count(/\b(WAYPOINT|WPT)\b/g, text(p)); if (c && (!best || c > best.c)) best = { p, c }; }
  return best ? pos(best.p, head(best.p)) : null;
}

function notam(pages, ids) {
  const wanted = (ids || []).map((x) => norm(x)).filter((x) => x.length >= 4);
  for (const p of pages) {
    const t = text(p);
    const hit = wanted.find((id) => t.includes(id));
    if (hit) return pos(p, firstItem(p, /^(.*\s)?NOTAMS?\b/, 40) || p.items.find((i) => norm(i.s).includes(hit)));
  }
  let best = null;
  for (const p of pages) { const c = count(/\bNOTAMS?\b/g, text(p)); if (c && (!best || c > best.c)) best = { p, c }; }
  if (!best || (best.c < 2 && best.p.n === 1 && pages.length > 1)) return null;
  return pos(best.p, firstItem(best.p, /^(.*\s)?NOTAMS?\b/, 40));
}

const WX_HEAD = /^(.*\s)?(WEATHER|METARS?|TAFS?|WX)\b/;
/** Weather: los METAR y TAF. Primero por los del propio plan (aeropuerto + hora); si no, por las palabras METAR y TAF. */
function weather(pages, raws) {
  const keys = (raws || []).map((r) => {
    const t = norm(r).split(' '), icao = t.find((x) => /^[A-Z]{4}$/.test(x)), time = t.find((x) => /^\d{6}Z$/.test(x));
    return icao && time ? { icao, time, key: `${icao} ${time}` } : null;
  }).filter(Boolean);
  if (keys.length) {
    let best = null;
    for (const p of pages) {
      const t = text(p), n = keys.filter((k) => t.includes(k.key) || (t.includes(k.icao) && t.includes(k.time))).length;
      if (n && (!best || n > best.n)) best = { p, n };
    }
    if (best) {
      const t0 = best.p.items.find((i) => keys.some((k) => norm(i.s).includes(k.time)));
      const heads = best.p.items.filter((i) => i.s.length <= 40 && WX_HEAD.test(norm(i.s)) && (!t0 || i.y <= t0.y));
      const head = heads.sort((a, b) => b.y - a.y)[0];
      return pos(best.p, head || t0);
    }
  }
  let any = null;
  for (const p of pages) {
    const c = count(/\b(METAR|TAF)\b/g, text(p));
    if (c >= 2) return pos(p, firstItem(p, WX_HEAD, 40));
    if (c && !any && p.n > 1) any = p;
  }
  return any ? pos(any, firstItem(any, WX_HEAD, 40)) : null;
}

function maps(pages) {
  let i = pages.length;
  while (i > 0 && pages[i - 1].img && text(pages[i - 1]).length < 700) i--;
  if (i < pages.length && i > 0) return { page: pages[i].n, y: 0 };
  for (const p of pages) {
    if (p.n === 1) continue;
    const it = firstItem(p, /^(ROUTE |FLIGHT |VERTICAL |ENROUTE )?(MAPS?|CHARTS?|PROFILE)$/, 30);
    if (it) return pos(p, it);
  }
  return null;
}

export function findSections(pages, hints = {}) {
  if (!pages?.length) return [];
  const route = routing(pages, hints.route);
  const found = {
    fuel: fuel(pages), route, log: flightLog(pages, hints.idents, route?.page), notam: notam(pages, hints.notamIds), wx: weather(pages, hints.wx), maps: maps(pages),
  };
  return SECTIONS.map((s) => (found[s.key] ? { key: s.key, ...found[s.key] } : null)).filter(Boolean)
    .sort((a, b) => a.page - b.page || a.y - b.y);
}
