// Explorador de X-Plane: busca cualquier dataref o comando del avión cargado, mira su valor en vivo, cámbialo,
// ejecuta comandos y averigua qué datarefs toca una función comparando dos fotos (por ejemplo, un ajuste del iPad del Zibo).
import { h, clear, toast } from '../util.js';
import { lang } from '../i18n.js';
import { xpInfo, xpList, xpSocket, xpSnapshot, fmtVal, parseVal } from '../xpapi.js';

const T = (es, en) => (lang === 'en' ? en : es);
const MAXROWS = 120;
const ZIBO = 'laminar/B738/';

export function buildXpExplorer() {
  const root = h('div', { class: 'xp' });
  let sock = null, off = null, dead = false;
  const data = { datarefs: [], commands: [], byId: new Map() };
  const vals = new Map();                    // id → valor visible
  let tab = 'datarefs', shown = [];          // filas que se ven ahora
  const st = { q: { datarefs: '', commands: '' }, snapA: null, noise: new Set(), diff: null, zibo: true, busy: '' };

  const head = h('div', { class: 'panel' }, h('div', { class: 'panel-b stack' }));
  const body = h('div', { class: 'stack' });
  root.append(head, body);
  const headB = head.firstChild;

  const match = (name, q) => { const n = name.toLowerCase(); return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => n.includes(w)); };

  async function connect() {
    clear(headB);
    headB.append(h('div', { class: 'muted' }, T('Conectando con X-Plane…', 'Connecting to X-Plane…')));
    try {
      const info = await xpInfo();
      if (!info.datarefs) throw new Error('empty');
      [data.datarefs, data.commands] = await Promise.all([xpList('datarefs'), xpList('commands').catch(() => [])]);
      data.datarefs.sort((a, b) => a.name.localeCompare(b.name)); data.commands.sort((a, b) => a.name.localeCompare(b.name));
      data.byId = new Map(data.datarefs.map((d) => [d.id, d]));
      sock = xpSocket(); await sock.ready;
      sock.onclose = () => { if (!dead) { sock = null; fail(T('Se ha cortado la conexión con X-Plane.', 'The connection to X-Plane was lost.')); } };
      off = sock.onValues(onValues);
      const zibo = data.datarefs.filter((d) => d.name.startsWith(ZIBO)).length;
      clear(headB);
      headB.append(h('div', { class: 'xp-status ok' }, h('i'), h('b', {}, `X-Plane ${info.version}`), h('span', {}, `${data.datarefs.length.toLocaleString(lang === 'en' ? 'en' : 'es')} datarefs · ${data.commands.length.toLocaleString(lang === 'en' ? 'en' : 'es')} ${T('comandos', 'commands')} · ${zibo} Zibo`)));
      renderTabs();
    } catch (e) { fail(String(e?.message || '')); }
  }
  function fail(why) {
    clear(headB); clear(body);
    headB.append(h('div', { class: 'xp-status bad' }, h('i'), h('b', {}, T('Sin conexión con X-Plane', 'Not connected to X-Plane'))),
      h('p', { class: 'muted' }, T('X-Plane tiene que estar abierto, con un avión cargado, en este mismo ordenador. Si se ha cerrado la conexión, vuelve a intentarlo.', 'X-Plane must be running with an aircraft loaded, on this same computer. If the connection was lost, try again.')),
      why ? h('small', { class: 'muted' }, why) : null,
      h('button', { type: 'button', class: 'btn primary', onClick: connect }, T('Reintentar', 'Retry')));
  }

  function renderTabs() {
    clear(body);
    const nav = h('nav', { class: 'fl-tabs', role: 'tablist' }, ...[['datarefs', 'Datarefs'], ['commands', T('Comandos', 'Commands')], ['diff', T('Qué cambia', 'What changes')]].map(([id, label]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tab), onClick: () => { tab = id; renderTabs(); } }, label)));
    body.append(nav);
    if (tab === 'diff') body.append(diffPanel()); else body.append(listPanel(tab));
  }

  // ───── Datarefs y comandos ─────
  function listPanel(kind) {
    const box = h('div', { class: 'panel' }), b = h('div', { class: 'panel-b stack' });
    const input = h('input', { class: 'input', type: 'search', placeholder: kind === 'datarefs' ? T('Busca un dataref, por ejemplo laminar/B738/tab', 'Search a dataref, for example laminar/B738/tab') : T('Busca un comando', 'Search a command'), value: st.q[kind], autocomplete: 'off', spellcheck: 'false' });
    const list = h('div', { class: 'xp-list' }), info = h('small', { class: 'muted' });
    const paint = () => {
      st.q[kind] = input.value;
      const src = kind === 'datarefs' ? data.datarefs : data.commands;
      const q = input.value.trim();
      const found = q ? src.filter((d) => match(d.name, q)) : [];
      shown = found.slice(0, MAXROWS);
      clear(list);
      info.textContent = !q ? T('Escribe para buscar.', 'Type to search.') : found.length > MAXROWS ? T(`${found.length} resultados; se ven ${MAXROWS}. Afina la búsqueda.`, `${found.length} results; showing ${MAXROWS}. Narrow the search.`) : T(`${found.length} resultados.`, `${found.length} results.`);
      if (kind === 'datarefs') { listen(shown.map((d) => d.id)); shown.forEach((d) => list.append(drRow(d))); }
      else shown.forEach((c) => list.append(h('div', { class: 'xp-row' }, h('div', { class: 'xp-n' }, h('code', {}, c.name), c.description ? h('small', {}, c.description) : null),
        h('button', { type: 'button', class: 'btn sm', onClick: () => runCmd(c) }, T('Ejecutar', 'Run')))));
    };
    let tmr = 0;
    input.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(paint, 180); });
    b.append(input, info, list); box.append(b);
    queueMicrotask(paint);
    return box;
  }

  let subIds = [];
  function listen(ids) {
    if (!sock) return;
    const old = subIds; subIds = ids;
    (old.length ? sock.unsubscribe(old) : Promise.resolve()).catch(() => {}).then(() => ids.length && sock?.subscribe(ids)).catch(() => {});
  }
  const cells = new Map(), grids = new Map();
  function onValues(d) {
    for (const [k, v] of Object.entries(d)) { const id = Number(k); vals.set(id, v); const c = cells.get(id); if (c && document.activeElement !== c) c.value = fmtVal(v, data.byId.get(id)?.value_type); const g = grids.get(id); if (g) g(v); }
  }
  // Cuadrícula de elementos de una lista: pulsa un número para pasarlo de 0 a 1 y al revés.
  function elemGrid(d) {
    const wrap = h('div', { class: 'xp-elems' });
    const btns = [];
    const paint = (arr) => {
      const a = Array.isArray(arr) ? arr : [];
      if (!btns.length) a.forEach((_, i) => { const bt = h('button', { type: 'button', class: 'xp-el', title: `${d.name}[${i}]`, onClick: () => flip(i) }, h('b', {}, String(i)), h('span', {}, '0')); btns.push(bt); wrap.append(bt); });
      a.forEach((v, i) => { const bt = btns[i]; if (!bt) return; bt.lastChild.textContent = fmtVal(v, 'float'); bt.classList.toggle('on', Number(v) !== 0); });
    };
    const flip = async (i) => {
      const cur = vals.get(d.id); if (!Array.isArray(cur)) return;
      const nv = Number(cur[i]) === 0 ? 1 : 0;
      try { await sock.set(d.id, nv, i); }
      catch (e) { try { const arr = cur.slice(); arr[i] = nv; await sock.set(d.id, arr); } catch (e2) { toast(String(e2.message || e2), 'error'); } }
    };
    grids.set(d.id, paint); paint(vals.get(d.id));
    return wrap;
  }
  function drRow(d) {
    const ro = d.value_type === 'data';
    const inp = h('input', { class: 'input xp-val', type: 'text', value: fmtVal(vals.get(d.id), d.value_type), readOnly: ro, spellcheck: 'false', 'aria-label': d.name });
    cells.set(d.id, inp);
    const send = async () => {
      const v = parseVal(inp.value, d.value_type);
      if (v === null) { toast(T('Ese valor no es válido para este dataref.', 'That value is not valid for this dataref.'), 'error'); return; }
      try { await sock.set(d.id, v); inp.classList.add('sent'); setTimeout(() => inp.classList.remove('sent'), 700); }
      catch (e) { toast(/readonly/i.test(String(e.message)) ? T('No se puede escribir: es un dato de lectura.', 'It cannot be written: it is read-only.') : String(e.message), 'error'); }
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    const row = h('div', { class: 'xp-row' }, h('div', { class: 'xp-n' }, h('code', {}, d.name), h('small', {}, d.value_type)), inp);
    if (!/array/.test(d.value_type)) return row;
    const item = h('div', { class: 'xp-item' }, row);
    row.firstChild.append(h('button', { type: 'button', class: 'btn sm', onClick: (e) => {
      const open = item.querySelector('.xp-elems');
      if (open) { open.remove(); grids.delete(d.id); e.currentTarget.textContent = T('Ver elementos', 'Show elements'); }
      else { item.append(elemGrid(d)); e.currentTarget.textContent = T('Ocultar elementos', 'Hide elements'); }
    } }, T('Ver elementos', 'Show elements')));
    return item;
  }
  async function runCmd(c) {
    try { await sock.run(c.id); toast(T(`Ejecutado: ${c.name}`, `Done: ${c.name}`), 'ok'); } catch (e) { toast(String(e.message), 'error'); }
  }

  // ───── Qué cambia: dos fotos y su diferencia ─────
  const ids = () => (st.zibo ? data.datarefs.filter((d) => d.name.startsWith(ZIBO)) : data.datarefs).map((d) => d.id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  async function shot(fn, label) {
    if (!sock || st.busy) return;
    st.busy = label; renderTabs();
    try { await fn(); } catch (e) { toast(String(e.message || e), 'error'); }
    st.busy = ''; renderTabs();
  }
  const takeNoise = () => shot(async () => {
    const a = await xpSnapshot(sock, ids()); await new Promise((r) => setTimeout(r, 1500)); const b = await xpSnapshot(sock, ids());
    for (const [id, v] of a) if (!same(v, b.get(id))) st.noise.add(id);
    toast(T(`Ruido medido: ${st.noise.size} datarefs, que se ignoran.`, `Noise measured: ${st.noise.size} datarefs, which are ignored.`), 'ok');
  }, 'noise');
  const takeA = () => shot(async () => { st.snapA = await xpSnapshot(sock, ids()); st.diff = null; }, 'a');
  const takeB = () => shot(async () => {
    const b = await xpSnapshot(sock, ids()), out = [];
    for (const [id, v] of st.snapA) if (b.has(id) && !same(v, b.get(id)) && !st.noise.has(id)) out.push({ id, from: v, to: b.get(id) });
    st.diff = out;
  }, 'b');
  function diffPanel() {
    const box = h('div', { class: 'panel' }), b = h('div', { class: 'panel-b stack' });
    const btn = (label, fn, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, disabled: !!st.busy, onClick: fn }, label);
    b.append(h('p', { class: 'muted' }, T('Para saber qué datarefs toca una función: 1) mide el ruido sin tocar nada, 2) haz la foto A, 3) cambia la cosa en el iPad del Zibo, 4) haz la foto B.', 'To find which datarefs a function changes: 1) measure the noise without touching anything, 2) take photo A, 3) change the thing on the Zibo iPad, 4) take photo B.')),
      h('label', { class: 'xp-chk' }, h('input', { type: 'checkbox', checked: st.zibo, onChange: (e) => { st.zibo = e.target.checked; st.snapA = null; st.diff = null; st.noise = new Set(); renderTabs(); } }), T('Solo los datarefs del Zibo (más rápido)', 'Only the Zibo datarefs (faster)')),
      h('div', { class: 'row' }, btn(T('1. Medir ruido', '1. Measure noise'), takeNoise), btn(T('2. Foto A', '2. Photo A'), takeA, 'primary'), btn(T('4. Foto B y comparar', '4. Photo B and compare'), takeB, 'primary')),
      st.busy ? h('div', { class: 'row muted' }, h('span', { class: 'spin' }), T('Leyendo valores… no toques nada hasta que termine.', 'Reading values… do not touch anything until it finishes.')) : null,
      h('small', { class: 'muted' }, `${T('Ruido ignorado', 'Ignored noise')}: ${st.noise.size} · ${T('Foto A', 'Photo A')}: ${st.snapA ? T('hecha', 'taken') : T('sin hacer', 'not taken')}`));
    if (st.diff) {
      b.append(h('h3', {}, st.diff.length ? T(`${st.diff.length} datarefs han cambiado`, `${st.diff.length} datarefs changed`) : T('No ha cambiado ninguno', 'Nothing changed')));
      st.diff.slice(0, 200).forEach((x) => {
        const d = data.byId.get(x.id);
        b.append(h('div', { class: 'xp-row' }, h('div', { class: 'xp-n' }, h('code', {}, d?.name || x.id), h('small', {}, d?.value_type || '')),
          h('div', { class: 'xp-ch' }, h('span', {}, fmtVal(x.from, d?.value_type)), h('b', {}, '→'), h('span', {}, fmtVal(x.to, d?.value_type)))));
      });
      if (st.diff.length) b.append(h('button', { type: 'button', class: 'btn', onClick: () => { navigator.clipboard?.writeText(st.diff.map((x) => `${data.byId.get(x.id)?.name}\t${fmtVal(x.from)}\t${fmtVal(x.to)}`).join('\n')); toast(T('Copiado', 'Copied'), 'ok'); } }, T('Copiar la lista', 'Copy the list')));
    }
    box.append(b); return box;
  }

  connect();
  root.cleanup = () => { dead = true; off?.(); sock?.close(); };
  return root;
}
