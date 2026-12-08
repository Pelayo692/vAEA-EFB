import { tr } from '../i18n.js';
import { CONFIG, APP_VERSION } from '../config.js';
import { h, icon, clear, toast } from '../util.js';
import { PRESETS, getWallpaper, wallpaperCss, setPreset, setImage, clearWallpaper } from '../wallpaper.js';
import { panel, field, textInput, numInput, seg, note, kvRows, confirmDialog } from '../ui.js';
import { telemetry } from '../telemetry.js';
import { redirectUri, isConfigured } from '../auth.js';

export function mount(root, ctx) {
  const { store, session } = ctx;
  const view = h('div', { class: 'view stack' });
  root.append(view);
  const S = () => store.get().settings;
  let section = 'general';

  function render() {
    clear(view);
    const { pilot, demo } = store.get();
    const s = S();
    const buckets = {};
    const add = (sec, node) => (buckets[sec] ||= []).push(node);

    // Cuenta
    add('cuenta', panel('Cuenta', h('div', { class: 'stack' },
      kvRows([['Piloto', pilot?.name || '–'], pilot?.username ? ['Usuario', pilot.username] : null, pilot?.rank ? ['Rango', pilot.rank] : null, ['Aerolínea', CONFIG.va.name],
        ['Origen de la sesión', demo ? 'Modo demostración' : 'vAMSYS', demo ? 'warn-t' : 'ok-t'],
        !demo && CONFIG.va.vamsysId ? ['Verificación de aerolínea', pilot?.vaVerified ? 'Verificada' : 'La API no indica la aerolínea; el acceso queda limitado por el cliente OAuth de tu VA'] : null]),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', onClick: () => { session.endSession(); location.hash = ''; location.reload(); } }, demo ? 'Salir de la demostración' : 'Cerrar sesión')))));

    // Fondo de pantalla
    const wp = getWallpaper();
    const prev = h('div', { class: 'wp-prev' }); prev.style.background = wallpaperCss(wp);
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: async (e) => {
      const f = e.target.files?.[0]; e.target.value = '';
      if (!f) return;
      try {
        const r = await setImage(f);
        toast(r.saved ? 'Fondo cambiado' : 'Fondo cambiado, pero no cabe en el almacenamiento: se perderá al cerrar la EFB', r.saved ? 'ok' : 'info');
      } catch (err) { toast(err.message, 'error'); }
      render();
    } });
    add('general', panel('Fondo de pantalla', h('div', { class: 'stack' },
      h('div', { class: 'wp-row' }, prev, h('div', { class: 'stack' },
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onClick: () => file.click() }, icon('image', 20), 'Elegir foto'),
          wp.kind === 'image' ? h('button', { class: 'btn', type: 'button', onClick: () => { clearWallpaper(); render(); } }, 'Quitar foto') : null), file,
        h('span', { class: 'muted' }, 'La foto se guarda solo en este dispositivo y se ajusta a la pantalla de inicio.'))),
      field('Fondos de la EFB', h('div', { class: 'wp-row' }, PRESETS.map(([id, name, css]) => {
        const b = h('button', { class: 'wp-sw', type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(wp.kind === 'preset' && wp.id === id), onClick: () => { setPreset(id); render(); } });
        b.style.background = css; return b;
      }))))));

    // SimBrief
    const sb = textInput(s.simbriefUser, { placeholder: 'Usuario o ID numérico', onInput: (e) => store.setSettings({ simbriefUser: e.target.value.trim() }) });
    const test = h('button', { class: 'btn', type: 'button', onClick: async () => { test.disabled = true; await session.loadSimbrief(); test.disabled = false; } }, 'Comprobar conexión con SimBrief');
    add('vuelo', panel('SimBrief', h('div', { class: 'stack' },
      field('Usuario de SimBrief', sb, { hint: 'Es el alias de Navigraph o el ID numérico que ves en SimBrief → Ajustes de la cuenta. Se recuerda en este dispositivo y el plan se carga solo al despachar en vAMSYS.' }),
      h('div', { class: 'row' }, test))));

    // Simulador
    const bridge = textInput(s.bridgeUrl, { placeholder: CONFIG.telemetry.bridgeUrl, onInput: (e) => store.setSettings({ bridgeUrl: e.target.value.trim() }) });
    const statusTxt = { off: 'Desconectado', connecting: 'Conectando…', live: 'Recibiendo datos', lost: 'Sin señal' };
    const status = h('span', { class: 'pill' }, h('span', { class: `dot ${telemetry.status === 'off' ? '' : telemetry.status}` }), statusTxt[telemetry.status]);
    const hintBox = h('div', {});
    const paintHint = (st) => { clear(hintBox); hintBox.append(st === 'live' ? note('AEA Connect está enviando datos del simulador. No tienes que tocar nada más.', 'ok') : note('No llega nada todavía. Comprueba que AEA Connect está abierto y el simulador en marcha: se conecta solo en cuanto hay datos.', 'warn')); };
    paintHint(telemetry.status);
    const offTel = telemetry.subscribe((_d, st) => { if (!status.isConnected) { offTel(); return; } clear(status); status.append(h('span', { class: `dot ${st === 'off' ? '' : st}` }), statusTxt[st]); paintHint(st); });
    add('sim', panel('Simulador', h('div', { class: 'stack' },
      h('div', { class: 'row between' }, seg([['off', 'Desconectado'], ['demo', 'Demostración'], ['bridge', 'Simulador (AEA Connect)']], s.telemetryMode, (v) => { store.setSettings({ telemetryMode: v }); render(); }, { label: 'Origen de los datos' }), status),
      s.telemetryMode === 'demo' ? field('Velocidad de la simulación', seg([[1, '1×'], [10, '10×'], [20, '20×'], [60, '60×']], s.demoSpeed, (v) => store.setSettings({ demoSpeed: Number(v) }), { label: 'Velocidad' })) : null,
      s.telemetryMode === 'bridge' ? h('div', { class: 'stack' },
        note('Un navegador no puede leer el simulador. Para eso hay un programa de Windows, AEA Connect: descárgalo, ábrelo una vez y elige X-Plane 12 o MSFS. Se instala y se conecta solo cada vez que abres el simulador.'),
        h('div', { class: 'row' }, h('a', { class: 'btn primary', href: 'downloads/AEA-Connect-windows.zip', download: '' }, icon('flight', 18), 'Descargar AEA Connect para Windows')),
        hintBox,
        h('details', { class: 'adv' },
          h('summary', {}, 'Opciones avanzadas'),
          h('div', { class: 'stack', style: { marginTop: '10px' } },
            field('Dirección de AEA Connect', bridge, { hint: 'No hace falta escribir nada: viene puesta (localhost) y vale si el simulador y este navegador están en el mismo ordenador. Solo cámbiala si abres la EFB en otro aparato (tablet o móvil): pon entonces la dirección IP del ordenador del simulador, por ejemplo ws://192.168.1.20:8765.' })))) : null,
      s.telemetryMode === 'off' ? note('Sin simulador conectado verás el plan y las herramientas, pero no la posición del avión en el mapa.') : null)));

    // Unidades y apariencia
    add('general', panel('Unidades y apariencia', h('div', { class: 'stack' },
      h('div', { class: 'fields' },
        field('Peso', seg([['kg', 'kg'], ['lb', 'lb']], s.weight, (v) => store.setSettings({ weight: v }), { label: 'Peso' })),
        field('Presión', seg([['hpa', 'hPa'], ['inhg', 'inHg']], s.pressure, (v) => store.setSettings({ pressure: v }), { label: 'Presión' })),
        field('Idioma', seg([['es', 'Español'], ['en', 'English']], s.lang || 'es', (v) => { store.setSettings({ lang: v }); location.reload(); }, { label: 'Idioma' })),
        field('Tema', seg([['auto', 'Automático'], ['night', 'Noche'], ['day', 'Día']], s.theme, (v) => store.setSettings({ theme: v }), { label: 'Tema' }))))));

    // Conexión con vAMSYS (diagnóstico)
    add('cuenta', panel('Conexión con vAMSYS', h('div', { class: 'stack' },
      kvRows([['Cliente OAuth', isConfigured() ? 'Configurado' : 'Falta el Client ID', isConfigured() ? 'ok-t' : 'bad-t'], ['Redirect URI a registrar', redirectUri()], ['Permisos solicitados', CONFIG.vamsys.scopes], ['Proxy CORS', CONFIG.proxy.url ? 'Configurado' : 'No configurado']]),
      h('p', { class: 'muted' }, 'Estos valores se cambian en js/config.js. El Redirect URI debe coincidir exactamente con el registrado en Orwell → Settings → API.'))));

    // Datos
    add('cuenta', panel('Datos del dispositivo', h('div', { class: 'row' },
      h('button', { class: 'btn danger', type: 'button', onClick: async () => { if (await confirmDialog({ title: '¿Borrar los datos locales?', text: 'Se borrarán ajustes, vuelo actual y progreso de checklists de este dispositivo.', confirm: 'Sí, borrar', danger: true })) { store.clearAll(); session.endSession(); location.hash = ''; location.reload(); } } }, 'Borrar datos locales'),
      h('span', { class: 'muted' }, `Versión ${APP_VERSION}`))));

    // Mapa
    const onOff = (key, label) => field(label, seg([[true, 'Sí'], [false, 'No']], !!s[key], (v) => store.setSettings({ [key]: v === true || v === 'true' }), { label }));
    const net = s.netLayers || {};
    const netChk = (key, label) => { const i = h('input', { type: 'checkbox', checked: !!net[key], onChange: () => store.setSettings({ netLayers: { ...(S().netLayers || {}), [key]: i.checked } }) }); return h('label', { class: 'net-opt' }, i, h('span', {}, label)); };
    add('mapa', panel('Mapa', h('div', { class: 'stack' },
      h('div', { class: 'fields' }, onOff('mapFollow', 'Seguir al avión al abrir el mapa'), onOff('mapNight', 'Mapa oscuro')),
      h('p', { class: 'muted' }, 'También se cambian desde los botones del propio mapa.'))));
    add('mapa', panel('Red online (VATSIM)', h('div', { class: 'stack' },
      h('p', { class: 'muted' }, 'Qué se ve al abrir el mapa. Desde el botón del globo del mapa puedes cambiarlo en cualquier momento. IVAO: en desarrollo.'),
      netChk('atc', 'Aeropuertos (Delivery, Ground, Torre, ATIS)'), netChk('app', 'Aproximación (área)'), netChk('ctr', 'Control / centros (área)'), netChk('pilots', 'Otros pilotos'))));

    // Navegación por secciones: ajustes generales y los propios de cada app
    const SECTIONS = [['general', 'General'], ['cuenta', 'Cuenta'], ['vuelo', 'Vuelo y SimBrief'], ['mapa', 'Mapa'], ['sim', 'Simulador']];
    const nav = h('nav', { class: 'set-nav', 'aria-label': 'Secciones de ajustes' }, SECTIONS.map(([id, label]) =>
      h('button', { type: 'button', 'aria-current': String(id === section), onClick: () => { section = id; render(); } }, label)));
    view.append(h('div', { class: 'set-layout' }, nav, h('div', { class: 'stack set-body' }, buckets[section] || [])));
  }
  render();
  return null;
}
