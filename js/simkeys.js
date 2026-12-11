// Escribir dentro del iPad 3D del simulador. X-Plane se queda con todas las teclas (son atajos del simulador) y la página nunca las
// recibe, así que aquí hay dos vías que funcionan a la vez:
//  1) Teclado en pantalla: aparece al pulsar un campo de texto (solo dentro del simulador).
//  2) Teclado físico: el plugin vaea_efb (v8) reenvía las teclas a window.__vaeaKey mientras la página le avisa, con xplane.kbd(1),
//     de que hay un campo de texto activo. Sin plugin v8 esta parte no hace nada y queda el teclado en pantalla.
import { inSim } from './device.js';
import { lang } from './i18n.js';
import { h, icon } from './util.js';

const T = (es, en) => (lang === 'en' ? en : es);
const TEXTY = new Set(['text', 'search', 'number', 'email', 'url', 'tel', 'password', '']);
const editable = (el) => (el instanceof HTMLInputElement ? TEXTY.has(el.type) && !el.readOnly && !el.disabled : el instanceof HTMLTextAreaElement ? !el.readOnly && !el.disabled : false);
const ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ñ'],
  ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'back'],
  ['.', ',', '-', '_', '@', '/', ':', 'space', 'done'],
];
const NUM = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3'], ['-', '0', '.'], ['back', 'done']];
const WIND = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3'], ['0', 'back', 'done']];

/** Escribe, borra o mueve el cursor en un campo como si fuera una tecla de verdad (los campos de la EFB escuchan "input"). */
function edit(el, kind, ch = '') {
  const num = el.dataset.simNum === '1', plain = el.selectionStart === null || el.selectionStart === undefined;
  const v0 = el.value;
  let a = plain ? v0.length : el.selectionStart, b = plain ? v0.length : el.selectionEnd, v = v0;
  if (kind === 'ins') {
    if (num && !/[0-9.,+-]/.test(ch)) return;
    if (el.maxLength > 0 && v0.length - (b - a) >= el.maxLength) return;
    v = v0.slice(0, a) + ch + v0.slice(b); a += ch.length;
  } else if (kind === 'back') {
    if (a === b) { if (!a) return; v = v0.slice(0, a - 1) + v0.slice(b); a -= 1; } else v = v0.slice(0, a) + v0.slice(b);
  } else if (kind === 'del') {
    if (a === b) { if (a >= v0.length) return; v = v0.slice(0, a) + v0.slice(b + 1); } else v = v0.slice(0, a) + v0.slice(b);
  } else {
    const to = kind === 'left' ? Math.max(0, a - 1) : kind === 'right' ? Math.min(v0.length, b + 1) : kind === 'home' ? 0 : v0.length;
    if (!plain) el.setSelectionRange(to, to);
    return;
  }
  el.value = v;
  if (!plain) el.setSelectionRange(a, a);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Una tecla: primero la ven los "keydown" de la página (Intro en un campo de ICAO, por ejemplo) y, si no la frenan, se aplica. */
function press(el, key, kind, ch) {
  const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  if (!el.dispatchEvent(down)) return;
  if (kind === 'enter') {
    if (el instanceof HTMLTextAreaElement) edit(el, 'ins', '\n');
    else { el.dispatchEvent(new Event('change', { bubbles: true })); el.form?.requestSubmit?.(); }
  } else if (kind) edit(el, kind, ch);
  el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
}

export function installSimKeys() {
  if (!inSim) return;
  let cur = null, osk = null, shift = false, hideT = 0, beat = 0;
  const bridge = (on) => { try { const r = window.xplane?.kbd?.(on ? 1 : 0); r?.catch?.(() => {}); } catch { /* sin plugin v8 */ } };

  // los campos numéricos se convierten en texto mientras se escribe: "1." no es un número válido y el navegador lo borraría
  const unnum = (el) => { if (el.dataset.simNum === '1') { el.type = 'number'; delete el.dataset.simNum; } };
  const toText = (el) => { if (el.type === 'number') { el.dataset.simNum = '1'; el.type = 'text'; el.setAttribute('inputmode', 'decimal'); } };

  const upperField = () => !!cur && (cur.classList.contains('upper') || cur.getAttribute('autocapitalize') === 'characters');
  const label = (k) => (k === 'shift' ? '⇧' : k === 'back' ? '⌫' : k === 'space' ? T('espacio', 'space') : k === 'done' ? T('Listo', 'Done') : (shift || upperField() ? k.toUpperCase() : k));

  function paintKeys() { osk?.querySelectorAll('button').forEach((b) => { const k = b.dataset.k; b.textContent = label(k); b.classList.toggle('on', k === 'shift' && shift); }); }

  function typeKey(k) {
    if (!cur) return;
    if (k === 'shift') { shift = !shift; paintKeys(); return; }
    if (k === 'done') { cur.blur(); return; }
    if (k === 'back') return press(cur, 'Backspace', 'back');
    const ch = k === 'space' ? ' ' : shift || upperField() ? k.toUpperCase() : k;
    press(cur, ch, 'ins', ch);
    if (shift) { shift = false; paintKeys(); }
  }

  const kind = (el) => (el.dataset.simNum === '1' || /^(numeric|decimal)$/.test(el.getAttribute('inputmode') || '') ? 'num' : /^H+\/S+$/i.test(el.getAttribute('placeholder') || '') ? 'wind' : 'full');
  let mode = '';
  function build(m) {
    mode = m;
    const rows = m === 'num' ? NUM : m === 'wind' ? WIND : ROWS;
    const next = h('div', { class: `osk osk-${m}`, translate: 'no', role: 'group', 'aria-label': T('Teclado', 'Keyboard'), onMouseDown: (e) => e.preventDefault() },
      rows.map((row) => h('div', { class: 'osk-row' }, row.map((k) => h('button', { type: 'button', class: `osk-k k-${k}`, 'data-k': k, tabindex: -1, onClick: () => typeKey(k) })))));
    osk?.remove(); osk = next; document.body.append(osk); paintKeys();
  }
  /** El teclado se coloca junto al campo: debajo si cabe y, si no, encima. */
  function place() {
    if (!osk || !cur) return;
    const r = cur.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    const w = osk.offsetWidth, hh = osk.offsetHeight;
    const left = Math.max(8, Math.min(r.left, vw - w - 8));
    const top = r.bottom + 8 + hh <= vh ? r.bottom + 8 : Math.max(8, r.top - hh - 8);
    osk.style.left = `${left}px`; osk.style.top = `${top}px`;
  }
  function show() {
    clearTimeout(hideT);
    const m = kind(cur);
    if (!osk || m !== mode) build(m);
    osk.hidden = false; paintKeys(); place();
  }
  function hide() { if (osk) osk.hidden = true; }
  addEventListener('resize', place); document.addEventListener('scroll', place, true);

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!editable(el)) return;
    if (cur && cur !== el) unnum(cur);
    cur = el; toText(el); shift = false;
    show(); bridge(true); clearInterval(beat); beat = setInterval(() => bridge(true), 1500);
  });
  document.addEventListener('focusout', (e) => {
    if (e.target !== cur) return;
    const el = cur;
    hideT = setTimeout(() => { if (cur === el && document.activeElement !== el) { unnum(el); cur = null; hide(); bridge(false); clearInterval(beat); } }, 160);
  });

  // teclado físico reenviado por el plugin: carácter, tecla virtual de X-Plane y banderas
  window.__vaeaKey = (ch, vk) => {
    const el = document.activeElement;
    if (!cur || el !== cur) return;
    if (osk && !osk.hidden) hide();   // si escribes con el teclado del PC, el de pantalla sobra
    if (vk === 0x1B) { el.blur(); return; }
    if (vk === 0x08) return press(el, 'Backspace', 'back');
    if (vk === 0x2E) return press(el, 'Delete', 'del');
    if (vk === 0x0D || vk === 0xBB || ch === 13 || ch === 10) return press(el, 'Enter', 'enter');
    if (vk === 0x25) return press(el, 'ArrowLeft', 'left');
    if (vk === 0x27) return press(el, 'ArrowRight', 'right');
    if (vk === 0x24) return press(el, 'Home', 'home');
    if (vk === 0x23) return press(el, 'End', 'end');
    if (vk === 0x09) { el.blur(); return; }
    if (ch >= 32 && ch !== 127) { const c = String.fromCharCode(ch); press(el, c, 'ins', c); }
  };
  addEventListener('pagehide', () => bridge(false));
}

