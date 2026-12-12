import { tr } from '../i18n.js';
import { h, icon, clear, toast } from '../util.js';
import { panel, empty, selectInput, loading, confirmDialog } from '../ui.js';
import { flightKey } from '../store.js';
import { getSign } from '../signature.js';
import { openBriefing } from './flight.js';

let DATA = null;
async function lists() {
  if (DATA) return DATA;
  for (let i = 0; i < 2 && !DATA?.length; i++) {
    try { DATA = (await (await fetch('data/checklists.json', { cache: 'no-store' })).json()).lists || []; } catch { DATA = []; }
  }
  return DATA;
}

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view stack' }, loading());
  root.append(view);
  let alive = true;

  lists().then((all) => {
    if (!alive) return;
    clear(view);
    if (!all.length) { view.append(panel('', empty('No se pudieron cargar las checklists', 'Falta el archivo data/checklists.json.'))); return; }
    const { flight } = store.get();
    const type = flight?.aircraft?.type;
    const auto = all.find((l) => type && l.types.includes(type)) || all[0];
    const st = { list: auto, phase: 0 };
    const key = () => flightKey(store.get().flight);

    const done = () => (store.get().checklist[key()]?.[st.list.id]) || {};
    const isOn = (pid, i) => !!done()[`${pid}:${i}`];
    const setOn = (pid, i, on) => {
      const cl = structuredClone(store.get().checklist);
      cl[key()] ??= {}; cl[key()][st.list.id] ??= {};
      if (on) cl[key()][st.list.id][`${pid}:${i}`] = true; else delete cl[key()][st.list.id][`${pid}:${i}`];
      store.set({ checklist: cl });
    };
    const setAll = (p, on) => {
      const cl = structuredClone(store.get().checklist);
      cl[key()] ??= {}; cl[key()][st.list.id] ??= {};
      p.items.forEach((_, i) => { if (on) cl[key()][st.list.id][`${p.id}:${i}`] = true; else delete cl[key()][st.list.id][`${p.id}:${i}`]; });
      store.set({ checklist: cl });
    };
    const phaseCount = (p) => p.items.filter((_, i) => isOn(p.id, i)).length;

    const host = h('div', {});
    function draw() {
      clear(host);
      { const f = store.get().flight, sg = f?.ofp ? getSign(f) : null;
        if (f?.ofp) host.append(sg ? h('div', { class: 'fl-signbar ok' }, `Briefing firmado por ${sg.name || 'el comandante'}`) : h('a', { class: 'fl-signbar pend', href: '#/vuelo', onClick: () => openBriefing() }, 'El briefing de este vuelo está sin firmar. Fírmalo en Vuelo › Briefing antes de empezar las listas.')); }
      const L = st.list, P = L.phases[st.phase];
      const total = P.items.length, n = phaseCount(P);
      const complete = n === total;

      const sel = selectInput(all.map((l) => [l.id, l.name]), L.id, (e) => { st.list = all.find((x) => x.id === e.target.value); st.phase = 0; draw(); });
      const phases = h('div', { class: 'phase-list' }, L.phases.map((p, i) => {
        const c = phaseCount(p), full = c === p.items.length;
        return h('button', { class: `phase-btn${full ? ' done' : ''}`, type: 'button', 'aria-current': String(i === st.phase), onClick: () => { st.phase = i; draw(); } }, h('span', {}, p.name, p.optional ? h('em', { class: 'opt-tag' }, 'Opcional') : null), h('small', {}, full ? '✓' : `${c}/${p.items.length}`));
      }));

      const items = P.items.map((raw, i) => {
        const [c, r] = raw.split('|');
        const on = isOn(P.id, i);
        const el = h('button', { class: 'cl-item', type: 'button', role: 'checkbox', 'aria-checked': String(on), onClick: () => {
          const now = el.getAttribute('aria-checked') !== 'true';
          setOn(P.id, i, now); el.setAttribute('aria-checked', String(now));
          const cnt = phaseCount(P);
          prog.textContent = `${cnt} de ${total}`;
          const li = phases.children[st.phase]; li.classList.toggle('done', cnt === total); li.lastChild.textContent = cnt === total ? '✓' : `${cnt}/${total}`;
          nextBtn.classList.toggle('primary', cnt === total);
          if (now && cnt === total) toast(`${P.name}: ${'completada'}`, 'ok');
        } }, h('span', { class: 'box' }, icon('check', 18)), h('span', { class: 'c' }, c), h('span', { class: 'r' }, r || ''));
        return el;
      });

      const prog = h('b', {}, `${n} de ${total}`);
      const nextBtn = h('button', { class: `btn${complete ? ' primary' : ''}`, type: 'button', disabled: st.phase >= L.phases.length - 1, onClick: () => { st.phase++; draw(); } }, 'Siguiente checklist');
      const resetPhase = h('button', { class: 'btn ghost', type: 'button', onClick: () => { setAll(P, false); draw(); } }, 'Reiniciar checklist');
      const resetAll = h('button', { class: 'btn danger', type: 'button', onClick: async () => {
        if (!(await confirmDialog({ title: '¿Reiniciar todas las checklists?', text: 'Se desmarcarán todos los elementos de este vuelo. No se puede deshacer.', confirm: 'Sí, reiniciar', danger: true }))) return;
        const cl = structuredClone(store.get().checklist); delete cl[key()];
        store.set({ checklist: cl }); st.phase = 0; draw(); toast(tr('Todas las checklists reiniciadas'), 'ok');
      } }, 'Reiniciar todas las checklists');
      const markNext = h('button', { class: 'btn', type: 'button', disabled: complete, onClick: () => {
        const i = P.items.findIndex((_, k) => !isOn(P.id, k));
        if (i < 0) return;
        setOn(P.id, i, true); draw();
        if (phaseCount(P) === total) toast(`${P.name}: ${'completada'}`, 'ok');
      } }, 'Marcar siguiente');
      const markAll = h('button', { class: 'btn', type: 'button', disabled: complete, onClick: () => { setAll(P, true); draw(); toast(`${P.name}: ${'completada'}`, 'ok'); } }, 'Marcar todo');

      host.append(h('div', { class: 'stack' },
        h('div', { class: 'row between' }, h('div', { style: { minWidth: '240px', flex: '0 1 340px' } }, sel), h('div', { class: 'row' }, h('span', { class: 'muted' }, flight ? `${flight.callsign || ''} ${flight.dep.icao || ''}→${flight.arr.icao || ''}` : 'Sin vuelo: el progreso se guarda igualmente'), resetAll)),
        h('div', { class: 'cl-layout' },
          panel('Checklists', phases, { flush: true }),
          panel(P.optional ? `${P.name} (opcional)` : P.name, h('div', {}, items), { flush: true, actions: [h('span', { class: 'muted' }, prog), resetPhase, markNext, markAll, nextBtn] })),));
    }
    draw();
    view.append(host);
  });

  return () => { alive = false; };
}
