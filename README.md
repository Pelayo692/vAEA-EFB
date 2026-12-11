# EFB para tu aerolínea virtual (vAMSYS Pegasus)

Bolsa de vuelo electrónica (EFB) web para tablet, móvil o segundo monitor. Se conecta a **vAMSYS** para traer
las reservas del piloto y a **SimBrief** para el plan de vuelo. Funciona con cualquier simulador (MSFS, X-Plane,
P3D…) porque no depende de ninguno: para ver el avión en el mapa usa un pequeño "puente" opcional (ver más abajo).

**Qué incluye:** plan de vuelo con waypoints, combustible, pesos y viento en ruta · mapa con ruta, avión en vivo y
aeropuertos coloreados por categoría de vuelo · METAR/TAF decodificados con viento cruzado y altitud densidad ·
cálculos (pesos y centrado, pista y Vapp, descenso, combustible, conversiones, TAS/Mach) · visor de PDF e imágenes
con modo noche · checklists interactivas · logbook (mapa real con tus rutas, vuelos, aterrizajes, pasaporte de sellos por países) · perfil con tarjeta de tripulante y carrera de rangos · modo noche/día · instalable como app (PWA).

Es una web estática: sin servidor, sin base de datos, sin compilar. Solo necesitas alojar la carpeta con HTTPS.

---

## Puesta en marcha (≈15 minutos)

### 1. Crear el cliente OAuth en vAMSYS
Necesitas ser **Owner** de la VA, y la VA debe tener **suscripción activa** (en periodo de prueba no hay acceso a la API).

1. Orwell → **Settings → API → API v3 → New Client → Pilot API (Authorization Code + PKCE)**.
2. **Redirect URI:** la URL exacta donde publicarás la EFB, p. ej. `https://efb.tuva.com/` (HTTPS, sin `#`).
3. **Privacy Policy URL:** una política de privacidad pública que explique qué datos del piloto se usan.
4. **Scopes:** identidad, perfil, vuelos (los que pide `js/config.js`: `identity:basic pilot:read flights:read`).
5. Guarda y copia el **Client ID**. Después, como Owner, pulsa **Attest & Activate**: hasta entonces los pilotos no
   pueden autorizar el cliente.

### 2. Configurar la EFB
Edita **solo** `js/config.js`:
- `va.name`, `va.short`, `va.accent` (color de marca) y `va.logoUrl`.
- `va.vamsysId`: el identificador de tu VA (p. ej. `VTA3187`, lo ves en Orwell). Si la API lo expone en el perfil,
  la EFB rechaza a pilotos de otra aerolínea.
- `vamsys.clientId`: el Client ID del paso anterior.
- `allowDemo: false` para producción (quita el botón de demostración).
- `documents`: manuales de la VA que quieras ofrecer en "Cartas".

### 3. Publicar
Sube la carpeta a cualquier hosting estático con HTTPS: GitHub Pages, Cloudflare Pages, Netlify, tu propio servidor…
La URL final debe coincidir con el Redirect URI. Para probar en local: `python3 -m http.server 8080` y usa
`http://localhost:8080/` solo en modo demostración (vAMSYS exige HTTPS en el Redirect URI).

### 4. Cada piloto
1. Abre la EFB e inicia sesión con vAMSYS.
2. En **Ajustes → SimBrief** escribe su usuario de SimBrief (el alias de Navigraph o el ID numérico).
3. Flujo de vuelo: reserva y **despacha en vAMSYS con "Dispatch via SimBrief"** → en la EFB pulsa **Actualizar plan de SimBrief**.
   vAMSYS genera el plan en la cuenta SimBrief del piloto, y la EFB lee "el último plan". Si el plan no coincide con la
   reserva (otro origen/destino), la EFB avisa en lugar de cargarlo.

---

