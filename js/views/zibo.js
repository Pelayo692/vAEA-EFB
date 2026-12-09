// App «Zibo»: herramientas del Zibo 737-800 dentro del simulador. Hoy tiene Ground; la MCDU y el ACARS irán como secciones nuevas.
import { h, clear, icon } from '../util.js';
import { lang } from '../i18n.js';
import { getSign } from '../signature.js';
import { openBriefing } from './flight.js';
import { buildGround } from './ground.js';

const T = (es, en) => (lang === 'en' ? en : es);

const SECTIONS = [['ground', 'Ground', (flight) => buildGround(flight)]];
let sel = 'ground';

export function mount(root, ctx) {
  const { store } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);
  let current = null;

  function render() {
    if (current?.cleanup) current.cleanup();
    current = null;
    clear(view);
    // La app solo se usa con el briefing del vuelo firmado
    const f = store.get().flight;
    if (!f?.ofp || !getSign(f)) {
      view.append(h('section', { class: 'panel zb-lock' }, h('div', { class: 'panel-b stack' },
        h('div', { class: 'zb-lock-ico' }, icon('check', 30)),
        h('h2', {}, T('Firma el briefing para usar Zibo', 'Sign the briefing to use Zibo')),
        h('p', { class: 'muted' }, f?.ofp
          ? T('El briefing de este vuelo está sin firmar. Fírmalo y esta app se abre sola.', 'This flight\'s briefing is not signed yet. Sign it and this app opens by itself.')
          : T('Necesitas un vuelo con su plan de SimBrief. Cárgalo, firma el briefing y vuelve aquí.', 'You need a flight with its SimBrief plan. Load it, sign the briefing and come back.')),
        h('a', { class: 'btn primary', href: '#/vuelo', onClick: () => openBriefing() }, T('Ir al briefing', 'Go to the briefing')))));
      return;
    }
    const nav = h('nav', { class: 'fl-tabs', role: 'tablist', 'aria-label': 'Zibo' },
      ...SECTIONS.map(([id, label]) => h('button', { type: 'button', role: 'tab', dataset: { id }, 'aria-selected': String(id === sel), onClick: () => { sel = id; render(); } }, label)));
    const sec = SECTIONS.find(([id]) => id === sel) || SECTIONS[0];
    current = sec[2](store.get().flight);
    view.append(nav, current);
  }

  render();
  const off = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('signs')) render(); });
  return () => { off(); if (current?.cleanup) current.cleanup(); };
}
