// Límites de viento del 737-800 NG (winglets) de Virtual Air Europa: OM-B 1.10 y tablas de viento cruzado del FCTM
// (cap. 3 despegue, cap. 6 aterrizaje). El viento cruzado de las tablas ya incluye las rachas.
// phase: 'to' = despegue, 'ldg' = aterrizaje, 'min' = el más estricto de los dos (para un aeropuerto sin papel claro).

export const TAIL_MAX = 15;                                   // kt, despegue y aterrizaje
export const TAIL_ROLLING = 10;                               // más cola: despegue en carrera muy recomendado
export const XW_ROLLING = 20;                                 // más cruzado: despegue en carrera muy recomendado
export const XW_DEMONSTRATED = 33;                            // AFM, despegue y aterrizaje (no limita en seco con todos los motores)
export const AUTOLAND = { head: 25, cross: 20, tail: { 40: 15, 30: 12 }, minWidthM: 45 }; // ILS CAT II/III
export const SIDESLIP = { 15: 15, 30: 18, 40: 21 };           // aterrizaje solo con sideslip no recomendado por encima (flap: kt)
export const NARROW_M = 45;                                   // por debajo (hasta 30 m) se resta 1 kt por metro

/** Estado de pista (código RWYCC y frenado de las tablas): mismos ids que la pantalla de despegue. */
export const STATES = [['dry', '6-DRY'], ['wet', '5-GOOD (WET)'], ['4', '4-GOOD TO MEDIUM'], ['3', '3-MEDIUM'], ['2', '2-MEDIUM TO POOR'], ['1', '1-POOR'], ['0', '0-NIL']];

// [límite, límite ampliado]. null = no permitido. "25/33": 33 solo con flap 5 o más, pista de 45 m o más, frenado Good y MACTOW ≤ 25 %.
const XW = {
  to: { dry: [34], wet: [25, 33], 4: [22], 3: [20], 2: [15], 1: [13], 0: [null] },
  ldg: { dry: [40], wet: [40], 4: [35], 3: [25], 2: [17], 1: [15], 0: [null] },
};

/** Fase según el papel del aeropuerto en el vuelo. */
export const phaseOf = (role) => (role === 'dep' ? 'to' : role === 'arr' || role === 'alt' ? 'ldg' : 'min');

/** Estado de pista por defecto según el METAR: con precipitación, mojada; si no, seca. */
export function condFromWx(wx) {
  return (wx || []).some((x) => !/^VC/.test(x) && /RA|DZ|SN|SG|PL|GR|GS|UP/.test(x)) ? 'wet' : 'dry';
}

const one = (phase, cond) => {
  const r = XW[phase][cond] || XW[phase].dry;
  return r[0] === null ? { lim: 0, ext: null, nil: true } : { lim: r[0], ext: r[1] ?? null, nil: false };
};

/** Límite de viento cruzado: { lim, ext, nil, top }. `top` es lo máximo posible (ext si lo hay); `nil` = no permitido. */
export function xwLimit(phase, cond = 'dry') {
  if (phase === 'to' || phase === 'ldg') { const a = one(phase, cond); return { ...a, top: a.nil ? 0 : a.ext ?? a.lim }; }
  const a = one('to', cond), b = one('ldg', cond);
  if (a.nil || b.nil) return { lim: 0, ext: null, nil: true, top: 0 };
  const top = Math.min(a.ext ?? a.lim, b.ext ?? b.lim), lim = Math.min(a.lim, b.lim);
  return { lim, ext: top > lim ? top : null, nil: false, top };
}

/** 'ok' | 'warn' | 'bad' para un viento cruzado (con rachas, kt). Aviso por encima del 80 % del límite o entre 25 y 33 kt. */
export function xwState(xw, L) {
  if (L.nil) return xw >= 1 ? 'bad' : 'ok';
  if (xw > L.top) return 'bad';
  return xw > L.lim || xw > L.lim * 0.8 ? 'warn' : 'ok';
}

