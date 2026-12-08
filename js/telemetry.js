// Telemetría del simulador. Un navegador no puede hablar con el simulador, así que hay dos orígenes:
//  · demo   → simula el vuelo sobre la ruta del plan (para probar y para demostraciones)
//  · cloud  → la posición llega por el servicio en la nube de la EFB (AEA Connect la envía desde el PC del simulador);
//             sirve en cualquier dispositivo: móvil, tablet u otro ordenador.
//  · bridge → WebSocket a un programa local que lee tu simulador (MSFS, X-Plane, P3D…).
// Mensaje JSON esperado del puente (una vez por segundo, o más):
//   { "lat": 40.47, "lon": -3.56, "alt_ft": 2100, "gs_kt": 160, "hdg_deg": 321, "vs_fpm": 0, "on_ground": false, "fuel_kg": 5400 }
import { pick, num } from './util.js';
import { buildRoute, pointAt } from './nav.js';
import { todPlan } from './calc.js';
import { CONFIG } from './config.js';
import { getAccessToken } from './auth.js';

export const telemetry = {
  mode: 'off',
  status: 'off', // off | connecting | live | lost
  data: null,
  _subs: new Set(),
  _timer: null, _ws: null, _lastMsg: 0, _watch: null,
  trail: [],        // recorrido real del avión: { lat, lon, alt }, para el rastro por altura del mapa
  _trailKey: null,
  _offAt: null, _onAt: null, // despegue y toma de tierra (ms): solo cuenta el tiempo en el aire
  _simT: 0,

  /** Un vuelo distinto empieza un rastro nuevo; el mismo vuelo conserva el suyo aunque cambie la conexión. */
  setTrailKey(key) { if (key !== this._trailKey) { this._trailKey = key; this._needTrail = true; this.trail = []; this._offAt = null; this._onAt = null; } },

  /** Tiempo de vuelo en segundos (desde que despega hasta que toca tierra), o null si todavía no ha despegado. */
  flightTimeS(nowMs) {
    if (this._offAt === null) return null;
    return Math.max(0, ((this._onAt ?? nowMs) - this._offAt) / 1000);
  },

  _track(d, now) {
    if (!d.onGround && (d.gsKt ?? 0) > 40) { if (this._offAt === null) this._offAt = now; this._onAt = null; }
    else if (d.onGround && this._offAt !== null && this._onAt === null) this._onAt = now;
  },

  _record(d) {
    if (!d || d.lat === null || d.lon === null) return;
    const t = this.trail, last = t[t.length - 1], alt = d.altFt ?? 0;
    if (last) {
      const k = Math.cos((d.lat * Math.PI) / 180);
      const nm = Math.hypot((d.lat - last.lat) * 60, (d.lon - last.lon) * 60 * k);
      if (nm < 0.15 && Math.abs(alt - last.alt) < 150) return;
    }
    t.push({ lat: d.lat, lon: d.lon, alt });
    if (t.length > 8000) this.trail = t.filter((_, i) => i % 2 === 0 || i === t.length - 1);
  },

  subscribe(fn) { this._subs.add(fn); return () => this._subs.delete(fn); },
  _emit() { this._subs.forEach((fn) => fn(this.data, this.status)); },

  stop() {
    clearInterval(this._timer); clearInterval(this._watch);
    this._timer = null; this._watch = null;
    if (this._ws) { this._ws.onclose = null; try { this._ws.close(); } catch { /* ya cerrado */ } this._ws = null; }
    this.mode = 'off'; this.status = 'off'; this.data = null;
    this._emit();
  },

  startBridge(url) {
    this.stop();
    this.mode = 'bridge';
    const connect = () => {
      this.status = 'connecting'; this._emit();
      let ws;
      try { ws = new WebSocket(url); } catch { this.status = 'lost'; this._emit(); return; }
      this._ws = ws;
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data);
          const lat = num(pick(m, ['lat', 'latitude'])), lon = num(pick(m, ['lon', 'lng', 'longitude']));
          if (lat === null || lon === null) return;
          this.data = {
            lat, lon,
            altFt: num(pick(m, ['alt_ft', 'altFt', 'altitude_ft', 'altitude'])),
            gsKt: num(pick(m, ['gs_kt', 'gsKt', 'groundspeed', 'gs'])),
            hdg: num(pick(m, ['hdg_deg', 'hdg', 'heading'])),
            vsFpm: num(pick(m, ['vs_fpm', 'vsFpm', 'vs'])),
            onGround: !!pick(m, ['on_ground', 'onGround'], false),
            fuelKg: num(pick(m, ['fuel_kg', 'fuelKg'])),
            t: Date.now(),
          };
          this._record(this.data); this._track(this.data, Date.now());
          this._lastMsg = Date.now();
          if (this.status !== 'live') this.status = 'live';
          this._emit();
        } catch { /* mensaje no válido: se ignora */ }
      };
      ws.onclose = () => { if (this.mode !== 'bridge') return; this.status = 'lost'; this._emit(); setTimeout(() => { if (this.mode === 'bridge') connect(); }, 3000); };
      ws.onerror = () => { try { ws.close(); } catch { /* nada */ } };
    };
    connect();
    this._watch = setInterval(() => {
      if (this.status === 'live' && Date.now() - this._lastMsg > 5000) { this.status = 'lost'; this._emit(); }
    }, 1000);
  },

  /** Recibe la posición que AEA Connect envía a la nube. Consulta cada 3 s con la sesión de vAMSYS del piloto. */
  startCloud() {
    this.stop();
    this.mode = 'cloud'; this.status = 'connecting'; this.paired = null; this._emit();
    const base = String(CONFIG.sync?.url || '').replace(/\/$/, '');
    let busy = false; this._needTrail = true;
    const poll = async () => {
      if (busy || this.mode !== 'cloud') return;
      busy = true;
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('sin sesión');
        const res = await fetch(`${base}/live${this._needTrail ? '?trail=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(`live ${res.status}`);
        const m = await res.json();
        if (this.mode !== 'cloud') return;
        this.paired = m.paired !== false;
        if (m.live && m.data) {
          const d = m.data;
          if (this._needTrail && Array.isArray(m.trail) && m.trail.length > this.trail.length) this.trail = m.trail.map(([lat, lon, alt]) => ({ lat, lon, alt }));
          this._needTrail = false;
          const now = Date.now();
          this.data = { lat: d.lat, lon: d.lon, altFt: d.alt_ft, gsKt: d.gs_kt, hdg: d.hdg_deg, vsFpm: d.vs_fpm, onGround: !!d.on_ground, fuelKg: d.fuel_kg, t: now - (m.age || 0) };
          this._record(this.data);
          if (m.offAt) { this._offAt = m.offAt; this._onAt = m.onAt || null; } else this._track(this.data, now);
          this._lastMsg = now; this.status = 'live';
        } else { this.status = this.paired ? 'lost' : 'off'; }
      } catch { this.status = 'lost'; }
      finally { busy = false; this._emit(); }
    };
    this._timer = setInterval(poll, 3000);
    poll();
    return true;
  },

  startDemo(flight, speed = 20) {
    this.stop();
    const route = buildRoute(flight);
    if (route.pts.length < 2) return false;
    this.mode = 'demo'; this.status = 'live';
    this._simT = 0; this._offAt = null; this._onAt = null; this.trail = [];
    const cruise = flight?.ofp?.cruiseAlt || flight?.cruiseAlt || 35000;
    const dest = flight?.ofp?.destination?.elevFt ?? 0;
    const orig = flight?.ofp?.origin?.elevFt ?? 0;
    const tod = todPlan({ altFrom: cruise, altTo: dest, gsKt: 430 }).distNm;
    const climb = Math.min(110, route.total * 0.25);
    const fuel0 = flight?.ofp?.fuel?.ramp ? flight.ofp.fuel.ramp * (flight.ofp.units === 'lb' ? 0.4536 : 1) : 6000;
    const burn = flight?.ofp?.fuel?.trip && route.total ? (flight.ofp.fuel.trip * (flight.ofp.units === 'lb' ? 0.4536 : 1)) / route.total : 4;
    let along = 0, last = Date.now();
    const tick = () => {
      const now = Date.now(), dt = Math.min(2, (now - last) / 1000); last = now;
      const frac = along / Math.max(1, route.total);
      const todAt = Math.max(climb, route.total - tod);
      const alt = along < climb ? orig + (cruise - orig) * (along / climb) : along > todAt ? dest + (cruise - dest) * Math.max(0, (route.total - along) / Math.max(1, route.total - todAt)) : cruise;
      const gs = along < 3 ? 20 + along * 40 : along > route.total - 3 ? 150 : alt < 10000 ? 250 : 430;
      along = Math.min(route.total, along + (gs / 3600) * dt * speed);
      const p = pointAt(route, along);
      this.data = {
        lat: p.lat, lon: p.lon, altFt: Math.round(alt), gsKt: Math.round(gs), hdg: Math.round(p.hdg),
        vsFpm: along < climb ? 1800 : along > todAt ? -1500 : 0,
        onGround: along < 1.5 || along >= route.total - 0.5,
        fuelKg: Math.max(0, fuel0 - burn * along), t: now,
      };
      void frac;
      this._simT += dt * speed * 1000;
      this.data.simT = this._simT;
      this._record(this.data); this._track(this.data, this._simT);
      this._emit();
      if (along >= route.total) { clearInterval(this._timer); this._timer = null; }
    };
    this._timer = setInterval(tick, 1000);
    tick();
    return true;
  },
};
