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
    // Escala de rangos por horas de vuelo (de menor a mayor). Se usa si vAMSYS no da rango, p. ej. al staff.
    ranks: [
      { name: 'Cadet', hours: 0 }, { name: 'Junior Officer', hours: 50 }, { name: 'Second Officer', hours: 125 },
      { name: 'First Officer', hours: 250 }, { name: 'Junior Captain', hours: 500 }, { name: 'Captain', hours: 1000 },
      { name: 'Senior Captain', hours: 2000 }, { name: 'Commander', hours: 4000 },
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

  // true = hay que iniciar sesión con vAMSYS para usar la EFB (así solo la usan pilotos de tu VA).
  requireLogin: true,
  // Muestra el botón "Probar en modo demostración" en la pantalla de acceso. Pon false en producción.
  allowDemo: true,

  // Proxy CORS opcional (ver proxy/worker.js). Se usa solo si el navegador bloquea una petición directa.
  proxy: { url: '' },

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
