// Fallos del Zibo: pon cada fallo en OK, fallo o aleatorio desde aquí. Cada fallo es una posición de una lista de X-Plane
// (laminar/B738/failure/...): 0 = OK, 1 = fallo (o fuga), 2 = aleatorio.
import { h, clear, toast } from '../util.js';
import { lang } from '../i18n.js';
import { xpInfo, xpList, xpSocket } from '../xpapi.js';

const T = (es, en) => (lang === 'en' ? en : es);
const FAIL = ['Fallo', 'Fail'], LEAK = ['Fuga', 'Leak'];

// Cada categoría es una lista del Zibo; «i» es la posición de la lista. Solo están las que ya se han comprobado en el simulador.
export const CATS = [
  { id: 'hyd', es: 'Hidráulico', en: 'Hydraulic', ref: 'laminar/B738/failure/hydraulic', groups: [
    { es: 'Sistemas averiados', en: 'Malfunction systems', items: [
      { i: 0, es: 'Sistema A', en: 'System A', bad: FAIL }, { i: 1, es: 'Sistema B', en: 'System B', bad: FAIL }, { i: 2, es: 'Sistema Standby', en: 'System Standby', bad: FAIL }] },
    { es: 'Fuga de fluido', en: 'Leak fluid', items: [
      { i: 3, es: 'Sistema A', en: 'System A', bad: LEAK }, { i: 4, es: 'Sistema B', en: 'System B', bad: LEAK }] },
  ] },
];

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
    const id = ids.get(cat.id);
    const nav = CATS.length > 1 ? h('nav', { class: 'fl-tabs', role: 'tablist' }, ...CATS.map((c) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(c === cat), onClick: () => { cat = c; draw(); } }, T(c.es, c.en)))) : null;
    const rows = [];
    const body = h('div', { class: 'stack' });
    for (const g of cat.groups) {
      const box = h('div', { class: 'panel' }, h('div', { class: 'panel-b stack' }, h('h3', {}, T(g.es, g.en))));
      for (const it of g.items) {
        const opts = [[0, T('OK', 'OK')], [1, T(...it.bad)], [2, T('Aleatorio', 'Random')]];
        const btns = opts.map(([v, label]) => h('button', { type: 'button', class: `zf-b v${v}`, onClick: () => put(cat, it.i, v) }, label));
        rows.push({ it, btns });
        box.firstChild.append(h('div', { class: 'zf-row' }, h('span', { class: 'zf-n' }, T(it.es, it.en)), h('div', { class: 'zf-seg', role: 'group', 'aria-label': T(it.es, it.en) }, ...btns)));
      }
      body.append(box);
    }
    const paint = () => { const arr = vals.get(id); rows.forEach(({ it, btns }) => { const cur = Array.isArray(arr) ? Number(arr[it.i]) || 0 : -1; btns.forEach((b, k) => { b.classList.toggle('on', cur === k); b.setAttribute('aria-pressed', String(cur === k)); }); }); };
    paints.set(id, paint); paint();
    const allOk = h('button', { type: 'button', class: 'btn', onClick: async () => { for (const g of cat.groups) for (const it of g.items) if (Number((vals.get(id) || [])[it.i]) !== 0) await put(cat, it.i, 0); } }, T('Poner todo en OK', 'Set everything to OK'));
    root.append(...(nav ? [nav] : []), body, allOk);
  }

  connect();
  root.cleanup = () => { dead = true; off?.(); sock?.close(); };
  return root;
}
