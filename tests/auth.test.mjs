// (El último test deja un fallo pasajero anotado: va al final.)
// La sesión de vAMSYS no debe cerrarse por renovaciones simultáneas ni por fallos pasajeros del servidor.
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.location = { origin: 'https://x', pathname: '/', search: '', hash: '' };
const realFetch = globalThis.fetch;
const { getAccessToken, refreshAccessToken } = await import('../js/auth.js');
const KEY = 'efb.vamsys.token';
const setTok = (o) => mem.set(KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r1', expires_at: Date.now() + 3600_000, ...o }));
const tokenResp = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const t = (name, fn) => test(name, async () => { try { await fn(); } finally { globalThis.fetch = realFetch; mem.clear(); } });

t('auth: varias peticiones a la vez hacen una sola renovación', async () => {
  setTok({}); let calls = 0;
  globalThis.fetch = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return tokenResp(200, { access_token: 'new', refresh_token: 'r2', expires_in: 1296000 }); };
  const all = await Promise.all(Array.from({ length: 6 }, () => getAccessToken()));
  assert.equal(calls, 1);
  assert.ok(all.every((x) => x === 'new'));
});

t('auth: si el refresh token es rechazado, la sesión se cierra', async () => {
  setTok({}); globalThis.fetch = async () => tokenResp(400, { error: 'invalid_grant' });
  await assert.rejects(getAccessToken(), /caducado/);
  assert.equal(mem.get(KEY), undefined);
});

t('auth: tras un 401 de la API se puede forzar la renovación', async () => {
  setTok({ expires_at: Date.now() + 10 * 86400_000 });
  globalThis.fetch = async () => tokenResp(200, { access_token: 'fresh', refresh_token: 'r9', expires_in: 1296000 });
  assert.equal(await refreshAccessToken(), 'fresh');
  assert.equal(JSON.parse(mem.get(KEY)).access_token, 'fresh');
});

t('auth: un fallo del servidor al renovar no cierra la sesión', async () => {
  setTok({}); globalThis.fetch = async () => tokenResp(503);
  assert.equal(await getAccessToken(), 'old');
  assert.ok(mem.get(KEY));
});
