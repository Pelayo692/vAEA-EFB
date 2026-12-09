import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { clean, Live, makeCode, cleanLive, clearWhoCache } from '../worker/sync-worker.js';

const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, m }; };
const env = (extra = {}) => ({ ALLOWED_ORIGIN: 'https://efb.example.com', PREFS: kv(), ...extra });
const realFetch = globalThis.fetch;
const asPilot = (id, airline = 7521) => { globalThis.fetch = async (url, init) => (/Bearer good-/.test(init.headers.Authorization) ? new Response(JSON.stringify({ data: { id, airline_id: airline } }), { status: 200 }) : new Response('{}', { status: 403 })); };
const req = (method, token, body, origin = 'https://efb.example.com') => new Request('https://sync.example.workers.dev/prefs', { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const t = (name, fn) => test(name, async () => { clearWhoCache(); try { await fn(); } finally { globalThis.fetch = realFetch; } });

t('worker: guarda y devuelve las preferencias de cada piloto por separado', async () => {
  const e = env(); asPilot(1);
  const b = { updated: 1000, settings: { lang: 'en', theme: 'night', simbriefUser: 'ana' }, wallpaper: { kind: 'preset', id: 'cielo' }, avatar: 'data:image/jpeg;base64,AAAA' };
  assert.equal((await worker.fetch(req('PUT', 'good-aaaaaaaaaa', b), e)).status, 200);
  const got = await (await worker.fetch(req('GET', 'good-aaaaaaaaaa'), e)).json();
  assert.equal(got.settings.lang, 'en'); assert.equal(got.avatar, b.avatar); assert.equal(got.wallpaper.id, 'cielo'); assert.equal(got.updated, 1000);
  asPilot(2);
  assert.deepEqual(await (await worker.fetch(req('GET', 'good-bbbbbbbbbb'), e)).json(), {});
});

t('worker: sin token o con token no válido no entra', async () => {
  const e = env(); asPilot(1);
  assert.equal((await worker.fetch(req('GET', null), e)).status, 401);
  assert.equal((await worker.fetch(req('GET', 'bad-aaaaaaaaaaaa'), e)).status, 401);
});

t('worker: solo responde a la dirección de la EFB (CORS)', async () => {
  const e = env(); asPilot(1);
  assert.equal((await worker.fetch(req('GET', 'good-aaaaaaaaaa', null, 'https://otro.com'), e)).status, 403);
  const ok = await worker.fetch(req('GET', 'good-aaaaaaaaaa'), e);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://efb.example.com');
});

t('worker: AIRLINE_ID limita el acceso a pilotos de la VA', async () => {
  const e = env({ AIRLINE_ID: '7521' }); asPilot(1, 999);
  assert.equal((await worker.fetch(req('GET', 'good-aaaaaaaaaa'), e)).status, 403);
  asPilot(1, 7521);
  assert.equal((await worker.fetch(req('GET', 'good-aaaaaaaaaa'), e)).status, 200);
});

t('worker: limpia lo que no se espera y los archivos demasiado grandes', () => {
  const c = clean({ settings: { lang: 'fr', theme: 'day', evil: 'x', mapNight: 'yes' }, wallpaper: { kind: 'image', data: 'javascript:alert(1)' }, avatar: 'http://x/y.png', extra: 1 });
  assert.deepEqual(c.settings, { theme: 'day' }); assert.equal(c.wallpaper, undefined); assert.equal(c.avatar, '');
  assert.equal(clean({ avatar: `data:image/jpeg;base64,${'A'.repeat(400000)}` }).avatar, '');
});

// ---- Relé de telemetría ----
const fakeLive = () => {
  const objs = new Map();
  return { idFromName: (n) => n, get: (id) => {
    if (!objs.has(id)) { const st = new Map(); objs.set(id, new Live({ storage: { get: async (k) => st.get(k), put: async (k, v) => { st.set(k, v); } } })); }
    const o = objs.get(id); return { fetch: (url, init) => o.fetch(new Request(url, init)) };
  } };
};
const api = (path, method, token, extra = {}) => new Request(`https://sync.example.workers.dev${path}`, { method, headers: { Origin: 'https://efb.example.com', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra.headers }, body: extra.body });
const push = (e, code, body) => worker.fetch(new Request('https://sync.example.workers.dev/live', { method: 'PUT', headers: { 'X-Pair': code }, body: JSON.stringify(body) }), e);

t('relé: el código tiene el formato esperado y cambia', async () => {
  const a = makeCode(), b = makeCode();
  assert.match(a, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/); assert.notEqual(a, b);
});

t('relé: AEA Connect envía con el código y la EFB lo recibe con su sesión', async () => {
  const e = env({ LIVE: fakeLive() }); asPilot(1);
  const { code } = await (await worker.fetch(api('/pair', 'GET', 'good-aaaaaaaaaa'), e)).json();
  assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  assert.equal((await worker.fetch(api('/pair', 'GET', 'good-aaaaaaaaaa'), e).then((r) => r.json())).code, code, 'el código es estable');
  assert.equal((await push(e, code, { lat: 40.47, lon: -3.56, alt_ft: 2100, gs_kt: 160, hdg_deg: 321, on_ground: false })).status, 200);
  const got = await (await worker.fetch(api('/live?trail=1', 'GET', 'good-aaaaaaaaaa'), e)).json();
  assert.equal(got.live, true); assert.equal(got.data.lat, 40.47); assert.equal(got.data.alt_ft, 2100); assert.equal(got.trail.length, 1);
});

t('relé: un código desconocido o mal formado no escribe', async () => {
  const e = env({ LIVE: fakeLive() }); asPilot(1);
  assert.equal((await push(e, 'ABCDE-FGHJK', { lat: 1, lon: 1 })).status, 403);
  assert.equal((await push(e, 'nope', { lat: 1, lon: 1 })).status, 400);
});

t('relé: otro piloto no ve mi avión; sin emparejar no hay datos', async () => {
  const e = env({ LIVE: fakeLive() }); asPilot(1);
  const { code } = await (await worker.fetch(api('/pair', 'GET', 'good-aaaaaaaaaa'), e)).json();
  await push(e, code, { lat: 10, lon: 10 });
  asPilot(2);
  assert.deepEqual(await (await worker.fetch(api('/live', 'GET', 'good-bbbbbbbbbb'), e)).json(), { paired: false, live: false });
  assert.equal((await worker.fetch(api('/live', 'GET', null), e)).status, 401);
});

t('relé: un código nuevo invalida el anterior', async () => {
  const e = env({ LIVE: fakeLive() }); asPilot(1);
  const first = (await (await worker.fetch(api('/pair', 'GET', 'good-aaaaaaaaaa'), e)).json()).code;
  const second = (await (await worker.fetch(api('/pair', 'POST', 'good-aaaaaaaaaa'), e)).json()).code;
  assert.notEqual(first, second);
  assert.equal((await push(e, first, { lat: 1, lon: 1 })).status, 403);
  assert.equal((await push(e, second, { lat: 1, lon: 1 })).status, 200);
});

t('relé: limpia los datos y descarta posiciones imposibles', async () => {
  assert.equal(cleanLive({ lat: 95, lon: 0 }), null);
  assert.equal(cleanLive({ lat: 'x', lon: 0 }), null);
  const c = cleanLive({ lat: 1, lon: 2, alt_ft: 'mucho', hack: 1, on_ground: 'si' });
  assert.equal(c.alt_ft, null); assert.equal(c.on_ground, false); assert.equal('hack' in c, false);
});

t('relé: guarda el despegue para el tiempo de vuelo', async () => {
  const e = env({ LIVE: fakeLive() }); asPilot(1);
  const { code } = await (await worker.fetch(api('/pair', 'GET', 'good-aaaaaaaaaa'), e)).json();
  await push(e, code, { lat: 40, lon: -3, gs_kt: 0, on_ground: true });
  assert.equal((await (await worker.fetch(api('/live', 'GET', 'good-aaaaaaaaaa'), e)).json()).offAt, null);
  await push(e, code, { lat: 40, lon: -3, gs_kt: 150, on_ground: false });
  const a = await (await worker.fetch(api('/live', 'GET', 'good-aaaaaaaaaa'), e)).json();
  assert.ok(a.offAt > 0); assert.equal(a.onAt, null);
  await push(e, code, { lat: 41, lon: -3, gs_kt: 20, on_ground: true });
  assert.ok((await (await worker.fetch(api('/live', 'GET', 'good-aaaaaaaaaa'), e)).json()).onAt >= a.offAt);
});

t('worker: ground — el plugin sube el estado y recibe las órdenes; la EFB las encola y lee', async () => {
  const e = env(); asPilot(5);
  const lives = new Map();
  e.LIVE = { idFromName: (n) => n, get: (id) => { if (!lives.has(id)) lives.set(id, new Live({ storage: { get: async () => null, put: async () => {} } })); const l = lives.get(id); return { fetch: (url, init) => l.fetch(new Request(url, init)) }; } };
  const pair = await (await worker.fetch(new Request('https://x/pair', { headers: { Origin: 'https://efb.example.com', Authorization: 'Bearer good-aaaaaaaaaa' } }), e)).json();
  const efb = (method, body) => worker.fetch(new Request('https://x/ground', { method, headers: { Origin: 'https://efb.example.com', Authorization: 'Bearer good-aaaaaaaaaa' }, body: body ? JSON.stringify(body) : undefined }), e);
  const plugin = (state, code = pair.code) => worker.fetch(new Request('https://x/ground', { method: 'PUT', headers: { 'X-Pair': code }, body: JSON.stringify(state) }), e);
  assert.equal((await plugin({ ok: true }, 'AAAAA-BBBBB')).status, 403);
  assert.equal((await (await plugin({ ok: true, acf: 'b738' })).json()).watch, false);
  const g = await (await efb('GET')).json();
  assert.equal(g.online, true); assert.equal(g.data.acf, 'b738');
  assert.equal((await efb('POST', { a: 'rm -rf' })).status, 400);
  assert.equal((await efb('POST', { a: 'door_open', door: 'X9' })).status, 400);
  assert.equal((await efb('POST', { a: 'fuel', kg: 99999 })).status, 400);
  assert.equal((await efb('POST', { a: 'board', pax: 9999 })).status, 400);
  assert.equal((await efb('POST', { a: 'door_open', door: 'L1', extra: 1 })).status, 200);
  assert.equal((await efb('POST', { a: 'gpu' })).status, 200);
  const r = await (await plugin({ ok: true })).json();
  assert.deepEqual(r.cmds, [{ a: 'door_open', door: 'L1' }, { a: 'gpu' }]); assert.equal(r.watch, true);
  assert.deepEqual((await (await plugin({ ok: true })).json()).cmds, []);
  asPilot(6);
  assert.equal((await (await worker.fetch(new Request('https://x/ground', { headers: { Origin: 'https://efb.example.com', Authorization: 'Bearer good-bbbbbbbbbb' } }), e)).json()).paired, false);
});

t('worker: recuerda quién es el piloto y distingue un límite de vAMSYS de una sesión no válida', async () => {
  const e = env(); let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ data: { id: 3, airline_id: 7521 } }), { status: 200 }); };
  for (let i = 0; i < 5; i++) assert.equal((await worker.fetch(req('GET', 'good-cccccccccc'), e)).status, 200);
  assert.equal(calls, 1);
  clearWhoCache();
  globalThis.fetch = async () => new Response('{}', { status: 429 });
  assert.equal((await worker.fetch(req('GET', 'good-dddddddddd'), e)).status, 502);
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  assert.equal((await worker.fetch(req('GET', 'good-eeeeeeeeee'), e)).status, 401);
});

