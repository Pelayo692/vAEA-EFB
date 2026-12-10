// Fallos del Zibo: pon cada fallo en OK, fallo o aleatorio desde aquí. Cada fallo es una posición de una lista de X-Plane
// (laminar/B738/failure/...): 0 = OK, 1 = fallo (o fuga), 2 = aleatorio.
import { h, clear, toast } from '../util.js';
import { lang } from '../i18n.js';
import { xpInfo, xpList, xpSocket } from '../xpapi.js';

const T = (es, en) => (lang === 'en' ? en : es);
const FAIL = ['Fallo', 'Fail'], LEAK = ['Fuga', 'Leak'], OK = ['OK', 'OK'], DEPRESS = ['Despresurizar', 'Depress'], NONE = ['Ninguna', 'None'];
// Cada categoría es una lista del Zibo. Los fallos van numerados en el mismo orden que en el iPad del Zibo: el primero es la posición 0, y así seguido.
// Cada grupo trae [español, inglés] y sus fallos [español, inglés, etiqueta del 1 (por defecto Fallo), etiqueta del 0, posición en la lista (si no sigue el orden del iPad)].
// Los ocho fallos principales de motor tienen más opciones que OK, Fallo y Aleatorio: cuándo se produce el fallo.
const WHEN = [['No', 'No'], ['Sí', 'Yes'], ['Aleatorio', 'Random'], ['A 65 kt', 'At 65 kt'], ['A V1', 'At V1'], ['A V2', 'At V2'], ['A 1000 ft RA', 'At 1000 ft RA'], ['A 10000 ft', 'At 10000 ft'], ['En go-around', 'At go-around']];
const g = (es, en, ...items) => ({ es, en, items });
const RAW = [
  { id: 'elec', es: 'Eléctrico', en: 'Electrical', ref: 'laminar/B738/failure/electric', groups: [
    g('Barras AC', 'AC buses', ['Barra de transferencia AC 1', 'AC transfer bus 1'], ['Barra de transferencia AC 2', 'AC transfer bus 2'], ['Barra principal AC 1', 'AC main bus 1'], ['Barra principal AC 2', 'AC main bus 2'],
      ['Barra AC standby', 'AC standby bus'], ['Barra de servicio en tierra AC 1', 'AC ground service bus 1'], ['Barra de servicio en tierra AC 2', 'AC ground service bus 2']),
    g('Barras DC', 'DC buses', ['Barra DC hot battery', 'DC hot battery bus'], ['Barra DC switched hot battery', 'DC switched hot battery bus'], ['Barra DC de batería', 'DC battery bus'], ['Barra DC 1', 'DC bus 1'], ['Barra DC 2', 'DC bus 2'],
      ['Barra DC de servicio en tierra', 'DC ground service bus'], ['Barra DC standby', 'DC standby bus']),
    g('Unidades', 'Units', ['Unidad TR1', 'TR1 unit'], ['Unidad TR2', 'TR2 unit'], ['Unidad TR3', 'TR3 unit']),
    g('IDG y generadores', 'IDGs and generators', ['IDG1 / generador del motor 1', 'IDG1 / engine generator 1'], ['IDG2 / generador del motor 2', 'IDG2 / engine generator 2'], ['Generador del APU', 'APU generator']),
    g('Otros', 'Others', ['BPCU', 'BPCU'], ['Relé BTB1', 'Relay BTB1'], ['Relé BTB2', 'Relay BTB2'], ['Relé TRU3', 'Relay TRU3']),
  ] },
  { id: 'hyd', es: 'Hidráulico', en: 'Hydraulic', ref: 'laminar/B738/failure/hydraulic', groups: [
    g('Sistemas averiados', 'Malfunction systems', ['Sistema A', 'System A'], ['Sistema B', 'System B'], ['Sistema Standby', 'System Standby']),
    g('Fuga de fluido', 'Leak fluid', ['Sistema A', 'System A', LEAK], ['Sistema B', 'System B', LEAK]),
  ] },
  { id: 'sys', es: 'Sistemas', en: 'Systems', ref: 'laminar/B738/failure/system', groups: [
    g('Autoland', 'Autoland', ['LAND2', 'LAND2'], ['LAND3', 'LAND3']),
    g('Sistemas GPS', 'GPS systems', ['Señal GPS (interferencia)', 'GPS signal (jamming)'], ['GPS izquierdo', 'GPS L'], ['GPS derecho', 'GPS R']),
  ] },
  { id: 'pres', es: 'Presurización', en: 'Pressurisation', ref: 'laminar/B738/failure/pressurisation', groups: [
    g('Sistema de presurización', 'Pressurization system', ['Despresurización rápida', 'Rapid depressurization', DEPRESS, NONE, 0], ['Despresurización lenta', 'Slow depressurization', DEPRESS, NONE, 1], ['Válvula de salida (outflow)', 'Outflow valve', FAIL, OK, 2],
      ['Válvula del pack izquierdo', 'L pack valve', FAIL, OK, 3], ['Válvula del pack derecho', 'R pack valve', FAIL, OK, 4], ['Válvula de aislamiento', 'Isolation valve', FAIL, OK, 5], ['Unidad de presurización principal', 'PRI pressurization unit', FAIL, OK, 9], ['Unidad de presurización alterna', 'ALT pressurization unit', FAIL, OK, 10]),
    g('Sistema de sangrado (bleed)', 'Bleed system', ['Válvula de sangrado del motor 1', 'Engine 1 bleed valve', FAIL, OK, 7], ['Válvula de sangrado del motor 2', 'Engine 2 bleed valve', FAIL, OK, 8], ['Válvula de sangrado del APU', 'APU bleed valve', FAIL, OK, 6],
      ['Válvula de alta etapa del motor 1', 'Engine 1 high stage valve', FAIL, OK, 11], ['Válvula de alta etapa del motor 2', 'Engine 2 high stage valve', FAIL, OK, 12], ['Válvula precooler del motor 1', 'Engine 1 precooler valve', FAIL, OK, 13], ['Válvula precooler del motor 2', 'Engine 2 precooler valve', FAIL, OK, 14], ['Presurización del APU', 'APU pressurization', FAIL, OK, 15]),
  ] },
  { id: 'eng', es: 'Motores', en: 'Engines', ref: 'laminar/B738/failure/engine', groups: [
    g('Fallos principales', 'Main failures', ['Fuego motor izquierdo', 'Left engine fire', FAIL, OK, undefined, WHEN], ['Fuego motor derecho', 'Right engine fire', FAIL, OK, undefined, WHEN], ['Flameout motor izquierdo', 'Left engine flameout', FAIL, OK, undefined, WHEN], ['Flameout motor derecho', 'Right engine flameout', FAIL, OK, undefined, WHEN],
      ['Daño motor izquierdo', 'Left engine damage', FAIL, OK, undefined, WHEN], ['Daño motor derecho', 'Right engine damage', FAIL, OK, undefined, WHEN], ['Motor izquierdo se desprende', 'Left engine separates', FAIL, OK, undefined, WHEN], ['Motor derecho se desprende', 'Right engine separates', FAIL, OK, undefined, WHEN]),
    g('Otros fallos', 'Other failures', ['Generador motor izquierdo', 'Left engine generator'], ['Generador motor derecho', 'Right engine generator'], ['Bomba de aceite motor izquierdo', 'Left engine oil pump'], ['Bomba de aceite motor derecho', 'Right engine oil pump'],
      ['Cantidad de aceite motor izquierdo', 'Left engine oil quantity', LEAK], ['Cantidad de aceite motor derecho', 'Right engine oil quantity', LEAK], ['EEC1 datos de vuelo', 'EEC1 flight data'], ['EEC2 datos de vuelo', 'EEC2 flight data']),
    g('Unidades y arranques', 'Units and starts', ['EEC1 unidad principal', 'EEC1 main unit', FAIL, OK, 16], ['EEC2 unidad principal', 'EEC2 main unit', FAIL, OK, 17], ['Arranque colgado motor izquierdo', 'Left engine hung start', FAIL, OK, 23], ['Arranque colgado motor derecho', 'Right engine hung start', FAIL, OK, 24],
      ['Arranque caliente motor izquierdo', 'Left engine hot start', FAIL, OK, 25], ['Arranque caliente motor derecho', 'Right engine hot start', FAIL, OK, 26], ['Impacto de ave motor izquierdo', 'Left engine birdstrike', FAIL, OK, 27], ['Impacto de ave motor derecho', 'Right engine birdstrike', FAIL, OK, 28]),
    g('APU', 'APU', ['Fuego', 'Fire', FAIL, OK, 18], ['Arranque o funcionamiento', 'Starting or running', FAIL, OK, 19], ['Sobrevelocidad', 'Overspeed', FAIL, OK, 20], ['Poca cantidad de aceite', 'Low oil quantity', FAIL, OK, 21], ['Baja presión de aceite', 'Low oil pressure', FAIL, OK, 22]),
  ] },
];
// Numera cada fallo según su lugar en la lista.
export const CATS = RAW.map((c) => { let n = 0; return { ...c, groups: c.groups.map((gr) => ({ ...gr, items: gr.items.map(([es, en, bad, ok, pos, sel]) => ({ i: pos ?? n++, es, en, bad: bad || FAIL, ok: ok || OK, sel })) })) }; });

