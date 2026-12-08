// AEA Connect: lleva la posición de tu simulador a la EFB de Virtual Air Europa.
// La primera vez eliges tu simulador; se recuerda en aea-connect.json, junto al programa.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { startServer } from './server.mjs';
import { runXPlane } from './xplane.mjs';
import { runMsfs } from './msfs.mjs';

const PORT = Number(process.env.AEA_PORT) || 8765;
const CONFIG = path.join(path.dirname(process.execPath.match(/node(\.exe)?$/i) ? process.argv[1] || '.' : process.execPath), 'aea-connect.json');
const LABEL = { xplane: 'X-Plane 12', msfs: 'Microsoft Flight Simulator', both: 'automático (X-Plane y MSFS)' };

const stamp = () => new Date().toLocaleTimeString('es-ES');
const log = (m) => console.log(`[${stamp()}] ${m}`);
/** Un registro por simulador que no repite el mismo aviso una y otra vez mientras reintenta. */
const quiet = () => { let last = ''; return (m) => { if (m !== last) { last = m; log(m); } }; };
const readCfg = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
const writeCfg = (c) => { try { fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2)); } catch { /* sin permiso: se preguntará la próxima vez */ } };

async function ask() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n¿Qué simulador usas?\n  1) X-Plane 12\n  2) Microsoft Flight Simulator (2020 o 2024)\n  3) Los dos (se conecta al que esté abierto)\n');
  for (;;) {
    const a = (await rl.question('Escribe 1, 2 o 3 y pulsa Enter: ')).trim();
    if (a === '1' || a === '2' || a === '3') { rl.close(); return { 1: 'xplane', 2: 'msfs', 3: 'both' }[a]; }
  }
}

async function main() {
  console.log('════════════════════════════════════════');
  console.log('  AEA Connect · Virtual Air Europa');
  console.log('════════════════════════════════════════');
  let sim = readCfg().sim;
  if (!LABEL[sim] || process.argv.includes('--cambiar')) { sim = await ask(); writeCfg({ sim }); }
  console.log(`\nSimulador: ${LABEL[sim]}  (para cambiarlo, ejecuta AEA-Connect con --cambiar)`);

  const server = startServer({ port: PORT, log });
  try { await server.ready; } catch (e) {
    console.log(e.code === 'EADDRINUSE' ? `\nEl puerto ${PORT} ya está en uso: probablemente AEA Connect ya está abierto.` : `\n${e.message}`);
    return;
  }
  log(`Listo. En la EFB: Ajustes → Simulador → Puente al simulador (ws://localhost:${PORT}).`);
  console.log('Deja esta ventana abierta mientras vuelas. Ciérrala al terminar.\n');

  const publish = (s) => server.publish(s);
  const jobs = [];
  if (sim === 'xplane' || sim === 'both') jobs.push(runXPlane({ publish, log: quiet(), port: Number(process.env.AEA_XPLANE_PORT) || 8086 }));
  if (sim === 'msfs' || sim === 'both') jobs.push(runMsfs({ publish, log: quiet() }));
  await Promise.all(jobs);
}

process.on('unhandledRejection', (e) => console.log('Error:', e?.message || e));
main().catch((e) => console.log('Error:', e?.message || e)).finally(() => {
  // Evita que la ventana se cierre sola si algo falla al arrancar.
  if (process.stdin.isTTY) { console.log('\nPulsa Enter para cerrar.'); process.stdin.resume(); process.stdin.once('data', () => process.exit(0)); }
});
