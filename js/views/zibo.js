// App «Zibo»: herramientas del Zibo 737-800 dentro del simulador. Hoy tiene Ground; la MCDU y el ACARS irán como secciones nuevas.
import { h, clear, icon } from '../util.js';
import { lang } from '../i18n.js';
import { getSign } from '../signature.js';
import { openBriefing } from './flight.js';
import { buildGround } from './ground.js';
import { buildXpExplorer } from './xpexplorer.js';

const T = (es, en) => (lang === 'en' ? en : es);

// Ground necesita un vuelo con el briefing firmado (cuarto valor); el explorador de X-Plane no.
const DEV_TOOLS = false;   // el explorador de X-Plane es una herramienta de pruebas: oculto de momento (ponlo en true para volver a verlo)
const SECTIONS = [['ground', 'Ground', (flight) => buildGround(flight), true], ...(DEV_TOOLS ? [['xplane', 'X-Plane', () => buildXpExplorer(), false]] : [])];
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
    const f = store.get().flight;
    const locked = !f?.ofp || !getSign(f), sec = SECTIONS.find(([id]) => id === sel) || SECTIONS[0];
    const nav = SECTIONS.length > 1 ? h('nav', { class: 'fl-tabs', role: 'tablist', 'aria-label': 'Zibo' },
      ...SECTIONS.map(([id, label]) => h('button', { type: 'button', role: 'tab', dataset: { id }, 'aria-selected': String(id === sec[0]), onClick: () => { sel = id; render(); } }, label))) : null;
    if (locked && sec[3]) {
      view.append(...[nav, h('section', { class: 'panel zb-lock' }, h('div', { class: 'panel-b stack' },
        h('div', { class: 'zb-lock-ico' }, icon('check', 30)),
        h('h2', {}, T('Firma el briefing para usar Ground', 'Sign the briefing to use Ground')),
        h('p', { class: 'muted' }, f?.ofp
          ? T('El briefing de este vuelo está sin firmar. Fírmalo y esta sección se abre sola.', 'This flight\'s briefing is not signed yet. Sign it and this section opens by itself.')
          : T('Necesitas un vuelo con su plan de SimBrief. Cárgalo, firma el briefing y vuelve aquí.', 'You need a flight with its SimBrief plan. Load it, sign the briefing and come back.')),
        h('a', { class: 'btn primary', href: '#/vuelo', onClick: () => openBriefing() }, T('Ir al briefing', 'Go to the briefing'))))].filter(Boolean));
      return;
    }
    current = sec[2](store.get().flight);
    view.append(...[nav, current].filter(Boolean));
  }

  render();
  const off = store.subscribe((_s, keys) => { if (keys.includes('flight') || keys.includes('signs')) render(); });
  return () => { off(); if (current?.cleanup) current.cleanup(); };
}