/** Viento de cola (kt, positivo = cola): 'bad' por encima de 15 kt, 'warn' si hay cola apreciable, 'ok' si no. */
export function tailState(tail) { return tail > TAIL_MAX ? 'bad' : tail > 2 ? 'warn' : 'ok'; }

const phaseWord = (T, phase) => (phase === 'to' ? T('despegue', 'takeoff') : phase === 'ldg' ? T('aterrizaje', 'landing') : T('despegue y aterrizaje', 'takeoff and landing'));

/**
 * Avisos de viento con los límites del OM-B. xw = cruzado con rachas (kt), tail = cola (kt, + cola, − cara), vis = visibilidad en m.
 * Devuelve [{ sev: 'bad'|'warn', text, why }]; vacío si no hay nada que avisar.
 */
export function windFlags(T, { phase, cond = 'dry', rwy = '', xw = 0, tail = 0, vis = null }) {
  const out = [], add = (sev, text, why) => out.push({ sev, text, why });
  const L = xwLimit(phase, cond), on = rwy ? T(` en la ${rwy}`, ` on ${rwy}`) : '', pw = phaseWord(T, phase);
  const state = xwState(xw, L);
  if (L.nil) {
    if (xw >= 1) add('bad', T(`Pista en estado NIL: no se permite viento cruzado (${xw} kt${on})`, `Runway state NIL: crosswind not allowed (${xw} kt${on})`), T('Con frenado nulo no se opera con viento cruzado.', 'With nil braking no crosswind operations are allowed.'));
  } else if (state === 'bad') {
    add('bad', T(`Viento cruzado de ${xw} kt${on}: pasa el límite (${L.top} kt)`, `${xw} kt crosswind${on}: above the limit (${L.top} kt)`), T(`Máximo en ${pw} con esta pista: ${L.top} kt, rachas incluidas. Prueba otra pista o espera a que baje.`, `Maximum for ${pw} on this runway: ${L.top} kt, gusts included. Try another runway or wait for it to ease.`));
  } else if (L.ext && xw > L.lim) {
    add('warn', T(`Viento cruzado de ${xw} kt${on}: pasa ${L.lim} kt`, `${xw} kt crosswind${on}: above ${L.lim} kt`), T(`Hasta ${L.ext} kt solo con flap 5 o más, pista de 45 m o más, frenado Good y MACTOW de 25 % o menos.`, `Up to ${L.ext} kt only with flap 5 or more, a runway 45 m wide or more, Good braking and MACTOW of 25 % or less.`));
  } else if (state === 'warn') {
    add('warn', T(`Viento cruzado de ${xw} kt${on}: cerca del límite (${L.lim} kt)`, `${xw} kt crosswind${on}: close to the limit (${L.lim} kt)`), T('Queda poco margen si las rachas suben.', 'Little margin left if the gusts rise.'));
  }
  if (tail > TAIL_MAX) add('bad', T(`Viento de cola de ${tail} kt${on}: pasa el límite (${TAIL_MAX} kt)`, `${tail} kt tailwind${on}: above the limit (${TAIL_MAX} kt)`), T(`El máximo con cola es ${TAIL_MAX} kt, para despegar y para aterrizar. Usa la pista contraria.`, `The maximum tailwind is ${TAIL_MAX} kt, for takeoff and landing. Use the opposite runway.`));
  else if (tail >= 5) add('warn', T(`Viento de cola de ${tail} kt${on}`, `${tail} kt tailwind${on}`), tail > TAIL_ROLLING ? T(`Necesitas mucha más pista para frenar. Máximo: ${TAIL_MAX} kt.`, `You need much more runway to stop. Maximum: ${TAIL_MAX} kt.`) : T('Necesitas más pista para frenar.', 'You need more runway to stop.'));
  if (phase !== 'ldg' && (xw > XW_ROLLING || tail > TAIL_ROLLING)) add('warn', T('Despegue en carrera muy recomendado', 'Rolling takeoff strongly advised'), T(`Con más de ${XW_ROLLING} kt de cruzado o más de ${TAIL_ROLLING} kt de cola.`, `With more than ${XW_ROLLING} kt of crosswind or more than ${TAIL_ROLLING} kt of tailwind.`));
  if (phase !== 'to' && vis !== null && vis !== undefined && vis < 800) {
    const head = -tail, f30 = AUTOLAND.tail[30];
    if (xw > AUTOLAND.cross || head > AUTOLAND.head || tail > f30) add('warn', T('Quizá necesites autoland con esta visibilidad: el viento pasa su límite', 'You may need autoland with this visibility: the wind is above its limit'), T(`Autoland (ILS CAT II/III): cara ${AUTOLAND.head}, cruzado ${AUTOLAND.cross}, cola ${AUTOLAND.tail[40]} con flap 40 o ${f30} con flap 30. Si pasa, solo CAT I sin autoland.`, `Autoland (ILS CAT II/III): head ${AUTOLAND.head}, cross ${AUTOLAND.cross}, tail ${AUTOLAND.tail[40]} with flap 40 or ${f30} with flap 30. If exceeded, CAT I without autoland only.`));
  }
  return out;
}

