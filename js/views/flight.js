import { h, icon, clear, svg, toast, append } from '../util.js';
import { panel, empty, note, kvRows, limitRow, field, textInput } from '../ui.js';
import { buildRoute, progress, findTod, windProfile } from '../nav.js';
import { fmtWeight, fmtDur, fmtZ, fmtAlt, fmtNum, weightOut, wUnit, fmtPressure } from '../fmt.js';
import { parseMetar, decodeWx, coverText, splitTaf, CATEGORY_LABEL, decodeMetarRows, metarMs } from '../metar.js';
import { windComponents, runwayHeading } from '../calc.js';
import { metarSource } from '../wx.js';
import { loadFlightLive, atisRunwayInfo, atcName } from '../flightlive.js';
import { sameRwy, atisWeather } from '../atis.js';
import { loadRunwayDb, matchRunway } from '../rwydb.js';
import { setPerfPrefill } from '../prefill.js';
import { getPick, setPick } from '../rwypick.js';
import { getSign, setSign, signKey } from '../signature.js';
import { classifyNotam, activeNotams, brief } from '../notams.js';
import { levelChecks, levelHemisphere, nearestLevels, windByLevel, transFt, moraFt } from '../levels.js';
import { lang } from '../i18n.js';
import { inSim } from '../device.js';
import { ofpTab } from '../ofpview.js';
import { xwLimit, xwState, tailState, phaseOf, condFromWx, windFlags } from '../windlimits.js';

const PLANE = 'M12 2c.8 0 1.5.7 1.5 1.5V9l8 4.5v2l-8-2V18l2 1.5V21l-3.5-1L8.5 21v-1.5l2-1.5v-4.5l-8 2v-2l8-4.5V3.5C10.5 2.7 11.2 2 12 2z';

export function openBriefing() { tabSel = 'briefing'; }
let tabSel = 'resumen'; // la pestaña elegida se recuerda mientras la EFB está abierta