## Cómo se limita a tu aerolínea
- El cliente OAuth se crea **dentro de tu VA** y lo activas tú: un piloto de otra VA no puede autorizarlo.
- Además, si pones `va.vamsysId`, se comprueba el perfil tras el acceso.
- Honestidad: todo lo que está en `js/config.js` lo ve cualquiera que abra la web. Quien copie los archivos no obtiene
  datos de tu VA (no tiene tu cliente activado), pero podría usar las herramientas de cálculo con otra configuración.
  Tu protección real es que el cliente OAuth sea tuyo.

## Conectar el simulador (posición en el mapa)
Un navegador no puede leer MSFS/X-Plane/P3D directamente. La EFB acepta un **WebSocket local** (Ajustes → Simulador →
Puente al simulador, por defecto `ws://localhost:8765`) que envíe este JSON al menos una vez por segundo:

```json
{ "lat": 40.47, "lon": -3.56, "alt_ft": 2100, "gs_kt": 160, "hdg_deg": 321, "vs_fpm": 0, "on_ground": false, "fuel_kg": 5400 }
```

- Para probarlo ya: `node bridge/mock-bridge.mjs` (vuelo simulado, sin dependencias).
- **AEA Connect (Windows)**: programa de doble clic para X-Plane 12 y MSFS 2020/2024. El piloto lo abre una vez, elige su
  simulador y lo instala: arranca solo con Windows, en segundo plano, y se conecta cuando se abre el simulador (no toca
  archivos de los simuladores; para quitarlo, volver a abrirlo y elegir Desinstalar). Se descarga desde la EFB (Ajustes → Simulador → Puente al simulador) o en `downloads/`. El código está en
  `connect/`; para reconstruirlo: `cd connect && npm install && node build.mjs` y copiar `dist/AEA-Connect-windows.zip`
  a `downloads/`. (El `.exe` va sin firma digital, así que Windows pedirá confirmación la primera vez.)
- Para quien prefiera la terminal: `node bridge/xplane-bridge.mjs` (solo X-Plane 12.1.1+, necesita Node 22).
- El formato JSON de arriba es la interfaz: cualquier otro simulador puede conectarse enviándolo por WebSocket.
- Sin puente, la EFB funciona igual salvo el avión en vivo y el progreso del vuelo.

