// Envía la posición del simulador a la nube de la EFB, para verla en el móvil, la tablet u otro ordenador.
// El código de emparejamiento (Ajustes → Simulador en la EFB) identifica al piloto: solo permite enviar su posición.
export const CLOUD_URL = 'https://vaea-efb-sync.vaea-efb.workers.dev';
export const CODE_RE = /^[A-Z2-9]{5}-[A-Z2-9]{5}$/;

/** Acepta el código con o sin guion y en minúsculas; devuelve el formato XXXXX-XXXXX o null. */
export function normalizeCode(text) {
  const t = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (t.length !== 10) return null;
  const c = `${t.slice(0, 5)}-${t.slice(5)}`;
  return CODE_RE.test(c) ? c : null;
}

/** Lee los códigos de la configuración (admite el campo antiguo `code`), válidos y sin repetir. */
export function codesOf(cfg) {
  const all = [...(Array.isArray(cfg?.codes) ? cfg.codes : []), ...(cfg?.code ? [cfg.code] : [])];
  return [...new Set(all.map(normalizeCode).filter(Boolean))];
}

/**
 * Cada `everyMs` envía el último dato reciente a cada código. Los códigos se vuelven a leer en cada envío (`getCodes`),
 * así que añadir o quitar uno no obliga a reiniciar. Un fallo de red no interrumpe nada: se reintenta en el siguiente envío.
 */
export function startCloud({ getCodes, latest, log, url = CLOUD_URL, everyMs = 3000, fetchFn = globalThis.fetch }) {
  const last = new Map();
  const say = (code, m) => { if (last.get(code) !== m) { last.set(code, m); log(`${code}: ${m}`); } };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    const d = latest();
    const codes = getCodes();
    if (!d || !codes.length) return;
    busy = true;
    try {
      await Promise.all(codes.map(async (code) => {
        try {
          const res = await fetchFn(`${url}/live`, { method: 'PUT', headers: { 'X-Pair': code, 'Content-Type': 'application/json' }, body: JSON.stringify(d), signal: AbortSignal.timeout(8000) });
          if (res.ok) say(code, 'enviando la posición a la nube.');
          else if (res.status === 403) say(code, 'la nube no reconoce este código. Genera uno nuevo en la EFB (Ajustes → Simulador) y cámbialo aquí.');
          else say(code, `la nube respondió ${res.status}; se reintenta.`);
        } catch { say(code, 'sin conexión con la nube; se reintenta.'); }
      }));
    } finally { busy = false; }
  };
  const timer = setInterval(tick, everyMs);
  return { stop: () => clearInterval(timer), tick };
}
