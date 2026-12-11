// Idioma de la interfaz (es | en). El español es el idioma de origen: el texto de las vistas está escrito
// en español y, si el piloto elige inglés, se traduce en el propio DOM con un diccionario (js/i18n-en.js).
// Cambiar de idioma recarga la EFB, así que no hace falta volver a pintar nada.
import { EN } from './i18n-en.js';

const KEY = 'efb.v1';
export let lang = 'es';
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}').settings; if (s?.lang === 'en') lang = 'en'; } catch { /* sin almacenamiento */ }

export const locale = () => (lang === 'en' ? 'en-GB' : 'es-ES');

// Cada entrada también se aplica con la primera letra en minúscula o mayúscula.
const map = new Map();
for (const [es, en] of Object.entries(EN)) {
  map.set(es, en);
  const lo = es.charAt(0).toLowerCase() + es.slice(1), up = es.charAt(0).toUpperCase() + es.slice(1);
  if (!map.has(lo)) map.set(lo, en.charAt(0).toLowerCase() + en.slice(1));
  if (!map.has(up)) map.set(up, en.charAt(0).toUpperCase() + en.slice(1));
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const keys = [...map.keys()].sort((a, b) => b.length - a.length);
// Las claves solo coinciden como palabras completas (no dentro de otra palabra).
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${keys.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'gu');

/** Traduce un texto suelto (también frases con datos interpolados). */
export function tr(s) {
  if (lang !== 'en' || !s) return s;
  return map.get(s) ?? s.replace(RE, (m) => map.get(m));
}

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
function node(n) {
  if (n.nodeType === 3) {
    const v = n.nodeValue;
    if (!v.trim()) return;
    if (n.parentElement?.closest('[translate="no"]')) return;   // p. ej. las teclas del teclado en pantalla: "y" es una letra, no "and"
    const t = v.trim(), out = tr(t);
    if (out !== t) n.nodeValue = v.replace(t, () => out);
  } else if (n.nodeType === 1) {
    if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.getAttribute('translate') === 'no') return;
    for (const a of ATTRS) if (n.hasAttribute(a)) { const v = n.getAttribute(a), o = tr(v); if (o !== v) n.setAttribute(a, o); }
    n.childNodes.forEach(node);
  }
}

export function startTranslator() {
  document.documentElement.lang = lang;
  if (lang !== 'en') return;
  document.title = tr(document.title);
  const run = () => {
    node(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(node);
        else if (m.type === 'characterData') node(m.target);
        else if (m.type === 'attributes') node(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.body) run(); else addEventListener('DOMContentLoaded', run);
}
