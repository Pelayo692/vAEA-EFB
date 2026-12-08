import { CONFIG } from '../config.js';
import { h, icon, clear, svg, toast } from '../util.js';
import { empty } from '../ui.js';
import { buildRoute, progress, findTod, pointAt } from '../nav.js';
import { fetchMetars } from '../wx.js';
import { parseMetar } from '../metar.js';
import { fmtNum, fmtDur, fmtAlt } from '../fmt.js';
import { fetchAirportPos } from '../wx.js';
import { intermediatePoint } from '../calc.js';
import { stationNames, splitStation, airportCity } from '../stations.js';
import { fetchVatsim, loadAirportCities, loadAirportNames, loadAirportPos, loadAreas, traconFor, firFor } from '../network.js';

const PLANE = 'M12 2c.8 0 1.5.7 1.5 1.5V9l8 4.5v2l-8-2V18l2 1.5V21l-3.5-1L8.5 21v-1.5l2-1.5v-4.5l-8 2v-2l8-4.5V3.5C10.5 2.7 11.2 2 12 2z';

export function mount(root, ctx) {
  const { store, telemetry } = ctx;
  const L = window.L;
  const wrap = h('div', { class: 'mapwrap' });
  const view = h('div', { class: 'view full' }, wrap);
  root.append(view);

  if (!L) { wrap.append(empty('El mapa no se pudo cargar', 'Falta la librería del mapa (vendor/leaflet). Vuelve a desplegar la app completa.')); return null; }

  const { flight } = store.get();
  const route = flight ? buildRoute(flight) : { pts: [], total: 0 };
  if (route.pts.length < 2) {
    wrap.append(empty('No hay ruta que dibujar', 'Carga un plan de SimBrief o crea un vuelo manual con origen y destino para verlo en el mapa.', h('button', { class: 'btn primary', type: 'button', onClick: () => ctx.go('vuelo') }, 'Ir a Vuelo')));
    return null;
  }

  const mapEl = h('div', { id: 'map', role: 'application', 'aria-label': 'Mapa de la ruta' });
  wrap.append(mapEl);
  const map = L.map(mapEl, { zoomControl: false, attributionControl: true, preferCanvas: true, worldCopyJump: true });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer(CONFIG.map.tiles, { attribution: CONFIG.map.attribution, maxZoom: 18 }).addTo(map);

  const st = store.get().settings;
  mapEl.classList.toggle('night-tiles', st.mapNight && document.documentElement.getAttribute('data-theme') !== 'day');
  const latlngs = route.pts.map((p) => [p.lat, p.lon]);
  const routeColor = getComputedStyle(document.documentElement).getPropertyValue('--route').trim() || '#ff5fd2';
  const mutedColor = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#92a6b9';
  const line = L.polyline(latlngs, { color: routeColor, weight: 4, opacity: 0.95 }).addTo(map);
  const flown = L.polyline([], { color: mutedColor, weight: 4, opacity: 0.9 }).addTo(map);
  map.fitBounds(line.getBounds(), { padding: [70, 70] });

  // Waypoints: círculos pequeños, con nombre al acercar el zoom.
  // Radioayudas: VOR (hexágono con punto) y NDB (círculo punteado), con su frecuencia. Resto: círculo pequeño.
  const navaid = (p) => {
    const t = String(p.type || '').toLowerCase();
    const n = parseFloat(String(p.freq || '').replace(',', '.'));
    if (/vor|dme|tacan/.test(t)) return { kind: 'vor', freq: Number.isFinite(n) ? (n > 1000 ? n / 1000 : n).toFixed(2) : '' };
    if (/ndb/.test(t)) return { kind: 'ndb', freq: Number.isFinite(n) ? String(Math.round(n > 100000 ? n / 1000 : n)) : '' };
    return null;
  };
  const navSvg = (kind) => kind === 'vor'
    ? `<svg viewBox="0 0 24 24" width="20" height="20"><polygon points="12,2.5 20.2,7.25 20.2,16.75 12,21.5 3.8,16.75 3.8,7.25" fill="#0a121a" stroke="${routeColor}" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="${routeColor}"/></svg>`
    : `<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="8.5" fill="#0a121a" stroke="${routeColor}" stroke-width="2" stroke-dasharray="2.5 2.5"/><circle cx="12" cy="12" r="2" fill="${routeColor}"/></svg>`;
  const wps = route.pts.map((p, i) => {
    if (/^(TOC|TOD)$/i.test(p.ident || '')) return null; // de momento no se muestran
    // Solo el propio aeropuerto no lleva círculo: si el primer punto del plan es una ayuda o fijo (p. ej. SSY), se dibuja.
    const isApt = /^apt/i.test(p.type || '') || p.ident === flight.dep.icao || p.ident === flight.arr.icao;
    const edge = (i === 0 || i === route.pts.length - 1) && (isApt || !p.type);
    const na = !edge && navaid(p);
    let m, label;
    if (na) {
      m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'navaid-icon', html: navSvg(na.kind), iconSize: [20, 20], iconAnchor: [10, 10] }), keyboard: false, interactive: false }).addTo(map);
      label = `${p.ident || ''}${na.freq ? ` ${na.freq}` : ''}`;
    } else {
      m = L.circleMarker([p.lat, p.lon], { radius: edge ? 0 : 3.5, color: routeColor, weight: 2, fillColor: '#0a121a', fillOpacity: 1 }).addTo(map);
      label = p.ident || '';
    }
    // Los extremos son los aeropuertos: su pin ya dice el código, y una segunda etiqueta taparía las letras del ATIS.
    if (!edge) m.bindTooltip(h('span', {}, label), { permanent: true, direction: 'top', offset: [0, na ? -10 : -4], className: 'wp-label', opacity: 1 });
    return m;
  }).filter(Boolean);
  const paintLabels = () => { const show = map.getZoom() >= 7; wps.forEach((m) => { const t = m.getTooltip(); if (t?.getElement?.()) t.getElement().style.display = show ? '' : 'none'; }); };
  map.on('zoomend', paintLabels); map.whenReady(() => setTimeout(paintLabels, 0));

  // Aeropuertos con categoría de vuelo (se rellena al llegar el METAR).
  const pins = {}, pinAt = {};
  const addPin = (icao, p) => {
    if (!icao) return;
    const el = h('div', { class: 'apt-pin UNK' }, icao);
    const mk = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: el, iconSize: [40, 22], iconAnchor: [20, -10] }), zIndexOffset: 500, keyboard: false }).addTo(map);
    pins[icao] = el; pinAt[icao] = p;
    loadAirportNames().then((m) => { if (m[icao]) el.title = `${icao} · ${m[icao]}`; });
    return mk;
  };
  // El pin va dentro del aeropuerto (no en el primer punto de la ruta, que puede quedar fuera), y se une con la ruta.
  // Algunos aeropuertos grandes llevan un punto fijo mejor (terminal / torre); el resto usa el punto de referencia.
  const PIN_AT = { LEMD: { lat: 40.4702, lon: -3.5683 } };
  const aptPos = (icao, o, pos, fallback) => PIN_AT[icao] || (Number.isFinite(o?.lat) && Number.isFinite(o?.lon) ? o : Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon) ? pos : fallback);
  const pinWithLink = (icao, o, pos, end) => {
    const at = aptPos(icao, o, pos, end);
    addPin(icao, at);
    if (end && Math.abs(at.lat - end.lat) + Math.abs(at.lon - end.lon) > 0.002) L.polyline([[at.lat, at.lon], [end.lat, end.lon]], { color: routeColor, weight: 4, opacity: 0.95 }).addTo(map);
  };
  pinWithLink(flight.dep.icao, flight.ofp?.origin, flight.posDep, route.pts[0]);
  pinWithLink(flight.arr.icao, flight.ofp?.destination, flight.posArr, route.pts[route.pts.length - 1]);
  const alt = flight.ofp?.alternate;
  if (alt?.icao && alt.lat !== null) addPin(alt.icao, alt);
  fetchMetars(Object.keys(pins)).then((m) => {
    Object.entries(m).forEach(([icao, raw]) => { const el = pins[icao]; if (el) el.className = `apt-pin ${parseMetar(raw).category}`; });
  }).catch(() => { /* sin meteorología, los pines quedan en gris */ });

  // Avión
  const planeEl = h('div', { class: 'plane-icon' }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: PLANE })));
  let plane = null;
  let follow = !!st.mapFollow;

  const hud = { dtg: h('b', {}, '–'), hdg: h('b', {}, '–'), gs: h('b', {}, '–'), alt: h('b', {}, '–'), ft: h('b', {}, '–') };
  const ftCell = h('div', { hidden: true }, h('small', {}, 'Tiempo de vuelo'), hud.ft);
  const mk = (l, v) => h('div', {}, h('small', {}, l), v);
  const hudEl = h('div', { class: 'hud', role: 'status', 'aria-live': 'off', hidden: true }, mk('Distancia', hud.dtg), ftCell, mk('Rumbo', hud.hdg), mk('Vel. suelo', hud.gs), mk('Altitud', hud.alt));
  wrap.append(h('div', { class: 'map-hud' }, hudEl));

  const followBtn = h('button', { class: 'btn icon', type: 'button', 'aria-pressed': String(follow), 'aria-label': 'Seguir al avión', title: 'Seguir al avión', onClick: () => {
    follow = !follow; followBtn.setAttribute('aria-pressed', String(follow)); followBtn.style.borderColor = follow ? 'var(--accent)' : ''; store.setSettings({ mapFollow: follow });
    if (follow && plane) map.panTo(plane.getLatLng());
  } }, icon('target', 22));
  followBtn.style.borderColor = follow ? 'var(--accent)' : '';
  const fitBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Ver toda la ruta', title: 'Ver toda la ruta', onClick: () => { follow = false; followBtn.style.borderColor = ''; map.fitBounds(line.getBounds(), { padding: [70, 70] }); } }, icon('map', 22));
  const nightBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Alternar mapa oscuro', title: 'Mapa oscuro', onClick: () => { const on = !mapEl.classList.contains('night-tiles'); mapEl.classList.toggle('night-tiles', on); store.setSettings({ mapNight: on }); } }, icon('moon', 22));
  wrap.append(h('div', { class: 'map-tools' }, followBtn, fitBtn, nightBtn));


  // Red online (VATSIM): panel arriba a la derecha para elegir qué se ve.
  const netGroup = L.layerGroup().addTo(map);
  const areaGroup = L.layerGroup().addTo(map);
  let netData = null, netTimer = null;
  const layers = () => store.get().settings.netLayers || {};
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const BADGE = { DEL: ['D', 'del'], GND: ['G', 'gnd'], TWR: ['T', 'twr'], ATIS: ['A', 'atis'] };
  // Etiqueta fija con el indicativo de cada área (sin frecuencia). Al pasar el ratón se resalta su área; al tocarla sale la frecuencia.
  const labelGroup = L.layerGroup().addTo(map);
  let areaLabels = [];
  const placeLabels = () => {
    labelGroup.clearLayers();
    areaLabels.forEach(({ poly, name, freq, kind, base, hot, who }) => {
      const bb = poly.getBounds();
      const at = kind === 'app' ? [bb.getNorth(), bb.getCenter().lng] : bb.getCenter();
      const mk = L.marker(at, { icon: L.divIcon({ className: '', html: `<div class="net-freq ${kind}">${esc(name)}</div>`, iconSize: [0, 0] }), keyboard: false, zIndexOffset: 250 }).addTo(labelGroup);
      mk.bindPopup(`${(who?.names || [name]).map((n) => `<b>${esc(n)}</b>`).join('<br>')}<br><small>${esc(name)}${who?.person ? ` · ${esc(who.person)}` : ''}</small><br>${esc(freq || '—')}`, { closeButton: false, offset: [0, -4], className: 'net-pop' });
      mk.on('mouseover', () => { poly.setStyle(hot); poly.bringToFront(); mk.getElement()?.firstChild?.classList.add('hot'); });
      mk.on('mouseout', () => { poly.setStyle(base); mk.getElement()?.firstChild?.classList.remove('hot'); });
    });
  };
  const areaLabel = (poly, name, freq, kind, base, hot, who) => { areaLabels.push({ poly, name, freq, kind, base, hot, who }); return poly; };
  const paintAreas = async () => {
    areaGroup.clearLayers(); areaLabels = []; placeLabels();
    const on = layers();
    if (!netData || !(on.app || on.ctr)) return;
    const areas = await loadAreas();
    if (!areas) return;
    if (on.ctr) netData.centers.forEach((c) => {
      const hit = firFor(c.call, areas.fir), polys = hit?.polys;
      const base = { color: '#3ddc84', weight: 1, opacity: 0.7, fillColor: '#3ddc84', fillOpacity: 0.16 }, hot = { color: '#7dffb0', weight: 3, opacity: 1, fillOpacity: 0.34 };
      if (polys) areaLabel(L.polygon(polys, { ...base, interactive: false }).addTo(areaGroup), c.call.replace(/_CTR$|_FSS$/, ''), c.freq, 'ctr', base, hot, { names: stationNames({ city: hit.city, role: hit.role }), person: c.name });
    });
    if (on.app) netData.approach.forEach((a) => {
      const hit = traconFor(a.call, areas.tr), polys = hit?.polys;
      const base = { color: '#ff9a2e', weight: 2, opacity: 0.95, fill: false }, hot = { color: '#ffd08a', weight: 5, opacity: 1 };
      if (polys) areaLabel(L.polygon(polys, { ...base, interactive: false }).addTo(areaGroup), a.call.replace(/_(APP|DEP)$/, '') + (a.call.endsWith('_DEP') ? ' DEP' : ' APP'), a.freq, 'app', base, hot, { names: (() => { const sp = splitStation(hit.name); return stationNames({ city: sp.city, role: sp.role }); })(), person: a.name });
    });
    placeLabels();
  };
  let apNames = {}, apCity = {};
  loadAirportCities().then((m) => { apCity = m; });
  loadAirportNames().then((m) => { apNames = m; if (netData) paintNet(); });
  let popOpen = false; // con un menú abierto no se repinta (cerraría el menú)
  map.on('popupopen', () => { popOpen = true; }); map.on('popupclose', () => { popOpen = false; });
  const paintNet = () => {
    netGroup.clearLayers();
    if (!netData) return;
    const on = layers(), b = map.getBounds().pad(0.2), z = map.getZoom();
    // Aeropuertos: una sola letra por tipo aunque haya varias posiciones; al tocar sale el menú con cada una y su frecuencia.
    const posNames = (a, p) => stationNames({ city: airportCity(a.icao, apNames[a.icao], apCity[a.icao]), role: p.kind, qual: p.call.split('_').slice(1, -1).join(' ') });
    if (on.atc) netData.airports.map((a) => ({ a, pa: pinAt[a.icao] })).filter(({ a, pa }) => b.contains(pa ? [pa.lat, pa.lon] : [a.lat, a.lon])).forEach(({ a, pa }) => {
      const chips = [...new Set(a.pos.filter((p) => BADGE[p.kind]).map((p) => p.kind))].map((k) => `<i class="nb ${BADGE[k][1]}">${BADGE[k][0]}</i>`).join('');
      if (!chips) return;
      const rows = a.pos.map((p) => `<div class="net-row">${posNames(a, p).map((n) => `<b>${esc(n)}</b>`).join('<br>')} ${esc(p.freq)}${p.name && p.kind !== 'ATIS' ? `<br><small>${esc(p.call)} · ${esc(p.name)}</small>` : ''}</div>`).join('');
      // En los aeropuertos de la ruta las letras van justo encima de su etiqueta (que ya dice el código); en el resto, sobre el aeropuerto con su código.
      const html = pa ? `<div class="net-atc above"><span>${chips}</span></div>` : `<div class="net-atc"><strong>${esc(a.icao)}</strong>${z >= 8 && apNames[a.icao] ? `<em>${esc(apNames[a.icao])}</em>` : ''}<span>${chips}</span></div>`;
      L.marker(pa ? [pa.lat, pa.lon] : [a.lat, a.lon], { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), keyboard: false, zIndexOffset: 600 })
        .bindPopup(`<b>${esc(a.icao)}</b>${apNames[a.icao] ? ` <small>${esc(apNames[a.icao])}</small>` : ''}${rows}`, { closeButton: false, offset: [0, pa ? -26 : -10], className: 'net-pop', autoPan: false }).addTo(netGroup);
    });
    // Pilotos: sin el propio avión. Al tocar uno se dibuja su recorrido (el que se ha visto mientras el mapa está abierto).
    if (on.pilots && z >= 6) netData.pilots.filter((p) => p.call.toUpperCase() !== ownCall && b.contains([p.lat, p.lon])).slice(0, 500).forEach((p) => {
      const el = `<svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(p.hdg || 0)}deg)"><path d="${PLANE}"/></svg>${z >= 7 ? `<span class="np-call">${esc(p.call)}</span>` : ''}`;
      const mk = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: `net-pilot${p.call === picked ? ' sel' : ''}`, html: el, iconSize: [18, 18], iconAnchor: [9, 9] }), keyboard: false, zIndexOffset: 100 })
        .bindTooltip(`${esc(p.call)} · ${fmtAlt(p.alt)} · ${fmtNum(p.gs)} kt${p.dep || p.arr ? ` · ${esc(p.dep)}→${esc(p.arr)}` : ''}`, { direction: 'top', className: 'wp-label', opacity: 1 }).addTo(netGroup);
      mk.on('click', (e) => { L.DomEvent.stopPropagation(e); picked = p.call === picked ? null : p.call; paintNet(); });
    });
    paintPicked();
  };
  // Recorrido del piloto elegido, coloreado por altura como el tuyo. Parte del aeropuerto de salida (línea discontinua).
  const ownCall = String(flight.callsign || '').toUpperCase();
  const trackGroup = L.layerGroup().addTo(map);
  let picked = null; const hist = new Map();
  const recordPilots = () => {
    if (!netData || !layers().pilots) return;
    for (const p of netData.pilots) {
      const h2 = hist.get(p.call) || []; const last = h2[h2.length - 1];
      if (!last || Math.hypot(p.lat - last.lat, (p.lon - last.lon) * Math.cos(p.lat * Math.PI / 180)) > 0.005) { h2.push({ lat: p.lat, lon: p.lon, alt: p.alt }); if (h2.length > 400) h2.shift(); }
      hist.set(p.call, h2);
    }
  };
  const paintPicked = async () => {
    trackGroup.clearLayers();
    const p = picked && netData?.pilots.find((x) => x.call === picked);
    if (!p) return;
    const pts = [...(hist.get(p.call) || [])]; if (!pts.length || pts[pts.length - 1].lat !== p.lat) pts.push({ lat: p.lat, lon: p.lon, alt: p.alt });
    for (let i = 1; i < pts.length; i++) L.polyline([[pts[i - 1].lat, pts[i - 1].lon], [pts[i].lat, pts[i].lon]], { color: altColor((pts[i - 1].alt + pts[i].alt) / 2), weight: 4, opacity: 0.95, lineCap: 'round', interactive: false }).addTo(trackGroup);
    // Ruta prevista (su plan, en línea recta entre salida y llegada): línea discontinua semitransparente por debajo;
    // el recorrido real que se ha visto va encima, grueso y con color de altura.
    const pos = await loadAirportPos();
    const at = async (icao) => { const q = pos[icao]; if (q) return { lat: q[0], lon: q[1] }; return icao ? fetchAirportPos(icao) : null; };
    const [from, to] = await Promise.all([at(p.dep), at(p.arr)]);
    if (from && to && picked === p.call) {
      const line2 = Array.from({ length: 41 }, (_, i) => intermediatePoint(from.lat, from.lon, to.lat, to.lon, i / 40));
      L.polyline(line2, { color: '#cfe0f0', weight: 3, opacity: 0.45, dashArray: '6 8', interactive: false }).addTo(trackGroup).bringToBack();
    }
  };
  map.on('click', () => { if (picked) { picked = null; paintNet(); } });
  const refreshNet = async () => {
    const on = layers();
    if (!(on.atc || on.app || on.ctr || on.pilots)) { netData = null; netGroup.clearLayers(); areaGroup.clearLayers(); areaLabels = []; placeLabels(); return; }
    try { netData = await fetchVatsim(); } catch { if (!netData) toast('No se pudieron cargar los datos de VATSIM.', 'info'); }
    recordPilots(); if (!popOpen) paintNet(); paintAreas();
  };
  const startNet = () => { clearInterval(netTimer); refreshNet(); netTimer = setInterval(refreshNet, 30000); };
  map.on('moveend', () => { if (!popOpen) paintNet(); });
  const netBox = (key, label) => {
    const input = h('input', { type: 'checkbox', checked: !!layers()[key], onChange: () => { store.setSettings({ netLayers: { ...layers(), [key]: input.checked } }); startNet(); } });
    return h('label', { class: 'net-opt' }, input, h('span', {}, label));
  };
  const netPanel = h('div', { class: 'net-panel', hidden: true },
    h('div', { class: 'net-net' }, h('b', {}, 'VATSIM')),
    netBox('atc', 'Aeropuertos (Delivery, Ground, Torre, ATIS)'), netBox('app', 'Aproximación (área)'), netBox('ctr', 'Control / centros (área)'), netBox('pilots', 'Otros pilotos'),
    h('div', { class: 'net-net soon' }, h('b', {}, 'IVAO'), h('small', {}, 'En desarrollo')));
  const netBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Red online', title: 'Red online', onClick: () => { netPanel.hidden = !netPanel.hidden; netBtn.setAttribute('aria-pressed', String(!netPanel.hidden)); } }, icon('globe', 22));
  wrap.append(h('div', { class: 'net-tools' }, netBtn, netPanel));
  if (layers().atc || layers().app || layers().ctr || layers().pilots) startNet();

  // Rastro real recorrido: el color cambia poco a poco con la altura (verde abajo, azul y violeta, y fucsia en lo más alto)
  const MAX_ALT = 50000;
  const altColor = (alt) => `hsl(${Math.round(140 + 175 * Math.min(1, Math.max(0, (alt ?? 0) / MAX_ALT)))} 85% 55%)`;
  let drawn = 0, trailRef = telemetry.trail;
  const trailGroup = L.layerGroup().addTo(map);
  const legend = h('div', { class: 'trail-legend', hidden: true }, h('small', {}, 'Altura (×1000 ft)'),
    h('div', { class: 'trail-bar', style: `background: linear-gradient(to right, ${[0, 10000, 20000, 30000, 40000, 50000].map((a, i) => `${altColor(a)} ${i * 20}%`).join(', ')})` }),
    h('div', { class: 'trail-ticks' }, ['0', '10', '20', '30', '40', '50'].map((t) => h('span', {}, t))));
  wrap.append(legend);
  const paintTrail = () => {
    if (trailRef !== telemetry.trail || telemetry.trail.length < drawn) { trailRef = telemetry.trail; trailGroup.clearLayers(); drawn = 0; }
    const t = telemetry.trail;
    for (; drawn < t.length; drawn++) {
      const p = t[drawn], prev = t[drawn - 1];
      if (prev) L.polyline([[prev.lat, prev.lon], [p.lat, p.lon]], { color: altColor((prev.alt + p.alt) / 2), weight: 5, opacity: 0.95, lineCap: 'round', interactive: false }).addTo(trailGroup);
    }
    legend.hidden = t.length < 2;
  };

  const update = () => {
    const d = telemetry.data;
    paintTrail();
    if (!d || telemetry.status === 'off') { hudEl.hidden = true; return; }
    hudEl.hidden = false;
    if (!plane) {
      plane = L.marker([d.lat, d.lon], { icon: L.divIcon({ className: '', html: planeEl, iconSize: [40, 40], iconAnchor: [20, 20] }), zIndexOffset: 1000, keyboard: false }).addTo(map);
    } else plane.setLatLng([d.lat, d.lon]);
    planeEl.style.transform = `rotate(${d.hdg ?? 0}deg)`;
    planeEl.style.opacity = telemetry.status === 'lost' ? '0.45' : '1';
    const p = progress(route, d.lat, d.lon);
    if (p) {
      const upto = [];
      for (const pt of route.pts) { if (pt.cum <= p.along) upto.push([pt.lat, pt.lon]); }
      upto.push([d.lat, d.lon]);
      flown.setLatLngs([]);
      hud.dtg.textContent = `${fmtNum(p.dtg)} NM`;
    }
    const ft = telemetry.flightTimeS(d.simT ?? Date.now());
    ftCell.hidden = ft === null; if (ft !== null) hud.ft.textContent = fmtDur(ft);
    hud.hdg.textContent = Number.isFinite(d.hdg) ? `${String(Math.round(d.hdg) % 360).padStart(3, '0')}°` : '–';
    hud.gs.textContent = `${fmtNum(d.gsKt)} kt`; hud.alt.textContent = fmtAlt(d.altFt);
    if (follow) map.panTo([d.lat, d.lon], { animate: true, duration: 0.8, easeLinearity: 1 });
  };
  const off = telemetry.subscribe(update);
  update();
  setTimeout(() => map.invalidateSize(), 50);
  if (telemetry.status === 'off') toast('Sin simulador conectado: se muestra solo el plan. Activa la demo o el puente en Ajustes.', 'info');

  return () => { off(); clearInterval(netTimer); map.remove(); };
}