test('worker: cleanCmd de embarque limpia los campos', async () => {
  const { cleanCmd } = await import('../worker/sync-worker.js');
  assert.deepEqual(cleanCmd({ a: 'board', what: 'x', speed: 'zzz', pax: 150.4, cargo: 3000, extra: 1 }), { a: 'board', what: 'all', speed: 'real', pax: 150, cargo: 3000 });
  assert.equal(cleanCmd({ a: 'board', pax: -3 }), null);
  assert.deepEqual(cleanCmd({ a: 'board_stop' }), { a: 'board_stop' });
});

test('worker: cleanCmd de uplink exige un usuario válido', async () => {
  const { cleanCmd } = await import('../worker/sync-worker.js');
  assert.deepEqual(cleanCmd({ a: 'uplink', user: '123456', x: 1 }), { a: 'uplink', user: '123456' });
  assert.equal(cleanCmd({ a: 'uplink', user: 'a b;c' }), null);
  assert.equal(cleanCmd({ a: 'uplink' }), null);
});

test('worker: cleanCmd de catering', async () => {
  const { cleanCmd } = await import('../worker/sync-worker.js');
  assert.deepEqual(cleanCmd({ a: 'catering', speed: 'fast', x: 1 }), { a: 'catering', speed: 'fast' });
  assert.deepEqual(cleanCmd({ a: 'catering', speed: '??' }), { a: 'catering', speed: 'real' });
});