/** En el iPad del simulador: agarrar la pantalla con el ratón y arrastrar en cualquier dirección para moverse. */
export function installSimDrag() {
  if (!inSim) return;
  const skip = 'input,textarea,select,svg,canvas,.osk,[data-nodrag],[contenteditable]';
  const scroller = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (((/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1))) return n;
    }
    return document.scrollingElement;
  };
  let d = null, moved = false;
  addEventListener('pointerdown', (e) => {
    moved = false;
    if (e.button !== 0 || e.target.closest?.(skip)) return;
    d = { x: e.clientX, y: e.clientY, el: scroller(e.target) };
  }, true);
  addEventListener('pointermove', (e) => {
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true; d.el.scrollLeft -= dx; d.el.scrollTop -= dy; d.x = e.clientX; d.y = e.clientY;
    document.body.classList.add('sim-grab');
  }, true);
  const end = () => { d = null; document.body.classList.remove('sim-grab'); };
  addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}

/** En el iPad del simulador la lista nativa de un desplegable no se dibuja: se abre una propia junto a la casilla. */
export function installSimSelect() {
  if (!inSim) return;
  let box = null;
  const close = () => { box?.remove(); box = null; };
  const open = (sl) => {
    sl.dispatchEvent(new Event('focus')); // las listas con número y nombre se expanden
    close();
    const r = sl.getBoundingClientRect();
    box = h('div', { class: 'sim-sel', translate: 'no', role: 'listbox' }, [...sl.options].map((o) => h('button', {
      type: 'button', role: 'option', class: o.selected ? 'on' : '', 'aria-selected': String(o.selected),
      onClick: (ev) => { ev.stopPropagation(); sl.value = o.value; sl.dispatchEvent(new Event('input', { bubbles: true })); sl.dispatchEvent(new Event('change', { bubbles: true })); close(); },
    }, o.textContent)));
    box.style.minWidth = `${Math.max(120, r.width)}px`;
    document.body.append(box);
    const hh = box.offsetHeight, below = innerHeight - r.bottom - 8;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${hh <= below || below >= r.top ? r.bottom + 4 : Math.max(8, r.top - hh - 4)}px`;
    box.style.maxHeight = `${Math.max(160, Math.max(below, r.top - 12))}px`;
    box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  addEventListener('mousedown', (e) => { const sl = e.target.closest?.('select'); if (sl && !sl.disabled) { e.preventDefault(); e.stopPropagation(); open(sl); } else if (box && !e.target.closest('.sim-sel')) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true);
  document.addEventListener('scroll', close, true);
}