### Conectar X-Plane 12, paso a paso
1. Instala Node 22 o posterior (https://nodejs.org, versión LTS) y descarga la carpeta `bridge/` de este repositorio.
2. Abre X-Plane y carga un vuelo (con el avión en pista). En *Settings → Network* no marques "Disable Incoming Traffic".
3. En una terminal, dentro de la carpeta que contiene `bridge/`: `node bridge/xplane-bridge.mjs`. Debe poner
   "X-Plane conectado: enviando posición a la EFB". Déjala abierta mientras vuelas.
4. En la EFB: *Ajustes → Simulador → Origen de los datos → Puente al simulador* (dirección `ws://localhost:8765`).
5. Abre *Mapa*: el avión aparece y se mueve. Usa Chrome, Edge o Firefox; Safari bloquea `localhost` desde páginas https.
   Si Chrome pregunta por acceder a dispositivos de la red local, pulsa *Permitir*.

## Personalizar
| Qué | Dónde |
|---|---|
| Marca, colores, vAMSYS, documentos | `js/config.js` |
| Checklists (por familia de avión) | `data/checklists.json` — formato `"Elemento\|Respuesta"` |
| Pesos de referencia por tipo | `data/aircraft.json` (se usan solo si no hay OFP) |
| Mapa base | `js/config.js → map.tiles` |
| Aplicaciones de la pantalla de inicio (nombre, icono, color) | `js/apps.js` |
| Fondos de pantalla de la EFB | `js/wallpaper.js` (el piloto también puede subir su foto desde Ajustes) |

Las checklists y los pesos incluidos son **genéricos de ejemplo**. Adáptalos al manual de tu flota y de tu aerolínea.

## Si algo falla por CORS
Si el navegador bloquea llamadas a vAMSYS, SimBrief o aviationweather.gov, despliega `proxy/worker.js` (Cloudflare
Workers, gratis; instrucciones en el propio archivo) y pon su URL en `config.js → proxy.url`. La EFB solo lo usa como
reserva cuando falla la petición directa.

## Pruebas
```
node tests/core.test.mjs        # cálculos y METAR
node tests/adapters.test.mjs    # SimBrief, vAMSYS, meteo, ruta
node tests/e2e.cjs              # navegador real: OAuth PKCE, todas las vistas, móvil/tablet, puente
```

---

## Qué está verificado y qué no
**Verificado** (pruebas automáticas, con servicios externos simulados): flujo OAuth Authorization Code + PKCE (S256,
sin secreto, `state`, limpieza de la URL), bloqueo por VA, lectura de reservas, normalizador del OFP, METAR/TAF,
todos los cálculos, las siete vistas, diseño sin desbordes en móvil y tablet, puente WebSocket y pérdida de señal.

**No verificado contra los servicios reales** (el entorno de desarrollo no tenía acceso a ellos):
1. **Formato exacto de las respuestas de vAMSYS.** Las URL de OAuth y la base `https://vamsys.io/api/v3/pilot` con
   `/user`, `/profile` y `/bookings` las confirmé en documentación y en proyectos de terceros, pero los nombres de
   campo no. `js/vamsys.js` acepta varias variantes; si tu instancia usa otras, abre `/docs/pilot` en tu vAMSYS y añade
   la ruta en `normalizeBooking`. Si tras iniciar sesión las reservas salen vacías o sin aeropuertos, es esto.
2. **JSON v2 de SimBrief.** El normalizador sigue la estructura documentada del OFP; si algún dato sale vacío, descarga
   el OFP real y revisa los nombres en `js/simbrief.js`.
3. **CORS** de `vamsys.io/oauth/token` y de aviationweather.gov desde un navegador: si falla, usa el proxy.
4. **Cálculos:** son aproximaciones para simulación (ISA, regla de 3°, etc.), **no para navegación real**. La velocidad de
   despegue/aterrizaje y la longitud de pista necesaria se toman del FMS o del informe de pista de SimBrief (TLR); la
   EFB no las inventa.

## Preferencias del piloto en cualquier navegador (opcional)

Sin esto, la foto de perfil, el fondo del iPad, el idioma, el tema y demás ajustes se guardan solo en cada navegador.
Con el servicio de `worker/sync-worker.js` (Cloudflare Workers + KV, gratis) siguen al piloto allá donde entre con vAMSYS.
El Worker no guarda contraseñas: identifica al piloto preguntando a vAMSYS con su propio token, así que nadie puede
leer ni cambiar las preferencias de otro.

1. En Cloudflare → *Workers & Pages* → *Create* → *Worker*; pega el contenido de `worker/sync-worker.js` y despliega.
2. *Storage & Databases* → *KV* → crea un espacio llamado `efb-prefs`.
3. En el Worker → *Settings* → *Bindings* → añade un KV con nombre de variable **`PREFS`** apuntando a `efb-prefs`.
4. En *Settings* → *Variables*: `ALLOWED_ORIGIN` = dirección de la EFB (`https://pelayo692.github.io`; sin ruta final) y,
   opcional, `AIRLINE_ID` = `7521` para que solo entren pilotos de tu VA.
5. Copia la URL del Worker (`https://…workers.dev`) en `js/config.js` → `sync: { url: '…' }` (ya puesta para el Worker `vaea-efb-sync`).

**Simulador por la nube (móvil, tablet, otro PC).** El mismo Worker hace de relé: AEA Connect envía la posición con un
código de emparejamiento (`PUT /live`, cabecera `X-Pair`) y la EFB la recibe con la sesión de vAMSYS (`GET /live`). El
código lo da `GET /pair` (Ajustes → Simulador) y solo permite *escribir* la posición de ese piloto. La posición vive en un
Durable Object (SQLite, plan gratuito), no en KV. Hace falta el enlace **`LIVE`** → clase `Live` y la migración
`new_sqlite_classes: ["Live"]` (ya aplicados en `vaea-efb-sync`).

Pruebas del servicio: `node --test tests/worker.test.mjs`.
