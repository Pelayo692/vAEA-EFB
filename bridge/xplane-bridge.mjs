#!/usr/bin/env node
// Puente X-Plane 12 → EFB. Lee la posición con la API web que trae X-Plane (12.1.1 o posterior, sin plugins)
// y la reenvía a la EFB por WebSocket, en el formato que espera Ajustes → Simulador → Puente al simulador.
//
//   node bridge/xplane-bridge.mjs [puertoEFB=8765] [puertoXPlane=8086]
//
// Necesita Node 22 o posterior (https://nodejs.org). No instala ni descarga nada más.
import http from 'node:http';
import crypto from 'node:crypto';

const [efbPort = 8765, xpPort = 8086] = process.argv.slice(2).map(Number);
const HOST = process.env.XPLANE_HOST || 'localhost';

if (typeof WebSocket === 'undefined') {
  console.error('Este puente necesita Node 22 o posterior. Descárgalo en https://nodejs.org y vuelve a intentarlo.');
  process.exit(1);
}

// Dato de X-Plane → campo del mensaje de la EFB (con su conversión de unidades).
const DATAREFS = {
  'sim/flightmodel/position/latitude': (v, o) => { o.lat = v; },
  'sim/flightmodel/position/longitude': (v, o) => { o.lon = v; },
  'sim/flightmodel/position/elevation': (v, o) => { o.alt_ft = v * 3.28084; },          // m → ft
  'sim/flightmodel/position/groundspeed': (v, o) => { o.gs_kt = v * 1.943844; },         // m/s → kt
  'sim/flightmodel/position/true_psi': (v, o) => { o.hdg_deg = (v + 360) % 360; },       // rumbo verdadero
  'sim/flightmodel/position/vh_ind_fpm': (v, o) => { o.vs_fpm = v; },                    // ft/min
  'sim/flightmodel/failures/onground_any': (v, o) => { o.on_ground = v > 0; },
  'sim/flightmodel/weight/m_fuel_total': (v, o) => { o.fuel_kg = v; },                   // kg
};

const state = {};            // último valor de cada dato, ya convertido
let xpStatus = 'esperando';  // esperando | conectado
const clients = new Set();

// ── Servidor WebSocket hacia la EFB (sin dependencias) ─────────────────────
const frame = (text) => {
  const p = Buffer.from(text), n = p.length;
  return Buffer.concat([n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]), p]);
};
const server = http.createServer((_req, res) => { res.writeHead(426); res.end('WebSocket requerido'); });
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  clients.add(socket);
  console.log('EFB conectada.');
  socket.on('data', (d) => { if ((d[0] & 0x0f) === 0x8) socket.end(); });
  socket.on('close', () => { clients.delete(socket); console.log('EFB desconectada.'); });
  socket.on('error', () => clients.delete(socket));
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${efbPort} ya está en uso (¿otro puente abierto?).` : e.message);
  process.exit(1);
});
server.listen(efbPort, () => console.log(`Puente listo para la EFB en ws://localhost:${efbPort}`));

// Solo se envía cuando X-Plane ya ha dado posición: así la EFB marca "sin señal" si el simulador no está.
setInterval(() => {
  if (xpStatus !== 'conectado' || typeof state.lat !== 'number' || typeof state.lon !== 'number') return;
  const msg = frame(JSON.stringify({ on_ground: false, ...state }));
  for (const c of clients) c.write(msg);
}, 1000);

// ── Cliente de la API web de X-Plane ───────────────────────────────────────
let reqId = 0, lastLog = '';
const log = (m) => { if (m !== lastLog) { lastLog = m; console.log(m); } };

async function findIds(base) {
  const names = Object.keys(DATAREFS);
  const url = `http://${HOST}:${xpPort}${base}/datarefs?${names.map((n) => `filter[name]=${encodeURIComponent(n)}`).join('&')}&fields=id,name`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 403) throw new Error('X-Plane rechaza la conexión: en Settings → Network no pongas "Disable Incoming Traffic".');
  if (res.status === 404) throw new Error('X-Plane todavía no tiene un vuelo cargado.');
  if (!res.ok) throw new Error(`X-Plane respondió ${res.status}`);
  const list = (await res.json()).data || [];
  return Object.fromEntries(list.map((d) => [d.id, d.name]));
}

async function connectOnce() {
  let base = null, ids = null, lastErr = null;
  for (const v of ['/api/v3', '/api/v2', '/api/v1']) {
    try { ids = await findIds(v); base = v; break; } catch (e) { lastErr = e; if (/rechaza|vuelo/.test(e.message)) throw e; }
  }
  if (!base) throw lastErr || new Error('No se pudo leer la API de X-Plane');
  if (!Object.keys(ids).length) throw new Error('X-Plane no devolvió los datos de vuelo.');

  await new Promise((resolve) => {
    const ws = new WebSocket(`ws://${HOST}:${xpPort}${base}`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ req_id: ++reqId, type: 'dataref_subscribe_values', params: { datarefs: Object.keys(ids).map((id) => ({ id: Number(id) })) } }));
      xpStatus = 'conectado';
      log('X-Plane conectado: enviando posición a la EFB.');
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'dataref_update_values' && m.data) {
        for (const [id, val] of Object.entries(m.data)) {
          const apply = DATAREFS[ids[id]]; const v = Array.isArray(val) ? val[0] : val;
          if (apply && typeof v === 'number') apply(v, state);
        }
      } else if (m.type === 'result' && m.success === false) log(`X-Plane: ${m.error_message || 'error'}`);
    };
    ws.onclose = () => { xpStatus = 'esperando'; resolve(); };
    ws.onerror = () => { try { ws.close(); } catch { /* ya cerrado */ } };
  });
}

(async function loop() {
  for (;;) {
    try {
      log('Buscando X-Plane (¿está abierto y con un vuelo cargado?)…');
      await connectOnce();
      log('Se perdió la conexión con X-Plane. Reintentando…');
    } catch (e) {
      log(e.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(e.message) ? 'No encuentro X-Plane. Ábrelo y carga un vuelo; se conectará solo.' : e.message);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
})();
