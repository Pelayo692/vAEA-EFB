// Componentes de interfaz reutilizables.
import { h, icon, clear } from './util.js';

export function panel(title, body, { actions = null, flush = false, id = null } = {}) {
  return h('section', { class: 'panel', id },
    title || actions ? h('div', { class: 'panel-h' }, title ? h('h2', {}, title) : h('span'), actions ? h('div', { class: 'row' }, actions) : null) : null,
    h('div', { class: `panel-b${flush ? ' flush' : ''}` }, body));
}

export function field(label, control, { hint = null, unit = null } = {}) {
  const id = `f${Math.random().toString(36).slice(2, 8)}`;
  if (control.setAttribute && !control.id) control.id = id;
  return h('div', { class: 'field' },
    h('label', { for: control.id }, label),
    unit ? h('div', { class: 'input-unit' }, control, h('span', { class: 'unit' }, unit)) : control,
    hint ? h('span', { class: 'hint' }, hint) : null);
}

export function numInput(value, { step = 'any', min = null, max = null, onInput = null, name = '' } = {}) {
  return h('input', { class: 'input', type: 'number', inputmode: 'decimal', step, min, max, name, value: value === null || value === undefined || Number.isNaN(value) ? '' : String(value), onInput });
}

export function textInput(value, { onInput = null, upper = false, placeholder = '', maxlength = null, name = '' } = {}) {
  return h('input', { class: `input${upper ? ' upper' : ''}`, type: 'text', value: value || '', placeholder, maxlength, name, autocomplete: 'off', autocapitalize: upper ? 'characters' : 'off', spellcheck: 'false', onInput });
}

export function selectInput(options, value, onChange) {
  const el = h('select', { class: 'select', onChange }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  return el;
}

/** Control segmentado. `onChange(valor)`. Devuelve el elemento con `.set(v)`. */
export function seg(options, value, onChange, { label = '' } = {}) {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const paint = (v) => [...el.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  options.forEach(([v, l]) => el.append(h('button', { type: 'button', dataset: { v: String(v) }, 'aria-pressed': String(String(v) === String(value)), onClick: () => { paint(v); onChange(v); } }, l)));
  el.set = paint;
  return el;
}

export function tabs(items, active, onChange) {
  const el = h('div', { class: 'tabs', role: 'tablist' });
  items.forEach(([id, label]) => el.append(h('button', { type: 'button', role: 'tab', dataset: { id }, 'aria-selected': String(id === active), onClick: () => { [...el.children].forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id))); onChange(id); } }, label)));
  return el;
}

export function note(text, kind = 'info') {
  return h('div', { class: `note ${kind}`, role: kind === 'bad' ? 'alert' : null }, icon(kind === 'info' ? 'info' : 'warn', 20), h('div', {}, text));
}

export function empty(title, text, actions = null) {
  return h('div', { class: 'empty' }, h('h3', {}, title), text ? h('p', {}, text) : null, actions ? h('div', { class: 'row' }, actions) : null);
}

export function result(label, value, unit = '', cls = '') {
  return h('div', { class: 'result' }, h('small', {}, label), h('b', { class: cls }, value, unit ? h('em', {}, unit) : null));
}

export function kvRows(rows) {
  return h('div', {}, rows.filter(Boolean).map(([k, v, cls]) => h('div', { class: 'kv-row' }, h('span', {}, k), h('b', { class: cls || '' }, v))));
}

/** Fila "valor frente a límite" con barra. status: ok <90%, warn 90–100%, bad >100%. */
export function limitRow(label, value, max, fmt) {
  const pct = max ? value / max : 0;
  const cls = pct > 1 ? 'bad' : pct > 0.97 ? 'warn' : '';
  return h('div', { class: 'limit' },
    h('div', { class: 'top2' }, h('span', {}, label), h('span', {}, h('b', { class: pct > 1 ? 'bad-t' : '' }, fmt(value)), h('span', { class: 'muted' }, ` / ${fmt(max)}`))),
    h('div', { class: `bar ${cls}`, role: 'meter', 'aria-valuenow': Math.round(pct * 100), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label }, h('i', { style: { width: `${Math.min(100, pct * 100)}%` } })));
}

/** Ventana de confirmación dentro de la EFB. Devuelve una promesa con true (aceptar) o false (cancelar). */
export function confirmDialog({ title, text = '', confirm = 'Aceptar', cancel = 'Cancelar', danger = false } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (ok) => { document.removeEventListener('keydown', onKey, true); back.remove(); if (prev && prev.focus) prev.focus(); resolve(ok); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
    const noBtn = h('button', { class: 'btn', type: 'button', onClick: () => close(false) }, cancel);
    const yesBtn = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'button', onClick: () => close(true) }, confirm);
    const back = h('div', { class: 'modal-back', onClick: (e) => { if (e.target === back) close(false); } },
      h('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', {}, title), text ? h('p', {}, text) : null, h('div', { class: 'modal-actions' }, noBtn, yesBtn)));
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    noBtn.focus();
  });
}

export function loading(text = 'Cargando…') { return h('div', { class: 'row muted', style: { padding: '14px 0' } }, h('span', { class: 'spin' }), text); }

export { clear, h, icon };
