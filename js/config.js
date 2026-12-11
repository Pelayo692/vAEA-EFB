// ─────────────────────────────────────────────────────────────────────────────
//  CONFIGURACIÓN DE LA AEROLÍNEA — edita solo este archivo para personalizar la EFB
// ─────────────────────────────────────────────────────────────────────────────
export const CONFIG = {
  va: {
    name: 'Virtual Air Europa',
    short: 'vAEA',
    // Identificador de tu VA en vAMSYS (p. ej. "VTA3187", lo ves en Orwell). Si lo rellenas, la EFB
    // rechaza pilotos cuyo perfil indique otra aerolínea.
    vamsysId: '',
    // Escala de rangos (de menor a mayor). Se usa si vAMSYS no da rango, p. ej. al staff.
    // Requisitos de cada rango (como en vAMSYS): hay que cumplirlos todos a la vez, y se sube de rango de uno en uno.
    ranks: [
      { name: 'Cadet', hours: 0, points: 0, bonus: 0, pireps: 0 },
      { name: 'Junior Officer', hours: 50, points: 4000, bonus: 0, pireps: 20 },
      { name: 'Second Officer', hours: 125, points: 14000, bonus: 0, pireps: 0 },
      { name: 'First Officer', hours: 250, points: 30000, bonus: 2000, pireps: 0 },
      { name: 'Junior Captain', hours: 500, points: 60000, bonus: 3000, pireps: 0 },
      { name: 'Captain', hours: 1000, points: 100000, bonus: 5000, pireps: 0 },
      { name: 'Senior Captain', hours: 2000, points: 200000, bonus: 7500, pireps: 0 },
      { name: 'Commander', hours: 4000, points: 400000, bonus: 14000, pireps: 500 },
    ],
    accent: '#2d69e1', // color de marca (se usa en botones, selección, ruta activa)
    logoUrl: 'icons/icon-192.png',       // opcional: URL/ruta a un logo (SVG o PNG) para la barra superior
  },

  vamsys: {
    // Crea un cliente "Pilot API" en Orwell → Settings → API → API v3 y pega aquí su Client ID.
    // Redirect URI a registrar: la URL exacta donde publiques esta app (HTTPS).
    clientId: '1520',
    authorizeUrl: 'https://vamsys.io/oauth/authorize',
    tokenUrl: 'https://vamsys.io/oauth/token',
    apiBase: 'https://vamsys.io/api/v3/pilot',
    scopes: 'identity:basic pilot:read flights:read',
    redirectUri: '', // vacío = URL actual de la app (sin #hash)
    endpoints: { user: '/user', profile: '/profile', bookings: '/bookings' },
  },

  // Guardado de preferencias por piloto (foto de perfil, fondo, idioma, tema…) para que sigan al piloto en cualquier
  // navegador o dispositivo. Hace falta el pequeño servicio de worker/ (ver README). Vacío = solo en este dispositivo.
  sync: { url: 'https://vaea-efb-sync.vaea-efb.workers.dev' },

  // true = hay que iniciar sesión con vAMSYS para usar la EFB (así solo la usan pilotos de tu VA).
  requireLogin: true,
  // Muestra el botón "Probar en modo demostración" en la pantalla de acceso. Pon false en producción.
  allowDemo: true,

  // Proxy CORS opcional (ver proxy/worker.js). Se usa solo si el navegador bloquea una petición directa.
  proxy: { url: 'https://vaea-efb-proxy.vaea-efb.workers.dev/' },

  simbrief: { client: 'va-efb' },

  // Mapa base. {s} {z} {x} {y} estándar de Leaflet.
  map: {
    tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
  },

  // Documentos de la aerolínea que aparecen en "Cartas" (manual de operaciones, SOP…).
  // Las URL deben permitir CORS para abrirse dentro de la EFB; si no, se abren en una pestaña nueva.
  documents: [
    // { title: 'Manual de operaciones', url: 'https://tu-va.example/docs/fom.pdf' },
  ],

  // Valores de la sesión de demostración
  telemetry: { bridgeUrl: 'ws://localhost:8765' },
};

export const APP_VERSION = '1.0.0';
