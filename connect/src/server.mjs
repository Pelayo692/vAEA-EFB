// Servidor WebSocket local que usa la EFB (Ajustes → Simulador → Puente al simulador). Sin dependencias.
import http from 'node:http';
import crypto from 'node:crypto';

const frame = (text) => {
  const p = Buffer.from(text), n = p.length;
  return Buffer.concat([n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]), p]);
};

/** Arranca el servidor y envía a la EFB el último dato recibido cada segundo (si es reciente). */
export function startServer({ port, log }) {
  const clients = new Set();
  let last = null, lastAt = 0;

  const server = http.createServer((_req, res) => { res.writeHead(426); res.end('WebSocket requerido'); });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    clients.add(socket);
    log('EFB conectada.');
    socket.on('data', (d) => { if ((d[0] & 0x0f) === 0x8) socket.end(); });
    socket.on('close', () => { clients.delete(socket); log('EFB desconectada.'); });
    socket.on('error', () => clients.delete(socket));
  });
  const ready = new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, resolve);
  });

  setInterval(() => {
    // Sin datos recientes no se envía nada: así la EFB marca "sin señal" si el simulador se cierra.
    if (!last || Date.now() - lastAt > 5000 || typeof last.lat !== 'number' || typeof last.lon !== 'number') return;
    const msg = frame(JSON.stringify({ on_ground: false, ...last }));
    for (const c of clients) c.write(msg);
  }, 1000);

  const latest = () => (last && Date.now() - lastAt <= 5000 && typeof last.lat === 'number' && typeof last.lon === 'number' ? { on_ground: false, ...last } : null);
  return { ready, latest, publish(state) { last = { ...(last || {}), ...state }; lastAt = Date.now(); }, clear() { last = null; } };
}
