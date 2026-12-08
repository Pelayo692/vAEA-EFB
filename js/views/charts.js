import { CONFIG } from '../config.js';
import { h, icon, clear, toast } from '../util.js';
import { empty } from '../ui.js';
import { icaoOk } from '../util.js';

const NAVIGRAPH_URL = 'https://charts.navigraph.com/';
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('../../vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  return pdfjsP;
}

export function mount(root, ctx) {
  const { store } = ctx;
  const { flight } = store.get();

  const stage = h('div', { class: 'viewer-stage' }, h('div', { style: { alignSelf: 'center' } }, empty('Abre una carta o un documento', 'Elige un PDF o una imagen de tu dispositivo, o un documento de la aerolínea en el panel.')));
  const pageLbl = h('span', { class: 'muted', style: { minWidth: '64px', textAlign: 'center' } }, '');
  const titleLbl = h('b', { style: { marginRight: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '40ch' } }, '');
  const st = { pdf: null, img: null, page: 1, zoom: 0, fit: true, invert: false, task: null, name: '' };

  const btn = (ic, label, fn) => h('button', { class: 'btn icon small', type: 'button', 'aria-label': label, title: label, onClick: fn }, icon(ic, 18));
  const invBtn = h('button', { class: 'btn small', type: 'button', 'aria-pressed': 'false', onClick: () => { st.invert = !st.invert; stage.classList.toggle('invert', st.invert); invBtn.setAttribute('aria-pressed', String(st.invert)); invBtn.style.borderColor = st.invert ? 'var(--accent)' : ''; } }, icon('moon', 16), 'Modo noche');
  const bar = h('div', { class: 'viewer-bar' }, titleLbl,
    btn('minus', 'Alejar', () => zoomBy(-0.2)), btn('plus', 'Acercar', () => zoomBy(0.2)),
    h('button', { class: 'btn small', type: 'button', onClick: () => { st.fit = true; render(); } }, 'Ajustar'),
    h('button', { class: 'btn small', type: 'button', 'aria-label': 'Página anterior', onClick: () => go(-1) }, '‹'), pageLbl,
    h('button', { class: 'btn small', type: 'button', 'aria-label': 'Página siguiente', onClick: () => go(1) }, '›'), invBtn);

  function zoomBy(d) { st.fit = false; st.zoom = Math.max(0.3, Math.min(5, (st.zoom || 1) + d)); render(); }
  function go(d) { if (!st.pdf) return; st.page = Math.max(1, Math.min(st.pdf.numPages, st.page + d)); render(); stage.scrollTop = 0; }

  async function render() {
    titleLbl.textContent = st.name;
    if (st.img) {
      const img = h('img', { src: st.img, alt: st.name, style: { width: st.fit ? '100%' : `${(st.zoom || 1) * 100}%`, maxWidth: st.fit ? '980px' : 'none' } });
      clear(stage); stage.append(img); pageLbl.textContent = ''; return;
    }
    if (!st.pdf) return;
    try {
      const page = await st.pdf.getPage(st.page);
      const base = page.getViewport({ scale: 1 });
      const avail = Math.max(280, stage.clientWidth - 28);
      if (st.fit) st.zoom = avail / base.width;
      const vp = page.getViewport({ scale: st.zoom });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const canvas = h('canvas', {});
      canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${Math.floor(vp.width)}px`; canvas.style.height = `${Math.floor(vp.height)}px`;
      if (st.task) { try { st.task.cancel(); } catch { /* ya terminado */ } }
      st.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
      await st.task.promise;
      clear(stage); stage.append(canvas);
      pageLbl.textContent = `${st.page} / ${st.pdf.numPages}`;
    } catch (e) {
      if (e?.name === 'RenderingCancelledException') return;
      clear(stage); stage.append(h('div', { style: { alignSelf: 'center' } }, empty('No se pudo mostrar el documento', e.message)));
    }
  }

  async function openBuffer(buf, name) {
    const pdfjs = await loadPdfjs();
    st.img = null; st.name = name; st.page = 1; st.fit = true;
    st.pdf = await pdfjs.getDocument({ data: buf }).promise;
    await render();
  }

  async function openFile(file) {
    try {
      if (file.type.startsWith('image/')) {
        if (st.img) URL.revokeObjectURL(st.img);
        st.pdf = null; st.name = file.name; st.fit = true; st.img = URL.createObjectURL(file); render();
      } else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) await openBuffer(await file.arrayBuffer(), file.name);
      else toast('Formato no admitido: usa PDF o imagen (PNG, JPG)', 'error');
    } catch (e) { toast(`No se pudo abrir el archivo: ${e.message}`, 'error'); }
  }

  async function openUrl(url, name) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (type.startsWith('image/')) { st.pdf = null; st.name = name; st.fit = true; st.img = URL.createObjectURL(await res.blob()); render(); return; }
      await openBuffer(await res.arrayBuffer(), name);
    } catch {
      toast('Ese servidor no permite abrirlo dentro de la EFB; se abre en una pestaña nueva', 'info');
      window.open(url, '_blank', 'noopener');
    }
  }

  // Navigraph Charts dentro de la EFB. Si Navigraph no permite mostrarse dentro de otra web, queda el botón para abrirlo aparte.
  function openNavigraph() {
    try { st.task?.cancel(); } catch { /* nada */ }
    st.pdf = null; st.name = 'Navigraph Charts';
    titleLbl.textContent = 'Navigraph Charts'; pageLbl.textContent = '';
    clear(stage);
    stage.append(h('div', { class: 'frame-wrap' },
      h('div', { class: 'frame-bar muted' },
        h('span', {}, 'Si ves la página en blanco, Navigraph no permite abrirse aquí dentro.'),
        h('a', { class: 'btn small primary', href: NAVIGRAPH_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir en pestaña nueva')),
      h('iframe', { class: 'frame', src: NAVIGRAPH_URL, title: 'Navigraph Charts', allow: 'fullscreen', referrerpolicy: 'strict-origin-when-cross-origin' })));
  }

  const picker = h('input', { type: 'file', accept: 'application/pdf,image/*', hidden: true, onChange: (e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ''; } });
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) openFile(f); });

  const sideItem = (label, ic, fn, extra = {}) => h('button', { class: 'side-item', type: 'button', onClick: fn, ...extra }, h('span', {}, label), icon(ic, 18));
  const linkItem = (label, href) => h('a', { class: 'side-item', href, target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, label), icon('external', 18));

  const side = h('aside', { class: 'charts-side', 'aria-label': 'Documentos' },
    h('h3', {}, 'Navigraph'), sideItem('Navigraph Charts', 'chart', openNavigraph),
    h('h3', {}, 'Mis archivos'), sideItem('Abrir PDF o imagen…', 'upload', () => picker.click()), picker,
    flight?.ofp?.pdfUrl ? [h('h3', {}, 'Plan de vuelo'), sideItem('Abrir OFP en PDF', 'chart', () => openUrl(flight.ofp.pdfUrl, `OFP ${flight.callsign}`))] : null,
    CONFIG.documents.length ? [h('h3', {}, CONFIG.va.name), CONFIG.documents.map((d) => sideItem(d.title, 'chart', () => openUrl(d.url, d.title)))] : null,
    [flight?.dep?.icao, flight?.arr?.icao, flight?.ofp?.alternate?.icao].filter((i, n, a) => icaoOk(i) && a.indexOf(i) === n).map((i) => [h('h3', {}, `Cartas de ${i}`), linkItem('ChartFox (gratuito)', `https://chartfox.org/${i}`), linkItem('SkyVector', `https://skyvector.com/airport/${i}`)]),
    h('div', { class: 'panel-b muted', style: { fontSize: '13px' } }, 'Los sitios de cartas se abren en una pestaña nueva. Para tenerlas en la EFB, descarga el PDF y ábrelo aquí.'));

  root.append(h('div', { class: 'view full' }, h('div', { class: 'charts-layout' }, side, h('div', { class: 'viewer' }, bar, stage))));
  const onResize = () => { if (st.fit) render(); };
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); if (st.img) URL.revokeObjectURL(st.img); try { st.task?.cancel(); } catch { /* nada */ } try { st.pdf?.destroy(); } catch { /* nada */ } };
}
