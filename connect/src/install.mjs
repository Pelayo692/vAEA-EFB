// Instalación en Windows: copia el programa a %LOCALAPPDATA%\AEA Connect y lo registra para que arranque solo con
// Windows, en segundo plano y sin ventana. Después detecta el simulador abierto (X-Plane o MSFS) y se conecta a la EFB.
// No toca ningún archivo de los simuladores.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

export const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const RUN_NAME = 'AEAConnect';

export function installDir(env = process.env) {
  return path.join(env.LOCALAPPDATA || path.join(env.USERPROFILE || '.', 'AppData', 'Local'), 'AEA Connect');
}

/** Script que lanza el programa sin ventana (una ventana de consola abierta todo el día sería un estorbo). */
export const vbsFor = (exe) => `Set sh = CreateObject("WScript.Shell")\r\nsh.Run """${exe.replace(/"/g, '""')}"" --auto", 0, False\r\n`;

const defaultDeps = { fs, exec: (cmd, args) => execFileSync(cmd, args, { stdio: 'pipe' }), spawnDetached: (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref() };

export function isInstalled(deps = defaultDeps) {
  try { return /AEAConnect/.test(String(deps.exec('reg', ['query', RUN_KEY, '/v', RUN_NAME]))); } catch { return false; }
}

/** Para el programa que ya esté funcionando en segundo plano (sin cerrar este mismo proceso). */
export function stopBackground(deps = defaultDeps, pid = process.pid) {
  try { deps.exec('taskkill', ['/F', '/IM', 'AEA-Connect.exe', '/FI', `PID ne ${pid}`]); } catch { /* no había ninguno */ }
}

const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* sin espera */ } };

/**
 * Copia el programa a su sitio. Si la copia anterior aún se está cerrando (EBUSY/EPERM), reintenta un momento; si sigue
 * ocupada, la aparta con otro nombre (Windows deja renombrar un .exe en marcha) y copia la nueva.
 */
export function copyExe(deps, from, to, { tries = 8, wait = 400 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try { deps.fs.copyFileSync(from, to); return; } catch (e) {
      err = e;
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      sleep(wait);
    }
  }
  if (deps.fs.renameSync) {
    const old = `${to}.old`;
    try { deps.fs.rmSync(old, { force: true }); } catch { /* en uso: se sobrescribe al renombrar */ }
    deps.fs.renameSync(to, old);
    deps.fs.copyFileSync(from, to);
    return;
  }
  throw err;
}

export function install({ exePath = process.execPath, sim, codes, env = process.env, deps = defaultDeps } = {}) {
  const dir = installDir(env);
  const exe = path.join(dir, 'AEA-Connect.exe'), vbs = path.join(dir, 'iniciar-silencioso.vbs');
  deps.fs.mkdirSync(dir, { recursive: true });
  stopBackground(deps);
  if (path.resolve(exePath).toLowerCase() !== path.resolve(exe).toLowerCase()) copyExe(deps, exePath, exe);
  deps.fs.writeFileSync(path.join(dir, 'aea-connect.json'), JSON.stringify(codes?.length ? { sim, codes } : { sim }, null, 2));
  deps.fs.writeFileSync(vbs, vbsFor(exe));
  deps.exec('reg', ['add', RUN_KEY, '/v', RUN_NAME, '/t', 'REG_SZ', '/d', `wscript.exe "${vbs}"`, '/f']);
  deps.spawnDetached('wscript.exe', [vbs]);
  return { dir, exe, vbs };
}

export function uninstall({ env = process.env, deps = defaultDeps } = {}) {
  stopBackground(deps);
  try { deps.exec('reg', ['delete', RUN_KEY, '/v', RUN_NAME, '/f']); } catch { /* ya no estaba */ }
  const dir = installDir(env);
  // El .exe en ejecución no se puede borrar: se quitan los demás archivos y, si se puede, la carpeta.
  for (const f of ['iniciar-silencioso.vbs', 'aea-connect.json', 'aea-connect.log', 'AEA-Connect.exe']) { try { deps.fs.rmSync(path.join(dir, f), { force: true }); } catch { /* en uso */ } }
  try { deps.fs.rmdirSync(dir); } catch { /* en uso o con otros archivos */ }
}
