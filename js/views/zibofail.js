// Fallos del Zibo: pon cada fallo en OK, fallo o aleatorio desde aquí. Cada fallo es una posición de una lista de X-Plane
// (laminar/B738/failure/...): 0 = OK, 1 = fallo (o fuga), 2 = aleatorio.
import { h, clear, toast } from '../util.js';
import { lang } from '../i18n.js';
import { confirmDialog } from '../ui.js';
import { xpInfo, xpList, xpSocket } from '../xpapi.js';
import { DIVS, HUB, HUB_ART, SHORT, ico } from './zibofail-art.js';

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
    g('Fallos principales', 'Main failures', ['Fuego motor 1', 'Engine 1 fire', FAIL, OK, undefined, WHEN], ['Fuego motor 2', 'Engine 2 fire', FAIL, OK, undefined, WHEN], ['Flameout motor 1', 'Engine 1 flameout', FAIL, OK, undefined, WHEN], ['Flameout motor 2', 'Engine 2 flameout', FAIL, OK, undefined, WHEN],
      ['Daño motor 1', 'Engine 1 damage', FAIL, OK, undefined, WHEN], ['Daño motor 2', 'Engine 2 damage', FAIL, OK, undefined, WHEN], ['Motor 1 se desprende', 'Engine 1 separates', FAIL, OK, undefined, WHEN], ['Motor 2 se desprende', 'Engine 2 separates', FAIL, OK, undefined, WHEN]),
    g('Otros fallos', 'Other failures', ['Generador motor 1', 'Engine 1 generator'], ['Generador motor 2', 'Engine 2 generator'], ['Bomba de aceite motor 1', 'Engine 1 oil pump'], ['Bomba de aceite motor 2', 'Engine 2 oil pump'],
      ['Cantidad de aceite motor 1', 'Engine 1 oil quantity', LEAK], ['Cantidad de aceite motor 2', 'Engine 2 oil quantity', LEAK], ['EEC1 datos de vuelo', 'EEC1 flight data'], ['EEC2 datos de vuelo', 'EEC2 flight data']),
    g('Unidades y arranques', 'Units and starts', ['EEC1 unidad principal', 'EEC1 main unit', FAIL, OK, 16], ['EEC2 unidad principal', 'EEC2 main unit', FAIL, OK, 17], ['Arranque colgado motor 1', 'Engine 1 hung start', FAIL, OK, 23], ['Arranque colgado motor 2', 'Engine 2 hung start', FAIL, OK, 24],
      ['Arranque caliente motor 1', 'Engine 1 hot start', FAIL, OK, 25], ['Arranque caliente motor 2', 'Engine 2 hot start', FAIL, OK, 26], ['Impacto de ave motor 1', 'Engine 1 birdstrike', FAIL, OK, 27], ['Impacto de ave motor 2', 'Engine 2 birdstrike', FAIL, OK, 28]),
    g('APU', 'APU', ['Fuego', 'Fire', FAIL, OK, 18], ['Arranque o funcionamiento', 'Starting or running', FAIL, OK, 19], ['Sobrevelocidad', 'Overspeed', FAIL, OK, 20], ['Poca cantidad de aceite', 'Low oil quantity', FAIL, OK, 21], ['Baja presión de aceite', 'Low oil pressure', FAIL, OK, 22]),
  ] },
];
// Numera cada fallo según su lugar en la lista.
export const CATS = RAW.map((c) => { let n = 0; return { ...c, groups: c.groups.map((gr) => ({ ...gr, items: gr.items.map(([es, en, bad, ok, pos, sel]) => ({ i: pos ?? n++, es, en, bad: bad || FAIL, ok: ok || OK, sel })) })) }; });

