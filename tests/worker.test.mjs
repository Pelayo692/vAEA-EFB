import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { clean } from '../worker/sync-worker.js';

const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, m }; };
const env = (extra = {}) => ({ ALLOWED_ORIGIN: 'https://efb.example.com', PREFS: kv(), ...extra });
const realFetch = globalThis.fetch;
const asPilot = (id, airline = 7521) => { globalThis.fetch = async (url, init) => (/Bearer good-/.test(init.headers.Authorization) ? new Response(JSON.stringify({ data: { id, airline_id: airline } }), { status: 200 }) : new Response('{}', { status: 403 })); };
const req = (method, token, body, origin = 'https://efb.example.com') => new Request('https://sync.example.workers.dev/prefs', { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const t = (name, fn) => test(name, async () => { try { await fn(); } finally { globalThis.fetch = realFetch; } });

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
