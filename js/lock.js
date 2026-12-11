// Pantalla de bloqueo del iPad del simulador: antes de la EFB se pide un código de 4 dígitos, el número de piloto
// (los 4 últimos dígitos del usuario de vAMSYS: AEA0001 → 0001). Teclado redondo al estilo iPad.
import { h, icon } from './util.js';
import { store } from './store.js';
import { lang } from './i18n.js';
import { inSim } from './device.js';
import { wallpaperCss } from './wallpaper.js';
import { pinFor } from './pin.js';

const T = (es, en) => (lang === 'en' ? en : es);
let unlocked = false;

export const needsLock = () => inSim && !unlocked && pinFor(store.get().pilot?.username) !== null;

const LETTERS = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' };

export function showLock(onDone = () => {}) {
  const pin = pinFor(store.get().pilot?.username);
  if (!pin) { unlocked = true; onDone(); return; }
  let typed = '', busy = false;

  const title = h('div', { class: 'lock-title' }, T('Introduce el código', 'Enter passcode'));
  const dots = h('div', { class: 'lock-dots', 'aria-hidden': 'true' }, [0, 1, 2, 3].map(() => h('i')));
  const del = h('button', { class: 'lock-del', type: 'button', onClick: () => back() }, T('Borrar', 'Delete'));
  const paint = () => {
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i < typed.length));
    del.classList.toggle('show', typed.length > 0);
  };
  const back = () => { if (busy) return; typed = typed.slice(0, -1); paint(); };
  function press(d) {
    if (busy || typed.length >= 4) return;
    if (!typed) { title.textContent = T('Introduce el código', 'Enter passcode'); title.classList.remove('bad'); }
    typed += d; paint();
    if (typed.length < 4) return;
    busy = true;
    if (typed === pin) {
      setTimeout(() => {
        unlocked = true; document.removeEventListener('keydown', onKey, true);
        el.classList.add('out'); setTimeout(() => { el.remove(); onDone(); }, 260);
      }, 140);
    } else {
      dots.classList.add('shake');
      title.textContent = T('Código incorrecto', 'Wrong passcode'); title.classList.add('bad');
      setTimeout(() => { dots.classList.remove('shake'); typed = ''; busy = false; paint(); }, 520);
    }
  }
  const key = (d) => h('button', { class: 'lock-key', type: 'button', 'aria-label': String(d), onClick: () => press(String(d)) }, h('b', {}, String(d)), LETTERS[d] ? h('small', {}, LETTERS[d]) : null);
  const pad = h('div', { class: 'lock-pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(key), h('span'), key(0), del);

  function onKey(e) {
    if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); back(); }
  }
  document.addEventListener('keydown', onKey, true);

  const el = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': T('Pantalla de bloqueo', 'Lock screen'), style: { background: wallpaperCss() } },
    h('div', { class: 'lock-in' }, h('div', { class: 'lock-ico' }, icon('lock', 22)), title, dots, pad));
  document.body.append(el);
  paint();
}
