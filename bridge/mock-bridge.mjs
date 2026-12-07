#!/usr/bin/env node
// Puente de PRUEBA: emite una posición simulada por WebSocket, sin dependencias (solo Node 18+).
// Sirve para comprobar el modo "Puente al simulador" de la EFB y como referencia del formato.
//   node bridge/mock-bridge.mjs [puerto=8765] [lat=40.4719] [lon=-3.5626] [rumbo=60]
// Para un simulador real, escribe un programa que lea MSFS (SimConnect), X-Plane (UDP/web API) o P3D y
// envíe este mismo JSON cada segundo (ver README, apartado "Conectar el simulador").
import http from 'node:http';
import crypto from 'node:crypto';

const [port = 8765, lat0 = 40.4719, lon0 = -3.5626, hdg = 60] = process.argv.slice(2).map(Number);
const clients = new Set();

function frame(text) {
  const payload = Buffer.from(text);
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]);
  return Buffer.concat([head, payload]);
}

const server = http.createServer((_req, res) => { res.writeHead(426); res.end('WebSocket requerido'); });
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  clients.add(socket);
  socket.on('data', (d) => { if ((d[0] & 0x0f) === 0x8) socket.end(); }); // cierre del cliente
  socket.on('close', () => clients.delete(socket));
  socket.on('error', () => clients.delete(socket));
});

let t = 0;
setInterval(() => {
  t += 1;
  const gs = 250, distNm = (gs / 3600) * t * 10; // 10× para ver movimiento
  const lat = lat0 + (distNm / 60) * Math.cos(hdg * Math.PI / 180);
  const lon = lon0 + (distNm / 60) * Math.sin(hdg * Math.PI / 180) / Math.cos(lat0 * Math.PI / 180);
  const msg = JSON.stringify({ lat, lon, alt_ft: Math.min(35000, 2000 + t * 120), gs_kt: gs, hdg_deg: hdg, vs_fpm: 1800, on_ground: false, fuel_kg: 5200 - t });
  for (const c of clients) c.write(frame(msg));
}, 1000);

server.listen(port, () => console.log(`Puente de prueba escuchando en ws://localhost:${port}`));