/** Notas del OM-B para la ficha de límites. */
export function limitNotes(T) {
  const A = AUTOLAND, S = SIDESLIP;
  return [
    T('Las tablas ya incluyen las rachas. El cruzado demostrado en el AFM es 33 kt y no limita en pista seca con todos los motores.', 'The table values include gusts. The crosswind demonstrated in the AFM is 33 kt and is not limiting on a dry runway with all engines operating.'),
    T(`Cola máxima: ${TAIL_MAX} kt, para despegar y para aterrizar. Con más de ${XW_ROLLING} kt de cruzado o ${TAIL_ROLLING} kt de cola, despegue en carrera muy recomendado.`, `Maximum tailwind: ${TAIL_MAX} kt, for takeoff and landing. With more than ${XW_ROLLING} kt of crosswind or ${TAIL_ROLLING} kt of tailwind, a rolling takeoff is strongly advised.`),
    T(`Pistas de menos de ${NARROW_M} m (hasta 30 m): resta 1 kt por cada metro menos de ${NARROW_M}. El límite de 33 kt exige ${NARROW_M} m o más.`, `Runways narrower than ${NARROW_M} m (down to 30 m): subtract 1 kt for every metre below ${NARROW_M}. The 33 kt limit needs ${NARROW_M} m or more.`),
    T('Aterrizaje con reversa asimétrica: resta 5 kt, salvo en pista seca.', 'Landing with asymmetric reverse thrust: subtract 5 kt, except on a dry runway.'),
    T(`Aterrizar solo con sideslip (sin cangrejo) no se recomienda con más de ${S[15]} kt con flap 15, ${S[30]} kt con flap 30 o ${S[40]} kt con flap 40.`, `Sideslip-only landings (no crab) are not recommended with more than ${S[15]} kt at flap 15, ${S[30]} kt at flap 30 or ${S[40]} kt at flap 40.`),
    T('Con nieve o hielo sin tratar solo se debe operar si no se está fundiendo.', 'On untreated snow or ice only operate when it is not melting.'),
    T(`Autoland (ILS CAT II/III): cara ${A.head} kt, cruzado ${A.cross} kt, cola ${A.tail[40]} kt con flap 40 o ${A.tail[30]} kt con flap 30. Si el viento que da la torre pasa esos valores, solo CAT I sin autoland. No se permite en pistas de menos de ${A.minWidthM} m.`, `Autoland (ILS CAT II/III): head ${A.head} kt, cross ${A.cross} kt, tail ${A.tail[40]} kt with flap 40 or ${A.tail[30]} kt with flap 30. If the tower wind is above these values, CAT I without autoland only. Not allowed on runways narrower than ${A.minWidthM} m.`),
  ];
}
