// X-Plane 12 (12.1.1 o posterior): lee la API web integrada del simulador, sin plugins.
const DATAREFS = {
  'sim/flightmodel/position/latitude': (v, o) => { o.lat = v; },
  'sim/flightmodel/position/longitude': (v, o) => { o.lon = v; },
  'sim/flightmodel/position/elevation': (v, o) => { o.alt_ft = v * 3.28084; },
  'sim/flightmodel/position/groundspeed': (v, o) => { o.gs_kt = v * 1.943844; },
  'sim/flightmodel/position/true_psi': (v, o) => { o.hdg_deg = (v + 360) % 360; },
  'sim/flightmodel/position/vh_ind_fpm': (v, o) => { o.vs_fpm = v; },
  'sim/flightmodel/failures/onground_any': (v, o) => { o.on_ground = v > 0; },
  'sim/flightmodel/weight/m_fuel_total': (v, o) => { o.fuel_kg = v; },
};

export async function runXPlane({ publish, log, host = 'localhost', port = 8086 }) {
  let reqId = 0;
  const findIds = async (base) => {
    const q = Object.keys(DATAREFS).map((n) => `filter[name]=${encodeURIComponent(n)}`).join('&');
    const res = await fetch(`http://${host}:${port}${base}/datarefs?${q}&fields=id,name`, { headers: { Accept: 'application/json' } });
    if (res.status === 403) throw new Error('X-Plane rechaza la conexión: en Settings → Network no pongas "Disable Incoming Traffic".');
    if (res.status === 404) throw new Error('X-Plane todavía no tiene un vuelo cargado.');
    if (!res.ok) throw new Error(`X-Plane respondió ${res.status}`);
    return Object.fromEntries(((await res.json()).data || []).map((d) => [d.id, d.name]));
  };

  async function once() {
    let base = null, ids = null, lastErr = null;
    for (const v of ['/api/v3', '/api/v2', '/api/v1']) {
      try { ids = await findIds(v); base = v; break; } catch (e) { lastErr = e; if (/rechaza|vuelo/.test(e.message)) throw e; }
    }
    if (!base) throw lastErr || new Error('No se pudo leer la API de X-Plane');
    if (!Object.keys(ids).length) throw new Error('X-Plane no devolvió los datos de vuelo.');
    await new Promise((resolve) => {
      const ws = new WebSocket(`ws://${host}:${port}${base}`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ req_id: ++reqId, type: 'dataref_subscribe_values', params: { datarefs: Object.keys(ids).map((id) => ({ id: Number(id) })) } }));
        log('X-Plane conectado: enviando posición a la EFB.');
      };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type === 'dataref_update_values' && m.data) {
          const out = {};
          for (const [id, val] of Object.entries(m.data)) {
            const apply = DATAREFS[ids[id]]; const v = Array.isArray(val) ? val[0] : val;
            if (apply && typeof v === 'number') apply(v, out);
          }
          publish(out);
        }
      };
      ws.onclose = () => resolve();
      ws.onerror = () => { try { ws.close(); } catch { /* ya cerrado */ } };
    });
  }

  let announced = false;
  for (;;) {
    try { if (!announced) { log('Buscando X-Plane (ábrelo y carga un vuelo)…'); announced = true; } await once(); announced = false; log('Se perdió la conexión con X-Plane. Reintentando…'); }
    catch (e) { if (!/fetch failed|ECONNREFUSED/.test(String(e.message) + String(e.cause?.code))) log(e.message); }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
