import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startCloud, normalizeCode, codesOf } from '../connect/src/cloud.mjs';
import { copyExe, install, uninstall, isInstalled, vbsFor, installDir, RUN_KEY } from '../connect/src/install.mjs';

const env = { LOCALAPPDATA: 'C:\\Users\\Ana\\AppData\\Local' };
const fake = () => {
  const calls = [], files = {};
  return { calls, files, deps: {
    fs: { mkdirSync: (d) => calls.push(['mkdir', d]), copyFileSync: (a, b) => calls.push(['copy', a, b]), writeFileSync: (f, c) => { files[f] = c; }, rmSync: (f) => calls.push(['rm', f]), rmdirSync: (d) => calls.push(['rmdir', d]) },
    exec: (cmd, args) => { calls.push([cmd, ...args]); return ''; },
    spawnDetached: (cmd, args) => calls.push(['spawn', cmd, ...args]),
  } };
};

test('connect: el script silencioso lanza el programa sin ventana y con --auto', () => {
  const v = vbsFor('C:\\Users\\Ana\\AppData\\Local\\AEA Connect\\AEA-Connect.exe');
  assert.match(v, /sh\.Run """C:\\Users\\Ana\\AppData\\Local\\AEA Connect\\AEA-Connect\.exe"" --auto", 0, False/);
});

test('connect: instala en la carpeta del usuario y registra el arranque con Windows', () => {
  const { calls, files, deps } = fake();
  const r = install({ exePath: 'D:\\Descargas\\AEA-Connect.exe', sim: 'xplane', env, deps });
  assert.ok(r.dir.endsWith('AEA Connect'));
  assert.ok(calls.some((c) => c[0] === 'copy' && c[1] === 'D:\\Descargas\\AEA-Connect.exe'));
  const reg = calls.find((c) => c[0] === 'reg' && c[1] === 'add');
  assert.equal(reg[2], RUN_KEY); assert.ok(reg.includes('AEAConnect')); assert.match(reg[reg.indexOf('/d') + 1], /^wscript\.exe ".*iniciar-silencioso\.vbs"$/);
  assert.ok(Object.values(files).some((c) => /"sim": "xplane"/.test(c)));
  assert.ok(calls.some((c) => c[0] === 'spawn' && c[1] === 'wscript.exe'));
  assert.ok(calls.some((c) => c[0] === 'taskkill' && c.includes('/FI')), 'para antes la copia que ya estuviera en marcha');
});

test('connect: no se copia sobre sí mismo si ya se ejecuta desde la carpeta instalada', () => {
  const { calls, deps } = fake();
  install({ exePath: path.join(installDir(env), 'AEA-Connect.exe'), sim: 'both', env, deps });
  assert.equal(calls.filter((c) => c[0] === 'copy').length, 0);
});

test('connect: desinstalar quita el arranque, para el programa y borra los archivos', () => {
  const { calls, deps } = fake();
  uninstall({ env, deps });
  assert.ok(calls.some((c) => c[0] === 'reg' && c[1] === 'delete'));
  assert.ok(calls.some((c) => c[0] === 'taskkill'));
  assert.ok(calls.filter((c) => c[0] === 'rm').length >= 3);
});

test('connect: isInstalled lee el registro de Windows', () => {
  assert.equal(isInstalled({ exec: () => 'AEAConnect REG_SZ wscript.exe ...' }), true);
  assert.equal(isInstalled({ exec: () => { throw new Error('no existe'); } }), false);
});

test('connect: el código se acepta en minúsculas y sin guion, y se rechaza si está mal', () => {
  assert.equal(normalizeCode('k7m2q-9xwpa'), 'K7M2Q-9XWPA');
  assert.equal(normalizeCode(' K7M2Q 9XWPA '), 'K7M2Q-9XWPA');
  assert.equal(normalizeCode('K7M2Q9XWPA'), 'K7M2Q-9XWPA');
  assert.equal(normalizeCode('K7M2Q-9XWP'), null);
  assert.equal(normalizeCode('K7M2Q-9XWP0'), null, 'el 0 y la O no existen en los códigos');
  assert.equal(normalizeCode(''), null);
});

test('connect: instalar conserva el código de la EFB', () => {
  const { files, deps } = fake();
  install({ exePath: 'D:\\x\\AEA-Connect.exe', sim: 'both', codes: ['K7M2Q-9XWPA', 'ABCDE-FGH23'], env, deps });
  const cfg = JSON.parse(Object.values(files).find((c) => /"codes"/.test(c)));
  assert.deepEqual(cfg.codes, ['K7M2Q-9XWPA', 'ABCDE-FGH23']);
});

test('connect: lee varios códigos, también el campo antiguo, sin repetir ni inválidos', () => {
  assert.deepEqual(codesOf({ codes: ['k7m2q-9xwpa', 'mal', 'ABCDE-FGH23'], code: 'K7M2Q-9XWPA' }), ['K7M2Q-9XWPA', 'ABCDE-FGH23']);
  assert.deepEqual(codesOf({ code: 'ABCDE-FGH23' }), ['ABCDE-FGH23']);
  assert.deepEqual(codesOf({}), []);
});

test('connect: envía a la nube con cada código, relee los códigos y avisa si uno no vale', async () => {
  const sent = []; const logs = []; const status = { 'ABCDE-FGH23': 403 };
  const fetchFn = async (url, init) => { const code = init.headers['X-Pair']; sent.push({ url, code, body: init.body }); const st = status[code] || 200; return { ok: st === 200, status: st }; };
  let data = { lat: 40.4, lon: -3.5, alt_ft: 1000 }; let codes = ['K7M2Q-9XWPA'];
  const c = startCloud({ getCodes: () => codes, latest: () => data, log: (m) => logs.push(m), url: 'https://x.test', everyMs: 1e9, fetchFn });
  await c.tick();
  assert.equal(sent.length, 1); assert.equal(sent[0].url, 'https://x.test/live'); assert.equal(JSON.parse(sent[0].body).lat, 40.4);
  codes = ['K7M2Q-9XWPA', 'ABCDE-FGH23']; await c.tick();
  assert.deepEqual(sent.slice(1).map((x) => x.code).sort(), ['ABCDE-FGH23', 'K7M2Q-9XWPA'], 'un código añadido se usa sin reiniciar');
  assert.ok(logs.some((m) => /ABCDE-FGH23: la nube no reconoce/.test(m)));
  data = null; await c.tick();
  assert.equal(sent.length, 3, 'sin datos recientes no envía');
  c.stop();
});

test('connect: si la copia instalada aún está ocupada, reintenta y, si sigue, la aparta y copia la nueva', () => {
  let n = 0; const calls = [];
  const busy = Object.assign(new Error('busy'), { code: 'EBUSY' });
  // Se libera al tercer intento
  copyExe({ fs: { copyFileSync: () => { if (++n < 3) throw busy; calls.push('copiado'); } } }, 'a', 'b', { wait: 0 });
  assert.deepEqual(calls, ['copiado']);
  // Nunca se libera: se renombra la antigua y se copia
  const log = [];
  copyExe({ fs: { copyFileSync: () => { if (!log.includes('renombrado')) throw busy; log.push('copiado'); }, renameSync: () => log.push('renombrado'), rmSync: () => {} } }, 'a', 'b', { tries: 2, wait: 0 });
  assert.deepEqual(log, ['renombrado', 'copiado']);
  // Otros errores no se tapan
  assert.throws(() => copyExe({ fs: { copyFileSync: () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } } }, 'a', 'b', { wait: 0 }), /x/);
});
