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
  const root = h('div', { class: 'stack zf' });
  let sock = null, off = null, dead = false, cat = CATS[0];
  const ids = new Map(), vals = new Map(), paints = new Map();

  async function connect() {
    clear(root);
    root.append(h('div', { class: 'panel' }, h('div', { class: 'panel-b muted' }, T('Conectando con X-Plane…', 'Connecting to X-Plane…'))));
    try {
      const info = await xpInfo();
      if (!info.datarefs) throw new Error('empty');
      const list = await xpList('datarefs');
      for (const c of CATS) { const d = list.find((x) => x.name === c.ref); if (d) ids.set(c.id, d.id); }
      if (!ids.size) throw new Error(T('Este avión no tiene los datarefs de fallos del Zibo.', 'This aircraft does not have the Zibo failure datarefs.'));
      sock = xpSocket(); await sock.ready;
      sock.onclose = () => { if (!dead) { sock = null; fail(T('Se ha cortado la conexión con X-Plane.', 'The connection to X-Plane was lost.')); } };
      off = sock.onValues((d) => { for (const [k, v] of Object.entries(d)) { vals.set(Number(k), v); paints.get(Number(k))?.(); } });
      await sock.subscribe([...ids.values()]);
      draw();
    } catch (e) { fail(String(e?.message || '')); }
  }
  function fail(why) {
    clear(root);
    root.append(h('div', { class: 'panel' }, h('div', { class: 'panel-b stack' },
      h('div', { class: 'xp-status bad' }, h('i'), h('b', {}, T('Sin conexión con X-Plane', 'Not connected to X-Plane'))),
      h('p', { class: 'muted' }, T('X-Plane tiene que estar abierto, con el Zibo cargado, en este mismo ordenador.', 'X-Plane must be running with the Zibo loaded, on this same computer.')),
      why ? h('small', { class: 'muted' }, why) : null,
      h('button', { type: 'button', class: 'btn primary', onClick: connect }, T('Reintentar', 'Retry')))));
  }

  async function put(c, i, v) {
    const id = ids.get(c.id), cur = vals.get(id);
    try { await sock.set(id, v, i); }
    catch (e) { try { const arr = Array.isArray(cur) ? cur.slice() : []; arr[i] = v; await sock.set(id, arr); } catch (e2) { toast(String(e2.message || e2), 'error'); } }
  }

  function draw() {
    clear(root); paints.clear();
    const avail = CATS.filter((c) => ids.has(c.id));
    if (!avail.includes(cat)) cat = avail[0];
    const id = ids.get(cat.id);
    const nav = avail.length > 1 ? h('nav', { class: 'fl-tabs', role: 'tablist' }, ...avail.map((c) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(c === cat), onClick: () => { cat = c; draw(); } }, T(c.es, c.en)))) : null;
    const rows = [];
    const body = h('div', { class: 'stack' });
    for (const g of cat.groups) {
      const box = h('div', { class: 'panel' }, h('div', { class: 'panel-b stack' }, h('h3', {}, T(g.es, g.en))));
      for (const it of g.items) {
        let ctl, upd;
        if (it.sel) {
          ctl = h('select', { class: 'input zf-sel', 'aria-label': T(it.es, it.en), onChange: (e) => put(cat, it.i, Number(e.target.value)) }, ...it.sel.map((o, k) => h('option', { value: String(k) }, T(...o))));
          upd = (cur) => { ctl.value = String(cur); };
        } else {
          const opts = [[0, T(...it.ok)], [1, T(...it.bad)], [2, T('Aleatorio', 'Random')]];
          const btns = opts.map(([v, label]) => h('button', { type: 'button', class: `zf-b v${v}`, onClick: () => put(cat, it.i, v) }, label));
          ctl = h('div', { class: 'zf-seg', role: 'group', 'aria-label': T(it.es, it.en) }, ...btns);
          upd = (cur) => btns.forEach((b, k) => { b.classList.toggle('on', cur === k); b.setAttribute('aria-pressed', String(cur === k)); });
        }
        rows.push({ it, upd });
        box.firstChild.append(h('div', { class: 'zf-row' }, h('span', { class: 'zf-n' }, T(it.es, it.en)), ctl));
      }
      body.append(box);
    }
    const paint = () => { const arr = vals.get(id); rows.forEach(({ it, upd }) => upd(Array.isArray(arr) ? Number(arr[it.i]) || 0 : -1)); };
    paints.set(id, paint); paint();
    const allOk = h('button', { type: 'button', class: 'btn', onClick: async () => { for (const g of cat.groups) for (const it of g.items) if (Number((vals.get(id) || [])[it.i]) !== 0) await put(cat, it.i, 0); } }, T('Poner todo en OK', 'Set everything to OK'));
    root.append(...(nav ? [nav] : []), body, allOk);
  }

  connect();
  root.cleanup = () => { dead = true; off?.(); sock?.close(); };
  return root;
}
