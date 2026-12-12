// Brillo de la pantalla de la EFB: una capa negra translúcida encima de todo (no intercepta clics).
// Un único menú (−, barra, +) que abre cualquier botón de brillo (cabecera o pantalla de inicio).
import { h, icon } from './util.js';
import { store } from './store.js';
import { lang } from './i18n.js';

const T = (es, en) => (lang === 'en' ? en : es);
const level = () => Math.min(100, Math.max(20, Number(store.get().settings.brightness) || 100));
let pop = null, range = null, val = null;

export function applyBrightness() {
  let d = document.getElementById('dim-layer');
  if (!d) { d = document.createElement('div'); d.id = 'dim-layer'; document.body.append(d); }
  d.style.opacity = String(((100 - level()) / 100) * 0.92);
  if (range) { range.value = level(); val.textContent = `${level()}%`; }
}

const setLevel = (v) => { store.setSettings({ brightness: Math.min(100, Math.max(20, Math.round(v))) }); applyBrightness(); };

function ensurePop() {
  if (pop) return pop;
  val = h('b', { class: 'bright-val' });
  range = h('input', { type: 'range', min: 20, max: 100, step: 5, 'aria-label': T('Brillo', 'Brightness'), onInput: () => setLevel(+range.value) });
  pop = h('div', { class: 'bright-pop', hidden: true },
    h('button', { class: 'btn small', type: 'button', 'aria-label': T('Menos brillo', 'Less brightness'), onClick: () => setLevel(level() - 10) }, '−'),
    range,
    h('button', { class: 'btn small', type: 'button', 'aria-label': T('Más brillo', 'More brightness'), onClick: () => setLevel(level() + 10) }, '+'),
    val);
  document.body.append(pop);
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest?.('.bright-btn')) pop.hidden = true; });
  applyBrightness();
  return pop;
}

export function brightnessButton(extra = '') {
  return h('button', { class: `btn icon ghost small bright-btn ${extra}`.trim(), type: 'button', 'aria-label': T('Brillo de la pantalla', 'Screen brightness'), title: T('Brillo', 'Brightness'),
    onClick: () => { const p = ensurePop(); p.hidden = !p.hidden; } }, icon('dim', 20));
}
