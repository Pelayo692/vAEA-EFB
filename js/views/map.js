import { CONFIG } from '../config.js';
import { h, icon, clear, svg, toast } from '../util.js';
import { empty } from '../ui.js';
import { buildRoute, progress, findTod, pointAt } from '../nav.js';
import { fetchMetars } from '../wx.js';
import { parseMetar } from '../metar.js';
import { fmtNum, fmtDur, fmtAlt } from '../fmt.js';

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

  const tod = findTod(route);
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
  const wps = route.pts.map((p, i) => {
    const edge = i === 0 || i === route.pts.length - 1;
    const m = L.circleMarker([p.lat, p.lon], { radius: edge ? 0 : 3.5, color: routeColor, weight: 2, fillColor: '#0a121a', fillOpacity: 1 }).addTo(map);
    m.bindTooltip(h('span', {}, p.ident || ''), { permanent: true, direction: 'top', offset: [0, -4], className: 'wp-label', opacity: 1 });
    return m;
  });
  const paintLabels = () => { const show = map.getZoom() >= 7; wps.forEach((m) => { const t = m.getTooltip(); if (t?.getElement?.()) t.getElement().style.display = show ? '' : 'none'; }); };
  map.on('zoomend', paintLabels); map.whenReady(() => setTimeout(paintLabels, 0));

  if (tod) {
    const tp = pointAt(route, tod.along);
    if (tp) L.circleMarker([tp.lat, tp.lon], { radius: 6, color: '#ffb21f', weight: 3, fillColor: '#0a121a', fillOpacity: 1 }).bindTooltip(h('span', {}, 'TOD'), { permanent: true, direction: 'right', className: 'wp-label', opacity: 1 }).addTo(map);
  }

  // Aeropuertos con categoría de vuelo (se rellena al llegar el METAR).
  const pins = {};
  const addPin = (icao, p) => {
    if (!icao) return;
    const el = h('div', { class: 'apt-pin UNK' }, icao);
    const mk = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: el, iconSize: [40, 22], iconAnchor: [20, -10] }), zIndexOffset: 500, keyboard: false }).addTo(map);
    pins[icao] = el;
    return mk;
  };
  addPin(flight.dep.icao, route.pts[0]);
  addPin(flight.arr.icao, route.pts[route.pts.length - 1]);
  const alt = flight.ofp?.alternate;
  if (alt?.icao && alt.lat !== null) addPin(alt.icao, alt);
  fetchMetars(Object.keys(pins)).then((m) => {
    Object.entries(m).forEach(([icao, raw]) => { const el = pins[icao]; if (el) el.className = `apt-pin ${parseMetar(raw).category}`; });
  }).catch(() => { /* sin meteorología, los pines quedan en gris */ });

  // Avión
  const planeEl = h('div', { class: 'plane-icon' }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: PLANE })));
  let plane = null;
  let follow = !!st.mapFollow;

  const hud = { dtg: h('b', {}, '–'), hdg: h('b', {}, '–'), gs: h('b', {}, '–'), alt: h('b', {}, '–') };
  const mk = (l, v) => h('div', {}, h('small', {}, l), v);
  const hudEl = h('div', { class: 'hud', role: 'status', 'aria-live': 'off', hidden: true }, mk('Distancia', hud.dtg), mk('Rumbo', hud.hdg), mk('Vel. suelo', hud.gs), mk('Altitud', hud.alt));
  wrap.append(h('div', { class: 'map-hud' }, hudEl));

  const followBtn = h('button', { class: 'btn icon', type: 'button', 'aria-pressed': String(follow), 'aria-label': 'Seguir al avión', title: 'Seguir al avión', onClick: () => {
    follow = !follow; followBtn.setAttribute('aria-pressed', String(follow)); followBtn.style.borderColor = follow ? 'var(--accent)' : ''; store.setSettings({ mapFollow: follow });
    if (follow && plane) map.panTo(plane.getLatLng());
  } }, icon('target', 22));
  followBtn.style.borderColor = follow ? 'var(--accent)' : '';
  const fitBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Ver toda la ruta', title: 'Ver toda la ruta', onClick: () => { follow = false; followBtn.style.borderColor = ''; map.fitBounds(line.getBounds(), { padding: [70, 70] }); } }, icon('map', 22));
  const nightBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Alternar mapa oscuro', title: 'Mapa oscuro', onClick: () => { const on = !mapEl.classList.contains('night-tiles'); mapEl.classList.toggle('night-tiles', on); store.setSettings({ mapNight: on }); } }, icon('moon', 22));
  wrap.append(h('div', { class: 'map-tools' }, followBtn, fitBtn, nightBtn));

  // Rastro real recorrido, coloreado por altura (se puede ocultar)
  const BANDS = [[3000, '#7bd88f', '< 3 000 ft'], [10000, '#f2d45c', '3 000 – 10 000'], [20000, '#f59e42', '10 000 – 20 000'], [30000, '#38bdf8', '20 000 – 30 000'], [Infinity, '#8b7bff', '> 30 000']];
  const bandOf = (alt) => BANDS.findIndex(([max]) => (alt ?? 0) < max);
  let trailOn = st.mapTrail !== false, drawn = 0, curLine = null, curBand = -1, trailRef = telemetry.trail;
  const trailGroup = L.layerGroup().addTo(map);
  const legend = h('div', { class: 'trail-legend', hidden: true }, h('small', {}, 'Altura'), BANDS.map(([, c, label]) => h('span', {}, h('i', { style: `background:${c}` }), label)));
  wrap.append(legend);
  const resetTrail = () => { trailGroup.clearLayers(); drawn = 0; curLine = null; curBand = -1; };
  const paintTrail = () => {
    if (trailRef !== telemetry.trail || telemetry.trail.length < drawn) { trailRef = telemetry.trail; resetTrail(); }
    const t = telemetry.trail;
    for (; drawn < t.length; drawn++) {
      const p = t[drawn], b = bandOf(p.alt);
      if (curLine && b === curBand) curLine.addLatLng([p.lat, p.lon]);
      else {
        const prev = t[drawn - 1];
        curLine = L.polyline(prev ? [[prev.lat, prev.lon], [p.lat, p.lon]] : [[p.lat, p.lon]], { color: BANDS[b][1], weight: 5, opacity: 0.95, interactive: false }).addTo(trailGroup);
        curBand = b;
      }
    }
    legend.hidden = !trailOn || t.length < 2;
  };
  const trailBtn = h('button', { class: 'btn icon', type: 'button', 'aria-pressed': String(trailOn), 'aria-label': 'Rastro por altura', title: 'Rastro por altura', onClick: () => {
    trailOn = !trailOn; trailBtn.setAttribute('aria-pressed', String(trailOn)); trailBtn.style.borderColor = trailOn ? 'var(--accent)' : '';
    store.setSettings({ mapTrail: trailOn }); if (trailOn) trailGroup.addTo(map); else map.removeLayer(trailGroup); legend.hidden = !trailOn || telemetry.trail.length < 2; update();
  } }, icon('layers', 22));
  trailBtn.style.borderColor = trailOn ? 'var(--accent)' : '';
  if (!trailOn) map.removeLayer(trailGroup);
  wrap.querySelector('.map-tools').append(trailBtn);

  const update = () => {
    const d = telemetry.data;
    paintTrail();
    if (!d || telemetry.status === 'off') { hudEl.hidden = true; return; }
    hudEl.hidden = false;
    if (!plane) {
      plane = L.marker([d.lat, d.lon], { icon: L.divIcon({ className: '', html: planeEl, iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: 1000, keyboard: false }).addTo(map);
    } else plane.setLatLng([d.lat, d.lon]);
    planeEl.style.transform = `rotate(${d.hdg ?? 0}deg)`;
    planeEl.style.opacity = telemetry.status === 'lost' ? '0.45' : '1';
    const p = progress(route, d.lat, d.lon);
    if (p) {
      const upto = [];
      for (const pt of route.pts) { if (pt.cum <= p.along) upto.push([pt.lat, pt.lon]); }
      upto.push([d.lat, d.lon]);
      flown.setLatLngs(trailOn ? [] : upto);
      hud.dtg.textContent = `${fmtNum(p.dtg)} NM`;
    }
    hud.hdg.textContent = Number.isFinite(d.hdg) ? `${String(Math.round(d.hdg) % 360).padStart(3, '0')}°` : '–';
    hud.gs.textContent = `${fmtNum(d.gsKt)} kt`; hud.alt.textContent = fmtAlt(d.altFt);
    if (follow) map.panTo([d.lat, d.lon], { animate: true, duration: 0.8, easeLinearity: 1 });
  };
  const off = telemetry.subscribe(update);
  update();
  setTimeout(() => map.invalidateSize(), 50);
  if (telemetry.status === 'off') toast('Sin simulador conectado: se muestra solo el plan. Activa la demo o el puente en Ajustes.', 'info');

  return () => { off(); map.remove(); };
}
