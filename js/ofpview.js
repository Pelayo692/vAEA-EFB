import { h, icon, clear } from './util.js';
import { empty } from './ui.js';
import { netFetch } from './net.js';
import { loadPdfjs } from './pdfjs.js';
import { findSections, SECTIONS } from './ofpdoc.js';
import { lang } from './i18n.js';
import { inSim } from './device.js';

const T = (es, en) => (lang === 'en' ? en : es);

// Solo se guarda el último OFP abierto: al cambiar de pestaña no se vuelve a descargar.
let cache = null; // { url, promise }

async function openOfp(url, hints) {
  const res = await netFetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  const O = pdfjs.OPS || {};
  const imgOps = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintJpegXObject].filter((v) => v !== undefined));
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pg = await pdf.getPage(n);
    const [, y0, , y1] = pg.view;
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    const items = tc.items.filter((i) => typeof i.str === 'string' && i.str.trim())
      .map((i) => ({ s: i.str, y: Math.max(0, Math.min(1, (y1 - i.transform[5]) / (y1 - y0 || 1))) }));
    let img = false;
    try { const ops = await pg.getOperatorList(); img = ops.fnArray.some((f) => imgOps.has(f)); } catch { /* sin información de imágenes */ }
    pages.push({ n, w: vp.width, h: vp.height, items, img });
  }
  return { pdf, pages, sections: findSections(pages, hints) };
}

function load(url, hints) {
  if (cache?.url === url) return cache.promise;
  const promise = openOfp(url, hints);
  cache = { url, promise };
  promise.catch(() => { if (cache?.promise === promise) cache = null; });
  return promise;
}

/** Pestaña OFP: el PDF de SimBrief con un índice que salta a combustible, puntos, NOTAMs, meteorología y mapas. */
export function ofpTab({ url, hints = {}, name = 'OFP' }) {
  const host = h('div', { class: 'stack ofp' });
  // En el iPad del simulador no hay pestañas nuevas: sin ese botón
  const openLink = (cls = 'btn small') => (inSim ? null : h('a', { class: cls, href: url, target: '_blank', rel: 'noopener', title: T('Abrir en una pestaña nueva', 'Open in a new tab') }, icon('copy', 16), h('span', { class: 'ofp-lbl' }, T('Abrir en una pestaña nueva', 'Open in a new tab'))));

  if (!url) {
    host.append(empty(T('Este plan no trae el PDF del OFP', 'This plan has no OFP PDF'), T('SimBrief no ha enviado el enlace al PDF. Genera el plan otra vez.', 'SimBrief did not send the PDF link. Generate the plan again.')));
    return host;
  }

  function run() {
    clear(host);
    host.append(h('div', { class: 'muted ofp-load' }, T('Cargando el OFP…', 'Loading the OFP…')));
    load(url, hints).then((doc) => {
      clear(host);
      host.append(viewer(doc, openLink));
    }).catch((e) => {
      clear(host);
      const why = String(e?.message || e || 'error');
      host.append(empty(T('No se pudo abrir el OFP aquí', 'Could not open the OFP here'),
        inSim
          ? T('No se ha podido descargar el OFP: SimBrief no deja abrirlo desde la EFB, o no hay conexión.', 'The OFP could not be downloaded: SimBrief does not allow opening it from the EFB, or there is no connection.')
          : T('El servidor de SimBrief no permite abrirlo dentro de la EFB, o no hay conexión. Ábrelo en una pestaña nueva.', 'The SimBrief server does not allow opening it inside the EFB, or there is no connection. Open it in a new tab.'),
        [h('button', { class: 'btn', type: 'button', onClick: run }, T('Reintentar', 'Retry')), openLink('btn')]));
      host.append(h('p', { class: 'muted ofp-why' }, `${T('Motivo', 'Reason')}: ${why}`));
      host.dataset.error = why;
    });
  }
  run();
  return host;
}

