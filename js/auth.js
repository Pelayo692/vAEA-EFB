// OAuth 2.0 Authorization Code + PKCE (S256) contra vAMSYS. Sin secreto de cliente.
import { CONFIG } from './config.js';
import { netFetch } from './net.js';

const TOKEN_KEY = 'efb.vamsys.token';
const PKCE_KEY = 'efb.vamsys.pkce';

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 48) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function challengeFor(verifier) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

export const redirectUri = () => CONFIG.vamsys.redirectUri || `${location.origin}${location.pathname}`;

const readTok = () => { try { return JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null'); } catch { return null; } };
const writeTok = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, JSON.stringify(t)) : localStorage.removeItem(TOKEN_KEY); } catch { /* sin almacenamiento */ } };

export const isConfigured = () => !!CONFIG.vamsys.clientId;
export const isLoggedIn = () => !!readTok()?.access_token;

export async function login() {
  if (!isConfigured()) throw new Error('Falta el Client ID de vAMSYS en js/config.js');
  const verifier = rand(64);
  const state = rand(24);
  try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, redirectUri: redirectUri() })); } catch { throw new Error('El navegador bloquea el almacenamiento de sesión; no se puede iniciar sesión.'); }
  const u = new URL(CONFIG.vamsys.authorizeUrl);
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: CONFIG.vamsys.clientId,
    redirect_uri: redirectUri(),
    scope: CONFIG.vamsys.scopes,
    state,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: 'S256',
  }).toString();
  location.assign(u.toString());
}

async function tokenRequest(params) {
  const res = await netFetch(CONFIG.vamsys.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: CONFIG.vamsys.clientId, ...params }).toString(),
  });
  let body = null;
  try { body = await res.json(); } catch { /* cuerpo no JSON */ }
  if (!res.ok || !body?.access_token) {
    const e = new Error(body?.error_description || body?.error || `HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  // Los access tokens de vAMSYS duran 15 días y los refresh 30, según su documentación.
  const ttl = Number(body.expires_in) > 0 ? Number(body.expires_in) : 15 * 86400;
  return { access_token: body.access_token, refresh_token: body.refresh_token || null, expires_at: Date.now() + ttl * 1000 };
}

/** Si la URL trae ?code=… de vuelta de vAMSYS, lo canjea. Devuelve 'ok' | 'error:<msg>' | null (no era callback). */
export async function handleCallback() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  const clean = () => history.replaceState(null, '', `${location.pathname}${location.hash}`);
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null'); sessionStorage.removeItem(PKCE_KEY); } catch { /* nada */ }
  const err = q.get('error_description') || q.get('error');
  const code = q.get('code');
  const state = q.get('state');
  clean();
  if (err) return `error:${err}`;
  if (!saved || saved.state !== state) return 'error:La respuesta de vAMSYS no coincide con la solicitud (state). Inténtalo de nuevo.';
  try {
    writeTok(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: saved.redirectUri, code_verifier: saved.verifier }));
    return 'ok';
  } catch (e) {
    return `error:${e.message}`;
  }
}

/** Token de acceso válido; renueva con el refresh token si falta menos de un día. */
export async function getAccessToken() {
  let t = readTok();
  if (!t) throw Object.assign(new Error('Sin sesión'), { status: 401 });
  if (t.refresh_token && t.expires_at - Date.now() < 86400_000) {
    try {
      t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
      writeTok(t);
    } catch (e) {
      if (t.expires_at <= Date.now()) { writeTok(null); throw Object.assign(new Error('La sesión ha caducado'), { status: 401 }); }
    }
  } else if (t.expires_at <= Date.now()) {
    writeTok(null);
    throw Object.assign(new Error('La sesión ha caducado'), { status: 401 });
  }
  return t.access_token;
}

export const logout = () => writeTok(null);
