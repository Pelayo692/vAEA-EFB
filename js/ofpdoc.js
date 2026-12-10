/**
 * Localiza las secciones de un OFP de SimBrief en PDF (combustible, puntos, NOTAMs, meteorología, mapas).
 * Trabaja sobre el texto de cada página, así que no depende de la maqueta exacta del plan: busca palabras
 * de cabecera y, para los puntos y los NOTAMs, los mismos datos que ya trae el plan (identificadores).
 *
 * páginas: [{ n, items: [{ s: texto, y: posición vertical 0 (arriba) a 1 (abajo) }], img: tiene imágenes }]
 * pistas:  { idents: [identificadores de los puntos de la ruta], notamIds: [identificadores de NOTAM] }
 * Devuelve [{ key, page, y }] ordenado por página y posición.
 */
export const SECTIONS = [
  { key: 'fuel', es: 'Combustible', en: 'Fuel' },
  { key: 'route', es: 'Puntos', en: 'Waypoints' },
  { key: 'notam', es: 'NOTAMs', en: 'NOTAMs' },
  { key: 'wx', es: 'Meteorología', en: 'Weather' },
  { key: 'maps', es: 'Mapas', en: 'Maps' },
];

const up = (p) => p.items.map((i) => i.s).join(' ').toUpperCase();
const count = (re, s) => (s.match(re) || []).length;
const firstItem = (p, re, maxLen = 60) => p.items.find((i) => i.s.length <= maxLen && re.test(i.s.trim().toUpperCase()));
const pos = (p, it, back = 0.012) => ({ page: p.n, y: it ? Math.max(0, it.y - back) : 0 });

function fuel(pages) {
  const companions = [/\bTRIP\b/, /\bCONT(INGENCY)?\b/, /\bALT(N|ERNATE)\b/, /\bRESERVE\b|\bFINRES\b/, /\bTAXI\b/, /\bEXTRA\b/, /\bREQ(UIRED|D)?\b/, /\bBLOCK\b|\bRAMP\b/, /\bMIN(IMUM)?\b/];
  let best = null;
  for (const p of pages) {
    const t = up(p);
    const score = Math.min(4, count(/FUEL/g, t)) + Math.min(6, companions.filter((re) => re.test(t)).length);
    if (score >= 5 && (!best || score > best.score)) best = { p, score };
  }
  if (!best) return null;
  const it = firstItem(best.p, /^(PLAN(NED)?\s+)?FUEL\b/) || firstItem(best.p, /FUEL/, 40);
  return pos(best.p, it);
}

function route(pages, idents) {
  const ids = [...new Set((idents || []).map((x) => String(x).toUpperCase()).filter((x) => x.length >= 3))].slice(0, 80);
  if (ids.length >= 4) {
    const set = new Set(ids);
    const scored = pages.map((p) => {
      const seen = new Set(up(p).split(/[^A-Z0-9]+/).filter((t) => set.has(t)));
      return { p, n: seen.size };
    });
    const max = Math.max(...scored.map((x) => x.n));
    if (max >= Math.min(6, Math.ceil(ids.length * 0.4))) {
      const hit = scored.find((x) => x.n >= max * 0.6);
      const head = firstItem(hit.p, /^(WAYPOINT|WPT|NAV ?LOG|FIX|POINT)/);
      if (head) return pos(hit.p, head);
      const first = hit.p.items.find((i) => set.has(i.s.trim().toUpperCase()));
      return pos(hit.p, first, 0.03);
    }
  }
  let best = null;
  for (const p of pages) { const c = count(/\b(WAYPOINT|WPT|NAV ?LOG)\b/g, up(p)); if (c && (!best || c > best.c)) best = { p, c }; }
  return best ? pos(best.p, firstItem(best.p, /^(WAYPOINT|WPT|NAV ?LOG)/)) : null;
}

function notam(pages, ids) {
  const wanted = (ids || []).map((x) => String(x).toUpperCase().trim()).filter((x) => x.length >= 4);
  for (const p of pages) {
    const t = up(p);
    const hit = wanted.find((id) => t.includes(id));
    if (hit) return pos(p, firstItem(p, /^(.*\s)?NOTAMS?\b/, 40) || p.items.find((i) => i.s.toUpperCase().includes(hit)));
  }
  let best = null;
  for (const p of pages) { const c = count(/\bNOTAMS?\b/g, up(p)); if (c && (!best || c > best.c)) best = { p, c }; }
  if (!best || (best.c < 2 && best.p.n === 1 && pages.length > 1)) return null;
  return pos(best.p, firstItem(best.p, /^(.*\s)?NOTAMS?\b/, 40));
}

function wx(pages) {
  let best = null;
  for (const p of pages) { const c = count(/\b(METAR|TAF)\b/g, up(p)); if (c >= 2) return pos(p, firstItem(p, /^(.*\s)?(METARS?|TAFS?|WEATHER)\b/, 40)); if (c && !best) best = p; }
  return best ? pos(best, firstItem(best, /^(.*\s)?(METARS?|TAFS?|WEATHER)\b/, 40)) : null;
}

function maps(pages) {
  let i = pages.length;
  while (i > 0 && pages[i - 1].img && up(pages[i - 1]).length < 700) i--;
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
  const found = {
    fuel: fuel(pages), route: route(pages, hints.idents), notam: notam(pages, hints.notamIds), wx: wx(pages), maps: maps(pages),
  };
  return SECTIONS.map((s) => (found[s.key] ? { key: s.key, ...found[s.key] } : null)).filter(Boolean)
    .sort((a, b) => a.page - b.page || a.y - b.y);
}
