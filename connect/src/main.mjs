// AEA Connect: lleva la posición de tu simulador a la EFB de Virtual Air Europa.
// La primera vez eliges tu simulador; se recuerda en aea-connect.json, junto al programa.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { startServer } from './server.mjs';
import { runXPlane } from './xplane.mjs';
import { runMsfs } from './msfs.mjs';
import { install, uninstall, isInstalled } from './install.mjs';
import { startCloud, normalizeCode } from './cloud.mjs';

const PORT = Number(process.env.AEA_PORT) || 8765;
const CONFIG = path.join(path.dirname(process.execPath.match(/node(\.exe)?$/i) ? process.argv[1] || '.' : process.execPath), 'aea-connect.json');
const LABEL = { xplane: 'X-Plane 12', msfs: 'Microsoft Flight Simulator', both: 'automático (X-Plane y MSFS)' };

const stamp = () => new Date().toLocaleTimeString('es-ES');
const log = (m) => console.log(`[${stamp()}] ${m}`);
/** Un registro por simulador que no repite el mismo aviso una y otra vez mientras reintenta. */
const quiet = (sink = log) => { let last = ''; return (m) => { if (m !== last) { last = m; sink(m); } }; };
const readCfg = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
const writeCfg = (c) => { try { fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2)); } catch { /* sin permiso: se preguntará la próxima vez */ } };

const ON_WIN = process.platform === 'win32';
const auto = process.argv.includes('--auto');
const argCode = (() => { const i = process.argv.indexOf('--codigo'); return i > 0 ? normalizeCode(process.argv[i + 1]) : null; })();

/** Registro a archivo cuando va en segundo plano (no hay ventana donde verlo). */
function fileLogger() {
  const f = path.join(path.dirname(CONFIG), 'aea-connect.log');
  try { if (fs.existsSync(f) && fs.statSync(f).size > 200_000) fs.writeFileSync(f, ''); } catch { /* sin acceso */ }
  return (m) => { try { fs.appendFileSync(f, `[${new Date().toISOString()}] ${m}\n`); } catch { /* sin acceso */ } };
}

async function menu(rl, text, valid) {
  console.log(text);
  for (;;) { const a = (await rl.question('> ')).trim().toLowerCase(); if (valid.includes(a)) return a; }
}

