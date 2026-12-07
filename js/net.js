import { CONFIG } from './config.js';

/**
 * fetch con reserva por proxy: solo si la petición directa falla a nivel de red/CORS
 * (fetch lanza TypeError) y hay un proxy configurado. Un 4xx/5xx NO reintenta.
 */
export async function netFetch(url, opts = {}) {
  try {
    return await fetch(url, opts);
  } catch (err) {
    const proxy = CONFIG.proxy?.url;
    if (!proxy) throw err;
    return fetch(`${proxy}${proxy.includes('?') ? '&' : '?'}url=${encodeURIComponent(url)}`, opts);
  }
}

export async function getJson(url, opts) {
  const res = await netFetch(url, opts);
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

export async function getText(url, opts) {
  const res = await netFetch(url, opts);
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.text();
}