export function buildZiboFailures() {
  const root = h('div', { class: 'zf' });
  let sock = null, off = null, dead = false, cat = CATS[0], busy = false, sumPaint = null;
  const ids = new Map(), vals = new Map(), paints = new Map();

  async function connect() {
    clear(root);
    root.append(h('div', { class: 'zf-msg' }, T('Conectando con X-Plane…', 'Connecting to X-Plane…')));
    try {
      const info = await xpInfo();
      if (!info.datarefs) throw new Error('empty');
      const list = await xpList('datarefs');
      for (const c of CATS) { const d = list.find((x) => x.name === c.ref); if (d) ids.set(c.id, d.id); }
      if (!ids.size) throw new Error(T('Este avión no tiene los datarefs de fallos del Zibo.', 'This aircraft does not have the Zibo failure datarefs.'));
      sock = xpSocket(); await sock.ready;
      sock.onclose = () => { if (!dead) { sock = null; fail(T('Se ha cortado la conexión con X-Plane.', 'The connection to X-Plane was lost.')); } };
      off = sock.onValues((d) => { for (const [k, v] of Object.entries(d)) { vals.set(Number(k), v); paints.get(Number(k))?.(); } sumPaint?.(); });
      await sock.subscribe([...ids.values()]);
      draw();
    } catch (e) { fail(String(e?.message || '')); }
  }
  function fail(why) {
    clear(root); sumPaint = null;
    root.append(h('div', { class: 'zf-msg bad' },
      h('b', {}, T('Sin conexión con X-Plane', 'Not connected to X-Plane')),
      h('span', {}, T('Abre X-Plane en este mismo ordenador y carga el Zibo.', 'Open X-Plane on this same computer and load the Zibo.')),
      why ? h('small', {}, why) : null,
      h('button', { type: 'button', class: 'zf-key', onClick: connect }, T('Reintentar', 'Retry'))));
  }

  async function put(c, i, v) {
    const id = ids.get(c.id), cur = vals.get(id);
    try { await sock.set(id, v, i); }
    catch (e) { try { const arr = Array.isArray(cur) ? cur.slice() : []; arr[i] = v; await sock.set(id, arr); } catch (e2) { toast(String(e2.message || e2), 'error'); } }
  }
  const val = (c, it) => { const a = vals.get(ids.get(c.id)); return Array.isArray(a) ? Number(a[it.i]) || 0 : 0; };
  const every = (fn) => { for (const c of CATS) if (ids.has(c.id)) for (const gr of c.groups) for (const it of gr.items) fn(c, it); };
  // Acciones sobre todos los fallos a la vez.
  async function bulk(pick) {
    if (busy) return; busy = true; root.classList.add('busy');
    const todo = []; every((c, it) => { const to = pick(val(c, it)); if (to !== null) todo.push([c, it.i, to]); });
    for (const [c, i, to] of todo) await put(c, i, to);
    busy = false; root.classList.remove('busy');
  }

  function tile(c, it) {
    const warn = /Fuego/.test(it.es);
    const led = h('i', { class: 'zf-led' }), cap = h('small', { class: 'zf-cap' });
    const lamp = h('button', { type: 'button', class: 'zf-lamp', onClick: () => put(c, it.i, val(c, it) === 0 ? 1 : 0) }, led, h('span', { class: 'zf-tn' }, T(it.es, it.en)), cap);
    const el = h('div', { class: 'zf-t' }, lamp);
    let extra = null, rk = null, sel = null;
    if (it.sel) {
      sel = h('select', { class: 'zf-sel', 'aria-label': T(it.es, it.en), onChange: (e) => put(c, it.i, Number(e.target.value)) }, ...it.sel.map((o, k) => h('option', { value: String(k) }, T(o[0], o[1]))));
      el.append(sel);
    } else {
      rk = h('button', { type: 'button', class: 'zf-r', title: T('Aleatorio', 'Random'), 'aria-label': `${T(it.es, it.en)}: ${T('Aleatorio', 'Random')}`, onClick: () => put(c, it.i, val(c, it) === 2 ? 0 : 2) }, 'R');
      el.append(rk);
    }
    const upd = (v) => {
      const st = v === 0 ? 'off' : v === 1 ? (warn ? 'warn' : 'fail') : v === 2 ? 'rand' : 'when';
      el.dataset.s = st;
      cap.textContent = v === 0 ? T(...it.ok) : v === 1 ? T(...it.bad) : v === 2 ? T('Aleatorio', 'Random') : T(...(it.sel?.[v] || ['Programado', 'Scheduled']));
      lamp.setAttribute('aria-pressed', String(v !== 0));
      if (rk) rk.setAttribute('aria-pressed', String(v === 2));
      if (sel && document.activeElement !== sel) sel.value = String(v);
    };
    return { el, upd };
  }

  function draw() {
    clear(root); paints.clear();
    const avail = CATS.filter((c) => ids.has(c.id));
    if (!avail.includes(cat)) cat = avail[0];
    const id = ids.get(cat.id);

    // Resumen y botones generales
    const nFail = h('b', { class: 'zf-big' }, '0'), nRand = h('b', {}, '0');
    const sum = h('div', { class: 'zf-sum' }, nFail, h('div', { class: 'zf-sum-t' }, h('span', {}, T('fallos activos', 'active failures')), h('span', { class: 'zf-sum-r' }, nRand, ` ${T('en aleatorio', 'on random')}`)));
    const key = (label, cls, fn) => h('button', { type: 'button', class: `zf-key ${cls}`, onClick: fn }, label);
    const acts = h('div', { class: 'zf-acts' },
      key(T('Arreglar todo', 'Fix everything'), 'fix', () => bulk((v) => (v !== 0 ? 0 : null))),
      key(T('Aleatorio en todos', 'Random on all'), 'ron', () => bulk((v) => (v !== 2 ? 2 : null))),
      key(T('Quitar aleatorio', 'Remove random'), 'roff', () => bulk((v) => (v === 2 ? 0 : null))));
    // Pestañas con el número de fallos de cada apartado
    const tabs = avail.map((c) => {
      const n = h('i', { class: 'zf-n0' }, '0');
      const b = h('button', { type: 'button', role: 'tab', class: 'zf-tab', 'aria-selected': String(c === cat), onClick: () => { cat = c; draw(); } }, T(c.es, c.en), n);
      return { c, b, n };
    });
    const nav = h('nav', { class: 'zf-tabs', role: 'tablist' }, ...tabs.map((t) => t.b));

    const rows = [], body = h('div', { class: 'zf-groups' });
    for (const gr of cat.groups) {
      const grid = h('div', { class: 'zf-grid' });
      for (const it of gr.items) { const t = tile(cat, it); rows.push({ it, upd: t.upd }); grid.append(t.el); }
      body.append(h('section', { class: 'zf-g' }, h('h3', {}, T(gr.es, gr.en)), grid));
    }
    const paint = () => { const arr = vals.get(id); rows.forEach(({ it, upd }) => upd(Array.isArray(arr) ? Number(arr[it.i]) || 0 : 0)); };
    sumPaint = () => {
      let f = 0, r = 0;
      tabs.forEach(({ c, n }) => { let k = 0; for (const gr of c.groups) for (const it of gr.items) { const v = val(c, it); if (v !== 0) { k++; f++; if (v === 2) r++; } } n.textContent = String(k); n.classList.toggle('on', k > 0); });
      nFail.textContent = String(f); nRand.textContent = String(r); sum.classList.toggle('on', f > 0);
    };
    paints.set(id, paint); paint(); sumPaint();
    root.append(h('div', { class: 'zf-top' }, sum, acts), nav, body);
  }

  connect();
  root.cleanup = () => { dead = true; off?.(); sock?.close(); };
  return root;
}
