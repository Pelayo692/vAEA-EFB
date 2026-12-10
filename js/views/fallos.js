// App «Fallos»: situaciones anormales del Zibo. Un avión visto desde arriba y un esquema por apartado para poner o quitar fallos.
import { h } from '../util.js';
import { buildZiboFailures } from './zibofail.js';

export function mount(root) {
  const view = h('div', { class: 'view stack' });
  const panel = buildZiboFailures();
  view.append(panel);
  root.append(view);
  return () => panel.cleanup?.();
}