export function mount(root, ctx) {
  const { store, telemetry, session } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);

  let route = null, tod = null, refs = {}, lastNext = -1, live = null, alive = true;
  let rwydb; // base de pistas (undefined mientras carga, null si no se pudo cargar)
  loadRunwayDb().then((d) => { rwydb = d || null; if (alive && tabSel === 'pistas') paintTab(); });

  const planeSvg = () => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: PLANE }));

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

  function bookingsPanel() {
    const { bookings, flight } = store.get();
    if (!bookings.length && store.get().demo) return null;
    const refresh = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Actualizar reservas', onClick: async () => { await session.refreshBookings(); } }, icon('refresh', 16), 'Actualizar');
    const cur = (b) => flight?.id === b.id && flight?.source === 'vamsys';
    const card = (b) => h('button', { class: `booking${cur(b) ? ' on' : ''}`, type: 'button', 'aria-current': String(cur(b)), onClick: async () => { await session.selectBooking(b); } },
      h('div', { class: 'bk-top' }, h('b', {}, b.callsign || b.flightNumber || 'Reserva'), cur(b) ? h('span', { class: 'bk-on' }, 'En la EFB') : h('span', { class: 'bk-go' }, 'Cargar')),
      b.dep.icao || b.arr.icao ? h('div', { class: 'bk-route' }, h('i', {}, b.dep.icao || '—'), h('span', { class: 'bk-line' }, planeSvg()), h('i', {}, b.arr.icao || '—'))
        : h('div', { class: 'bk-route' }, h('small', {}, b.flightNumber ? `Vuelo ${b.flightNumber}` : '')),
      h('div', { class: 'bk-meta' }, b.aircraft.type ? h('span', {}, b.aircraft.type) : null, b.aircraft.reg ? h('span', {}, b.aircraft.reg) : null, b.depTimeMs ? h('span', {}, `Salida ${fmtZ(b.depTimeMs)}`) : null));
    return h('section', { class: 'fl-books' },
      h('div', { class: 'fl-sec-h' }, h('b', {}, 'Mis reservas'), refresh),
      bookings.length ? h('div', { class: 'bk-grid' }, ...bookings.map(card))
        : h('div', { class: 'bk-empty' }, planeSvg(), h('b', {}, 'No hay reservas activas'), h('small', {}, 'Reserva un vuelo en vAMSYS y pulsa Actualizar.')));
  }

  // ── Datos de apoyo ─────────────────────────────────────────────────────────
  const airportsOf = (flight) => {
    const o = flight.ofp;
    const list = [
      { role: 'dep', label: 'Salida', icao: flight.dep.icao, name: flight.dep.name || o?.origin?.name || '', a: o?.origin },
      { role: 'arr', label: 'Destino', icao: flight.arr.icao, name: flight.arr.name || o?.destination?.name || '', a: o?.destination },
    ];
    if (o?.alternate?.icao) list.push({ role: 'alt', label: 'Alternativo', icao: o.alternate.icao, name: o.alternate.name || '', a: o.alternate });
    return list.filter((x) => x.icao);
  };
  const wxOf = (ap) => { const raw = live?.metars?.[ap.icao] || ap.a?.metar; return raw ? parseMetar(raw) : null; };
  /** Tiempo para las tarjetas: si hay ATIS, sus datos mandan (es lo que dice el controlador); el resto, del METAR. */
  const wxCard = (ap) => {
    const m = wxOf(ap), info = rwyInfo(ap), a = info?.wx;
    if (!a || (!a.wind && a.qnh_hpa === null && a.vis_m === null)) return m ? { ...m, src: `METAR${m.time ? ` ${m.time}` : ''}` } : null;
    const base = m || parseMetar('');
    return { ...base, wind: a.wind || base.wind, qnh_hpa: a.qnh_hpa ?? base.qnh_hpa, vis_m: a.vis_m ?? base.vis_m, cavok: a.cavok || base.cavok,
      temp: a.temp ?? base.temp, dew: a.dew ?? base.dew, src: `ATIS ${info.code || ''}${a.time ? ` ${a.time}` : ''}`.replace(/\s+/g, ' ').trim(), metarSrc: m?.time ? `METAR ${m.time}` : '' };
  };
  const rwyInfo = (ap) => atisRunwayInfo(live?.net?.[ap.icao], ap.role === 'dep' ? 'dep' : 'arr');
  const windTxt = (m) => (m?.wind ? `${m.wind.vrb ? 'VRB' : String(m.wind.dir).padStart(3, '0')}/${String(m.wind.spd).padStart(2, '0')}${m.wind.gust ? `G${m.wind.gust}` : ''} kt` : '–');
  const visTxt = (m) => (m.vis_m === null ? '–' : m.vis_m >= 9999 ? '≥ 10 km' : m.vis_m >= 5000 ? `${fmtNum(m.vis_m / 1000, 1)} km` : `${fmtNum(m.vis_m)} m`);
  const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); const en = lang === 'en'; return m < 1 ? 'ahora' : m < 90 ? (en ? `${m} min ago` : `hace ${m} min`) : (en ? `${Math.floor(m / 60)} h ago` : `hace ${Math.floor(m / 60)} h`); };
  const relMin = (ms) => {
    const m = Math.round((ms - Date.now()) / 60000), a = Math.abs(m), t = a >= 60 ? `${Math.floor(a / 60)} h ${a % 60} min` : `${a} min`;
    return lang === 'en' ? (m >= 0 ? `in ${t}` : `${t} ago`) : (m >= 0 ? `en ${t}` : `hace ${t}`);
  };

  /** Componentes de viento (cara / cruzado) de un METAR sobre una pista. null si no se pueden calcular. */
  const comps = (m, rwy) => {
    const hdg = runwayHeading(rwy), w = m?.wind;
    if (hdg === null || !w || w.vrb || w.dir === null) return null;
    const c = windComponents(w.dir, w.gust || w.spd, hdg), s = windComponents(w.dir, w.spd, hdg);
    return { head: s.head, cross: Math.abs(s.cross), side: s.side, gustCross: Math.abs(c.cross), gustHead: c.head };
  };
  /** Viento sobre una pista en letras y sin signos: H cara, T cola; I D (L R en inglés) para el cruzado. */
  const wChips = (c, ap = null, m = null) => {
    if (!c) return [];
    const en = lang === 'en', hd = Math.round(Math.abs(c.head)), xw = Math.round(c.cross), tail = c.head < -0.5;
    const ts = tail ? tailState(hd) : 'ok', hcls = tail ? (ts === 'ok' ? '' : ts) : 'ok';
    const xs = xwState(Math.round(c.gustCross), xwLimit(phaseOf(ap?.role), condFromWx(m?.wx))), xcls = xs === 'ok' ? '' : xs;
    const side = c.side === 'R' ? (en ? 'R' : 'D') : (en ? 'L' : 'I');
    return [
      h('span', { class: `rw-c ${hcls}`, title: tail ? (en ? 'Tailwind' : 'Viento de cola') : (en ? 'Headwind' : 'Viento de cara') }, h('b', {}, tail ? 'T' : 'H'), String(hd)),
      h('span', { class: `rw-c ${xcls}`, title: c.side === 'R' ? (en ? 'Crosswind, right' : 'Cruzado, derecha') : (en ? 'Crosswind, left' : 'Cruzado, izquierda') }, h('b', {}, side), String(xw)),
    ];
  };
  const compsEl = (c, ap, m) => (c ? h('span', { class: 'fl-comp' }, ...wChips(c, ap, m)) : null);

  /** Pistas de un aeropuerto: las activas según el ATIS (si hay) y la planificada. */
  function rwyBlock(ap, { big = false } = {}) {
    const info = rwyInfo(ap), plan = ap.a?.rwy || '', m = wxCard(ap);
    const kindTxt = info?.kind === 'dep' ? 'Pistas de salida' : info?.kind === 'arr' ? 'Pistas de llegada' : 'Pistas en uso';
    const chip = (r, on) => h('span', { class: `fl-rwy${on ? ' on' : ''}${plan && sameRwy(plan, r) ? ' plan' : ''}` }, r);
    if (info?.has) {
      const differs = plan && !info.list.some((r) => sameRwy(r, plan));
      return h('div', { class: 'fl-rwys' },
        h('div', { class: 'fl-rwys-h' }, h('small', {}, kindTxt), h('span', { class: 'fl-atis' }, `ATIS ${info.atisKind === 'dep' ? 'salida' : info.atisKind === 'arr' ? 'llegada' : ''} ${info.code || ''}`.replace(/\s+/g, ' ').trim(), info.freq ? h('em', {}, info.freq) : null)),
        h('div', { class: 'fl-rwy-row' }, ...info.list.map((r) => chip(r, true))),
        differs ? h('small', { class: 'warn-t' }, `Tu plan usa la ${plan}: no coincide con el ATIS.`) : (plan ? h('small', { class: 'ok-t' }, `Coincide con tu plan (${plan}).`) : null),
        big ? null : compsEl(comps(m, info.list[0]), ap, m));
    }
    if (plan) {
      return h('div', { class: 'fl-rwys' },
        h('div', { class: 'fl-rwys-h' }, h('small', {}, 'Pista planificada'), h('span', { class: 'fl-atis off' }, live?.netOk === false ? 'VATSIM sin datos' : 'Sin ATIS conectado')),
        h('div', { class: 'fl-rwy-row' }, chip(plan, false)), big ? null : compsEl(comps(m, plan), ap, m));
    }
    return h('div', { class: 'fl-rwys' }, h('div', { class: 'fl-rwys-h' }, h('small', {}, 'Pistas'), h('span', { class: 'fl-atis off' }, live?.netOk === false ? 'VATSIM sin datos' : 'Sin ATIS conectado')), h('small', { class: 'muted' }, 'El plan no indica pista.'));
  }

  // ── Fase del vuelo ─────────────────────────────────────────────────────────
  function phaseInfo() {
    const d = telemetry.data, on = d && telemetry.status === 'live';
    if (!on) return { key: 'before', label: 'Antes de la salida' };
    const p = route?.pts?.length > 1 ? progress(route, d.lat, d.lon) : null;
    if (telemetry._onAt) return { key: 'arrived', label: 'En destino' };
    if (d.onGround) return telemetry._offAt === null ? { key: 'ground', label: 'En tierra' } : { key: 'arrived', label: 'En destino' };
    const toc = route?.pts?.find((x) => /^TOC$/i.test(x.ident))?.cum;
    if (p && p.dtg < 25) return { key: 'approach', label: 'Aproximación' };
    if (p && tod && p.along >= tod.along) return { key: 'descent', label: 'Descenso' };
    if (p && toc !== undefined && p.along < toc) return { key: 'climb', label: 'Ascenso' };
    if (!tod && d.vsFpm < -400) return { key: 'descent', label: 'Descenso' };
    if (!toc && d.vsFpm > 400) return { key: 'climb', label: 'Ascenso' };
    return { key: 'cruise', label: 'Crucero' };
  }

  /** Cabecera: indicativo, trayecto y barra de progreso por fases (ascenso, crucero, descenso). */
  function strip(flight) {
    const ofp = flight.ofp;
    const toc = route?.pts?.find((x) => /^TOC$/i.test(x.ident))?.cum;
    const total = route?.total || 0;
    const cuts = total > 0 && toc !== undefined && tod ? [toc / total, (tod.along - toc) / total, 1 - tod.along / total] : null;
    refs.rule = {
      segs: (cuts || [1]).map((w, i) => h('div', { class: 'seg', style: { flexGrow: String(Math.max(0.06, w)) }, dataset: { i: String(i) } }, h('i', {}))),
      plane: h('div', { class: 'plane', style: { left: '0%' } }, planeSvg()),
    };
    const names = cuts ? ['Ascenso', 'Crucero', 'Descenso'] : ['Ruta'];
    const dep = flight.depTimeMs ?? ofp?.times?.schedOut, arrT = ofp?.times?.schedIn;
    refs.phasePill = h('span', { class: 'fl-phase' }, '');
    return h('section', { class: 'strip fl-hero', 'aria-label': 'Resumen del vuelo' },
      h('div', { class: 'cs' }, h('b', {}, flight.callsign || 'Sin indicativo'), h('small', {}, [flight.flightNumber && `Vuelo ${flight.flightNumber}`, flight.aircraft.type, flight.aircraft.reg].filter(Boolean).join(' · ') || 'Aeronave sin indicar'), refs.phasePill),
      h('div', { class: 'pair' },
        h('div', { class: 'ends' }, h('div', {}, h('b', {}, flight.dep.icao || '—'), h('small', {}, flight.dep.name || ofp?.origin?.name || '')), h('div', { class: 'mid' }, planeSvg()), h('div', {}, h('b', {}, flight.arr.icao || '—'), h('small', {}, flight.arr.name || ofp?.destination?.name || ''))),
        h('div', { class: 'fl-bar', role: 'img', 'aria-label': 'Progreso del vuelo' }, h('div', { class: 'segs' }, ...refs.rule.segs), refs.rule.plane),
        h('div', { class: 'fl-bar-l' }, ...names.map((n) => h('span', {}, n)))),
      h('div', { class: 'meta' },
        h('span', {}, 'Salida ', h('b', {}, dep ? fmtZ(dep) : '–')),
        h('span', {}, 'Llegada ', h('b', {}, arrT ? fmtZ(arrT) : '–')),
        h('span', {}, 'Duración ', h('b', {}, ofp?.times?.eteS ? fmtDur(ofp.times.eteS) : '–')),
        ofp?.distNm ? h('span', {}, 'Distancia ', h('b', {}, `${fmtNum(ofp.distNm)} NM`)) : null,
        (refs.signChip = h('button', { class: 'fl-sign pend', type: 'button', onClick: () => goTab('briefing') }), paintSignChip(), refs.signChip)));
  }

  /** Estado de la firma del briefing, visible en todas las pestañas. */
  function paintSignChip() {
    const el = refs.signChip; if (!el) return;
    const f = store.get().flight, sg = f?.ofp ? getSign(f) : null, en = lang === 'en';
    el.className = `fl-sign ${sg ? 'ok' : 'pend'}`; el.hidden = !f?.ofp;
    el.textContent = sg ? `${en ? 'Briefing signed' : 'Briefing firmado'} · ${dm(sg.at)}` : (en ? 'Briefing not signed' : 'Briefing sin firmar');
    el.title = sg ? '' : (en ? 'Open the briefing and sign it' : 'Abre el briefing y fírmalo');
  }

  // ── Resumen ────────────────────────────────────────────────────────────────
  function airportCard(ap, flight) {
    const m = wxCard(ap), o = flight.ofp;
    const t = ap.role === 'dep' ? (flight.depTimeMs ?? o?.times?.schedOut) : ap.role === 'arr' ? o?.times?.schedIn : null;
    const tl = ap.role === 'dep' ? 'STD' : ap.role === 'arr' ? 'STA' : null;
    const alt = ap.role === 'alt' && o?.fuel?.alternate ? `${fmtWeight(o.fuel.alternate, o.units)} de combustible hasta aquí` : null;
    return h('article', { class: `fl-apt ${ap.role}` },
      h('div', { class: 'fl-apt-h' }, h('small', {}, ap.label), m ? h('span', { class: `badge ${m.category}` }, CATEGORY_LABEL[m.category]) : h('span', { class: 'badge UNK' }, 'Sin METAR')),
      h('b', { class: 'fl-icao' }, ap.icao),
      h('div', { class: 'fl-apt-n' }, ap.name),
      rwyBlock(ap),
      h('div', { class: 'fl-wx' },
        m ? [h('span', {}, h('small', {}, 'Viento'), h('b', {}, windTxt(m))), h('span', {}, h('small', {}, 'QNH'), h('b', {}, m.qnh_hpa === null ? '–' : fmtPressure(m.qnh_hpa))),
          h('span', {}, h('small', {}, 'Visibilidad'), h('b', {}, visTxt(m)))] : h('small', { class: 'muted' }, 'La meteorología no está disponible ahora mismo.')),
      m?.src ? h('small', { class: 'fl-wx-src' }, `Fuente: ${m.src}`) : null,
      t ? h('div', { class: 'fl-apt-t' }, h('small', {}, tl), h('b', {}, fmtZ(t))) : (alt ? h('div', { class: 'fl-apt-t' }, h('small', {}, alt)) : null));
  }

  function factsPanel(flight) {
    const o = flight.ofp, w = o?.weights, u = o?.units;
    const f = (l, v) => (v === null || v === undefined || v === '' ? null : h('div', {}, h('small', {}, l), h('b', {}, v)));
    const pair = (a, b) => (a ? `${fmtWeight(a, u).replace(/ (kg|lb)$/, '')} / ${b ? fmtWeight(b, u) : '–'}` : null);
    return h('section', { class: 'fl-facts', 'aria-label': 'Aeronave y pesos' },
      f('Tipo', flight.aircraft.type || o?.aircraft?.type),
      f('Pasajeros', w?.pax ? fmtNum(w.pax) : (flight.pax ? fmtNum(flight.pax) : null)),
      f('ZFW / MZFW', pair(w?.zfw, w?.maxZfw)), f('TOW / MTOW', pair(w?.tow, w?.maxTow)), f('LDW / MLW', pair(w?.ldw, w?.maxLdw)),
      f('Índice de coste', o?.costIndex), f('Crucero', o?.cruiseAlt || flight.cruiseAlt ? `${fmtAlt(o?.cruiseAlt ?? flight.cruiseAlt)}${o?.cruiseMach ? ` · M.${String(Math.round(o.cruiseMach * 1000)).padStart(3, '0')}` : ''}` : null),
      f('Combustible en rampa', o?.fuel?.ramp ? fmtWeight(o.fuel.ramp, u) : null));
  }

  /** Estado respecto al horario: con el avión en vuelo compara la llegada estimada; antes de salir, la hora de salida. */
  function ontimeEl(flight) {
    const o = flight.ofp, std = flight.depTimeMs ?? o?.times?.schedOut, sta = o?.times?.schedIn;
    const d = telemetry.data, on = d && telemetry.status === 'live';
    let kind = 'ok', title = 'Sin horario', sub = 'El plan no trae hora prevista.';
    if (on && sta && route?.pts?.length > 1) {
      const p = progress(route, d.lat, d.lon), gs = d.gsKt || 0;
      if (p && gs > 40 && !telemetry._onAt) {
        const eta = Date.now() + (p.dtg / gs) * 3600_000, diff = Math.round((eta - sta) / 60000);
        kind = Math.abs(diff) <= 10 ? 'ok' : diff > 0 ? (diff > 30 ? 'bad' : 'warn') : 'ok';
        title = Math.abs(diff) <= 10 ? 'A tiempo' : diff > 0 ? `Retraso de ${diff} min` : `Adelantado ${-diff} min`;
        sub = `Llegada estimada ${fmtZ(eta)} · prevista ${fmtZ(sta)}`;
      } else if (telemetry._onAt) { title = 'Vuelo terminado'; sub = `Aterrizaje ${fmtZ(telemetry._onAt)}`; }
      else { title = 'En tierra'; sub = std ? `Salida prevista ${fmtZ(std)}` : ''; }
    } else if (std) {
      const mins = Math.round((std - Date.now()) / 60000);
      if (mins >= 0) { kind = mins < 15 ? 'warn' : 'ok'; title = `Salida ${relMin(std)}`; sub = `Hora prevista ${fmtZ(std)}`; }
      else { kind = mins < -30 ? 'bad' : 'warn'; title = `Hora de salida pasada ${relMin(std)}`; sub = `Prevista ${fmtZ(std)}. Todavía no hay datos del simulador.`; }
    }
    return h('div', { class: `fl-ontime ${kind}` }, h('b', {}, title), h('small', {}, sub));
  }

  function statsPlanned(flight) {
    const ofp = flight.ofp, u = ofp?.units;
    const s = (label, value, unit) => h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value, unit ? h('em', {}, unit) : null));
    const std = flight.depTimeMs ?? ofp?.times?.schedOut;
    return h('div', { class: 'stats' },
      s('Salida', std ? relMin(std) : '–'),
      s('Distancia', ofp?.distNm ? fmtNum(ofp.distNm) : route?.total ? fmtNum(route.total) : '–', 'NM'),
      s('Combustible en rampa', ofp?.fuel?.ramp ? fmtWeight(ofp.fuel.ramp, u).split(' ')[0] : '–', ofp?.fuel?.ramp ? store.get().settings.weight : ''),
      s('Aterrizaje previsto', ofp?.fuel?.landing ? fmtWeight(ofp.fuel.landing, u).split(' ')[0] : '–', ofp?.fuel?.landing ? store.get().settings.weight : ''),
      s('Llegada prevista', ofp?.times?.schedIn ? fmtZ(ofp.times.schedIn) : '–'));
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

  /** Cuadro emergente de un chip: texto del ATIS, o quién controla la frecuencia. */
  function tipEl(i) {
    if (i.tip) return h('span', { class: 'fl-tip', role: 'tooltip' }, h('b', {}, i.call || 'ATIS'), i.tip);
    const c = i.atcTip || {};
    const rows = [['Indicativo', c.call], ['Frecuencia', c.freq], ['Controlador', [c.name, c.rating && `(${c.rating})`].filter(Boolean).join(' ')], ['Conectado', c.since ? `desde las ${fmtZ(c.since)} · ${ago(c.since).replace(/^hace | ago$/, '')}` : '']].filter((r) => r[1]);
    return h('span', { class: 'fl-tip', role: 'tooltip' }, h('b', {}, atcName(c.kind || '') || 'ATC'),
      ...rows.map((r) => h('span', { class: 'fl-tip-r' }, h('i', {}, r[0]), r[1])), c.info ? h('span', { class: 'fl-tip-i' }, c.info) : null);
  }

  /** Controladores y ATIS de VATSIM conectados en los aeropuertos del vuelo. */
  function atcPanel(flight) {
    const aps = airportsOf(flight);
    const body = aps.map((ap) => {
      const n = live?.net?.[ap.icao];
      const atis = [...(n?.atis || [])].sort((a, b) => (a.kind === 'dep' ? 0 : a.kind === 'arr' ? 2 : 1) - (b.kind === 'dep' ? 0 : b.kind === 'arr' ? 2 : 1))
        .map((a) => ({ k: 'ATIS', label: `ATIS ${a.kind === 'dep' ? 'salida' : a.kind === 'arr' ? 'llegada' : ''} ${a.code || ''}`.replace(/\s+/g, ' ').trim(), freq: a.freq, tip: a.text, call: a.callsign }));
      const items = [...atis, ...(n?.atc || []).map((c) => ({ k: c.kind, label: c.kind === 'CTR' ? `Centro ${c.call.replace(/_CTR$/, '')}` : c.fir ? `${atcName(c.kind)} ${c.call.replace(/_APP$/, '')}` : atcName(c.kind), freq: c.freq, call: c.call, atcTip: c }))];
      return h('div', { class: 'fl-atc-row' }, h('b', {}, ap.icao), h('small', {}, ap.label),
        h('div', { class: 'fl-atc-list' }, items.length ? items.map((i) => h('span', { class: `fl-st ${i.k} has-tip`, tabindex: '0' },
          i.label, h('em', {}, i.freq),
          tipEl(i))) : h('span', { class: 'muted' }, live?.netOk === false ? 'No se pudo leer VATSIM' : 'Sin ATC conectado')));
    });
    return h('section', { class: 'fl-atc' }, h('div', { class: 'fl-sec-h' }, h('b', {}, 'VATSIM en vivo'), h('small', {}, live?.at ? `Actualizado ${ago(live.at)}` : 'Cargando…')), ...body);
  }

  function tabResumen(flight) {
    refs.stats = h('div', {});
    refs.statsPlannedFn = () => statsPlanned(flight);
    refs.stats.append(statsPlanned(flight));
    refs.ontime = h('div', {});
    refs.ontime.append(ontimeEl(flight));
    refs.nowPill = h('span', { class: 'fl-phase' }, '');
    const aps = airportsOf(flight);
    return h('div', { class: 'stack' },
      refs.ontime,
      h('div', { class: `fl-airports n${aps.length}` }, ...aps.map((ap) => airportCard(ap, flight))),
      factsPanel(flight),
      h('section', { class: 'fl-now' }, h('div', { class: 'fl-sec-h' }, h('b', {}, 'Ahora'), refs.nowPill), refs.stats),
      atcPanel(flight));
  }

  // ── Horarios ───────────────────────────────────────────────────────────────
  function tabHorarios(flight) {
    const o = flight.ofp, t = o?.times || {};
    if (!o) return panel('', empty('Sin horarios todavía', 'Aparecerán cuando llegue el plan de SimBrief.'));
    const realOff = telemetry._offAt, realOn = telemetry._onAt;
    const std = flight.depTimeMs ?? t.schedOut, sta = t.schedIn;
    // Horas del OFP; si el plan no trae alguna se calcula con los tiempos de rodaje y de vuelo.
    const eOut = t.estOut ?? t.schedOut, eOff = t.estOff ?? (eOut && t.taxiOutS ? eOut + t.taxiOutS * 1000 : null);
    const eOn = t.estOn ?? (eOff && t.eteS ? eOff + t.eteS * 1000 : null), eIn = t.estIn ?? t.schedIn ?? (eOn && t.taxiInS ? eOn + t.taxiInS * 1000 : null);
    // Previsto con el avión en vuelo: llegada según la distancia que queda y la velocidad actual.
    const d = telemetry.data, flying = d && telemetry.status === 'live' && realOff && !realOn && route?.pts?.length > 1;
    let eta = null;
    if (flying) { const p = progress(route, d.lat, d.lon); if (p && (d.gsKt || 0) > 60) eta = Date.now() + (p.dtg / d.gsKt) * 3600_000; }
    const expIn = eta && t.taxiInS ? eta + t.taxiInS * 1000 : eta;
    const near = (a, b) => a && b && Math.abs(a - b) < 60000;
    const cell = (v, cls) => h('td', { class: cls || '' }, v ? fmtZ(v) : '—');
    const diffCell = (v, ref) => {
      if (!v || !ref) return h('td', { class: 'dim' }, '—');
      const m = Math.round((v - ref) / 60000);
      return h('td', { class: `dl ${m <= 0 ? 'ok-t' : m > 30 ? 'bad-t' : m > 10 ? 'warn-t' : ''}` }, m === 0 ? '±0' : `${m > 0 ? '+' : '−'}${Math.abs(m)}`);
    };
    // [evento, código, programado, OFP, real, previsto, referencia del Δ]
    const rows = [
      ['Calzos fuera', 'AOBT', std, eOut, null, null, std],
      ['Despegue', 'ATOT', null, eOff, realOff, null, eOff],
      ['Aterrizaje', 'ALDT', null, eOn, realOn, eta, eOn],
      ['Calzos puestos', 'AIBT', sta, eIn, null, expIn, sta],
    ];
    const dOut = std && eOut ? Math.round((eOut - std) / 60000) : null, dIn = sta && eIn ? Math.round((eIn - sta) / 60000) : null;
    const fd = (m) => (m === null ? '–' : m === 0 ? '±0' : `${m > 0 ? '+' : '−'}${Math.abs(m)} min`);
    return h('div', { class: 'stack' },
      panel('Horarios', h('div', { class: 'fl-times' },
        (dOut !== null || dIn !== null) ? h('b', { class: 'fl-times-s' }, `Salida ${fd(dOut)} · Llegada ${fd(dIn)} vs programado`) : null,
        h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl fl-times-t' },
          h('thead', {}, h('tr', {}, ['Evento', 'Programado', 'OFP', 'Real', 'Previsto', 'Δ'].map((x) => h('th', {}, x)))),
          h('tbody', {}, ...rows.map(([ev, code, sk, ofp, act, exp, ref]) => h('tr', { class: act ? 'done' : '' },
            h('td', {}, h('b', {}, ev), h('small', {}, code)),
            cell(sk, 'sk'), ofp ? (near(ofp, sk) ? h('td', { class: 'dim' }, '=') : cell(ofp, 'dim')) : h('td', { class: 'dim' }, '—'),
            act ? cell(act, 'ok-t') : h('td', { class: 'dim' }, '—'), exp ? cell(exp) : h('td', { class: 'dim' }, '—'),
            diffCell(act || exp || ofp, ref && (code === 'AOBT' || code === 'AIBT') ? ref : (ofp && (act || exp) ? ofp : null))))))),
        note('Programado es la hora de tu reserva. OFP son las horas del plan de SimBrief. Real son tus horas de despegue y aterrizaje, y Previsto sigue de ellas con la distancia que queda. Δ compara los calzos con lo programado, y el despegue y el aterrizaje con el OFP.'))),
      h('div', { class: 'fl-facts' },
        h('div', {}, h('small', {}, 'Tiempo en el aire'), h('b', {}, t.eteS ? fmtDur(t.eteS) : '–')),
        h('div', {}, h('small', {}, 'Tiempo de bloque'), h('b', {}, t.schedOut && t.schedIn ? fmtDur((t.schedIn - t.schedOut) / 1000) : '–')),
        h('div', {}, h('small', {}, 'Rodaje de salida'), h('b', {}, t.taxiOutS ? fmtDur(t.taxiOutS) : '–')),
        h('div', {}, h('small', {}, 'Rodaje de llegada'), h('b', {}, t.taxiInS ? fmtDur(t.taxiInS) : '–')),
        h('div', {}, h('small', {}, 'Plan generado'), h('b', {}, t.generatedMs ? `${fmtZ(t.generatedMs)} · ${ago(t.generatedMs)}` : '–'))));
  }

  // ── En ruta ────────────────────────────────────────────────────────────────
  function nextPanel() {
    refs.next = h('div', {});
    paintNext();
    return refs.next;
  }
  function paintNext() {
    if (!refs.next) return;
    clear(refs.next);
    const d = telemetry.data, on = d && telemetry.status === 'live' && route?.pts?.length > 1;
    const p = on ? progress(route, d.lat, d.lon) : null;
    if (!p) { refs.next.append(note('Cuando el simulador esté conectado verás aquí el siguiente punto de la ruta, la distancia y la hora a la que lo pasarás.')); return; }
    const nx = route.pts[p.nextIdx], gs = d.gsKt || 0, dist = Math.max(0, nx.cum - p.along);
    const eta = gs > 40 ? Date.now() + (dist / gs) * 3600_000 : null;
    refs.next.append(h('section', { class: 'fl-next' },
      h('div', {}, h('small', {}, 'Siguiente punto'), h('b', { class: 'fl-next-id' }, nx.ident || '—'), nx.via && nx.via !== 'DCT' ? h('small', {}, `por ${nx.via}`) : null),
      h('div', {}, h('small', {}, 'Distancia'), h('b', {}, fmtNum(dist), h('em', {}, ' NM'))),
      h('div', {}, h('small', {}, 'Hora'), h('b', {}, eta ? fmtZ(eta) : '–')),
      h('div', {}, h('small', {}, 'Altitud en el punto'), h('b', {}, nx.altFt === null || nx.altFt === undefined ? '–' : fmtAlt(nx.altFt)))));
  }

  // ── En ruta: una sola página, de arriba abajo ──────────────────────────────
  let profPhase = 'all';
  const trFt = (v) => transFt(v);
  const fl3 = (ft) => `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
  const sgn = (n) => (n >= 0 ? `+${fmtNum(Math.round(n))}` : `−${fmtNum(Math.round(Math.abs(n)))}`);
  const tailOf = (f) => (Number.isFinite(f?.trackTrue) && Number.isFinite(f?.windSpd) && Number.isFinite(f?.windDir) ? -f.windSpd * Math.cos(((f.windDir - f.trackTrue) * Math.PI) / 180) : null);

  function tabEnRuta(flight) {
    refs.rows = null; refs.profPlane = refs.profX = null;
    const o = flight.ofp;
    if ((o?.navlog?.length || 0) < 3) return h('div', { class: 'stack' }, nextPanel(), panel('', empty('Sin ruta todavía', 'El perfil, el viento y los niveles aparecerán cuando llegue el plan de SimBrief.')));
    return h('div', { class: 'stack er' }, nextPanel(), erSummary(flight), profileHero(flight), levelsBlock(flight), windBlock(flight), transBlock(flight));
  }

  /** Lo esencial de la ruta en cuatro cifras. */
  function erSummary(flight) {
    const o = flight.ofp, nav = o.navlog || [], toc = nav.find((f) => /^TOC$/i.test(f.ident)), tod = [...nav].reverse().find((f) => /^TOD$/i.test(f.ident));
    const fl = o.cruiseAlt ? Math.round(o.cruiseAlt / 100) : null, rows = windByLevel(nav, fl), mine = rows.find((r) => r.plan);
    const crz = nav.filter((f) => /^CRZ/i.test(f.stage || '')), avg = mine ? mine.comp : (crz.length ? crz.reduce((a, f) => a + (tailOf(f) ?? 0), 0) / crz.length : null);
    const dist = o.distNm || route?.total, eteC = toc && tod && tod.eteTotS > toc.eteTotS ? tod.eteTotS - toc.eteTotS : null;
    const t = (ic, label, val, sub, cls) => h('div', { class: `es ${cls || ''}` }, h('span', { class: 'es-i' }, icon(ic, 22)), h('div', {}, h('small', {}, label), h('b', {}, val), sub ? h('em', {}, sub) : null));
    return h('section', { class: 'er-sum' },
      t('flight', 'Nivel de crucero', fl ? `FL${fl}` : '–', (() => { const n = String(o.steps || '').split(/\s+/).filter(Boolean).length - 1; return n > 0 ? `${n} ${n === 1 ? 'escalón' : 'escalones'}` : 'sin escalones'; })()),
      t('globe', 'Distancia de ruta', dist ? `${fmtNum(Math.round(dist))} NM` : '–', o.gcNm ? `${fmtNum(Math.round(o.gcNm))} NM en línea recta` : null),
      t('clock', 'Tiempo en crucero', eteC ? fmtDur(eteC) : '–', 'de TOC a TOD'),
      t('bolt', 'Viento medio en crucero', avg === null ? '–' : `${sgn(avg)} kt`, avg === null ? null : avg >= 0 ? 'de cola' : 'de cara', avg === null ? '' : avg >= 0 ? 'tail' : 'head'));
  }

  /** Perfil vertical con fases en color, terreno, transición, viento por tramo en la misma escala y ATC en vivo. */
  function profileHero(flight) {
    const o = flight.ofp, pts = (route?.pts || []).filter((p) => p.altFt !== null && p.altFt !== undefined);
    if (pts.length < 3 || !route.total) return panel('Perfil vertical', empty('Sin perfil', 'El plan no trae altitudes por punto.'));
    const toc = pts.find((p) => /^TOC$/i.test(p.ident)), tod = [...pts].reverse().find((p) => /^TOD$/i.test(p.ident));
    const from = profPhase === 'cruise' ? (toc?.cum ?? 0) : profPhase === 'descent' ? (tod?.cum ?? 0) : 0;
    const to = profPhase === 'climb' ? (toc?.cum ?? route.total) : profPhase === 'cruise' ? (tod?.cum ?? route.total) : route.total;
    const span = Math.max(1, to - from), vis = pts.filter((p) => p.cum >= from - 0.01 && p.cum <= to + 0.01);
    const T2 = (es, en) => (lang === 'en' ? en : es);
    const W = 960, L = 64, R = 16, T = 78, ALT = 250, GAP = 22, WS = 96, H = T + ALT + GAP + WS + 14;
    const maxA = Math.max(...vis.map((p) => p.altFt), 5000), top = Math.ceil((maxA + 500) / 10000) * 10000;
    const X = (nm) => L + ((nm - from) / span) * (W - L - R), Y = (ft) => T + (1 - ft / top) * ALT, base = T + ALT;
    // Terreno (MORA por tramo)
    let terr = '';
    pts.forEach((p, i) => {
      const m = moraFt(p.ref?.mora); if (i === 0 || m === null) return;
      const x0 = Math.max(L, X(pts[i - 1].cum)), x1 = Math.min(W - R, X(p.cum)); if (x1 <= x0) return;
      terr += `${terr ? 'L' : 'M'}${x0.toFixed(1)} ${base} L${x0.toFixed(1)} ${Y(m).toFixed(1)} L${x1.toFixed(1)} ${Y(m).toFixed(1)} L${x1.toFixed(1)} ${base} `;
    });
    const grid = []; const step = top > 30000 ? 10000 : 5000;
    for (let ft = 0; ft <= top; ft += step) grid.push(svg('g', {}, svg('line', { x1: L, x2: W - R, y1: Y(ft), y2: Y(ft), class: 'pf-grid' }), svg('text', { x: L - 8, y: Y(ft) + 4, 'text-anchor': 'end', class: 'pf-ax' }, ft ? fl3(ft) : 'GND')));
    // Una línea por fase, cada una de su color
    const phaseOf = (p) => (/^CLB/i.test(p.stage || '') ? 'climb' : /^DSC/i.test(p.stage || '') ? 'descent' : /^CRZ/i.test(p.stage || '') ? 'cruise' : null);
    const lines = []; let cur = null;
    vis.forEach((p, i) => {
      const ph = phaseOf(p) || cur?.ph || 'climb';
      if (!cur || cur.ph !== ph) { const prev = vis[i - 1]; cur = { ph, d: prev ? `M${X(prev.cum).toFixed(1)} ${Y(prev.altFt).toFixed(1)}` : '' }; lines.push(cur); }
      cur.d += `${cur.d ? 'L' : 'M'}${X(p.cum).toFixed(1)} ${Y(p.altFt).toFixed(1)}`;
    });
    const phLabels = [];
    const mid = (a, b) => { const A = vis.filter((p) => p.cum >= a - 0.01 && p.cum <= b + 0.01); return A.length ? A : null; };
    const endE = pts[pts.length - 1].ref?.eteTotS, tocE = toc?.ref?.eteTotS, todE = tod?.ref?.eteTotS;
    const addPh = (ph, a, b, dur, name) => {
      if (a === undefined || b === undefined || b <= a || b < from || a > to) return;
      const A = Math.max(a, from), B = Math.min(b, to), xm = X((A + B) / 2);
      const ptsIn = mid(A, B), yy = ptsIn ? Y(ptsIn.reduce((m, p) => m + p.altFt, 0) / ptsIn.length) : Y(maxA / 2);
      const anchor = ph === 'climb' ? 'end' : ph === 'descent' ? 'start' : 'middle', dx = ph === 'climb' ? -14 : ph === 'descent' ? 14 : 0, dy = ph === 'cruise' ? -14 : -4;
      phLabels.push(svg('text', { x: xm + dx, y: yy + dy, 'text-anchor': anchor, class: `pf-ph ${ph}` }, `${name}${dur ? ` · ${fmtDur(dur)}` : ''}`));
    };
    addPh('climb', 0, toc?.cum ?? 0, tocE, 'Subida');
    addPh('cruise', toc?.cum, tod?.cum, todE - tocE, 'Crucero');
    addPh('descent', tod?.cum, route.total, endE - todE, 'Descenso');
    const pathEls = lines.map((l) => svg('path', { d: l.d, class: `pf-line ${l.ph}` }));
    const fillD = vis.map((p, i) => `${i ? 'L' : 'M'}${X(p.cum).toFixed(1)} ${Y(p.altFt).toFixed(1)}`).join(' ') + ` L${X(vis[vis.length - 1].cum).toFixed(1)} ${base} L${X(vis[0].cum).toFixed(1)} ${base} Z`;
    // Transición
    const taD = trFt(o.origin?.transAlt), taA = trFt(o.destination?.transAlt), tlA = trFt(o.destination?.transLevel);
    const lvl = [];
    const hline = (ft, x0, x1, cls, txt) => { if (ft === null || ft > top || x1 <= x0) return; lvl.push(svg('g', {}, svg('line', { x1: X(x0), x2: X(x1), y1: Y(ft), y2: Y(ft), class: `pf-lv ${cls}` }), svg('text', { x: X(x0) + 4, y: cls === 'ta' ? Y(ft) + 14 : Y(ft) - 5, class: `pf-lt ${cls}` }, txt))); };
    hline(taD, from, Math.min(to, toc?.cum ?? to), 'ta', `TA ${fmtNum(taD)} ft`);
    hline(taA, Math.max(from, tod?.cum ?? from), to, 'ta', `TA ${fmtNum(taA)} ft`);
    hline(tlA, Math.max(from, tod?.cum ?? from), to, 'trl', `TRL ${Math.round((tlA || 0) / 100)}`);
    // Puntos, etiquetas y barra de viento
    let lastX = -99; const tops = [], wpts = [], wmax = Math.max(20, Math.ceil(Math.max(0, ...vis.map((p) => Math.abs(tailOf(p.ref) ?? 0))) / 10) * 10), wmid = base + GAP + WS / 2;
    vis.forEach((p, i) => {
      const x = X(p.cum), big = /^(TOC|TOD)$/i.test(p.ident), y = Y(p.altFt);
      tops.push(svg('line', { x1: x, x2: x, y1: T - 4, y2: y, class: 'pf-drop' }));
      tops.push(big ? svg('circle', { cx: x, cy: y, r: 6, class: 'pf-pt big' }) : svg('circle', { cx: x, cy: y, r: 3.2, class: 'pf-pt' }));
      if (x - lastX >= 15 && p.ident) { lastX = x; tops.push(svg('text', { transform: `translate(${x + 3} ${T - 9}) rotate(-62)`, class: `pf-fix${big ? ' big' : ''}` }, p.ident)); }
      const t = tailOf(p.ref);
      if (t !== null) wpts.push({ x, t, id: p.ident, cum: p.cum });
    });
    // Viento a lo largo de la ruta: una curva continua, verde por encima de la línea (de cola, T) y naranja por debajo (de cara, H)
    const wy = (t) => wmid - (t / wmax) * (WS / 2 - 8);
    const smoothW = (xy) => xy.map(([x, y], i) => { if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`; const [px, py] = xy[i - 1], mx = (px + x) / 2; return `C${mx.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`; }).join(' ');
    const windEls = [svg('defs', {}, svg('clipPath', { id: 'pfwt' }, svg('rect', { x: L, y: wmid - WS / 2, width: W - L - R, height: WS / 2 })), svg('clipPath', { id: 'pfwh' }, svg('rect', { x: L, y: wmid, width: W - L - R, height: WS / 2 })))];
    [wmax, wmax / 2, 0, -wmax / 2, -wmax].forEach((v) => {
      windEls.push(svg('line', { x1: L, x2: W - R, y1: wy(v), y2: wy(v), class: v === 0 ? 'pf-zero' : 'pf-grid' }), svg('text', { x: L - 8, y: wy(v) + 4, 'text-anchor': 'end', class: `pf-ax ${v > 0 ? 'tail' : v < 0 ? 'head' : ''}` }, v === 0 ? '0' : `${v > 0 ? 'T' : 'H'} ${Math.abs(v)}`));
    });
    if (wpts.length > 1) {
      const xy = wpts.map((q) => [q.x, wy(q.t)]), rest = smoothW(xy).replace(/^M\S+ \S+ ?/, ''), x0 = xy[0][0], xn = xy[xy.length - 1][0];
      const area = `M${x0.toFixed(1)} ${wmid} L${xy[0][0].toFixed(1)} ${xy[0][1].toFixed(1)} ${rest} L${xn.toFixed(1)} ${wmid} Z`, curve = smoothW(xy);
      windEls.push(...[['pfwt', 'tail'], ['pfwh', 'head']].map(([clip, k]) => svg('g', { 'clip-path': `url(#${clip})` }, svg('path', { d: area, class: `pf-wa ${k}` }), svg('path', { d: curve, class: `pf-wl ${k}` }))),
        ...wpts.map((q) => svg('circle', { cx: q.x, cy: wy(q.t), r: 2.6, class: `pf-wd ${q.t >= 0 ? 'tail' : 'head'}` })));
    }
    const wdot = svg('circle', { r: 5, class: 'pf-wdot', style: 'display:none' });
    let wsum = 0, wdist = 0, mxT = null, mxH = null;
    wpts.forEach((q, i) => { if (q.t > 0 && (!mxT || q.t > mxT.t)) mxT = q; if (q.t < 0 && (!mxH || q.t < mxH.t)) mxH = q; const b = wpts[i - 1]; if (b) { const d = q.cum - b.cum; wsum += (d * (q.t + b.t)) / 2; wdist += d; } });
    const wavg = wdist ? wsum / wdist : null;
    const wc = (t) => (t === null ? '–' : h('span', { class: `pf-wc${t > 0.5 ? ' tail' : t < -0.5 ? ' head' : ''}` }, Math.abs(t) < 0.5 ? '' : h('b', {}, t > 0 ? 'T' : 'H'), `${fmtNum(Math.abs(Math.round(t)))} kt`));
    const wstat = h('div', { class: 'pf-wstat' },
      h('span', {}, h('small', {}, T2('Media', 'Average')), h('div', { class: 'pf-wrow' }, wc(wavg))),
      mxT ? h('span', {}, h('small', {}, T2('Máx. de cola', 'Max tailwind')), h('div', { class: 'pf-wrow' }, wc(mxT.t), h('em', {}, mxT.id))) : null,
      mxH ? h('span', {}, h('small', {}, T2('Máx. de cara', 'Max headwind')), h('div', { class: 'pf-wrow' }, wc(mxH.t), h('em', {}, mxH.id))) : null);
    refs.profPlane = svg('g', { class: 'prof-plane', style: 'display:none' }, svg('circle', { r: 8, class: 'pf-me' }));
    refs.profX = (nm) => X(nm); refs.profY = Y;
    const cursor = svg('line', { y1: T - 4, y2: wmid + WS / 2, class: 'pf-cur', style: 'display:none' }), dot = svg('circle', { r: 6, class: 'pf-dot', style: 'display:none' });
    const chart = svg('svg', { class: 'fl-pf', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Perfil vertical del plan' },
      svg('defs', {}, svg('linearGradient', { id: 'pfsky', x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: '0', 'stop-color': 'var(--accent)', 'stop-opacity': '.16' }), svg('stop', { offset: '1', 'stop-color': 'var(--accent)', 'stop-opacity': '0' }))),
      svg('rect', { x: L, y: T, width: W - L - R, height: ALT, class: 'pf-sky' }), ...grid, svg('path', { d: fillD, fill: 'url(#pfsky)' }), svg('path', { d: terr, class: 'pf-terr' }), ...lvl, ...pathEls, ...phLabels, svg('text', { x: L + 8, y: base - 8, class: 'pf-terrlab' }, 'Terreno (MORA)'), ...tops,
      ...windEls, cursor, dot, wdot, refs.profPlane);
    const tip = h('div', { class: 'pf-tip', hidden: true });
    const wd = (f) => (f.windSpd === null || f.windSpd === undefined ? '–' : `${String(Math.round(f.windDir ?? 0)).padStart(3, '0')}/${String(Math.round(f.windSpd)).padStart(2, '0')}`);
    const near = (e) => {
      const r = chart.getBoundingClientRect(), nm = from + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * span;
      let best = vis[0], d = Infinity; for (const p of vis) { const dd = Math.abs(p.cum - nm); if (dd < d) { d = dd; best = p; } }
      const f = best.ref || {}, t = tailOf(f), x = X(best.cum);
      cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); cursor.style.display = ''; dot.setAttribute('cx', x); dot.setAttribute('cy', Y(best.altFt)); dot.style.display = '';
      if (t !== null) { wdot.setAttribute('cx', x); wdot.setAttribute('cy', wy(t)); wdot.style.display = ''; } else wdot.style.display = 'none';
      clear(tip);
      tip.append(...[h('b', {}, best.ident), best.via && best.via !== 'DCT' ? h('small', {}, best.via === 'SID' || best.via === 'STAR' ? best.via : `Aerovía ${best.via}`) : null, h('div', {}, fmtAlt(best.altFt)),
        moraFt(f.mora) ? h('div', { class: 'warn-t' }, `MORA ${fmtNum(moraFt(f.mora))} ft`) : null,
        h('div', {}, `${wd(f)}${t === null ? '' : ` · ${t >= 0 ? 'cola' : 'de cara'} ${fmtNum(Math.abs(Math.round(t)))} kt`}`),
        f.oat !== null && f.oat !== undefined ? h('div', {}, `${f.oat > 0 ? 'P' : 'M'}${Math.abs(Math.round(f.oat))} °C`) : null, f.eteTotS ? h('small', {}, `${fmtDur(f.eteTotS)} desde el despegue`) : null].filter(Boolean));
      tip.hidden = false;
      const rr = wrap.getBoundingClientRect(), px = e.clientX - rr.left, flip = px > rr.width * 0.62;
      tip.style.left = `${flip ? px - 16 : px + 16}px`; tip.style.transform = flip ? 'translateX(-100%)' : 'none'; tip.style.top = '84px';
    };
    const leave = () => { tip.hidden = true; cursor.style.display = 'none'; dot.style.display = 'none'; wdot.style.display = 'none'; };
    chart.addEventListener('pointermove', near); chart.addEventListener('pointerdown', near); chart.addEventListener('pointerleave', leave);
    const wrap = h('div', { class: 'pf-wrap' }, chart, tip);
    const seg = h('div', { class: 'seg fl-ph', role: 'group', 'aria-label': 'Fase' }, ...[['all', 'Todo'], ['climb', 'Subida'], ['cruise', 'Crucero'], ['descent', 'Descenso']].map(([k, l]) =>
      h('button', { type: 'button', 'aria-pressed': String(profPhase === k), onClick: () => { profPhase = k; paintTab(); } }, l)));
    const mins = (a, b) => (a && b ? fmtDur(Math.max(0, b - a)) : null);
    const eteC = toc && tod ? mins(toc.ref?.eteTotS, tod.ref?.eteTotS) : null;
    return h('section', { class: 'fl-profile' },
      h('div', { class: 'fl-sec-h' }, h('div', {}, h('b', {}, 'Perfil vertical'), h('small', {}, `${fmtNum(Math.round(route.total))} NM · ${fl3(Math.max(...pts.map((p) => p.altFt)))}${eteC ? ` · ${eteC} en crucero` : ''}`)), seg),
      profileAtc(flight), wrap, wstat,
      h('p', { class: 'pf-hint' }, T2('Pasa el ratón o el dedo por el gráfico para ver cada punto. Debajo, la curva muestra el viento punto a punto: verde si es de cola (T), naranja si es de cara (H).', 'Move the mouse or your finger over the chart to see each point. Below, the curve shows the wind point by point: green for tailwind (T), orange for headwind (H).')));
  }

  /** ATC conectado ahora mismo en los aeropuertos del vuelo. */
  function profileAtc(flight) {
    const items = [];
    for (const ap of airportsOf(flight).filter((x) => x.role !== 'alt')) for (const c of live?.net?.[ap.icao]?.atc || []) items.push({ ap: ap.icao, c });
    return h('div', { class: 'pf-atc' }, h('span', { class: 'pf-live' }, 'VATSIM en vivo'),
      items.length ? h('div', { class: 'pf-atc-l' }, ...items.slice(0, 8).map(({ ap, c }) => h('span', {}, h('em', {}, ap), c.call, h('i', {}, c.freq))))
        : h('small', {}, live?.netOk === false ? 'No se pudo leer VATSIM' : 'Sin controladores en la salida ni en el destino'));
  }

  /** Viento por nivel: barras que salen del centro (cola a la derecha, de cara a la izquierda). */
  function windBlock(flight) {
    const o = flight.ofp, rows = windByLevel(o.navlog, o.cruiseAlt ? Math.round(o.cruiseAlt / 100) : null);
    if (!rows.length) return panel('Viento y temperatura por nivel', empty('El plan no trae viento por nivel', 'Genera el plan en SimBrief con los vientos en altura incluidos (es la opción por defecto).'));
    const max = Math.max(10, ...rows.map((r) => Math.abs(r.comp))), plan = rows.find((r) => r.plan), best = rows.find((r) => r.best), mine0 = plan;
    const gain = plan && best && best !== plan ? best.comp - plan.comp : 0;
    const bars = rows.map((r) => {
      const w = (Math.abs(r.comp) / max) * 100, tail = r.comp >= 0;
      return h('div', { class: `wl-r${r.plan ? ' plan' : ''}${r.best ? ' best' : ''}` },
        h('b', { class: 'wl-fl' }, fl3(r.fl * 100)),
        h('div', { class: 'wl-bar' }, h('i', { class: tail ? 'tail' : 'head', style: `${tail ? 'left' : 'right'}:50%;width:${(w / 2).toFixed(1)}%` }), h('span', { class: 'wl-mid' })),
        h('b', { class: `wl-v ${tail ? 'tail' : 'head'}` }, `${sgn(r.comp)} kt`),
        h('span', { class: 'wl-t' }, r.temp === null ? '' : `${r.temp > 0 ? '' : '−'}${Math.abs(Math.round(r.temp))} °C`),
        h('span', { class: 'wl-tags' }, r.plan ? h('em', { class: 'fl-tag plan' }, 'Tu plan') : null, r.best ? h('em', { class: 'fl-tag best' }, 'Mejor viento') : null));
    });
    return h('section', { class: 'er-card' },
      h('div', { class: 'er-h' }, h('div', {}, h('b', {}, 'Viento y temperatura por nivel'), h('small', {}, mine0 ? `En tu nivel (${fl3(mine0.fl * 100)}) llevas de media ${sgn(mine0.comp)} kt: ${mine0.comp >= 0 ? 'viento de cola' : 'viento de cara'}. Media del crucero, ponderada por tramo.` : 'Media del crucero, ponderada por la longitud de cada tramo')),
        gain > 3 ? h('div', { class: 'er-hint' }, h('b', {}, `${fl3(best.fl * 100)} te daría ${fmtNum(Math.round(gain))} kt más de viento`), h('small', {}, 'Sin contar peso, consumo ni los niveles que te dejen')) : null),
      h('div', { class: 'wl' }, h('div', { class: 'wl-ax' }, h('span', {}), h('div', { class: 'wl-axb' }, h('span', {}, '◀ De cara'), h('span', {}, 'Cola ▶'))), ...bars));
  }

  /** Regla semicircular: brújula con los rumbos del plan, veredicto en claro y escalera de niveles. */
  function levelsBlock(flight) {
    const o = flight.ofp, rows = levelChecks(o.navlog), cruiseFl = o.cruiseAlt ? Math.round(o.cruiseAlt / 100) : null;
    if (!rows.length) return panel('Niveles de crucero', empty('Sin tramos de crucero', 'El plan no marca el crucero o no trae el rumbo de cada tramo.'));
    const bad = rows.filter((r) => !r.ok);
    const C = 110, Rr = 96, pt = (deg, r) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)];
    const half = (d0, d1, cls) => { const [x0, y0] = pt(d0, Rr), [x1, y1] = pt(d1, Rr); return svg('path', { d: `M${C} ${C} L${x0} ${y0} A${Rr} ${Rr} 0 0 1 ${x1} ${y1} Z`, class: `lv-half ${cls}` }); };
    const arrows = rows.map((r) => { const m = (r.trkMin + r.trkMax) / 2, [x, y] = pt(m, Rr - 6), [hx, hy] = pt(m, 22); return svg('g', { class: `lv-ar ${r.ok ? 'ok' : 'bad'}` }, svg('line', { x1: hx, y1: hy, x2: x, y2: y }), svg('circle', { cx: x, cy: y, r: 6 })); });
    const compass = svg('svg', { class: 'lv-compass', viewBox: '0 0 220 220', role: 'img', 'aria-label': 'Brújula de la regla semicircular' },
      half(0, 180, 'odd'), half(180, 360, 'even'), svg('line', { x1: C, y1: C - Rr - 6, x2: C, y2: C + Rr + 6, class: 'lv-mid' }),
      svg('text', { x: C + 48, y: C - 50, class: 'lv-lab' }, 'IMPAR'), svg('text', { x: C + 48, y: C - 36, class: 'lv-sub' }, 'este'), svg('text', { x: C - 48, y: C - 50, class: 'lv-lab' }, 'PAR'), svg('text', { x: C - 48, y: C - 36, class: 'lv-sub' }, 'oeste'),
      svg('text', { x: C, y: 12, class: 'lv-n' }, '000°'), svg('text', { x: C, y: 218, class: 'lv-n' }, '180°'), ...arrows, svg('circle', { cx: C, cy: C, r: 4, class: 'lv-c' }));
    const wanted = new Set(rows.map((r) => r.fl)), lad = (hemi) => { const out = []; for (let fl = 290; fl <= 510; fl += 10) if (levelHemisphere(fl) === hemi) out.push(fl); return out.reverse(); };
    const ladder = h('div', { class: 'lv-ladder' }, ...[['W', 'Pares', '180°–359°'], ['E', 'Impares', '000°–179°']].map(([k, t, r]) => h('div', { class: `lv-col ${k}` }, h('b', {}, t), h('small', {}, `Rumbo ${r}`), h('div', { class: 'lv-l' }, ...lad(k).map((fl) => h('span', { class: wanted.has(fl) ? 'me' : '' }, `FL${fl}`))))));
    const list = h('div', { class: 'lv-rows' }, ...rows.map((r) => {
      const trk = r.trkMin === r.trkMax ? `${String(Math.round(r.trkMin)).padStart(3, '0')}°` : `${String(Math.round(r.trkMin)).padStart(3, '0')}°–${String(Math.round(r.trkMax)).padStart(3, '0')}°`;
      const alt = r.ok ? null : nearestLevels(r.trkMin, r.fl);
      return h('div', { class: `lv-r ${r.ok ? 'ok' : 'bad'}` }, h('span', { class: 'lv-ic' }, icon(r.ok ? 'check' : 'warn', 18)),
        h('div', { class: 'lv-t' }, h('b', {}, `${r.fir || 'FIR ?'} · FL${r.fl}`), h('small', {}, `${r.from} → ${r.to} · ${fmtNum(Math.round(r.nm))} NM · rumbo ${trk}`)),
        h('span', { class: 'lv-v' }, r.ok ? 'Correcto' : `Rumbo ${r.hemi === 'E' ? 'este' : 'oeste'}: usa ${[alt.down, alt.up].filter(Boolean).map((x) => `FL${x}`).join(' o ')}`));
    }));
    return h('section', { class: 'er-card' },
      h('div', { class: 'er-h' }, h('div', {}, h('b', {}, 'Niveles de crucero'), h('small', {}, bad.length ? 'Tu rumbo pide otro tipo de nivel en estos tramos. Es un aviso: manda la autorización del controlador.' : 'Tu rumbo y tu nivel son compatibles en todos los tramos.')),
        h('div', { class: `er-verdict ${bad.length ? 'bad' : 'ok'}` }, icon(bad.length ? 'warn' : 'check', 20), bad.length ? `${bad.length} ${bad.length === 1 ? 'tramo' : 'tramos'} con el nivel cambiado` : `${cruiseFl ? `FL${cruiseFl}` : 'Tu nivel'} cumple la regla`)),
      h('div', { class: 'lv-body' }, compass, h('div', { class: 'stack' }, list, ladder)),
      note('Regla estándar este/oeste con rumbo magnético y RVSM. Algunos espacios aéreos usan otra (por ejemplo norte/sur) y eso no está verificado aquí: se avisa, no se cambia. Manda la autorización del controlador; consulta la AIP (ENR 1.7).'));
  }

  /** Transición: una regla vertical por aeropuerto con la altitud (abajo) y el nivel (arriba). */
  function transBlock(flight) {
    const o = flight.ofp;
    const one = (ap, label) => {
      const ta = trFt(ap?.transAlt), tl = trFt(ap?.transLevel);
      if (!ta && !tl) return null;
      const top = Math.max(tl || 0, ta || 0) + 3000, y = (ft) => 150 - (ft / top) * 130;
      const zones = [ta ? svg('rect', { x: 30, y: y(ta), width: 82, height: 150 - y(ta), class: 'tr-z qnh' }) : null, tl ? svg('rect', { x: 30, y: 20, width: 82, height: y(tl) - 20, class: 'tr-z std' }) : null,
        ta ? svg('text', { x: 71, y: Math.min(146, (y(ta) + 150) / 2 + 3), 'text-anchor': 'middle', class: 'tr-zt' }, 'QNH') : null, tl ? svg('text', { x: 71, y: (20 + y(tl)) / 2 + 3, 'text-anchor': 'middle', class: 'tr-zt' }, '1013') : null];
      const g = svg('svg', { class: 'tr-g', viewBox: '0 0 130 160', role: 'img', 'aria-label': `Transición de ${ap.icao}` }, ...zones,
        svg('line', { x1: 30, y1: 20, x2: 30, y2: 150, class: 'tr-ax' }), svg('line', { x1: 10, y1: 150, x2: 120, y2: 150, class: 'tr-gnd' }),
        ta ? svg('g', {}, svg('line', { x1: 30, x2: 112, y1: y(ta), y2: y(ta), class: 'tr-ta' }), null) : null,
        tl ? svg('g', {}, svg('line', { x1: 30, x2: 112, y1: y(tl), y2: y(tl), class: 'tr-tl' }), null) : null);
      return h('div', { class: 'tr-card' }, g, h('div', { class: 'tr-t' }, h('small', {}, label), h('b', { class: 'tr-ic' }, ap.icao),
        h('div', { class: 'tr-row ta' }, h('small', {}, 'Altitud de transición'), h('b', {}, ta ? `${fmtNum(ta)} ft` : '–')),
        h('div', { class: 'tr-row tl' }, h('small', {}, 'Nivel de transición'), h('b', {}, tl ? fl3(tl) : '–'))));
    };
    const a = one(o.origin, 'Salida'), b = one(o.destination, 'Llegada');
    if (!a && !b) return null;
    return h('section', { class: 'er-card' }, h('div', { class: 'er-h' }, h('div', {}, h('b', {}, 'Altitud y nivel de transición'), h('small', {}, 'Por debajo de la altitud el altímetro va en QNH; por encima del nivel, en 1013 hPa'))),
      h('div', { class: 'grid two' }, a, b), note('Datos del OFP de SimBrief. Compruébalos con el ATIS: pueden haber cambiado desde que hiciste el plan.'));
  }

  // ── Plan ───────────────────────────────────────────────────────────────────
  // ── Plan: Navlog, Combustible y Ruta ───────────────────────────────────────
  let planSub = 'fuel', fuelUnitK = true;
  function tabPlan(flight) {
    const o = flight.ofp, has = (o?.navlog?.length || 0) > 1;
    const subs = [['fuel', 'Combustible'], ['navlog', 'Navlog'], ['ruta', 'Ruta y reservas']].filter(([k]) => has || k === 'ruta');
    if (!subs.some(([k]) => k === planSub)) planSub = subs[0][0];
    const body = h('div', { class: 'stack' });
    const nav = h('nav', { class: 'fl-sub', 'aria-label': 'Secciones del plan' });
    const draw = () => {
      clear(body); clear(nav);
      subs.forEach(([k, l]) => nav.append(h('button', { type: 'button', class: k === planSub ? 'on' : '', 'aria-pressed': String(k === planSub), onClick: () => { planSub = k; draw(); } }, l)));
      body.append(planSub === 'navlog' ? navlogPanel(flight) : planSub === 'fuel' ? fuelTab(flight) : h('div', { class: 'stack' }, planPanel(flight), bookingsPanel(), !flight.ofp ? sbStatus() : null));
    };
    draw();
    return h('div', { class: 'stack' }, subs.length > 1 ? nav : null, body);
  }

  const mkEt = (nav) => { const t = flightTimes(); return (s) => (t && s !== null && s !== undefined ? fmtZ(t + s * 1000) : '–'); };
  const flightTimes = () => { const t = store.get().flight?.ofp?.times || {}; return t.estOff ?? (t.schedOut && t.taxiOutS ? t.schedOut + t.taxiOutS * 1000 : t.schedOut) ?? null; };

  function navlogPanel(flight) {
    const o = flight.ofp, nav = o.navlog, u = o.units;
    const total = nav.reduce((a, f) => a + (f.distLeg || 0), 0);
    let cum = 0;
    const eto = mkEt(nav);
    const kt = (v) => (v === null || v === undefined ? '–' : u === 'lb' ? fmtNum(v / 1000, 1) + ' k' : fmtNum(v / 1000, 1) + ' t');
    const rows = nav.map((f) => {
      cum += f.distLeg || 0;
      const mark = /^(TOC|TOD)$/i.test(f.ident);
      const wv = f.windSpd !== null && f.windSpd !== undefined ? `${String(Math.round(f.windDir ?? 0)).padStart(3, '0')}/${String(Math.round(f.windSpd)).padStart(2, '0')}` : '–';
      const oat = f.oat === null || f.oat === undefined ? '' : ` ${f.oat >= 0 ? 'P' : 'M'}${String(Math.abs(Math.round(f.oat))).padStart(2, '0')}`;
      const isa = f.isaDev === null || f.isaDev === undefined ? '' : `ISA${f.isaDev === 0 ? '±0' : f.isaDev > 0 ? `+${f.isaDev}` : `−${Math.abs(f.isaDev)}`}`;
      return h('tr', { class: mark ? 'mark' : '' },
        h('td', { class: 'l fx' }, h('b', {}, f.ident || '–'), f.name && f.name !== f.ident ? h('small', {}, f.name) : null),
        h('td', { class: 'dim' }, f.via || ''), h('td', { class: 'dim' }, f.fir || ''),
        h('td', { class: 'dim' }, f.distLeg ? fmtNum(f.distLeg) : '–'), h('td', {}, h('b', {}, fmtNum(Math.max(0, total - cum)))),
        h('td', { class: 'dim' }, f.eteLegS !== null ? fmtDur(f.eteLegS) : '–'), h('td', {}, h('b', {}, f.eteTotS !== null ? fmtDur(f.eteTotS) : '–')),
        h('td', { class: 'dim' }, eto(f.eteTotS)), h('td', {}, h('b', {}, f.altFt !== null ? fmtAlt(f.altFt) : '–')),
        h('td', { class: 'warn-t' }, moraFt(f.mora) ? fmtNum(moraFt(f.mora)) : ''),
        h('td', { class: 'dim' }, `${wv}${oat}`, isa ? h('small', {}, isa) : null),
        h('td', { class: 'dim' }, f.fuelLeg !== null && f.fuelLeg !== undefined ? kt(f.fuelLeg) : '–'),
        h('td', {}, h('b', {}, f.fuelRem !== null && f.fuelRem !== undefined ? kt(f.fuelRem) : '–'), f.fuelMin ? h('small', {}, `MIN ${kt(f.fuelMin)}`) : null));
    });
    const heads = ['Fijo', 'Aerovía', 'FIR', 'Tramo NM', 'Falta NM', 'Tramo', 'ETE', 'ETO', 'Nivel', 'MORA', 'Viento · OAT', 'Consumo', 'Plan'];
    return h('section', { class: 'fl-navlog' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl fl-navlog-t' },
      h('thead', {}, h('tr', {}, heads.map((x, i) => h('th', { class: i === 0 ? 'l' : '' }, x)))), h('tbody', {}, rows))),
      note('ETO se calcula desde el despegue previsto del plan. MORA es la altitud mínima de la zona, en pies. En Plan se ve el combustible a bordo previsto en cada punto y, debajo, el mínimo.'));
  }

  function fuelTab(flight) {
    const o = flight.ofp, f = o.fuel, u = o.units, wt = o.weights;
    const k = fuelUnitK, unit = u === 'lb' ? (k ? 'k lb' : 'lb') : (k ? 't' : 'kg');
    const v = (x) => (x === null || x === undefined ? '–' : k ? fmtNum(x / 1000, 1) : fmtNum(x));
    // De izquierda a derecha, en el orden en que se gasta: rodaje y trayecto se consumen; lo demás es lo que queda al aterrizar.
    const segs = [['taxi', 'Rodaje', f.taxi], ['trip', 'Trayecto', f.trip], ['xtra', 'Extra', f.extra], ['cont', 'Contingencia', f.contingency], ['alt', 'Alternativa', f.alternate], ['res', 'Reserva final', f.reserve]].filter((x) => x[2]);
    const sum = segs.reduce((a, x) => a + x[2], 0) || 1;
    const used = (f.taxi || 0) + (f.trip || 0), left = sum - used;
    const minDiv = (f.alternate || 0) + (f.reserve || 0), landing = f.landing ?? left;
    const pct = (x) => `${Math.max(0, Math.min(100, (x / sum) * 100))}%`;
    const bar = h('div', { class: 'fl-fbar', role: 'img', 'aria-label': 'Reparto del combustible' },
      h('div', { class: 'fl-fb' }, ...segs.map(([c, l, x]) => h('i', { class: `fs ${c}`, style: { flexGrow: String(x) }, title: `${l} ${v(x)} ${unit}` }, h('span', {}, x / sum > 0.07 ? v(x) : '')))),
      left > 0 ? h('div', { class: 'fl-br top', style: { left: pct(used), right: '0' } }, h('em', {}, `Al aterrizar ${v(landing)} ${unit}`)) : null,
      minDiv > 0 ? h('div', { class: 'fl-br bot', style: { left: pct(sum - minDiv), right: '0' } }, h('em', {}, `Combustible mínimo de desvío ${v(minDiv)} ${unit}`)) : null);
    const legend = h('div', { class: 'fl-fleg' }, ...segs.map(([c, l, x]) => h('span', {}, h('i', { class: `fs ${c}` }), `${l} `, h('b', {}, v(x)))));
    const toggle = h('div', { class: 'seg fl-ut', role: 'group', 'aria-label': 'Unidad' },
      ...[[true, u === 'lb' ? 'k lb' : 't'], [false, u === 'lb' ? 'lb' : 'kg']].map(([val, l]) => h('button', { type: 'button', 'aria-pressed': String(k === val), onClick: () => { fuelUnitK = val; planSub = 'fuel'; paintTab(); } }, l)));
    const tile = (label, value, sub, cls) => h('div', { class: `ft ${cls || ''}` }, h('small', {}, label), h('b', {}, value), sub ? h('em', {}, sub) : null);
    const full = f.maxTanks && f.ramp ? Math.round((f.ramp / f.maxTanks) * 100) : null;
    const top = h('section', { class: 'fl-fuel' },
      h('div', { class: 'fl-fuel-h' }, h('div', {}, h('b', {}, 'Combustible del vuelo'), h('small', {}, 'Cómo se reparte desde la rampa hasta el aterrizaje')), toggle),
      bar, legend,
      h('div', { class: 'fl-ftiles' },
        tile('En rampa', `${v(f.ramp)} ${unit}`), tile('Al despegue', `${v(f.takeoff)} ${unit}`),
        tile('Al aterrizar', `${v(landing)} ${unit}`, 'previsto', 'ok'), tile('Combustible mínimo de desvío', `${v(minDiv)} ${unit}`, 'alternativa + reserva final', 'warn'),
        tile('Capacidad de los tanques', `${v(f.maxTanks)} ${unit}`, full !== null ? `sales con el ${full} % lleno` : 'máximo del avión'),
        tile('Consumo medio', f.avgFlow ? `${fmtNum(f.avgFlow)} ${u}/h` : '–')));
    // Pesos: valor, límite y margen (sin barras).
    const wrows = [['Sin combustible', 'ZFW', wt.zfw, wt.maxZfw], ['Despegue', 'TOW', wt.tow, wt.maxTow, wt.maxTowLimit], ['Aterrizaje', 'LDW', wt.ldw, wt.maxLdw]].filter((x) => x[2]);
    const wts = wrows.length ? h('section', { class: 'fl-wtiles' }, ...wrows.map(([name, code, val, max, lim]) => {
      const limited = lim && max && lim < max ? lim : null, eff = limited || max;
      const m = eff ? eff - val : null, kind = m === null ? '' : m < 0 ? 'bad' : m / eff < 0.03 ? 'warn' : 'ok';
      return h('div', { class: 'wt' }, h('small', {}, `Peso ${name.toLowerCase()} · ${code}`), h('b', {}, `${v(val)} ${unit}`),
        max ? h('span', { class: `wm ${kind}` }, m < 0 ? `${v(-m)} ${unit} sobre el máximo` : `${v(m)} ${unit} de margen`) : null,
        max ? h('em', {}, `Máximo ${v(max)} ${unit}`) : null,
        limited ? h('em', { class: 'warn-t' }, `Hoy puedes despegar con ${v(limited)} ${unit} como mucho: más haría pasar el peso máximo de aterrizaje`) : null);
    })) : null;
    return h('div', { class: 'stack' }, top, wts, fuelChart(o, v, unit));
  }

  /**
   * Combustible a bordo a lo largo de la ruta, en capas apiladas. De abajo arriba: reserva final y alternativa (lo que no se toca),
   * lo necesario para llegar al destino y el margen que sobra sobre ese mínimo. Encima, en tenue, lo ya gastado.
   * El mínimo en cada punto sale de SimBrief (fuel_min_onboard); si el plan no lo trae, se parte del margen con el que despegas.
   */
  function fuelChart(o, v, unit) {
    const T = (es, en) => (lang === 'en' ? en : es);
    const pts = []; let cum = 0;
    for (const f of o.navlog) { cum += f.distLeg || 0; if (f.fuelRem !== null && f.fuelRem !== undefined) pts.push({ x: cum, ident: f.ident, pln: f.fuelRem, min: f.fuelMin, ete: f.eteTotS }); }
    if (pts.length < 3 || !cum) return null;
    const fu = o.fuel, res = fu.reserve || 0, alt = fu.alternate || 0, floor0 = res + alt;
    const m0 = Math.max(0, (fu.takeoff || 0) - (fu.minTakeoff || 0));
    pts.forEach((p) => {
      p.req = Math.max(floor0, p.min && p.min > 0 ? p.min : p.pln - m0);
      p.b = [Math.min(res, p.pln), Math.min(floor0, p.pln), Math.min(p.req, p.pln), p.pln];
      p.margin = p.pln - p.req;
    });
    const first = pts[0], last = pts[pts.length - 1];
    const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
    const W = narrow ? 440 : 800, padL = narrow ? 42 : 48, padR = 10, padT = 28, Hc = narrow ? 190 : 214, padB = 62, H = padT + Hc + padB;
    const max = Math.max(...pts.map((p) => p.pln)), step = max > 20000 ? 5000 : max > 8000 ? 2500 : 1000, top = Math.ceil(max / step) * step;
    const X = (nm) => padL + (nm / cum) * (W - padL - padR), Yb = padT + Hc, Y = (val) => Yb - (val / top) * Hc;
    const line = (key) => pts.map((p) => `${X(p.x).toFixed(1)} ${Y(key(p)).toFixed(1)}`);
    const band = (lo, hi) => `M${line((p) => (hi === 4 ? first.pln : p.b[hi])).join(' L')} L${line((p) => (lo < 0 ? 0 : p.b[lo])).reverse().join(' L')} Z`;
    const layers = [['rs', -1, 0], ['al', 0, 1], ['nd', 1, 2], ['mg', 2, 3]].map(([k, lo, hi]) => svg('path', { d: band(lo, hi), class: `fl-l ${k}` }));
    const ghost = svg('path', { d: band(3, 4), class: 'fl-l gh' });
    const planLine = svg('path', { d: `M${line((p) => p.pln).join(' L')}`, class: 'fl-ln plan' });
    const minLine = svg('path', { d: `M${line((p) => p.req).join(' L')}`, class: 'fl-ln min' });
    const ticks = []; for (let y = 0; y <= top; y += step) ticks.push(svg('g', {}, svg('line', { x1: padL, x2: W - padR, y1: Y(y), y2: Y(y), class: 'gr' }), svg('text', { x: padL - 8, y: Y(y) + 4, 'text-anchor': 'end' }, v(y))));
    const dstep = [50, 100, 200, 250, 500].find((d) => cum / d <= 6) || 500, nm = []; for (let d = 0; d <= cum; d += dstep) nm.push(svg('text', { x: X(d), y: Yb + 16, 'text-anchor': d === 0 ? 'start' : 'middle' }, d === 0 ? '0 NM' : String(d)));
    const toc = pts.find((p) => /^TOC$/i.test(p.ident)), tod = pts.find((p) => /^TOD$/i.test(p.ident));
    const colors = ['#4aa8ff', '#3fdc8a', '#ff9a2e'];
    const cuts = [first, ...(toc ? [toc] : []), ...(tod ? [tod] : []), last].filter((p, i, a) => a.indexOf(p) === i);
    const names = toc && tod ? ['Ascenso', 'Crucero', 'Descenso'] : toc ? ['Ascenso', 'Resto'] : tod ? ['Hasta el descenso', 'Descenso'] : ['Vuelo'];
    const marks = [toc, tod].filter(Boolean).map((p) => svg('g', {}, svg('line', { x1: X(p.x), x2: X(p.x), y1: padT - 4, y2: Yb, class: 'mk' }), svg('text', { x: X(p.x), y: padT - 8, 'text-anchor': 'middle', class: 'mkt' }, p.ident.toUpperCase())));
    const strip = names.map((n, i) => { const a = cuts[i], b = cuts[i + 1]; if (!a || !b) return null; const x1 = X(a.x) + 1, x2 = X(b.x) - 1; return svg('g', {}, svg('rect', { x: x1, y: Yb + 26, width: Math.max(2, x2 - x1), height: 7, rx: 3.5, fill: colors[i % 3] }), svg('text', { x: (x1 + x2) / 2, y: Yb + 52, 'text-anchor': 'middle', class: 'ph' }, n)); }).filter(Boolean);
    const cur = svg('line', { y1: padT - 4, y2: Yb, class: 'cur', style: 'display:none' }), d1 = svg('circle', { r: 4.5, class: 'dp', style: 'display:none' }), d2 = svg('circle', { r: 4, class: 'dm', style: 'display:none' });
    const chart = svg('svg', { class: 'fl-prof fl-lay', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': T('Combustible a bordo por capas', 'Fuel on board in layers') },
      ...ticks, ghost, ...layers, minLine, planLine, ...marks, ...nm, ...strip, cur, d1, d2,
      svg('line', { x1: padL, x2: W - padR, y1: Y(first.pln), y2: Y(first.pln), class: 'top0' }),
      svg('text', { x: padL + 4, y: Y(first.pln) - 6, class: 'ends' }, v(first.pln)), svg('text', { x: W - padR - 2, y: Y(last.pln) - 8, 'text-anchor': 'end', class: 'ends' }, v(last.pln)));
    const read = h('div', { class: 'fl-fread' });
    const idle = () => { cur.style.display = 'none'; d1.style.display = 'none'; d2.style.display = 'none'; clear(read); read.append(h('span', { class: 'muted' }, T('Desliza el dedo o el ratón sobre la gráfica: verás el combustible en cada punto.', 'Move your finger or the mouse over the chart to see the fuel at each point.'))); };
    const show = (p) => {
      const x = X(p.x); cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.style.display = ''; d1.setAttribute('cx', x); d1.setAttribute('cy', Y(p.pln)); d1.style.display = ''; d2.setAttribute('cx', x); d2.setAttribute('cy', Y(p.req)); d2.style.display = '';
      clear(read);
      read.append(h('b', {}, p.ident || '–'), h('span', {}, T(`${fmtNum(Math.round(cum - p.x))} NM por recorrer`, `${fmtNum(Math.round(cum - p.x))} NM to go`)),
        h('span', {}, T('A bordo ', 'On board '), h('b', { class: 'a' }, `${v(p.pln)} ${unit}`)), h('span', {}, T('Mínimo ', 'Minimum '), h('b', {}, `${v(p.req)} ${unit}`)),
        h('span', {}, T('Margen ', 'Spare '), h('b', { class: p.margin >= 0 ? 'g' : 'r' }, `${p.margin < 0 ? '−' : ''}${v(Math.abs(p.margin))} ${unit}`)));
    };
    const at = (e) => { const r = chart.getBoundingClientRect(), nmv = (((e.clientX - r.left) / r.width) * W - padL) / (W - padL - padR) * cum; show(pts.reduce((b, p) => (Math.abs(p.x - nmv) < Math.abs(b.x - nmv) ? p : b), pts[0])); };
    chart.addEventListener('pointermove', at); chart.addEventListener('pointerdown', at); chart.addEventListener('pointerleave', idle);
    idle();
    const sw = (k, label) => h('span', {}, h('i', { class: `k ${k}` }), label);
    const key = h('div', { class: 'fl-skey' },
      res ? sw('rs', T('Reserva final', 'Final reserve')) : null, alt ? sw('al', T('Alternativa', 'Alternate')) : null, sw('nd', T('Para llegar', 'To destination')), sw('mg', T('Margen', 'Spare')), sw('gh', T('Ya gastado', 'Already burned')),
      h('span', { class: 'muted' }, h('i', { class: 'k ln' }), T('Mínimo necesario en cada punto', 'Required minimum at each point')));
    // Lo que cuesta cada fase.
    const phases = names.map((n, i) => { const a = cuts[i], b = cuts[i + 1]; if (!a || !b) return null; const burn = a.pln - b.pln, t = a.ete !== null && b.ete !== null && a.ete !== undefined ? b.ete - a.ete : null, tripBurn = Math.max(1, first.pln - last.pln);
      return h('div', { class: 'fp', style: `--pc:${colors[i % 3]}` }, h('small', {}, n), h('b', {}, `${v(burn)} ${unit}`), h('em', {}, `${Math.round((burn / tripBurn) * 100)} % del consumo${t ? ` · ${fmtDur(t)}` : ''}`)); }).filter(Boolean);
    return panel(T(`Combustible a bordo (${unit})`, `Fuel on board (${unit})`), h('div', { class: 'stack' }, read, chart, key, h('div', { class: 'fl-fphases' }, ...phases)));
  }

  // ── Pistas ─────────────────────────────────────────────────────────────────
  /** Pista opuesta: 06L → 24R, 18 → 36. */
  const recip = (r) => {
    const m = /^(\d{1,2})([LRC]?)$/i.exec(String(r).trim());
    if (!m) return null;
    const side = { L: 'R', R: 'L', C: 'C', '': '' }[m[2].toUpperCase()];
    return String((((parseInt(m[1], 10) + 17) % 36) + 1)).padStart(2, '0') + side;
  };

  let roseSeq = 0;
  /**
   * Viento sobre la rosa: cinco flechas translúcidas que cruzan todo el círculo en el sentido en que sopla, y un sombreado
   * del lado de donde viene. Va debajo de las pistas para que ellas sigan nítidas.
   */
  function windLayer(w, c, R) {
    const id = `rwg${(roseSeq += 1)}`, top = c - R, rot = (...kids) => svg('g', { transform: `rotate(${w.dir} ${c} ${c})` }, ...kids);
    const defs = svg('defs', {},
      svg('clipPath', { id: `${id}c` }, svg('circle', { cx: c, cy: c, r: R - 1 })),
      svg('linearGradient', { id: `${id}g`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: '0%', 'stop-color': 'var(--warn)', 'stop-opacity': 0.42 }), svg('stop', { offset: '55%', 'stop-color': 'var(--warn)', 'stop-opacity': 0.1 }), svg('stop', { offset: '100%', 'stop-color': 'var(--warn)', 'stop-opacity': 0 })));
    const streams = [-46, -23, 0, 23, 46].map((x) => {
      const half = Math.sqrt(R * R - x * x) - 2, k = x === 0 ? 1 : 0.72;
      return svg('g', {},
        svg('line', { x1: c + x, y1: c - half, x2: c + x, y2: c + half - 10, stroke: 'var(--warn)', 'stroke-width': x === 0 ? 4.5 : 3.5, 'stroke-opacity': 0.7 * k + 0.1, 'stroke-linecap': 'round' }),
        svg('polygon', { points: `${c + x},${c + half} ${c + x - 8},${c + half - 15} ${c + x + 8},${c + half - 15}`, fill: 'var(--warn)', 'fill-opacity': 0.8 * k + 0.1 }));
    });
    return [defs, svg('g', { 'clip-path': `url(#${id}c)` }, rot(svg('rect', { x: c - R, y: top, width: R * 2, height: R * 1.3, fill: `url(#${id}g)` }), ...streams))];
  }

  /** Rosa de vientos: las pistas del aeropuerto con su rumbo y la flecha del viento. */
  function windRose(m, strips, mark, numOf, endSt) {
    const S = 192, c = S / 2, R = 76, rot = (deg, r) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)];
    const g = [svg('circle', { cx: c, cy: c, r: R, class: 'rw-ring' })];
    for (let d = 0; d < 360; d += 10) { const k = d % 90 === 0 ? 10 : d % 30 === 0 ? 7 : 4, [x1, y1] = rot(d, R), [x2, y2] = rot(d, R - k); g.push(svg('line', { x1, y1, x2, y2, class: d % 90 === 0 ? 'rw-tk maj' : 'rw-tk' })); }
    ['N', 'E', 'S', 'W'].forEach((t, i) => { const [x, y] = rot(i * 90, R + 12); g.push(svg('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'rw-cd' }, t)); });
    // Capa del viento: va debajo de las pistas para que ellas sigan nítidas.
    const w0 = m?.wind;
    if (w0 && !w0.vrb && w0.dir !== null && w0.dir !== undefined) g.push(...windLayer(w0, c, R));
    // Cada cabecera lleva su propio número (el mismo de la lista y de la tarjeta), en el extremo donde está pintada en el asfalto.
    // Las paralelas (06L y 06R) se separan a un lado y otro para que no se tapen.
    const info = strips.map((ends) => ({ ends, hdg: runwayHeading(ends[0]), st: mark(ends), off: 0 }));
    const group = {};
    info.forEach((x) => { if (x.hdg !== null) (group[x.hdg] = group[x.hdg] || []).push(x); });
    const sideOf = (x) => ({ L: 0, C: 1, R: 2 }[/[LRC]$/i.exec(x.ends[0])?.[0]?.toUpperCase()] ?? 1);
    Object.values(group).forEach((gr) => { if (gr.length > 1) gr.sort((x, y) => sideOf(x) - sideOf(y)).forEach((x, i) => { x.off = (i - (gr.length - 1) / 2) * 17; }); });
    const rank = (x) => (x.st.use ? 2 : x.st.shut ? 1 : 0), badges = [];
    [...info].sort((x, y) => rank(x) - rank(y)).forEach((x) => {
      if (x.hdg === null) return;
      const dx = Math.cos((x.hdg * Math.PI) / 180) * x.off, dy = Math.sin((x.hdg * Math.PI) / 180) * x.off;
      const [x1, y1] = rot(x.hdg, 56), [x2, y2] = rot(x.hdg + 180, 56), cls = x.st.use ? ' use' : x.st.shut ? ' shut' : '';
      g.push(svg('line', { x1: x1 + dx, y1: y1 + dy, x2: x2 + dx, y2: y2 + dy, class: `rw-sl${cls}` }));
      // La primera cabecera (06L) está en el extremo de donde se sale (abajo, rumbo opuesto); la segunda (24R), en el otro.
      [[x.ends[0], x2, y2], [x.ends[1], x1, y1]].forEach(([r, bx, by]) => {
        if (!r) return;
        const e = endSt(r), c2 = e.shut ? ' shut' : e.use ? ' use' : '';
        badges.push(svg('g', { class: `rw-bd${c2}` }, svg('circle', { cx: bx + dx, cy: by + dy, r: 8.5 }), svg('text', { x: bx + dx, y: by + dy + 3.6, 'text-anchor': 'middle' }, String(numOf(r)))));
      });
    });
    const w = m?.wind;
    g.push(svg('circle', { cx: c, cy: c, r: 25, class: 'rw-ctr' }), svg('text', { x: c, y: c + 6, 'text-anchor': 'middle', class: 'rw-sp' }, w ? (w.vrb ? 'VRB' : String(w.spd)) : '–'), svg('text', { x: c, y: c + 18, 'text-anchor': 'middle', class: 'rw-su' }, 'kt'));
    g.push(...badges); // los números van encima de la flecha del viento
    return svg('svg', { viewBox: `0 0 ${S} ${S}`, class: 'rw-rose-svg', role: 'img', 'aria-label': lang === 'en' ? 'Wind and runways' : 'Viento y pistas' }, ...g);
  }

  function tabPistas(flight) {
    const T = (es, en) => (lang === 'en' ? en : es);
    const aps = airportsOf(flight), tlr = flight.ofp?.tlr, o = flight.ofp, tm = o?.times || {};
    // NOTAMs de cierre de pista vigentes durante el vuelo
    const closed = o ? activeNotams(o.notams || [], tm.estOut ?? tm.schedOut ?? null, tm.estIn ?? tm.schedIn ?? null).map((n) => ({ n, c: classifyNotam(n) })).filter((x) => x.c.kind === 'rwy') : [];
    const cards = aps.map((ap) => {
      const m = wxCard(ap), info = rwyInfo(ap), plan = ap.a?.rwy || '';
      const t = ap.role === 'dep' ? tlr?.takeoff : ap.role === 'arr' ? tlr?.landing : null;
      const db = rwydb?.[ap.icao] || null;
      const atis = (r) => !!info?.list?.some((x) => sameRwy(x, r));
      const isPlan = (r) => !!plan && (sameRwy(plan, r) || matchRunway([r], plan) === r);
      const picked = getPick(flight, ap.icao), isPick = (r) => !!picked && sameRwy(picked, r);
      const idents = db ? Object.keys(db) : [...new Set([...(info?.list || []), ...(plan ? [plan] : [])])];
      const closedOf = (r) => closed.find((x) => x.n.icao === ap.icao && x.c.rwys.some((z) => sameRwy(z, r)));
      const goKind = ap.role === 'dep' ? 'takeoff' : 'dispatch';
      const go = (r) => h('button', { class: 'btn small rw-go', type: 'button', onClick: () => {
        setPerfPrefill({ kind: goKind, icao: ap.icao, rwy: r, wind: m?.wind || null, qnh_hpa: m?.qnh_hpa ?? null, temp: m?.temp ?? null });
        ctx.go('calculos');
      } }, goKind === 'takeoff' ? T('Despegue', 'Takeoff') : T('Aterrizaje', 'Landing'));
      const tags = (r) => {
        const x = closedOf(r);
        return h('span', { class: 'rw-tags' },
          atis(r) ? h('span', { class: 'rw-tag a' }, 'ATIS') : null,
          isPlan(r) ? h('span', { class: 'rw-tag p' }, 'PLAN') : null,
          isPick(r) ? h('span', { class: 'rw-tag c' }, T('ELEGIDA', 'MY PICK')) : null,
          x ? h('span', { class: 'rw-tag b', title: brief(x.n, 140) }, T('NOTAM: CERRADA', 'NOTAM: CLOSED')) : null);
      };
      const toraOf = (r) => { const d = db?.[r], tr = t?.runways?.find((x) => sameRwy(x.ident, r)); return d && Number.isFinite(d.tora) ? d.tora : tr?.lengthFt ? Math.round(tr.lengthFt * 0.3048) : null; };

      // Pistas emparejadas por eje: 06L/24R en una sola tarjeta
      const used = new Set(), strips = [];
      for (const r of idents) {
        if (used.has(r)) continue;
        used.add(r);
        const rc = recip(r), opp = rc ? idents.find((x) => !used.has(x) && sameRwy(x, rc)) : null;
        if (opp) used.add(opp);
        strips.push(opp ? [r, opp].sort((x, y) => parseInt(x, 10) - parseInt(y, 10)) : [r]);
      }
      const mark = (ends) => ({ use: ends.some((r) => atis(r) || isPlan(r) || isPick(r)), useEnds: ends.filter((r) => atis(r) || isPlan(r) || isPick(r)), pick: ends.some(isPick), shut: ends.every((r) => closedOf(r)) });
      strips.sort((x, y) => { const a = mark(x), b = mark(y); return (a.shut - b.shut) || (b.pick - a.pick) || (b.use - a.use) || (parseInt(x[0], 10) - parseInt(y[0], 10)) || x[0].localeCompare(y[0]); });
      const longest = Math.max(0, ...idents.map((r) => toraOf(r) || 0));

      const numbers = {}; let nn = 0;
      strips.forEach((ends) => ends.forEach((r) => { numbers[r] = ++nn; }));
      const numOf = (r) => numbers[r];
      const endSt = (r) => ({ use: atis(r) || isPlan(r) || isPick(r), shut: !!closedOf(r) });
      const badge = (r, big) => (m?.wind ? h('span', { class: `rw-badge${endSt(r).shut ? ' shut' : endSt(r).use ? ' use' : ''}${big ? ' lg' : ''}`, title: T('Mismo número que en la rosa de vientos', 'Same number as on the wind rose') }, String(numOf(r))) : null);

      const endBlock = (r) => {
        const c = comps(m, r), d = db?.[r], tr = t?.runways?.find((x) => sameRwy(x.ident, r)), shut = closedOf(r);
        const sl = d && Number.isFinite(d.slope) ? d.slope : null;
        const slTxt = sl === null ? '–' : `${sl > 0.004 ? '▲ ' : sl < -0.004 ? '▼ ' : ''}${fmtNum(Math.abs(sl), 2)} %`;
        const fact = (label, val, unit, em) => h('div', { class: `rw-f${em ? ' em' : ''}` }, h('small', {}, label), h('b', {}, val, unit ? h('em', {}, unit) : null));
        const tora = toraOf(r), dep = ap.role === 'dep';
        const intx = dep && d?.intx?.length ? (() => {
          const list = [...d.intx].sort((x, y) => y.tora - x.tora || x.id.localeCompare(y.id, 'en', { numeric: true }));
          const hd = [T('Intersección', 'Intersection'), 'TORA m', T('Se pierde m', 'Lost m')].map((x, i) => h('th', { class: i ? '' : 'l' }, x));
          const full = h('tr', {}, h('td', { class: 'l' }, T('Pista completa', 'Full length')), h('td', {}, fmtNum(d.tora)), h('td', {}, '0'));
          const body = list.map((x) => h('tr', {}, h('td', { class: 'l' }, x.id), h('td', {}, fmtNum(x.tora)), h('td', {}, fmtNum(Math.max(0, d.tora - x.tora)))));
          return h('details', { class: 'wx-det rw-det' }, h('summary', {}, T(`Intersecciones (${list.length})`, `Intersections (${list.length})`)),
            h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl fl-rwytbl' }, h('thead', {}, h('tr', {}, hd)), h('tbody', {}, full, ...body))));
        })() : null;
        return h('div', { class: `rw-end${shut ? ' shut' : ''}` },
          h('div', { class: 'rw-eh' }, badge(r), h('b', { class: 'rw-id' }, r), tags(r)),
          h('div', { class: 'rw-wind' }, ...(wChips(c, ap, m).length ? wChips(c, ap, m) : [h('span', { class: 'muted' }, T('Sin viento', 'No wind'))])),
          h('div', { class: 'rw-facts' }, fact('TORA', tora ? fmtNum(tora) : '–', tora ? 'm' : '', dep), fact('LDA', d ? fmtNum(d.lda) : '–', d ? 'm' : '', !dep), fact(T('Pendiente', 'Slope'), slTxt)),
          dep && tr?.v1 ? h('div', { class: 'rw-v' }, h('small', {}, 'V1 / VR / V2'), h('b', {}, `${tr.v1} / ${tr.vr} / ${tr.v2}`)) : null,
          intx,
          h('div', { class: 'rw-acts' },
            h('button', { class: `btn ghost small rw-pick${isPick(r) ? ' on' : ''}`, type: 'button', disabled: shut ? true : undefined, title: shut ? T('Pista cerrada por NOTAM', 'Runway closed by NOTAM') : undefined, 'aria-pressed': String(isPick(r)), onClick: () => { setPick(flight, ap.icao, isPick(r) ? null : r); paintTab(); } },
              isPick(r) ? T('Elegida ✓', 'Selected ✓') : T('Elegir esta pista', 'Choose this runway')),
            go(r)));
      };

      const stripCard = (ends) => {
        const st = mark(ends), len = Math.max(0, ...ends.map((r) => toraOf(r) || 0)), frac = longest && len ? Math.max(0.5, Math.min(1, len / longest)) : 0.85;
        const num = (r, side) => h('span', { class: `rw-nw ${side}` }, side === 'l' ? badge(r, true) : null, h('b', { class: `rw-n ${side}${atis(r) || isPlan(r) || isPick(r) ? ' on' : ''}` }, r), side === 'r' ? badge(r, true) : null);
        const bar = h('div', { class: 'rw-bar', style: { width: `${Math.round(frac * 100)}%` } }, num(ends[0], 'l'), h('span', { class: 'rw-line' }), h('span', { class: 'rw-len' }, len ? `${fmtNum(len)} m` : ''), ends[1] ? num(ends[1], 'r') : h('span', {}));
        return h('article', { class: `rw-strip${st.use ? ' use' : ''}${st.shut ? ' shut' : ''}` },
          h('div', { class: 'rw-track' }, bar), h('div', { class: `rw-ends${ends.length > 1 ? ' two' : ''}` }, ...ends.map(endBlock)));
      };

      const fact = (label, val) => (val ? h('div', { class: 'rw-wf' }, h('small', {}, label), h('b', {}, val)) : null);
      const cardEls = strips.map(stripCard);
      const key = strips.length > 1 ? h('ol', { class: 'rw-key' }, ...strips.map((ends, i) => h('li', {},
        h('button', { type: 'button', class: 'rw-kb', onClick: () => cardEls[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' }) },
          ...ends.map((r) => h('span', { class: 'rw-ke' }, badge(r), h('span', {}, r)))))) ) : null;
      const rose = m?.wind ? h('div', { class: 'rw-rose' }, windRose(m, strips, mark, numOf, endSt), h('small', {}, windTxt(m)), key) : null;
      return panel('', h('div', { class: 'stack' },
        h('div', { class: 'rw-head' },
          h('div', { class: 'stack' },
            h('div', { class: 'row between' }, h('div', { class: 'row' }, h('b', { class: 'fl-icao' }, ap.icao), h('small', { class: 'muted' }, ap.label)), m ? h('span', { class: `badge ${m.category}` }, CATEGORY_LABEL[m.category]) : null),
            m ? h('div', { class: 'rw-wx' }, fact(T('Viento', 'Wind'), windTxt(m)), fact('QNH', m.qnh_hpa !== null && m.qnh_hpa !== undefined ? fmtPressure(m.qnh_hpa) : null), fact(T('Temperatura', 'Temperature'), m.temp !== null && m.temp !== undefined ? `${m.temp} °C` : null), fact(T('Fuente', 'Source'), m.src || null)) : null,
            rwyBlock(ap, { big: true })),
          rose),
        strips.length ? h('div', { class: 'rw-grid' }, ...cardEls) : null,
        rwydb && !db ? h('small', { class: 'muted' }, T('Faltan los datos de pistas de este aeropuerto. Se muestran las pistas del ATIS o del plan.', 'This airport is not in the runway database: only the ATIS and planned runways are shown.')) : null,
        t?.plannedWeight ? h('div', { class: 'muted' }, T(`Cálculo de SimBrief con ${fmtWeight(t.plannedWeight, flight.ofp.units)}${t.runways?.[0]?.flaps ? ` · flaps ${t.runways[0].flaps}` : ''}`, `SimBrief calculation at ${fmtWeight(t.plannedWeight, flight.ofp.units)}${t.runways?.[0]?.flaps ? ` · flaps ${t.runways[0].flaps}` : ''}`)) : null));
    });
    return h('div', { class: 'stack' },
      h('div', { class: 'rw-legend' },
        h('span', { class: 'rw-c ok' }, h('b', {}, 'H'), T('cara', 'head')), h('span', { class: 'rw-c warn' }, h('b', {}, 'T'), T('cola', 'tail')),
        h('span', { class: 'rw-c' }, h('b', {}, T('I / D', 'L / R')), T('cruzado izquierdo / derecho', 'crosswind left / right')),
        h('span', { class: 'muted' }, T('Viento en kt. ATIS = pista en uso según VATSIM; PLAN = pista del plan; ELEGIDA = la que tú escoges. El botón Despegue o Aterrizaje abre Performance con esa pista, viento, QNH y temperatura ya puestos.', 'Wind in kt. ATIS: runway in use according to VATSIM. PLAN: the runway in your plan. MY PICK: the one you choose. The Takeoff or Landing button opens Performance with that runway, wind, QNH and temperature already filled in.'))),
      ...cards);
  }

  // ── Tiempo ─────────────────────────────────────────────────────────────────
  function tabTiempo(flight) {
    const aps = airportsOf(flight), en = lang === 'en';
    const det = (title, body, open) => h('details', { class: 'wx-det', open: open ? true : undefined }, h('summary', {}, title), body);
    const tafBody = (t) => h('div', { class: 'stack' }, ...splitTaf(t).map((l) => h('div', { class: 'taf-line' }, l)));
    const cards = aps.map((ap) => {
      const raw = live?.metars?.[ap.icao] || ap.a?.metar, m = raw ? parseMetar(raw) : null, taf = live?.tafs?.[ap.icao] || ap.a?.taf;
      const planM = ap.a?.metar, planT = ap.a?.taf;
      const atis = (live?.net?.[ap.icao]?.atis || []).map((x) => ({ x, w: atisWeather(x.text) }));
      const info = rwyInfo(ap), cur = info?.code || '', plan = ap.a?.atisLetter || '';
      const mm = raw && /\b(\d{2})(\d{4})Z\b/.exec(raw), ms = mm ? metarMs(+mm[1], `${mm[2].slice(0, 2)}:${mm[2].slice(2)}Z`) : null;
            const fact = (l, v, warn) => (v ? h('div', { class: `wx-f${warn ? ' warn' : ''}` }, h('small', {}, l), h('b', {}, v)) : null);
      const trl = (x) => { const r = /\bT(?:RL|L)\s*:?\s*(\d{2,3})/i.exec(x.text || ''); return r ? `FL${r[1]}` : '–'; };
      const changed = plan && cur && plan !== cur;
      return h('section', { class: 'wx-card' },
        h('header', { class: 'wx-head' },
          h('div', {}, h('b', { class: 'wx-icao' }, ap.icao), h('small', {}, `${ap.label}${ap.name ? ` · ${ap.name}` : ''}`)),
          m ? h('span', { class: `badge ${m.category}` }, CATEGORY_LABEL[m.category]) : null),
        raw
          ? h('div', { class: 'wx-metar' }, h('code', {}, raw), h('small', {}, ms ? `Observado ${fmtZ(ms)} · ${ago(ms)}${live?.metars?.[ap.icao] && metarSource[ap.icao] ? ` · Fuente ${metarSource[ap.icao]}` : ''}` : 'METAR actual'))
          : h('div', { class: 'wx-metar none' }, h('small', {}, `Sin METAR de ${ap.icao}. Este aeropuerto no publica METAR o la fuente no responde ahora mismo.`)),
        raw ? det('Decodificado', h('div', { class: 'wx-dec' }, ...decodeMetarRows(raw, en).map(([k, v]) => h('div', { class: 'wx-dr' }, h('code', {}, k), h('span', {}, v))))) : null,
        taf ? det('TAF', tafBody(taf)) : null,
        (planM && planM !== raw) || (planT && planT !== taf)
          ? det('Según el plan (SimBrief)', h('div', { class: 'stack' }, planM && planM !== raw ? h('div', { class: 'raw' }, planM) : null, planT && planT !== taf ? tafBody(planT) : null)) : null,
        atis.length ? h('div', { class: 'wx-atis' }, ...atis.map(({ x, w }) => h('div', { class: 'wx-ar' },
          h('b', { class: 'wx-al' }, x.code || '?'),
          h('span', { class: 'wx-ak' }, x.kind === 'dep' ? 'ATIS de salida' : x.kind === 'arr' ? 'ATIS de llegada' : 'ATIS'),
          h('span', {}, w.time || '–'), h('span', {}, w.qnh_hpa ? `QNH ${w.qnh_hpa}` : '–'), h('span', {}, `TRL ${trl(x)}`)))) : null,
        h('div', { class: 'wx-facts' },
          fact('Elevación', ap.a?.elevFt != null ? `${fmtNum(ap.a.elevFt)} ft` : null),
          fact('Altitud de transición', ap.a?.transAlt ? `${fmtNum(ap.a.transAlt)} ft` : null),
          fact('Pista planificada', ap.a?.rwy || null),
          fact('ATIS', plan || cur ? (changed ? `${plan} → ${cur}` : cur || plan) : null, changed)),
        changed ? h('p', { class: 'wx-warn' }, `El ATIS ahora es ${cur}; el plan se hizo con ${plan}. Revisa pista y QNH antes de calcular.`) : null);
    });
    return h('div', { class: 'stack' }, h('div', { class: 'wx-cards' }, ...cards),
      h('div', { class: 'row' }, h('a', { class: 'btn ghost small', href: '#/tiempo' }, icon('cloud', 16), 'Abrir la app del tiempo')));
  }

  // ── Briefing ───────────────────────────────────────────────────────────────
  // ── Briefing: el repaso antes de salir ─────────────────────────────────────
  const goTab = (id, sub) => {
    tabSel = id; if (sub) planSub = sub;
    view.querySelectorAll('.fl-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id)));
    paintTab(); window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MONE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dm = (ms) => { const d = new Date(ms); return `${d.getUTCDate()} ${(lang === 'en' ? MONE : MON)[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}Z`; };
  const worst = (a) => (a.includes('bad') ? 'bad' : a.includes('warn') ? 'warn' : 'ok');

  function signBlock(flight, name, T) {
    const box = h('div', { class: 'pp-sign' });
    const draw = () => {
      clear(box);
      const saved = getSign(flight);
      if (saved) {
        box.append(h('div', { class: 'pp-signed' }, h('img', { src: saved.img, alt: T('Firma del comandante', 'Captain signature') }),
          h('div', { class: 'pp-sline' }, h('span', {}, `${saved.name || name || ''}`), h('span', {}, `${T('Firmado', 'Signed')} ${dm(saved.at)}`))),
          h('button', { class: 'pp-btn pp-noprint', type: 'button', onClick: () => { setSign(flight, null); paintSignChip(); draw(); } }, T('Volver a firmar', 'Sign again')));
        return;
      }
      const cv = h('canvas', { class: 'pp-pad', width: 1000, height: 220, 'aria-label': T('Espacio para firmar', 'Signature area') });
      const ctx = cv.getContext('2d'); ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1b2f7a';
      let down = false, last = null, ink = false;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height]; };
      cv.addEventListener('pointerdown', (e) => { down = true; last = pos(e); cv.setPointerCapture?.(e.pointerId); ctx.beginPath(); ctx.arc(last[0], last[1], 1.6, 0, 7); ctx.fillStyle = '#1b2f7a'; ctx.fill(); ink = true; okBtn.disabled = false; e.preventDefault(); });
      cv.addEventListener('pointermove', (e) => { if (!down) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; e.preventDefault(); });
      const up = () => { down = false; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);
      const okBtn = h('button', { class: 'pp-btn primary', type: 'button', disabled: true, onClick: () => {
        if (!ink) return;
        setSign(flight, { img: cv.toDataURL('image/png'), at: Date.now(), name });
        paintSignChip(); toast(T('Briefing firmado', 'Briefing signed'), 'ok');
        draw();
      } }, T('Firmar', 'Sign'));
      box.append(h('div', { class: 'pp-padwrap' }, cv, h('span', { class: 'pp-x' }, 'X'), h('span', { class: 'pp-hint' }, T('Firma aquí con el dedo, el ratón o un lápiz', 'Sign here with your finger, mouse or stylus'))),
        h('div', { class: 'pp-sline' }, h('span', {}, name || ''), h('span', {}, '')),
        h('div', { class: 'pp-actions pp-noprint' }, okBtn, h('button', { class: 'pp-btn', type: 'button', onClick: () => { ctx.clearRect(0, 0, cv.width, cv.height); ink = false; okBtn.disabled = true; } }, T('Borrar', 'Clear'))));
    };
    draw();
    return box;
  }

  /** Briefing en papel: solo números y datos, como el OFP, con la firma del comandante al final. */
  function tabOfp(flight) {
    const o = flight.ofp;
    if (!o) return h('div', { class: 'stack' }, sbStatus() || panel('', empty(lang === 'en' ? 'No OFP yet' : 'Sin OFP todavía', lang === 'en' ? 'It will appear when the SimBrief plan arrives.' : 'Aparecerá cuando llegue el plan de SimBrief.')));
    return ofpTab({ url: o.pdfUrl, name: `OFP ${flight.callsign || ''}`, hints: {
      idents: (o.navlog || []).map((f) => f.ident), notamIds: (o.notams || []).map((n) => n.id), route: o.route || '',
      wx: [o.origin, o.destination, o.alternate].flatMap((a) => [a?.metar, a?.taf]).filter(Boolean),
    } });
  }

  function tabBriefing(flight) {
    const o = flight.ofp;
    if (!o) return h('div', { class: 'stack' }, sbStatus() || panel('', empty('Sin briefing todavía', 'Aparecerá cuando llegue el plan de SimBrief.')));
    const T = (es, en) => (lang === 'en' ? en : es), u = o.units, fw = (v) => (v === null || v === undefined ? '–' : fmtNum(weightOut(v, u))), pilot = store.get().pilot;
    const warns = [];
    const row = (...c) => h('tr', {}, c.map((x, i) => h('td', { class: i ? 'n' : '' }, x)));
    const table = (head, rows, cls) => h('table', { class: `pp-t ${cls || ''}` }, head ? h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { class: i ? 'n' : '' }, x)))) : null, h('tbody', {}, rows));
    const sec = (n, title, ...body) => h('section', { class: 'pp-sec' }, h('h3', {}, title), ...body.filter(Boolean));
    const ac = o.aircraft || {}, bk = store.get().bookings || [];
    if (bk.length === 1 && bk[0].aircraft?.reg && ac.reg && bk[0].aircraft.reg !== ac.reg) warns.push(T(`La reserva de vAMSYS es con ${bk[0].aircraft.reg}, pero el plan se hizo con ${ac.reg}.`, `The vAMSYS booking is with ${bk[0].aircraft.reg}, but the plan was made with ${ac.reg}.`));

    // 1. Avión
    const s1 = sec('1', T('AVIÓN', 'AIRCRAFT'), table(null, [row(T('Tipo', 'Type'), ac.type || '–'), row(T('Matrícula', 'Registration'), ac.reg || '–'), row(T('Modelo', 'Model'), ac.name || '–')]));

    // 2. Meteorología: METAR y TAF salen del plan (como estaban al generarlo) y no cambian cuando se actualizan los reales.
    // Solo si el plan no trae el de un aeródromo se usa el actual.
    const wxRows = [], rawLines = [], tafLines = [], noPlanWx = [];
    for (const ap of airportsOf(flight)) {
      const info = rwyInfo(ap), rwy = getPick(flight, ap.icao) || info?.list?.[0] || ap.a?.rwy || '', planRaw = ap.a?.metar || '', raw = planRaw || live?.metars?.[ap.icao] || '';
      if (!planRaw && raw) noPlanWx.push(ap.icao);
      const m = raw ? parseMetar(raw) : null;
      if (!m) { wxRows.push(row(h('b', {}, ap.icao), '–', '–', '–', '–', '–', '–', '–', '–')); continue; }
      const hdg = parseInt(rwy, 10) * 10, w = m.wind; let xw = null, tw = null;
      if (w && !w.vrb && Number.isFinite(hdg) && w.dir !== null) { const a = ((w.dir - hdg) * Math.PI) / 180; xw = Math.abs(Math.round(w.spd * Math.sin(a))); tw = Math.round(-w.spd * Math.cos(a)); }
      const gx = w?.gust && Number.isFinite(hdg) && w.dir !== null ? Math.abs(Math.round(w.gust * Math.sin(((w.dir - hdg) * Math.PI) / 180))) : null, worstX = Math.max(xw || 0, gx || 0);
      if (xw !== null || gx !== null) for (const f of windFlags(T, { phase: phaseOf(ap.role), cond: condFromWx(m.wx), rwy, xw: worstX, tail: tw ?? 0, vis: m.vis_m })) warns.push(`${ap.icao}: ${f.text}.`);
      if (m.category === 'IFR' || m.category === 'LIFR') warns.push(T(`${ap.icao}: condiciones ${m.category}.`, `${ap.icao}: ${m.category} conditions.`));
      const plan = ap.a?.atisLetter, cur = info?.code;
      if (plan && cur && plan !== cur) warns.push(T(`${ap.icao}: el ATIS ha pasado de ${plan} a ${cur} desde el plan.`, `${ap.icao}: ATIS changed from ${plan} to ${cur} since the plan.`));
      wxRows.push(row(h('b', {}, ap.icao), rwy || '–', windTxt(m), visTxt(m), m.ceiling_ft === null || m.ceiling_ft === undefined ? '–' : fmtNum(m.ceiling_ft), m.temp === null ? '–' : `${m.temp}/${m.dew ?? '–'}`, m.qnh_hpa ? String(m.qnh_hpa) : '–', xw === null ? '–' : String(xw), tw === null ? '–' : tw >= 0 ? T(`cola ${tw}`, `tail ${tw}`) : T(`cara ${-tw}`, `head ${-tw}`)));
      rawLines.push(h('div', {}, raw));
    }
    for (const ap of airportsOf(flight)) { const taf = ap.a?.taf || live?.tafs?.[ap.icao]; if (taf) tafLines.push(h('div', { class: 'pp-taf' }, ...splitTaf(taf).map((l) => h('div', {}, l)))); }
    const gen = o.times?.generatedMs;
    const s2 = sec('2', T('METEOROLOGÍA', 'WEATHER'), table([T('Aeródromo', 'Airport'), T('Pista', 'Rwy'), T('Viento', 'Wind'), T('Visib.', 'Vis'), T('Techo ft', 'Ceiling ft'), T('T/Td °C', 'T/Td °C'), 'QNH', T('Cruzado kt', 'Crosswind kt'), T('Cara/cola kt', 'Head/tail kt')], wxRows),
      rawLines.length ? h('div', { class: 'pp-raw' }, h('b', {}, 'METAR'), ...rawLines) : null,
      tafLines.length ? h('div', { class: 'pp-raw' }, h('b', {}, 'TAF'), ...tafLines) : null,
      h('div', { class: 'pp-raw' }, T(`METAR y TAF tomados del plan de SimBrief${gen ? ` (${dm(gen)})` : ''}. No cambian al actualizarse.`, `METAR and TAF taken from the SimBrief plan${gen ? ` (${dm(gen)})` : ''}. They do not change when updated.`),
        noPlanWx.length ? T(` El plan no trae METAR de ${noPlanWx.join(', ')}: se muestra el actual.`, ` The plan has no METAR for ${noPlanWx.join(', ')}: the current one is shown.`) : null));

    // 3. NOTAMs
    const t = o.times || {}, all = o.notams || [], icaos = new Set(airportsOf(flight).map((x) => x.icao)), planned = new Set(airportsOf(flight).map((x) => (x.a?.rwy || '').toUpperCase()).filter(Boolean));
    const items = activeNotams(all, t.estOut ?? t.schedOut ?? null, t.estIn ?? t.schedIn ?? null).filter((n) => !icaos.size || icaos.has(n.icao)).map((n) => ({ n, c: classifyNotam(n) }));
    const key = items.filter((x) => x.c.sev !== 'info'), minor = items.length - key.length;
    key.forEach((x) => { if (x.c.kind === 'rwy' && x.c.rwys.some((r) => planned.has(r))) { x.mine = true; warns.push(T(`${x.n.icao}: NOTAM sobre tu pista (${x.c.rwys.join(', ')}): ${brief(x.n, 70)}`, `${x.n.icao}: NOTAM on your runway (${x.c.rwys.join(', ')}): ${brief(x.n, 70)}`)); } else if (x.c.sev === 'bad') warns.push(`${x.n.icao}: ${brief(x.n, 80)}`); });
    const s3 = sec('3', 'NOTAMs', !all.length ? h('p', { class: 'pp-p' }, T('Este plan no trae NOTAMs.', 'This plan has no NOTAMs.'))
      : table(null, [...(key.length ? key.map((x) => row(h('b', {}, x.n.icao), h('span', { class: x.mine ? 'pp-b' : '' }, brief(x.n, 140), x.n.from || x.n.to ? h('small', {}, ` ${x.n.from ? dm(x.n.from) : ''}${x.n.to ? ` – ${dm(x.n.to)}` : ''}`) : null))) : [row('', T('Ninguno afecta a pistas, ayudas ni espacio aéreo.', 'None affects runways, navaids or airspace.'))]),
        minor ? row('', T(`Y ${minor} más sin impacto operativo (obstáculos, calles de rodaje…).`, `And ${minor} more with no operational impact (obstacles, taxiways…).`)) : null].filter(Boolean), 'pp-l'));

    // 4. Combustible
    const f = o.fuel || {}, fu = String(wUnit()).toUpperCase();
    if (f.takeoff !== null && f.minTakeoff !== null && f.takeoff < f.minTakeoff) warns.push(T(`Combustible al despegue por debajo del mínimo (${fw(f.takeoff)} < ${fw(f.minTakeoff)} ${fu}).`, `Takeoff fuel below the minimum (${fw(f.takeoff)} < ${fw(f.minTakeoff)} ${fu}).`));
    const fr = [[T('Rodaje', 'Taxi'), f.taxi], [T('Trayecto', 'Trip'), f.trip], [T('Contingencia', 'Contingency'), f.contingency], [T('Alternativa', 'Alternate'), f.alternate], [T('Reserva final', 'Final reserve'), f.reserve], f.extra ? [T('Extra', 'Extra'), f.extra] : null].filter(Boolean);
    const s4 = sec('4', T('COMBUSTIBLE', 'FUEL'), table([T('Concepto', 'Item'), fu], [...fr.map(([l, v]) => row(l, fw(v))),
      h('tr', { class: 'tot' }, h('td', {}, T('Mínimo para despegar', 'Minimum takeoff fuel')), h('td', { class: 'n' }, fw(f.minTakeoff))),
      (f.alternate || f.reserve) ? h('tr', { class: 'tot' }, h('td', {}, T('Mínimo de combustible de desvío', 'Minimum diversion fuel')), h('td', { class: 'n' }, fw((f.alternate || 0) + (f.reserve || 0)))) : null,
      h('tr', { class: 'tot' }, h('td', {}, T('Planificado al despegue', 'Planned takeoff fuel')), h('td', { class: 'n' }, fw(f.takeoff))),
      h('tr', { class: 'tot' }, h('td', {}, T('Planificado en rampa', 'Planned ramp fuel')), h('td', { class: 'n' }, fw(f.ramp))),
      row(T('Al aterrizar (previsto)', 'Planned landing fuel'), fw(f.landing))].filter(Boolean)));

    // 5. Pesos
    const wt = o.weights || {}, wl = [['ZFW', wt.zfw, wt.maxZfw], ['TOW', wt.tow, wt.maxTow], ['LDW', wt.ldw, wt.maxLdw]].filter((r) => r[1]);
    wl.forEach(([l, v, m]) => { if (m && v > m) warns.push(T(`${l} por encima del máximo (${fw(v)} > ${fw(m)} ${fu}).`, `${l} above the maximum (${fw(v)} > ${fw(m)} ${fu}).`)); else if (m && v / m > 0.97) warns.push(T(`${l} a menos del 3 % del máximo.`, `${l} within 3 % of the maximum.`)); });
    const lim = wt.maxTowLimit && wt.maxTow && wt.maxTowLimit < wt.maxTow ? wt.maxTowLimit : null;
    const s5 = sec('5', T('PESOS', 'WEIGHTS'), table([T('Peso', 'Weight'), T('Previsto', 'Planned'), T('Máximo', 'Maximum'), T('Margen', 'Margin')], wl.map(([l, v, m]) => row(l, fw(v), m ? fw(m) : '–', m ? (m - v < 0 ? h('b', { class: 'pp-b' }, `−${fw(v - m)}`) : fw(m - v)) : '–'))),
      lim ? h('p', { class: 'pp-p' }, T(`TOW limitado por el peso máximo de aterrizaje: ${fw(lim)} ${fu}.`, `TOW limited by the maximum landing weight: ${fw(lim)} ${fu}.`)) : null,
      wt.pax ? h('p', { class: 'pp-p' }, T(`${fmtNum(wt.pax)} pasajeros · carga ${fw(wt.cargo || 0)} ${fu}`, `${fmtNum(wt.pax)} passengers · cargo ${fw(wt.cargo || 0)} ${fu}`)) : null);

    // 6. Horas
    const s6 = sec('6', T('HORAS ESTIMADAS (UTC)', 'ESTIMATED TIMES (UTC)'), table(null, [row(T('Calzos fuera', 'Off-block'), t.estOut ?? t.schedOut ? fmtZ(t.estOut ?? t.schedOut) : '–'), row(T('Despegue', 'Takeoff'), t.estOff ? fmtZ(t.estOff) : '–'), row(T('Aterrizaje', 'Landing'), t.estOn ? fmtZ(t.estOn) : '–'),
      row(T('Calzos dentro', 'On-block'), t.estIn ?? t.schedIn ? fmtZ(t.estIn ?? t.schedIn) : '–'), row(T('Tiempo en el aire', 'Time en route'), t.eteS ? fmtDur(t.eteS) : '–')]));

    // 7. Plan
    const s7 = sec('7', T('PLAN', 'FLIGHT PLAN'), table(null, [row(T('Ruta', 'Route'), ''), row(T('Distancia', 'Distance'), o.distNm ? `${fmtNum(Math.round(o.distNm))} NM` : '–'), row(T('Nivel de crucero', 'Cruise level'), o.cruiseAlt ? fl3(o.cruiseAlt) : '–'), row(T('Índice de coste', 'Cost index'), o.costIndex ?? '–')].slice(1)),
      h('div', { class: 'pp-route' }, `${flight.dep.icao} ${flight.route || o.route || ''} ${flight.arr.icao}`.replace(/\s+/g, ' ')));

    const date = t.schedOut || t.estOut || o.generatedMs, name = pilot?.name || '';
    const head = h('header', { class: 'pp-head' },
      h('div', {}, h('b', { class: 'pp-co' }, 'VIRTUAL AIR EUROPA'), h('small', {}, T('BRIEFING DE VUELO', 'FLIGHT BRIEFING'))),
      h('div', { class: 'pp-id' }, h('b', {}, o.callsign || flight.callsign || ''), h('span', {}, `${flight.dep.icao} → ${flight.arr.icao}`), date ? h('small', {}, dm(date)) : null));
    const alert = warns.length ? h('div', { class: 'pp-warn' }, h('b', {}, T('AVISOS', 'WARNINGS')), ...warns.map((w) => h('div', {}, w))) : h('div', { class: 'pp-ok' }, T('Sin avisos.', 'No warnings.'));
    const sign = h('section', { class: 'pp-sec pp-signsec' }, h('h3', {}, T('FIRMA DEL COMANDANTE', 'CAPTAIN SIGNATURE')),
      h('p', { class: 'pp-p' }, T('El comandante declara haber leído y comprendido este briefing antes de la salida.', 'The commander declares having read and understood this briefing before departure.')), signBlock(flight, name, T));
    return h('div', { class: 'stack' },
      h('article', { class: 'paper' }, head, alert, s1, s2, s3, s4, s5, s6, s7, sign),
      h('div', { class: 'row pp-noprint' }, h('button', { class: 'btn', type: 'button', onClick: () => window.print() }, icon('copy', 16), T('Imprimir o guardar en PDF', 'Print or save as PDF')),
        o.pdfUrl && !inSim ? h('a', { class: 'btn', href: o.pdfUrl, target: '_blank', rel: 'noopener' }, icon('copy', 16), T('Abrir el OFP completo (PDF)', 'Open the full OFP (PDF)')) : null));
  }

  /** Banner de SimBrief: hay un plan más nuevo de otro vuelo. */
  function newerBanner() {
    const { sb } = store.get();
    if (sb?.state !== 'newer') return null;
    const o = sb.other || {};
    return h('div', { class: 'fl-banner' }, icon('info', 20),
      h('span', {}, h('b', {}, 'SimBrief tiene un plan más nuevo: '), `${o.callsign || 'sin indicativo'} ${String(o.route || '').replace('→', '–')}${o.generatedMs ? `, generado ${fmtZ(o.generatedMs)}` : ''}.`),
      h('button', { class: 'btn primary small', type: 'button', onClick: () => { session.usePendingOfp(); toast('Plan nuevo cargado', 'ok'); } }, 'Adoptar'),
      h('button', { class: 'btn icon small ghost', type: 'button', 'aria-label': 'Descartar aviso', onClick: () => session.dismissNewer() }, icon('close', 18)));
  }

  function planPanel(flight) {
    const ofp = flight.ofp, route_ = flight.route || ofp?.route || '';
    const copy = h('button', { class: 'btn small', type: 'button', onClick: async () => {
      try { await navigator.clipboard.writeText(`${flight.dep.icao} ${route_} ${flight.arr.icao}`.trim()); toast('Ruta copiada', 'ok'); } catch { toast('No se pudo copiar; selecciona el texto manualmente', 'error'); }
    } }, icon('copy', 16), 'Copiar ruta');
    const kind = (t) => (t === 'DCT' ? 'dct' : /^[A-Z]{1,2}[1-9]\d{0,2}$/.test(t) ? 'awy' : /^[NKM]\d{3,4}[FASM]\d{3,4}/.test(t) ? 'sa' : 'fix');
    const toks = route_ ? route_.split(/\s+/).filter(Boolean) : [];
    const stat = (l, v) => (v ? h('div', {}, h('small', {}, l), h('b', {}, v)) : null);
    const eteS = ofp?.times?.eteS, nm = route?.total ? Math.round(route.total) : null;
    const steps = ofp?.steps ? String(ofp.steps).split(/\s+/).filter(Boolean) : [];
    return h('section', { class: 'fl-route' },
      h('div', { class: 'rt-head' },
        h('div', {}, h('b', { class: 'rt-icao' }, flight.dep.icao || '—'), h('small', {}, flight.dep.name || '')),
        h('div', { class: 'rt-arrow' }, h('span', {}), planeSvg(), h('span', {})),
        h('div', { class: 'rt-r' }, h('b', { class: 'rt-icao' }, flight.arr.icao || '—'), h('small', {}, flight.arr.name || ''))),
      h('div', { class: 'rt-stats' }, stat('Distancia', nm ? `${fmtNum(nm)} NM` : null), stat('Crucero', (ofp?.cruiseAlt ?? flight.cruiseAlt) ? fmtAlt(ofp?.cruiseAlt ?? flight.cruiseAlt) : null),
        stat('Tiempo en el aire', eteS ? fmtDur(eteS) : null), stat('Puntos', ofp?.navlog?.length ? String(ofp.navlog.length) : null)),
      toks.length
        ? h('div', { class: 'rt-chips', role: 'list', 'aria-label': 'Ruta' }, h('span', { class: 'rt-c end', role: 'listitem' }, flight.dep.icao), ...toks.map((t) => h('span', { class: `rt-c ${kind(t)}`, role: 'listitem' }, t)), h('span', { class: 'rt-c end', role: 'listitem' }, flight.arr.icao))
        : h('div', { class: 'muted' }, 'Sin ruta todavía. Aparecerá cuando llegue el plan de SimBrief.'),
      steps.length ? h('div', { class: 'rt-steps' }, h('small', {}, 'Escalones'), ...steps.map((t) => h('span', { class: 'rt-c sa' }, t))) : null,
      toks.length ? h('div', { class: 'row' }, copy) : null);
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
    const W = 800, H = 150, pad = 24, max = Math.max(20, ...wp.map((x) => Math.abs(x.tail)));
    const bw = Math.max(6, (W - pad * 2) / wp.length - 6), mid = H / 2;
    const bars = wp.map((x, i) => {
      const cx = pad + ((i + 0.5) * (W - pad * 2)) / wp.length, hgt = (Math.abs(x.tail) / max) * (mid - 18);
      return svg('g', {}, svg('rect', { x: cx - bw / 2, y: x.tail >= 0 ? mid - hgt : mid, width: bw, height: Math.max(1, hgt), rx: 2, fill: x.tail >= 0 ? 'var(--ok)' : 'var(--warn)' }),
        svg('title', {}, `${x.ident}: ${fmtNum(x.spd)} kt, componente ${x.tail >= 0 ? 'cola' : 'viento de cara'} ${fmtNum(Math.abs(x.tail))} kt`));
    });
    const avg = wp.reduce((a, b) => a + b.tail, 0) / wp.length;
    return panel('Viento en ruta', h('div', { class: 'stack' },
      svg('svg', { class: 'fl-prof fl-wind', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Componente de viento a lo largo de la ruta' },
        svg('line', { x1: pad, x2: W - pad, y1: mid, y2: mid, stroke: 'var(--line)' }), ...bars,
        svg('text', { x: pad, y: 12 }, 'Cola'), svg('text', { x: pad, y: H - 4 }, 'De cara')),
      h('div', { class: 'muted' }, `Media por waypoint: ${avg >= 0 ? 'cola' : 'viento de cara'} de ${fmtNum(Math.abs(avg))} kt`)));
  }

  const PHASE_ORDER = ['climb', 'cruise', 'descent'];

  let warnedUnsigned = '';
  function updateLive() {
    const d = telemetry.data;
    { const f = store.get().flight;
      if (d && telemetry.status === 'live' && (d.gsKt || 0) > 8 && f?.ofp && !getSign(f) && warnedUnsigned !== signKey(f)) {
        warnedUnsigned = signKey(f);
        toast(lang === 'en' ? 'You are moving and the briefing is not signed. Open the Briefing tab to sign it.' : 'Te estás moviendo y el briefing no está firmado. Ábrelo en la pestaña Briefing para firmarlo.', 'error');
      } }
    const on = d && telemetry.status === 'live' && route?.pts?.length > 1;
    const p = d && route?.pts?.length > 1 ? progress(route, d.lat, d.lon) : null;
    const ph = phaseInfo();
    if (refs.phasePill) { refs.phasePill.textContent = ph.label; refs.phasePill.dataset.k = ph.key; }
    if (refs.nowPill) { refs.nowPill.textContent = ph.label; refs.nowPill.dataset.k = ph.key; }
    if (refs.stats) {
      if (d && telemetry.status !== 'off') { clear(refs.stats); refs.stats.append(statsLive(d, p)); }
      else if (refs.statsPlannedFn) { clear(refs.stats); refs.stats.append(refs.statsPlannedFn()); }
    }
    if (refs.ontime && store.get().flight) { clear(refs.ontime); refs.ontime.append(ontimeEl(store.get().flight)); }
    if (refs.rule) {
      const pct = p && on ? p.pct * 100 : 0;
      refs.rule.plane.style.left = `${pct}%`;
      refs.rule.plane.classList.toggle('idle', !(p && on));
      // Cada tramo (ascenso/crucero/descenso) se rellena según lo recorrido.
      const total = refs.rule.segs.reduce((a, s) => a + parseFloat(s.style.flexGrow || 1), 0);
      let acc = 0;
      refs.rule.segs.forEach((s) => {
        const w = parseFloat(s.style.flexGrow || 1) / total * 100;
        const fill = p && on ? Math.max(0, Math.min(1, (pct - acc) / w)) : 0;
        s.firstChild.style.width = `${fill * 100}%`;
        s.classList.toggle('cur', fill > 0 && fill < 1);
        acc += w;
      });
    }
    if (p && on && p.nextIdx !== lastNext) {
      lastNext = p.nextIdx;
      (refs.rows || []).forEach((tr, i) => { tr.classList.toggle('passed', i < p.nextIdx); tr.classList.toggle('next', i === p.nextIdx); });
      refs.rows?.[p.nextIdx]?.scrollIntoView?.({ block: 'nearest' });
    }
    paintNext();
    if (refs.profPlane && refs.profX) {
      if (p && on && d.altFt !== null && d.altFt !== undefined) { refs.profPlane.style.display = ''; refs.profPlane.setAttribute('transform', `translate(${refs.profX(p.along).toFixed(1)} ${refs.profY(Math.max(0, d.altFt)).toFixed(1)})`); }
      else refs.profPlane.style.display = 'none';
    }
  }

  const TABS = [['resumen', 'Resumen'], ['horarios', 'Horarios'], ['plan', 'Plan'], ['enruta', 'En ruta'], ['pistas', 'Pistas'], ['tiempo', 'Meteorología'], ['ofp', 'OFP'], ['briefing', 'Briefing']];

  function paintTab() {
    const flight = store.get().flight;
    if (!flight || !refs.body) return;
    clear(refs.body);
    refs.stats = refs.statsPlannedFn = refs.ontime = refs.nowPill = refs.next = refs.profPlane = refs.profX = refs.rows = null;
    lastNext = -1;
    const builders = { resumen: tabResumen, horarios: tabHorarios, plan: tabPlan, enruta: tabEnRuta, pistas: tabPistas, tiempo: tabTiempo, ofp: tabOfp, briefing: tabBriefing };
    refs.body.append((builders[tabSel] || tabResumen)(flight));
    updateLive();
  }

  async function loadLive(force = false) {
    const flight = store.get().flight;
    if (!flight) return;
    const ids = airportsOf(flight).map((a) => a.icao);
    const key = ids.join(',');
    const res = await loadFlightLive(ids, force);
    if (!alive || key !== airportsOf(store.get().flight || flight).map((a) => a.icao).join(',')) return;
    live = res;
    // Solo se repinta lo que depende de estos datos; no hace falta si el piloto está en una pestaña que no los usa.
    if (['resumen', 'pistas', 'tiempo', 'briefing'].includes(tabSel)) paintTab();
  }

  function render() {
    clear(view);
    refs = {}; lastNext = -1;
    const { flight, pilot, demo } = store.get();
    route = flight ? buildRoute(flight) : null;
    tod = route?.pts?.length > 1 ? findTod(route) : null;

    if (demo) view.append(note(h('span', {}, h('b', {}, 'Modo demostración. '), 'Vuelo ficticio Madrid–Barcelona con avión simulado. Cambia la velocidad en Ajustes.')));

    if (!flight) {
      append(view, [
        h('h1', { style: { fontSize: '24px' } }, pilot?.name ? `Hola, ${pilot.name.split(' ')[0]}` : 'Tu vuelo'),
        sbStatus(),
        bookingsPanel(),
        panel('', empty('Todavía no hay vuelo', 'Reserva un vuelo en vAMSYS y despáchalo con SimBrief: aparecerá aquí.')),
        (store.get().settings.hiddenBookings?.length || store.get().settings.dismissedOfp) ? h('div', { class: 'row' }, h('button', { class: 'btn ghost small', type: 'button', onClick: () => session.restoreHidden() }, 'Mostrar de nuevo los vuelos quitados')) : null]);
      return;
    }

    const nb = newerBanner();
    if (nb) view.append(nb);
    if (!demo && flight.ofp?.times?.generatedMs && Date.now() - flight.ofp.times.generatedMs > 6 * 3600_000) view.append(note('Este plan se generó hace más de 6 horas. Revisa que sigue siendo válido (viento, combustible, NOTAM).', 'warn'));
    view.append(strip(flight));
    if (!flight.ofp) view.append(sbStatus());

    const nav = h('nav', { class: 'fl-tabs', role: 'tablist', 'aria-label': 'Secciones del vuelo' },
      ...TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', dataset: { id }, 'aria-selected': String(id === tabSel), onClick: () => {
        tabSel = id; [...nav.children].forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id))); paintTab();
      } }, label)));
    refs.body = h('div', { class: 'fl-body' });
    view.append(nav, refs.body,
      h('div', { class: 'row between fl-foot' }, h('span', { class: 'muted' }, pilot ? `${pilot.name}${pilot.rank ? ` · ${pilot.rank}` : ''}` : ''),
        h('button', { class: 'btn ghost small', type: 'button', title: 'Quita este vuelo de la EFB. La reserva sigue en vAMSYS.', onClick: () => { session.dismissFlight(); toast('Vuelo quitado de la EFB. La reserva sigue en vAMSYS.'); } }, 'Quitar vuelo')));
    paintTab();
    loadLive();
  }

  render();
  const offStore = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('bookings') || keys.includes('settings') || keys.includes('sb')) render(); });
  const offTel = telemetry.subscribe(() => updateLive());
  const tick = setInterval(() => { if (store.get().flight) updateLive(); }, 30_000);
  const liveTimer = setInterval(() => loadLive(true), 90_000);
  return () => { alive = false; offStore(); offTel(); clearInterval(tick); clearInterval(liveTimer); };
}