async function run(sim, say, background = false) {
  const server = startServer({ port: PORT, log: say });
  try { await server.ready; } catch (e) {
    say(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso: AEA Connect ya está funcionando.` : e.message);
    return false;
  }
  say(`Listo. En la EFB: Ajustes → Simulador → Puente al simulador (ws://localhost:${PORT}).`);
  const code = normalizeCode(readCfg().code);
  if (code) { startCloud({ code, latest: server.latest, log: quiet(say) }); say('Emparejado con la EFB: la posición también se envía a la nube.'); }
  else say('Sin código de la EFB: solo funciona la conexión directa. Para ver el vuelo en otros dispositivos, pon el código (abre AEA Connect y elige "Poner el código de la EFB").');
  const publish = (s) => server.publish(s);
  const mk = () => quiet(say);
  const jobs = [];
  if (sim === 'xplane' || sim === 'both') jobs.push(runXPlane({ publish, log: mk(), port: Number(process.env.AEA_XPLANE_PORT) || 8086 }));
  if (sim === 'msfs' || sim === 'both') jobs.push(runMsfs({ publish, log: mk() }));
  await Promise.all(jobs);
}

async function main() {
  if (argCode) writeCfg({ ...readCfg(), code: argCode });
  // Modo silencioso: lo lanza Windows al iniciar sesión. Detecta X-Plane o MSFS y se conecta cuando se abren.
  if (auto) { const sim = readCfg().sim; await run(LABEL[sim] ? sim : 'both', fileLogger(), true); return; }

  console.log('════════════════════════════════════════');
  console.log('  AEA Connect · Virtual Air Europa');
  console.log('════════════════════════════════════════');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  if (ON_WIN && isInstalled() && !process.argv.includes('--cambiar')) {
    console.log(`\nAEA Connect ya está instalado y funciona solo en segundo plano (${LABEL[readCfg().sim] || 'automático'}).`);
    console.log('No tienes que abrirlo antes de volar: se conecta cuando abres tu simulador.');
    console.log(readCfg().code ? `Código de la EFB: ${readCfg().code} (la posición se envía también a la nube).` : 'Todavía no has puesto el código de la EFB: sin él el vuelo solo se ve en este ordenador.');
    const a = await menu(rl, '\n  1) Poner o cambiar el código de la EFB\n  2) Cambiar de simulador\n  3) Desinstalar\n  4) Salir\n', ['1', '2', '3', '4']);
    if (a === '3') { uninstall(); console.log('\nDesinstalado. Ya no se inicia con Windows.'); }
    else if (a === '2') { const sim = await chooseSim(rl); install({ sim, code: readCfg().code }); console.log('\nListo: simulador cambiado.'); }
    else if (a === '1') { const code = await chooseCode(rl); if (code) { install({ sim: readCfg().sim || 'both', code }); console.log('\nListo: código guardado. Ya envía la posición a la nube.'); } }
    rl.close(); return;
  }

  let sim = readCfg().sim;
  if (!LABEL[sim] || process.argv.includes('--cambiar')) { sim = await chooseSim(rl); writeCfg({ ...readCfg(), sim }); }
  if (!normalizeCode(readCfg().code)) { const code = await chooseCode(rl); if (code) writeCfg({ ...readCfg(), code }); }
  console.log(`\nSimulador: ${LABEL[sim]}`);

  if (ON_WIN && !process.argv.includes('--sin-instalar')) {
    const a = await menu(rl, '\n¿Quieres que AEA Connect se inicie solo con Windows y funcione en segundo plano?\nAsí no tendrás que abrirlo antes de cada vuelo.\n  1) Sí, instalar (recomendado)\n  2) No, lo abriré yo cuando vuele\n', ['1', '2']);
    if (a === '1') {
      try {
        const r = install({ sim, code: normalizeCode(readCfg().code) || undefined });
        console.log(`\nInstalado en ${r.dir}. Ya está funcionando.\nPuedes cerrar esta ventana y borrar la carpeta que has descargado.`);
        console.log('En la EFB: Ajustes → Simulador → Puente al simulador. Si algún día lo quieres quitar, abre AEA Connect y elige Desinstalar.');
        rl.close(); return;
      } catch (e) { console.log(`\nNo se pudo instalar (${e.message}). Puedes usarlo abierto: déjalo así mientras vuelas.`); }
    }
  }
  rl.close();
  console.log('\nDeja esta ventana abierta mientras vuelas. Ciérrala al terminar.\n');
  await run(sim, log);
}

/** Pide el código que muestra la EFB (Ajustes → Simulador). Enter lo omite: se puede poner más tarde. */
async function chooseCode(rl) {
  console.log('\nCódigo de la EFB (para ver el vuelo en el móvil o la tablet).');
  console.log('Lo ves en la EFB: Ajustes → Simulador. Tiene este aspecto: K7M2Q-9XWPA. Pulsa Enter para omitirlo.');
  for (;;) {
    const a = (await rl.question('> ')).trim();
    if (!a) return null;
    const c = normalizeCode(a);
    if (c) return c;
    console.log('Ese código no es válido: son 10 letras y números (por ejemplo K7M2Q-9XWPA). Inténtalo de nuevo o pulsa Enter para omitir.');
  }
}

async function chooseSim(rl) {
  const a = await menu(rl, '\n¿Qué simulador usas?\n  1) X-Plane 12\n  2) Microsoft Flight Simulator (2020 o 2024)\n  3) Los dos (se conecta al que esté abierto)\n', ['1', '2', '3']);
  return { 1: 'xplane', 2: 'msfs', 3: 'both' }[a];
}

process.on('unhandledRejection', (e) => console.log('Error:', e?.message || e));
main().catch((e) => console.log('Error:', e?.message || e)).finally(() => {
  // Evita que la ventana se cierre sola si algo falla al arrancar.
  if (!auto && process.stdin.isTTY) { console.log('\nPulsa Enter para cerrar.'); process.stdin.resume(); process.stdin.once('data', () => process.exit(0)); }
});
