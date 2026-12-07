import { h, icon, clear, svg, toast, append } from '../util.js';
import { panel, empty, note, kvRows, limitRow, field, textInput } from '../ui.js';
import { buildRoute, progress, findTod, windProfile } from '../nav.js';
import { fmtWeight, fmtDur, fmtZ, fmtAlt, fmtNum, weightOut, wUnit } from '../fmt.js';
import { icaoOk } from '../util.js';

const PLANE = 'M12 2c.8 0 1.5.7 1.5 1.5V9l8 4.5v2l-8-2V18l2 1.5V21l-3.5-1L8.5 21v-1.5l2-1.5v-4.5l-8 2v-2l8-4.5V3.5C10.5 2.7 11.2 2 12 2z';

export function mount(root, ctx) {
  const { store, telemetry, session } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);

  let route = null, tod = null, refs = {}, lastNext = -1, manualOpen = false;

  const planeSvg = () => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: PLANE }));

  function actionsRow() {
    const { settings, flight } = store.get();
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onChange: async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try { session.loadOfpFromJson(await f.text()); toast('OFP cargado desde el archivo', 'ok'); } catch (err) { toast(err.message || 'No se pudo leer el archivo', 'error'); }
      e.target.value = '';
    } });
    return h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onClick: () => fileIn.click() }, icon('upload', 20), 'Cargar OFP (.json)'), fileIn,
      h('button', { class: 'btn ghost', type: 'button', onClick: () => { manualOpen = !manualOpen; render(); } }, 'Vuelo manual'));
  }

  /** Estado del plan de SimBrief: se carga solo; aquí solo se pide el usuario la primera vez. */
  function sbStatus() {
    const { settings, flight, sb, demo } = store.get();
    if (demo || flight?.ofp) return null;
    if (!settings.simbriefUser) {
      const input = textInput('', { placeholder: 'Usuario o ID numérico de SimBrief', name: 'simbrief-user' });
      const save = () => { const v = input.value.trim(); if (!v) { toast('Escribe tu usuario de SimBrief', 'error'); return; } store.setSettings({ simbriefUser: v }); toast('Usuario guardado. El plan se cargará solo.', 'ok'); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      return panel('Conecta SimBrief', h('div', { class: 'stack' },
        field('Tu usuario de SimBrief', input, { hint: 'Solo hace falta una vez: se recuerda en este dispositivo. Después el plan se carga solo al despachar en vAMSYS.' }),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onClick: save }, 'Guardar'))));
    }
    const cs = flight?.callsign ? ` ${flight.callsign}` : '';
    if (sb?.state === 'error') return note(h('span', {}, h('b', {}, 'No se pudo leer SimBrief. '), `${sb.msg}. Se reintenta solo cada 45 segundos.`), 'bad');
    if (sb?.state === 'other') {
      return h('div', { class: 'stack' },
        note(h('span', {}, h('b', {}, 'El último plan de SimBrief es de otro vuelo '), `(${sb.other.callsign || 'sin indicativo'} ${sb.other.route}). Despacha el vuelo${cs} en vAMSYS con "Dispatch via SimBrief" y se cargará solo.`), 'warn'),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', type: 'button', onClick: () => session.usePendingOfp() }, 'Usar ese plan igualmente')));
    }
    return note(h('span', {}, h('b', {}, 'Esperando el plan de SimBrief. '), `Despacha el vuelo${cs} en vAMSYS con "Dispatch via SimBrief"; aparecerá aquí solo.`));
  }

  function manualForm() {
    const v = { callsign: '', dep: '', arr: '', type: '', reg: '' };
    const mk = (key, label, ph, up = true, max = null) => field(label, textInput('', { upper: up, placeholder: ph, maxlength: max, name: key, onInput: (e) => { v[key] = e.target.value; } }));
    return panel('Vuelo manual', h('div', { class: 'stack' },
      h('div', { class: 'fields' }, mk('callsign', 'Indicativo', 'MAV1234'), mk('dep', 'Origen (ICAO)', 'LEMD', true, 4), mk('arr', 'Destino (ICAO)', 'LEBL', true, 4), mk('type', 'Tipo (ICAO)', 'A20N', true, 4), mk('reg', 'Matrícula', 'EC-MAV')),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onClick: async () => {
        if (!icaoOk(v.dep) || !icaoOk(v.arr)) { toast('Origen y destino deben ser códigos ICAO de 4 letras', 'error'); return; }
        manualOpen = false;
        await session.setManualFlight(v);
        toast('Vuelo creado', 'ok');
      } }, 'Crear vuelo'), h('span', { class: 'muted' }, 'Sin plan no hay waypoints; se dibuja una línea directa entre aeropuertos.'))));
  }

  function bookingsPanel() {
    const { bookings, flight } = store.get();
    if (!bookings.length && store.get().demo) return null;
    const refresh = h('button', { class: 'btn icon small ghost', type: 'button', 'aria-label': 'Actualizar reservas', onClick: async () => { await session.refreshBookings(); } }, icon('refresh', 18));
    const body = bookings.length
      ? bookings.map((b) => h('button', { class: 'booking', type: 'button', 'aria-current': String(flight?.id === b.id && flight?.source === 'vamsys'), onClick: async () => { await session.selectBooking(b); } },
        h('b', {}, b.callsign || b.flightNumber || 'Reserva'), h('small', {}, b.aircraft.type || ''),
        h('small', {}, b.dep.icao || b.arr.icao ? `${b.dep.icao || '—'} → ${b.arr.icao || '—'}` : (b.flightNumber ? `Vuelo ${b.flightNumber}` : '')), h('small', {}, b.depTimeMs ? `Salida ${fmtZ(b.depTimeMs)}` : (b.aircraft.reg || ''))))
      : [h('div', { class: 'panel-b muted' }, 'No hay reservas activas. Reserva un vuelo en vAMSYS y pulsa actualizar.')];
    return panel('Mis reservas', body, { actions: refresh, flush: true });
  }

  function strip(flight) {
    const ofp = flight.ofp;
    refs.rule = {
      done: h('div', { class: 'done', style: { width: '0%' } }),
      plane: h('div', { class: 'plane', style: { left: '0%' } }, planeSvg()),
      tod: h('div', { class: 'tod', hidden: true }),
    };
    const dep = flight.depTimeMs ?? ofp?.times?.schedOut, arrT = ofp?.times?.schedIn;
    return h('section', { class: 'strip', 'aria-label': 'Resumen del vuelo' },
      h('div', { class: 'cs' }, h('b', {}, flight.callsign || 'Sin indicativo'), h('small', {}, [flight.flightNumber && `Vuelo ${flight.flightNumber}`, flight.aircraft.type, flight.aircraft.reg].filter(Boolean).join(' · ') || 'Aeronave sin asignar')),
      h('div', { class: 'pair' },
        h('div', { class: 'ends' }, h('div', {}, h('b', {}, flight.dep.icao || '—'), h('small', {}, flight.dep.name || ofp?.origin?.name || '')), h('div', {}, h('b', {}, flight.arr.icao || '—'), h('small', {}, flight.arr.name || ofp?.destination?.name || ''))),
        h('div', { class: 'rule', role: 'img', 'aria-label': 'Progreso del vuelo' }, h('div', { class: 'line' }), refs.rule.done, h('div', { class: 'end a' }), h('div', { class: 'end b' }), refs.rule.tod, refs.rule.plane)),
      h('div', { class: 'meta' },
        h('span', {}, 'Salida ', h('b', {}, dep ? fmtZ(dep) : '–')),
        h('span', {}, 'Llegada ', h('b', {}, arrT ? fmtZ(arrT) : '–')),
        h('span', {}, 'Duración ', h('b', {}, ofp?.times?.eteS ? fmtDur(ofp.times.eteS) : '–'))));
  }

  function statsPlanned(flight) {
    const ofp = flight.ofp;
    const s = (label, value, unit) => h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const wc = ofp?.avgWindComp;
    return h('div', { class: 'stats' },
      s('Distancia', ofp?.distNm ? fmtNum(ofp.distNm) : route?.total ? fmtNum(route.total) : '–', 'NM'),
      s('Nivel de crucero', fmtAlt(ofp?.cruiseAlt ?? flight.cruiseAlt)),
      s('Combustible en rampa', ofp?.fuel?.ramp ? fmtWeight(ofp.fuel.ramp, ofp.units).split(' ')[0] : '–', ofp?.fuel?.ramp ? store.get().settings.weight : ''),
      s('Índice de coste', ofp?.costIndex ?? '–'),
      s('Viento medio', wc === null || wc === undefined ? '–' : `${wc > 0 ? '+' : ''}${fmtNum(wc)}`, 'kt'));
  }

  function statsLive(d, p) {
    const s = (label, value, unit) => h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const gs = d.gsKt || 0;
    const ete = p && gs > 40 ? (p.dtg / gs) * 3600 : null;
    const toTod = tod && p ? tod.along - p.along : null;
    return h('div', { class: 'stats' },
      s('Distancia restante', p ? fmtNum(p.dtg) : '–', 'NM'),
      s('Tiempo restante', ete ? fmtDur(ete) : '–'),
      s('Llegada estimada', ete ? fmtZ(Date.now() + ete * 1000) : '–'),
      s('Velocidad suelo', fmtNum(gs), 'kt'),
      s('Altitud', fmtAlt(d.altFt)),
      s('A punto de descenso', toTod === null ? '–' : toTod > 1 ? fmtNum(toTod) : 'En descenso', toTod > 1 ? 'NM' : ''));
  }

  function updateLive() {
    const d = telemetry.data;
    if (!refs.stats) return;
    const live = d && telemetry.status === 'live' && route?.pts?.length > 1;
    const p = d && route?.pts?.length > 1 ? progress(route, d.lat, d.lon) : null;
    if (d && telemetry.status !== 'off') { clear(refs.stats); refs.stats.append(statsLive(d, p)); }
    else if (refs.statsPlannedFn) { clear(refs.stats); refs.stats.append(refs.statsPlannedFn()); }
    if (p && live) {
      refs.rule.done.style.width = `${p.pct * 100}%`;
      refs.rule.plane.style.left = `${p.pct * 100}%`;
      if (p.nextIdx !== lastNext) {
        lastNext = p.nextIdx;
        (refs.rows || []).forEach((tr, i) => { tr.classList.toggle('passed', i < p.nextIdx); tr.classList.toggle('next', i === p.nextIdx); });
        refs.rows?.[p.nextIdx]?.scrollIntoView?.({ block: 'nearest' });
      }
    }
  }

  function planPanel(flight) {
    const ofp = flight.ofp;
    const route_ = flight.route || ofp?.route || '';
    const copy = h('button', { class: 'btn small', type: 'button', onClick: async () => {
      try { await navigator.clipboard.writeText(route_); toast('Ruta copiada', 'ok'); } catch { toast('No se pudo copiar; selecciona el texto manualmente', 'error'); }
    } }, icon('copy', 16), 'Copiar');
    const body = [h('div', { class: 'stack' },
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, 'Ruta'), route_ ? copy : null),
      h('div', { class: 'route-text' }, route_ ? `${flight.dep.icao} ${route_} ${flight.arr.icao}` : 'Sin ruta todavía. Aparecerá cuando llegue el plan de SimBrief.'),
      ofp?.steps ? h('div', { class: 'muted' }, `Escalones: ${ofp.steps}`) : null)];
    return panel('Plan', body);
  }

  function fuelPanel(ofp) {
    const f = ofp.fuel, u = ofp.units, w = (v) => fmtWeight(v, u);
    if (f.ramp === null && f.trip === null) return null;
    return panel('Combustible', kvRows([
      ['Rodaje', w(f.taxi)], ['Trayecto', w(f.trip)], ['Contingencia', w(f.contingency)], ['Alternativa', w(f.alternate)], ['Reserva final', w(f.reserve)],
      f.extra ? ['Extra', w(f.extra)] : null, ['Mínimo para despegar', w(f.minTakeoff), 'warn-t'], ['Planificado en rampa', w(f.ramp)],
    ]));
  }

  function weightsPanel(ofp) {
    const wt = ofp.weights, u = ofp.units, fmt = (v) => fmtWeight(v, u);
    const rows = [['Peso sin combustible (ZFW)', wt.zfw, wt.maxZfw], ['Peso de despegue (TOW)', wt.tow, wt.maxTow], ['Peso de aterrizaje (LDW)', wt.ldw, wt.maxLdw]].filter((r) => r[1] && r[2]);
    if (!rows.length) return null;
    return panel('Pesos', h('div', {}, rows.map(([l, v, m]) => limitRow(l, v, m, fmt)),
      wt.pax ? h('div', { class: 'muted', style: { paddingTop: '8px' } }, `${fmtNum(wt.pax)} pasajeros · carga ${fmt(wt.cargo || 0)}`) : null));
  }

  function waypointsPanel(flight) {
    const nav = flight.ofp?.navlog || [];
    if (nav.length < 2) return null;
    refs.rows = [];
    const rows = nav.map((f) => {
      const mark = /^(TOC|TOD)$/i.test(f.ident);
      const tr = h('tr', { class: mark ? 'mark' : '' },
        h('td', { class: 'l' }, h('b', {}, f.ident), f.via && f.via !== 'DCT' ? h('span', { class: 'muted' }, ` ${f.via}`) : null),
        h('td', {}, f.altFt === null ? '–' : fmtAlt(f.altFt)), h('td', {}, f.distLeg ? fmtNum(f.distLeg) : '–'),
        h('td', {}, fmtDur(f.eteTotS)), h('td', {}, f.windSpd === null ? '–' : `${String(f.windDir ?? 0).padStart(3, '0')}/${f.windSpd}`),
        h('td', {}, f.fuelRem === null ? '–' : fmtNum(weightOut(f.fuelRem, flight.ofp.units))));
      refs.rows.push(tr);
      return tr;
    });
    return panel('Waypoints', h('div', { class: 'tbl-wrap', style: { maxHeight: '420px' } }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Fijo', 'Altitud', 'Tramo NM', 'Tiempo', 'Viento', `Comb. (${wUnit()})`].map((t) => h('th', {}, t)))), h('tbody', {}, rows))), { flush: true });
  }

  function windPanel() {
    const wp = windProfile(route);
    if (wp.length < 3) return null;
    const W = 400, H = 130, pad = 24, max = Math.max(20, ...wp.map((x) => Math.abs(x.tail)));
    const bw = Math.max(6, (W - pad * 2) / wp.length - 6), mid = H / 2;
    const bars = wp.map((x, i) => {
      const cx = pad + ((i + 0.5) * (W - pad * 2)) / wp.length, hgt = (Math.abs(x.tail) / max) * (mid - 18);
      return svg('g', {}, svg('rect', { x: cx - bw / 2, y: x.tail >= 0 ? mid - hgt : mid, width: bw, height: Math.max(1, hgt), rx: 2, fill: x.tail >= 0 ? 'var(--ok)' : 'var(--warn)' }),
        svg('title', {}, `${x.ident}: ${fmtNum(x.spd)} kt, componente ${x.tail >= 0 ? 'cola' : 'viento de cara'} ${fmtNum(Math.abs(x.tail))} kt`));
    });
    const avg = wp.reduce((a, b) => a + b.tail, 0) / wp.length;
    return panel('Viento en ruta', h('div', { class: 'stack' },
      svg('svg', { class: 'chart-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Componente de viento a lo largo de la ruta' },
        svg('line', { x1: pad, x2: W - pad, y1: mid, y2: mid, stroke: 'var(--line)' }), ...bars,
        svg('text', { x: pad, y: 12 }, 'Cola'), svg('text', { x: pad, y: H - 4 }, 'De cara')),
      h('div', { class: 'muted' }, `Media por waypoint: ${avg >= 0 ? 'cola' : 'viento de cara'} de ${fmtNum(Math.abs(avg))} kt`)));
  }

  function render() {
    clear(view);
    refs = {}; lastNext = -1;
    const { flight, pilot, demo } = store.get();
    route = flight ? buildRoute(flight) : null;
    tod = route?.pts?.length > 1 ? findTod(route, flight) : null;

    if (demo) view.append(note(h('span', {}, h('b', {}, 'Modo demostración. '), 'Vuelo ficticio Madrid–Barcelona con avión simulado. Cambia la velocidad en Ajustes.')));

    if (!flight) {
      append(view, [
        h('div', { class: 'row between' }, h('h1', { style: { fontSize: '24px' } }, pilot?.name ? `Hola, ${pilot.name.split(' ')[0]}` : 'Tu vuelo'), actionsRow()),
        manualOpen ? manualForm() : null,
        sbStatus(),
        bookingsPanel(),
        panel('', empty('Todavía no hay vuelo', 'Elige una reserva de vAMSYS, espera al plan de SimBrief o crea un vuelo manual.'))]);
      return;
    }

    view.append(strip(flight));
    refs.stats = h('div', {});
    refs.statsPlannedFn = () => statsPlanned(flight);
    refs.stats.append(statsPlanned(flight));
    view.append(refs.stats, h('div', { class: 'row between' }, h('span', { class: 'muted' }, pilot ? `${pilot.name}${pilot.rank ? ` · ${pilot.rank}` : ''}` : ''), actionsRow()));
    if (manualOpen) view.append(manualForm());
    if (flight.ofp?.times?.generatedMs && Date.now() - flight.ofp.times.generatedMs > 6 * 3600_000) view.append(note('Este plan se generó hace más de 6 horas. Revisa que sigue siendo válido (viento, combustible, NOTAM).', 'warn'));
    if (!flight.ofp) view.append(sbStatus());

    const left = h('div', { class: 'stack' }, planPanel(flight), flight.ofp ? waypointsPanel(flight) : null);
    const right = h('div', { class: 'stack' }, bookingsPanel(), flight.ofp ? fuelPanel(flight.ofp) : null, flight.ofp ? weightsPanel(flight.ofp) : null, route?.pts?.length ? windPanel() : null);
    view.append(h('div', { class: 'grid side' }, left, right));

    if (tod && route.total && refs.rule?.tod) { refs.rule.tod.hidden = false; refs.rule.tod.style.left = `${(tod.along / route.total) * 100}%`; }
    updateLive();
  }

  render();
  const offStore = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('bookings') || keys.includes('settings') || keys.includes('sb')) render(); });
  const offTel = telemetry.subscribe(() => updateLive());
  return () => { offStore(); offTel(); };
}
