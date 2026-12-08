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

/** Cada `everyMs` envía el último dato reciente. Un fallo de red no interrumpe nada: se reintenta en el siguiente envío. */
export function startCloud({ code, latest, log, url = CLOUD_URL, everyMs = 3000, fetchFn = globalThis.fetch }) {
  let lastMsg = '';
  const say = (m) => { if (m !== lastMsg) { lastMsg = m; log(m); } };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    const d = latest();
    if (!d) return;
    busy = true;
    try {
      const res = await fetchFn(`${url}/live`, { method: 'PUT', headers: { 'X-Pair': code, 'Content-Type': 'application/json' }, body: JSON.stringify(d), signal: AbortSignal.timeout(8000) });
      if (res.ok) say('Enviando la posición a la nube.');
      else if (res.status === 403) say('La nube no reconoce el código. Genera uno nuevo en la EFB (Ajustes → Simulador) y escríbelo aquí.');
      else say(`La nube respondió ${res.status}; se reintenta.`);
    } catch { say('Sin conexión con la nube; se reintenta.'); }
    finally { busy = false; }
  };
  const timer = setInterval(tick, everyMs);
  return { stop: () => clearInterval(timer), tick };
}
