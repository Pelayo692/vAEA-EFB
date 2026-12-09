// App «Zibo»: herramientas del Zibo 737-800 dentro del simulador. Hoy tiene Ground; la MCDU y el ACARS irán como secciones nuevas.
import { h, clear } from '../util.js';
import { buildGround } from './ground.js';

const SECTIONS = [['ground', 'Ground', (flight) => buildGround(flight)]];
let sel = 'ground';

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);
  let current = null;

  function render() {
    if (current?.cleanup) current.cleanup();
    clear(view);
    const nav = h('nav', { class: 'fl-tabs', role: 'tablist', 'aria-label': 'Zibo' },
      ...SECTIONS.map(([id, label]) => h('button', { type: 'button', role: 'tab', dataset: { id }, 'aria-selected': String(id === sel), onClick: () => { sel = id; render(); } }, label)));
    const sec = SECTIONS.find(([id]) => id === sel) || SECTIONS[0];
    current = sec[2](store.get().flight);
    view.append(nav, current);
  }

  render();
  const off = store.subscribe((_s, keys) => { if (keys.includes('flight')) render(); });
  return () => { off(); if (current?.cleanup) current.cleanup(); };
}
