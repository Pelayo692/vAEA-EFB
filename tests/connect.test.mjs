import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startCloud, normalizeCode } from '../connect/src/cloud.mjs';
import { install, uninstall, isInstalled, vbsFor, installDir, RUN_KEY } from '../connect/src/install.mjs';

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
  install({ exePath: 'D:\\x\\AEA-Connect.exe', sim: 'both', code: 'K7M2Q-9XWPA', env, deps });
  assert.ok(Object.values(files).some((c) => /"code": "K7M2Q-9XWPA"/.test(c)));
});

test('connect: envía a la nube la posición reciente con el código y avisa si no lo reconoce', async () => {
  const sent = []; const logs = []; let status = 200;
  const fetchFn = async (url, init) => { sent.push({ url, init }); return { ok: status === 200, status }; };
  let data = { lat: 40.4, lon: -3.5, alt_ft: 1000 };
  const c = startCloud({ code: 'K7M2Q-9XWPA', latest: () => data, log: (m) => logs.push(m), url: 'https://x.test', everyMs: 1e9, fetchFn });
  await c.tick();
  assert.equal(sent[0].url, 'https://x.test/live');
  assert.equal(sent[0].init.method, 'PUT');
  assert.equal(sent[0].init.headers['X-Pair'], 'K7M2Q-9XWPA');
  assert.equal(JSON.parse(sent[0].init.body).lat, 40.4);
  data = null; await c.tick();
  assert.equal(sent.length, 1, 'sin datos recientes no envía');
  data = { lat: 1, lon: 1 }; status = 403; await c.tick();
  assert.ok(logs.some((m) => /no reconoce el código/.test(m)));
  c.stop();
});
