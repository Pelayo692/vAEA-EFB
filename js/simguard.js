// Dentro del iPad del simulador no existen las pestañas: un enlace con target="_blank" o window.open
// reemplaza la página de la EFB y el iPad se queda inservible. Aquí se bloquean y se avisa con un mensaje.
import { inSim } from './device.js';
import { lang } from './i18n.js';
import { toast } from './util.js';

const MSG = () => (lang === 'en' ? 'Links to other websites cannot be opened inside the simulator.' : 'Dentro del simulador no se pueden abrir enlaces a otras webs.');

export function installSimGuard() {
  if (!inSim) return;
  document.documentElement.classList.add('in-sim');   // el iPad del simulador pinta por software: se aligeran los efectos (ver css .in-sim)
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || a.hasAttribute('download')) return;
    let external = false;
    try { external = new URL(a.href, location.href).origin !== location.origin; } catch { /* enlace raro: se deja pasar */ }
    if (a.target === '_blank' || external) { e.preventDefault(); e.stopPropagation(); toast(MSG(), 'info'); }
  }, true);
  window.open = () => { toast(MSG(), 'info'); return null; };
}