function viewer(doc, openLink) {
  const { pdf, pages, sections } = doc;
  const pagesEl = h('div', { class: 'ofp-pages' });
  const state = { zoom: 1, width: 0 };
  const els = pages.map((p) => {
    const el = h('div', { class: 'ofp-page' });
    for (const s of sections.filter((x) => x.page === p.n)) el.append(h('i', { class: 'ofp-anchor', 'data-key': s.key, style: { top: `${(s.y * 100).toFixed(2)}%` } }));
    pagesEl.append(el);
    return el;
  });

  const jumpTo = (s) => {
    const a = els[s.page - 1]?.querySelector(`.ofp-anchor[data-key="${s.key}"]`) || els[s.page - 1];
    a?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const label = (key) => { const d = SECTIONS.find((x) => x.key === key); return d ? T(d.es, d.en) : key; };

  const zoomBy = (d) => { state.zoom = Math.max(0.5, Math.min(3, Math.round((state.zoom + d) * 10) / 10)); layout(); };
  const bar = h('div', { class: 'ofp-idx' },
    sections.length ? h('span', { class: 'muted ofp-goto' }, T('Ir a', 'Go to')) : h('span', { class: 'muted ofp-goto' }, T('No se han localizado secciones; baja por el documento.', 'No sections were located; scroll through the document.')),
    sections.map((s) => h('button', { class: 'ofp-jump', type: 'button', onClick: () => jumpTo(s) }, label(s.key), h('em', {}, `${s.page}/${pages.length}`))),
    h('span', { class: 'ofp-sp' }),
    h('button', { class: 'btn icon small', type: 'button', 'aria-label': T('Alejar', 'Zoom out'), title: T('Alejar', 'Zoom out'), onClick: () => zoomBy(-0.2) }, icon('minus', 18)),
    h('button', { class: 'btn icon small', type: 'button', 'aria-label': T('Acercar', 'Zoom in'), title: T('Acercar', 'Zoom in'), onClick: () => zoomBy(0.2) }, icon('plus', 18)),
    h('button', { class: 'btn small', type: 'button', onClick: () => { state.zoom = 1; layout(); } }, T('Ajustar', 'Fit')),
    openLink('btn small'));

  const drawn = new Map(); // índice → ancho con el que está pintada
  const busy = new Set();
  const visible = new Set();
  async function draw(i) {
    const width = state.width;
    if (!width || busy.has(i) || drawn.get(i) === width) return;
    busy.add(i);
    try {
      const page = await pdf.getPage(i + 1);
      const vp = page.getViewport({ scale: width / pages[i].w });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = h('canvas', {});
      canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = '100%'; canvas.style.height = '100%';
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      els[i].querySelector('canvas')?.remove();
      if (state.width === width) { els[i].prepend(canvas); drawn.set(i, width); }
    } catch { /* página que no se pudo pintar: se queda en blanco */ }
    busy.delete(i);
    if (visible.has(i) && drawn.get(i) !== state.width) draw(i);
  }
  function release(i) { els[i].querySelector('canvas')?.remove(); drawn.delete(i); }

  function layout() {
    const avail = Math.max(280, (pagesEl.clientWidth || 800) - 24);
    state.width = Math.floor(Math.min(avail, 1100) * state.zoom);
    pages.forEach((p, i) => { els[i].style.width = `${state.width}px`; els[i].style.height = `${Math.round(state.width * p.h / p.w)}px`; });
    for (const i of visible) draw(i);
  }

  const io = new IntersectionObserver((entries) => {
    if (!pagesEl.isConnected) { io.disconnect(); return; }
    for (const e of entries) {
      const i = els.indexOf(e.target);
      if (e.isIntersecting) { visible.add(i); draw(i); } else { visible.delete(i); release(i); }
    }
  }, { rootMargin: '900px 0px' });
  layout();
  els.forEach((el) => io.observe(el));
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (!pagesEl.isConnected) { ro.disconnect(); return; }
    if (pagesEl.clientWidth && pagesEl.clientWidth !== lastW) { lastW = pagesEl.clientWidth; layout(); }
  });
  ro.observe(pagesEl);

  const missing = SECTIONS.filter((s) => !sections.some((x) => x.key === s.key));
  const miss = sections.length && missing.length ? h('small', { class: 'muted ofp-miss' }, `${T('Sin localizar: ', 'Not found: ')}${missing.map((s) => label(s.key)).join(', ')}`) : null;
  return h('div', { class: 'ofp-box' }, bar, miss, pagesEl);
}