// Momentos en que se puede programar un fallo de motor (valores 3 a 8 de la lista).
const WHEN_AT = [['65 kt', '65 kt'], ['V1', 'V1'], ['V2', 'V2'], ['1000 ft RA', '1000 ft RA'], ['10000 ft', '10000 ft'], ['Go-around', 'Go-around']];
const ITEM = new Map();
for (const c of CATS) for (const gr of c.groups) for (const it of gr.items) ITEM.set(`${c.id}:${it.i}`, { c, it });
const OWNER = new Map();
for (const d of DIVS) for (const [k] of d.nodes) OWNER.set(k, d);
const html = (tag, cls, markup) => { const e = h(tag, { class: cls }); e.innerHTML = markup; return e; };
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function buildZiboFailures() {
  const root = h('div', { class: 'zf' });
  let sock = null, off = null, dead = false, busy = false, cur = 'ov', paintAll = null, paintMain = null;
  const ids = new Map(), vals = new Map();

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
      off = sock.onValues((d) => { for (const [k, v] of Object.entries(d)) vals.set(Number(k), v); paintAll?.(); });
      await sock.subscribe([...ids.values()]);
      draw();
    } catch (e) { fail(String(e?.message || '')); }
  }
  function fail(why) {
    clear(root); paintAll = null; paintMain = null;
    root.append(h('div', { class: 'zf-msg bad' },
      h('b', {}, T('Sin conexión con X-Plane', 'Not connected to X-Plane')),
      h('span', {}, T('Abre X-Plane en este mismo ordenador y carga el Zibo.', 'Open X-Plane on this same computer and load the Zibo.')),
      why ? h('small', {}, why) : null,
      h('button', { type: 'button', class: 'zf-key fix', onClick: connect }, T('Reintentar', 'Retry'))));
  }

  // Cambia un fallo: el panel se actualiza al momento y, si X-Plane lo rechaza, vuelve a como estaba.
  async function putNow(c, i, v) {
    const id = ids.get(c.id), prev = vals.get(id);
    const arr = Array.isArray(prev) ? prev.slice() : []; arr[i] = v;
    vals.set(id, arr); paintAll?.();
    try { await sock.set(id, v, i); }
    catch (e) { try { await sock.set(id, arr); } catch (e2) { vals.set(id, prev); paintAll?.(); toast(String(e2.message || e2), 'error'); } }
  }
  const ask = () => confirmDialog({ title: T('¿Estás seguro?', 'Are you sure?'), text: T('Se cambiará la situación anormal en el avión.', 'This will change the abnormal situation on the aircraft.'), confirm: T('Sí', 'Yes'), cancel: T('No', 'No') });
  async function put(c, i, v) { if (await ask()) await putNow(c, i, v); }
  const val = (c, it) => { const a = vals.get(ids.get(c.id)); return Array.isArray(a) ? Number(a[it.i]) || 0 : 0; };
  const every = (fn) => { for (const c of CATS) if (ids.has(c.id)) for (const gr of c.groups) for (const it of gr.items) fn(c, it); };
  async function bulk(pick) {
    if (busy || !(await ask())) return; busy = true; root.classList.add('busy');
    const todo = []; every((c, it) => { const to = pick(val(c, it)); if (to !== null) todo.push([c, it.i, to]); });
    for (const [c, i, to] of todo) await putNow(c, i, to);
    busy = false; root.classList.remove('busy');
  }
  const mine = (d) => d.nodes.map(([k, x, y, o = {}]) => ({ k, x, y, o, m: ITEM.get(k) })).filter((n) => n.m && ids.has(n.m.c.id));
  // Cuenta por clase: f = fallo de verdad, w = programado (para más tarde), r = aleatorio (puede pasar o no).
  const kind = (v) => (v === 1 ? 'f' : v === 2 ? 'r' : v >= 3 ? 'w' : '');
  const tally = (list) => { const t = { f: 0, w: 0, r: 0 }; for (const [c, it] of list) { const k = kind(val(c, it)); if (k) t[k]++; } return t; };
  const worst = (t) => (t.f ? 'fail' : t.w ? 'when' : t.r ? 'rand' : '');
  const allItems = () => { const l = []; every((c, it) => l.push([c, it])); return l; };
  const divTally = (d) => tally(mine(d).map(({ m }) => [m.c, m.it]));
  const plural = (n, a, b, c, e) => `${n} ${T(n === 1 ? a : b, n === 1 ? c : e)}`;
  // Marcas con el número de fallos (rojo), programados (ámbar) y aleatorios (azul) de un grupo.
  function badges() {
    const f = h('i', { class: 'zf-rc f' }, '0'), w = h('i', { class: 'zf-rc w' }, '0'), r = h('i', { class: 'zf-rc r' }, '0');
    const el = h('span', { class: 'zf-cn' }, f, w, r);
    return { el, set(t) { [[f, t.f], [w, t.w], [r, t.r]].forEach(([e, n]) => { e.textContent = String(n); e.classList.toggle('on', n > 0); }); el.dataset.k = worst(t); } };
  }
  const stateOf = (it, v) => (v === 0 ? 'off' : v === 1 ? (/Fuego/.test(it.es) ? 'warn' : 'fail') : v === 2 ? 'rand' : 'when');
  const stateText = (it, v) => (it.sel && it.sel[v] ? T(...it.sel[v]) : v === 0 ? T(...it.ok) : v === 1 ? T(...it.bad) : T('Aleatorio', 'Random'));

  // Un fallo: su nombre y tres botones claros (OK, fallo y aleatorio). Los fallos de motor añaden cuándo se produce.
  function card(c, it, k) {
    let now = 0;
    const lab = it.sel ? [it.sel[0], it.sel[1], it.sel[2]] : [it.ok, it.bad, ['Aleatorio', 'Random']];
    const btns = lab.map((l, v) => h('button', { type: 'button', class: `zf-sb s${v}`, 'aria-pressed': 'false', onClick: () => { if (now !== v) put(c, it.i, v); } }, T(...l)));
    const seg = h('div', { class: 'zf-seg', role: 'group', 'aria-label': T(it.es, it.en) }, ...btns);
    const chips = it.sel ? WHEN_AT.map((w, n) => h('button', { type: 'button', class: 'zf-wc', 'aria-pressed': 'false', onClick: () => put(c, it.i, now === n + 3 ? 0 : n + 3) }, T(...w))) : [];
    const title = h('h3', { class: 'zf-ct' }, h('span', {}, T(it.es, it.en)));
    if (/Fuego/.test(it.es)) title.prepend(html('i', 'zf-fi', ico('fire')));
    const el = h('article', { class: 'zf-card', dataset: { k, s: 'off' } }, title, seg, chips.length ? h('div', { class: 'zf-when' }, h('span', {}, T('Cuándo', 'When')), ...chips) : null);
    const upd = (v) => {
      now = v; el.dataset.s = stateOf(it, v);
      btns.forEach((b, n) => b.setAttribute('aria-pressed', String(n === (v >= 3 ? 1 : v))));
      chips.forEach((b, n) => b.setAttribute('aria-pressed', String(v === n + 3)));
    };
    return { el, upd };
  }

  function draw() {
    clear(root);
    // Barra superior: la luz con el número de fallos y los tres botones generales.
    const lamp = html('div', 'zf-lampbox', ico('ok')); const nFail = h('b', {}, '0'); lamp.append(nFail);
    const st = h('p', { class: 'zf-st' });
    const key = (label, cls, ic, fn) => { const b = h('button', { type: 'button', class: `zf-key ${cls}`, onClick: fn }, label); b.prepend(html('i', 'zf-ki', ico(ic))); return b; };
    const bar = h('header', { class: 'zf-bar', dataset: { on: '' } }, lamp,
      h('div', { class: 'zf-ht' }, h('h2', {}, T('Situaciones anormales', 'Abnormal situations')), st),
      h('div', { class: 'zf-acts' },
        key(T('Arreglar todo', 'Fix everything'), 'fix', 'ok', () => bulk((v) => (v !== 0 && v !== 2 ? 0 : null))),
        key(T('Aleatorio en todos', 'Random on all'), 'ron', 'dice', () => bulk((v) => (v !== 2 ? 2 : null))),
        key(T('Quitar aleatorio', 'Remove random'), 'roff', 'nodice', () => bulk((v) => (v === 2 ? 0 : null)))));

    // Lista de sistemas, siempre a la vista.
    const main = h('div', { class: 'zf-main' });
    const rail = h('nav', { class: 'zf-rail', 'aria-label': T('Sistemas', 'Systems') });
    const tabs = [{ id: 'ov', icon: 'ov', es: 'Vista general', en: 'Overview' }, ...DIVS].map((d) => {
      const bg = badges();
      const b = h('button', { type: 'button', class: 'zf-rt', onClick: () => { cur = d.id; renderMain(); paintAll(); } },
        html('span', 'zf-ri', ico(d.icon) + (d.n ? `<small>${d.n}</small>` : '')), h('span', { class: 'zf-rn' }, T(d.es, d.en)), bg.el);
      rail.append(b);
      return { d, b, bg };
    });
    root.append(bar, h('div', { class: 'zf-shell' }, rail, main));

    function renderMain() {
      clear(main); paintMain = null;
      if (cur === 'ov') overview(main, (id) => { cur = id; renderMain(); paintAll(); }); else division(main, DIVS.find((d) => d.id === cur));
    }

    paintAll = () => {
      const t = tally(allItems()), w = worst(t);
      nFail.textContent = String(t.f || t.w || t.r); bar.dataset.on = w;
      const parts = [];
      if (t.f) parts.push(h('b', { class: 'f' }, plural(t.f, 'fallo activo', 'fallos activos', 'active failure', 'active failures')));
      else if (t.w || t.r) parts.push(h('b', {}, T('Sin fallos activos', 'No active failures')));
      else parts.push(h('b', {}, T('Todo en orden', 'All systems normal')));
      if (t.w) parts.push(h('span', { class: 'w' }, plural(t.w, 'programado', 'programados', 'scheduled', 'scheduled')));
      if (t.r) parts.push(h('span', { class: 'r' }, `${t.r} ${T('en aleatorio', 'on random')}`));
      st.replaceChildren(...parts);
      tabs.forEach(({ d, b, bg }) => {
        const k = d.id === 'ov' ? t : divTally(d);
        bg.set(k); b.dataset.k = worst(k);
        if (d.id === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      paintMain?.();
    };

    // Vista general: el avión con un botón por sistema y la lista de lo que está fallando.
    function overview(host, go) {
      const stage = h('div', { class: 'zf-stage ov' });
      const rowY = (row) => 44 + row * 83;
      stage.innerHTML = `<svg viewBox="0 0 900 420" aria-hidden="true">${HUB_ART}${HUB.map(([id, side, row, [tx, ty]]) => `<line class="zf-hl" data-d="${id}" x1="${side === 'l' ? 246 : 654}" y1="${rowY(row)}" x2="${tx}" y2="${ty}"/><circle class="zf-tg" data-d="${id}" cx="${tx}" cy="${ty}" r="7"/>`).join('')}</svg>`;
      const pins = HUB.map(([id, side, row]) => {
        const d = DIVS.find((x) => x.id === id), bg = badges();
        const b = h('button', { type: 'button', class: `zf-pin ${side}`, style: { top: `${rowY(row) / 4.2}%` }, onClick: () => go(id) },
          html('span', 'zf-ri', ico(d.icon) + (d.n ? `<small>${d.n}</small>` : '')), h('span', { class: 'zf-rn' }, T(d.es, d.en)), bg.el);
        const mark = (on) => stage.querySelectorAll(`[data-d="${id}"]`).forEach((e) => e.classList.toggle('hl', on));
        b.addEventListener('mouseenter', () => mark(true)); b.addEventListener('mouseleave', () => mark(false)); b.addEventListener('focus', () => mark(true)); b.addEventListener('blur', () => mark(false));
        stage.append(b);
        return { d, b, bg };
      });
      const act = h('section', { class: 'zf-act' });
      host.append(stage, act);
      let sig = null;
      paintMain = () => {
        pins.forEach(({ d, b, bg }) => { const t = divTally(d), k = worst(t); bg.set(t); b.dataset.k = k; stage.querySelectorAll(`[data-d="${d.id}"]`).forEach((e) => { e.dataset.s = k; }); });
        stage.dataset.hot = worst(tally(allItems()));
        const on = []; every((c, it) => { const v = val(c, it); if (v !== 0) on.push({ c, it, v }); });
        const s = on.map(({ c, it, v }) => `${c.id}:${it.i}=${v}`).join(',');
        if (s === sig) return; sig = s;
        clear(act);
        if (!on.length) { act.append(html('div', 'zf-none', ico('ok') + `<b>${esc(T('Todo funciona', 'Everything works'))}</b><span>${esc(T('Toca una zona del avión o elige un sistema para provocar un fallo.', 'Tap a part of the aircraft or pick a system to cause a failure.'))}</span>`)); return; }
        const row = ({ c, it, v }) => {
          const d = OWNER.get(`${c.id}:${it.i}`);
          return h('div', { class: 'zf-ar', dataset: { s: stateOf(it, v) } }, h('i', { class: 'zf-dot' }),
            h('div', { class: 'zf-an' }, h('b', {}, T(it.es, it.en)), h('small', {}, `${d ? T(d.es, d.en) : ''}${d ? ' — ' : ''}${stateText(it, v)}`)),
            h('button', { type: 'button', class: 'zf-fixit', onClick: () => put(c, it.i, 0) }, T('Arreglar', 'Fix')));
        };
        const group = (cls, title, list, chips) => {
          if (!list.length) return;
          act.append(h('h3', { class: `zf-ah ${cls}` }, title, h('i', { class: `zf-rc ${cls} on` }, String(list.length))));
          if (!chips) { list.forEach((x) => act.append(row(x))); return; }
          // Los aleatorios pueden ser muchos: se muestran como etiquetas pequeñas que se quitan con un toque.
          const box = h('div', { class: 'zf-chips' });
          list.slice(0, 30).forEach(({ c, it }) => box.append(h('button', { type: 'button', class: 'zf-rchip', title: T('Quitar aleatorio', 'Remove random'), onClick: () => put(c, it.i, 0) }, T(it.es, it.en), html('i', '', ico('close')))));
          if (list.length > 30) box.append(h('span', { class: 'zf-more' }, `+${list.length - 30} ${T('más', 'more')}`));
          act.append(box);
        };
        group('f', T('Fallando ahora', 'Failing now'), on.filter((x) => x.v === 1));
        group('w', T('Programados', 'Scheduled'), on.filter((x) => x.v >= 3));
        group('r', T('En aleatorio', 'On random'), on.filter((x) => x.v === 2), true);
      };
    }

    // Un sistema: el esquema animado con sus puntos y, debajo, un panel grande por fallo.
    function division(host, d) {
      const nodes = mine(d);
      const vb = d.vb || [0, 0, 900, 460];
      const stage = h('div', { class: 'zf-stage', dataset: { d: d.id } });
      stage.style.setProperty('--ar', (vb[2] / vb[3]).toFixed(3));
      const links = (d.links || []).map(([a, b]) => { const A = d.nodes.find((n) => n[0] === a), B = d.nodes.find((n) => n[0] === b); return A && B ? `<line class="zf-l" x1="${A[1]}" y1="${A[2]}" x2="${B[1]}" y2="${B[2]}"/>` : ''; }).join('');
      const marks = nodes.map(({ k, x, y, o, m }) => {
        const nm = esc(T(m.it.es, m.it.en)), tag = SHORT[k] && o.tag ? `<text class="mk-tag" x="${o.tag[0] - o.a[0]}" y="${o.tag[1] - o.a[1]}">${SHORT[k]}</text>` : '';
        if (d.diagram) return `<g class="zf-mk node" data-k="${k}" transform="translate(${x} ${y})" tabindex="0" role="button" aria-label="${nm}"><rect class="mk-pill" x="-62" y="-18" width="124" height="36" rx="11"/><text class="mk-pt" dy=".35em">${SHORT[k] || nm}</text></g>`;
        if (!o.a) return '';
        return `<g class="zf-mk" data-k="${k}" transform="translate(${o.a[0]} ${o.a[1]})" tabindex="0" role="button" aria-label="${nm}"><circle class="mk-halo" r="17"/><circle class="mk-dot" r="8"/>${tag}</g>`;
      }).join('');
      stage.innerHTML = `<svg viewBox="${vb.join(' ')}">${d.art(T)}${links}${marks}</svg>`;
      const tip = h('div', { class: 'zf-tip' }); stage.append(tip);
      const cards = new Map(), order = [...nodes].sort((a, b) => (b.m.it.sel ? 1 : 0) - (a.m.it.sel ? 1 : 0));
      const grid = h('div', { class: 'zf-grid' });
      order.forEach(({ k, m }) => { const cd = card(m.c, m.it, k); cards.set(k, cd); grid.append(cd.el); });
      const cnt = badges();
      host.append(h('div', { class: 'zf-sh' }, h('h2', {}, T(d.es, d.en)), h('small', {}, T(...d.sub)), cnt.el), stage, grid);
      const fxAll = new Set(nodes.map((n) => n.o.fx).filter(Boolean));
      const showTip = (g) => { const r = g.getBoundingClientRect(), s = stage.getBoundingClientRect(); tip.textContent = g.getAttribute('aria-label'); tip.style.left = `${r.left - s.left + r.width / 2}px`; tip.style.top = `${r.top - s.top + (g.classList.contains('node') ? 0 : r.height / 2 - 10)}px`; tip.classList.add('on'); };
      const marker = new Map();
      stage.querySelectorAll('.zf-mk').forEach((g) => {
        const k = g.dataset.k; marker.set(k, g);
        g.addEventListener('mouseenter', () => showTip(g)); g.addEventListener('mouseleave', () => tip.classList.remove('on'));
        g.addEventListener('focus', () => showTip(g)); g.addEventListener('blur', () => tip.classList.remove('on'));
        const pick = () => { showTip(g); const cd = cards.get(k)?.el; if (!cd) return; cd.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); cd.classList.remove('ping'); void cd.offsetWidth; cd.classList.add('ping'); };
        g.addEventListener('click', pick); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      });
      cards.forEach(({ el }, k) => { const on = (v) => marker.get(k)?.classList.toggle('hl', v); el.addEventListener('mouseenter', () => on(true)); el.addEventListener('mouseleave', () => on(false)); el.addEventListener('focusin', () => on(true)); el.addEventListener('focusout', () => on(false)); });
      paintMain = () => {
        // Los efectos del dibujo (fuego, fugas…) solo se encienden con un fallo de verdad; el aleatorio y lo programado aún no han pasado.
        const fx = new Set(), list = [];
        nodes.forEach(({ k, m, o }) => { const v = val(m.c, m.it); cards.get(k).upd(v); const g = marker.get(k); if (g) g.dataset.s = stateOf(m.it, v); list.push([m.c, m.it]); if (v === 1 && o.fx) fx.add(o.fx); });
        fxAll.forEach((f) => stage.classList.toggle(`fx-${f}`, fx.has(f)));
        const t = tally(list); stage.dataset.hot = worst(t); cnt.set(t);
      };
    }

    renderMain(); paintAll();
  }

  connect();
  root.cleanup = () => { dead = true; off?.(); sock?.close(); };
  return root;
}
