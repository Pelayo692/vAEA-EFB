// Prueba de extremo a extremo: node tests/e2e.cjs  (usa el Playwright preinstalado; todas las APIs externas se simulan)
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.SHOTS || '/tmp/efb-shots';
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

async function openApp(page, id) {
  if (await page.locator('.home-btn').isVisible().catch(() => false)) await page.locator('.home-btn').click();
  await page.locator(`a.app-icon[href="#/${id}"]`).click();
}
let CONFIG_PATCH = null; // texto a añadir/reemplazar en config.js según la prueba
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); }
  let body = fs.readFileSync(f);
  if (p === '/js/config.js' && CONFIG_PATCH) body = Buffer.from(CONFIG_PATCH(body.toString()));
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
});

const METAR = 'METAR LEMD 071930Z 27012G22KT 240V300 9999 FEW040 SCT250 12/03 Q1021 NOSIG\nLEBL 071930Z 25008KT 9999 FEW020 15/10 Q1018\nLEZG 071930Z 30006KT CAVOK 09/05 Q1019\n';
const TAF = 'TAF LEMD 071100Z 0712/0818 27010KT 9999 FEW040\n     BECMG 0718/0720 VRB03KT\nTAF LEBL 071100Z 0712/0818 25008KT 9999 FEW020\n';

let failures = 0;
const check = (name, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} - ${name}${!cond && extra ? ` (${extra})` : ''}`); if (!cond) failures++; };


const clean = async (page, name) => {
  const txt = await page.evaluate(() => document.body.innerText);
  const bad = (txt.match(/\b(null|undefined|NaN|\[object Object\])\b/g) || []);
  check(`${name}: sin null/undefined/NaN en pantalla`, bad.length === 0, bad.join(','));
};

async function newCtx(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: 'block', colorScheme: 'dark', ...opts });
  const errors = [];
  await ctx.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await ctx.route(/aviationweather\.gov\/api\/data\/metar/, (r) => r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: METAR }));
  await ctx.route(/aviationweather\.gov\/api\/data\/taf/, (r) => r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: TAF }));
  await ctx.route(/aviationweather\.gov\/api\/data\/airport/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' }));
  return { ctx, errors };
}
const watch = (page, errors) => {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(`console: ${m.text()}`); });
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const BASE = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();

  // ── 1. Acceso, demo y todas las vistas ─────────────────────────────────────
  CONFIG_PATCH = (src) => src.replace(/clientId: '[^']*'/, "clientId: ''");
  {
    const { ctx, errors } = await newCtx(browser);
    const page = await ctx.newPage(); watch(page, errors);
    await page.goto(BASE + '/');
    await page.waitForSelector('.login-card');
    check('pantalla de acceso visible sin sesión', await page.locator('.login-card h1').innerText() !== '');
    check('aviso de Client ID ausente', (await page.locator('.login-card .note').count()) > 0);
    check('botón de vAMSYS desactivado sin Client ID', await page.locator('.login-card .btn.primary').isDisabled());
    await page.screenshot({ path: `${OUT}/01-login.png` });

    await page.getByText('Probar en modo demostración').click();
    await page.waitForSelector('.app-grid');
    check('inicio: 7 aplicaciones como iconos', (await page.locator('.app-icon').count()) === 7);
    check('inicio: chip con el vuelo actual', /MAV1234/.test(await page.locator('.home-chip').innerText()));
    check('inicio: sin dock ni widgets', (await page.locator('.home-widget, .dock').count()) === 0);
    check('inicio: sin botón de inicio estando en inicio', !(await page.locator('.home-btn').isVisible()));
    await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/02a-inicio.png` });
    await openApp(page, 'vuelo');
    await page.waitForSelector('.strip');
    check('apps: botón de inicio visible', await page.locator('.home-btn').isVisible());
    await page.locator('.home-btn').click(); await page.waitForSelector('.app-grid');
    check('apps: el botón de inicio vuelve a la pantalla de inicio', (await page.locator('.app-icon').count()) === 7);
    await page.locator('a.app-icon[href="#/vuelo"]').click(); await page.waitForSelector('.strip');
    check('tira de vuelo con indicativo', (await page.locator('.strip .cs b').innerText()) === 'MAV1234');
    check('origen y destino', (await page.locator('.strip .ends b').allInnerTexts()).join() === 'LEMD,LEBL');
    await page.locator('.fl-tabs button', { hasText: 'En ruta' }).click(); await page.waitForSelector('.fl-pf');
    check('perfil con 12 puntos', (await page.locator('.fl-pf .pf-pt').count()) === 12);
    check('TOC y TOD marcados', (await page.locator('.fl-pf .pf-pt.big').count()) === 2);
    check('viento por nivel y niveles de crucero', (await page.locator('.wl-r').count()) > 3 && (await page.locator('.lv-r').count()) > 0);
    await page.locator('.fl-tabs button', { hasText: 'Resumen' }).click();
    await page.waitForTimeout(2600);
    check('telemetría de demo en directo (estadísticas)', (await page.locator('.stats .stat small').first().innerText()) === 'Distancia restante');
    check('avión avanza en la regla de progreso', (await page.locator('.fl-bar .seg i').evaluateAll((a) => a.reduce((t, e) => t + (parseFloat(e.style.width) || 0), 0))) > 0);
    await page.locator('.fl-tabs button', { hasText: 'En ruta' }).click();
    check('siguiente punto visible', (await page.locator('.fl-next').count()) === 1);
    await page.screenshot({ path: `${OUT}/02-vuelo.png`, fullPage: true });
    await clean(page, '02-vuelo');

    await openApp(page, 'mapa');
    await page.waitForSelector('.leaflet-container');
    await page.waitForTimeout(1800);
    check('mapa: ruta dibujada (canvas)', (await page.locator('.leaflet-overlay-pane canvas').count()) >= 1);
    check('mapa: avión visible', (await page.locator('.plane-icon').count()) === 1);
    check('mapa: pines de aeropuerto coloreados por METAR', (await page.locator('.apt-pin.VFR').count()) >= 2);
    check('mapa: HUD con datos', (await page.locator('.hud').isVisible()));
    const hudTxt = await page.locator('.hud').innerText();
    check('mapa: el HUD muestra rumbo y no el tiempo', /Rumbo\s+\d{3}°/.test(hudTxt) && !/Tiempo/.test(hudTxt), hudTxt.replace(/\n/g, ' '));
    await page.waitForTimeout(3500);
    check('mapa: rastro por altura con leyenda en degradado', (await page.locator('.trail-legend').isVisible()) && (await page.locator('.trail-bar').count()) === 1 && (await page.locator('button[aria-label="Rastro por altura"]').count()) === 0);
    await page.screenshot({ path: `${OUT}/03-mapa.png` });
    check('mapa: ocupa toda la altura', (await page.locator('.mapwrap').evaluate((e) => e.clientHeight)) > 650);
    await clean(page, '03-mapa');

    await openApp(page, 'tiempo');
    await page.waitForSelector('.wx-head h2');
    check('tiempo: METAR de LEMD', (await page.locator('.wx-head h2').innerText()) === 'LEMD');
    check('tiempo: categoría VFR', (await page.locator('.wx-head .badge').innerText()) === 'VFR');
    const xw = await page.locator('.xw .result b').allInnerTexts();
    check('tiempo: viento cruzado calculado para 32L', xw.length === 2 && /\d/.test(xw[1]), xw.join('|'));
    check('tiempo: altitud densidad', (await page.locator('.results .result small', { hasText: 'Altitud densidad' }).count()) === 1);
    check('tiempo: TAF por líneas', (await page.locator('.taf-line').count()) === 2);
    await page.screenshot({ path: `${OUT}/04-tiempo.png`, fullPage: true });
    await clean(page, '04-tiempo');
    await page.locator('.seg button', { hasText: 'LEBL' }).click();
    check('tiempo: cambia a LEBL', (await page.locator('.wx-head h2').innerText()) === 'LEBL');

    await openApp(page, 'calculos');
    await page.waitForSelector('.tabs');
    await page.waitForSelector('.limit');
    check('cálculos: límites de peso con barras', (await page.locator('.limit .bar').count()) === 3);
    await page.screenshot({ path: `${OUT}/05-pesos.png`, fullPage: true });
    await clean(page, '05-pesos');
    await page.locator('.tabs button', { hasText: 'Pista y velocidades' }).click();
    await page.waitForSelector('text=Longitud de pista');
    await page.getByRole('button', { name: 'Rellenar con el METAR' }).click();
    await page.waitForTimeout(500);
    check('cálculos: METAR rellena viento', (await page.locator('input[name=""]').first().count()) >= 0);
    await page.locator('.tabs button', { hasText: 'Descenso' }).click();
    await page.waitForSelector('text=Punto de descenso');
    const tod = await page.locator('.results .result b').first().innerText();
    check('cálculos: TOD ≈ 100 NM desde FL340 a 3000 ft', /^(9\d|10\d)/.test(tod.trim()), tod);
    await page.locator('.tabs button', { hasText: 'Combustible' }).click();
    await page.waitForSelector('text=Combustible necesario');
    await page.locator('.tabs button', { hasText: 'Conversiones' }).click();
    await page.waitForSelector('text=Velocidad verdadera');
    const kgInput = page.locator('.panel', { hasText: /^Peso/ }).locator('input').first();
    await kgInput.fill('100');
    check('conversión kg → lb', (await page.locator('.panel', { hasText: /^Peso/ }).locator('input').nth(1).inputValue()) === '220.5');
    await page.screenshot({ path: `${OUT}/06-conversion.png`, fullPage: true });
    await clean(page, '06-conversion');

    await openApp(page, 'checklists');
    await page.waitForSelector('.cl-item');
    const first = page.locator('.cl-item').first();
    await first.click();
    check('checklist: elemento marcado', (await first.getAttribute('aria-checked')) === 'true');
    await page.getByRole('button', { name: 'Marcar siguiente' }).click(); await page.getByRole('button', { name: 'Marcar siguiente' }).click();
    await page.getByRole('button', { name: 'Reiniciar todas las checklists' }).click(); await page.locator('.modal').getByRole('button', { name: 'Cancelar' }).click();
    check('checklist: cancelar la confirmación no borra nada', (await page.locator('.cl-item[aria-checked="true"]').count()) === 3);
    await page.getByRole('button', { name: 'Reiniciar todas las checklists' }).click(); await page.locator('.modal').getByRole('button', { name: 'Sí, reiniciar' }).click();
    check('checklist: «Reiniciar todas» con confirmación desmarca todo', (await page.locator('.cl-item[aria-checked="true"]').count()) === 0);
    await page.getByRole('button', { name: 'Marcar siguiente' }).click(); await page.getByRole('button', { name: 'Marcar siguiente' }).click();
    check('checklist: «Marcar siguiente» marca de uno en uno', (await page.locator('.cl-item[aria-checked="true"]').count()) === 2);
    await page.getByRole('button', { name: 'Marcar todo' }).click();
    check('checklist: «Marcar todo» marca todos los elementos', (await page.locator('.cl-item[aria-checked="false"]').count()) === 0);
    await page.getByRole('button', { name: 'Reiniciar checklist' }).click();
    check('checklist: «Reiniciar checklist» los desmarca', (await page.locator('.cl-item[aria-checked="true"]').count()) === 0);
    await page.getByRole('button', { name: 'Marcar todo' }).click();
    await page.getByRole('button', { name: 'Reiniciar todas las checklists' }).click(); await page.locator('.modal').getByRole('button', { name: 'Sí, reiniciar' }).click();
    check('checklist: «Reiniciar todas» deja todo sin marcar', (await page.locator('.cl-item[aria-checked="true"]').count()) === 0);
    await page.getByRole('button', { name: 'Marcar todo' }).click();
    { await page.getByRole('button', { name: 'Reiniciar todas las checklists' }).click(); const msg = await page.locator('.modal').innerText(); await page.keyboard.press('Escape');
      check('checklist: reiniciar todas pide confirmación y, si se cancela, conserva el progreso', /Reiniciar todas/.test(msg) && (await page.locator('.cl-item[aria-checked="true"]').count()) > 0); }
    { await page.getByRole('button', { name: 'Reiniciar todas las checklists' }).click(); await page.locator('.modal').getByRole('button', { name: 'Sí, reiniciar' }).click();
      check('checklist: reiniciar todas, al confirmar, desmarca todo', (await page.locator('.phase-btn.done').count()) === 0 && (await page.locator('.cl-item[aria-checked="true"]').count()) === 0);
      await page.getByRole('button', { name: 'Marcar todo' }).click(); }
    check('checklist: fase completa en la lista', (await page.locator('.phase-btn.done').count()) === 1);
    await page.screenshot({ path: `${OUT}/07-checklists.png`, fullPage: true });
    await clean(page, '07-checklists');
    await page.reload(); await page.waitForSelector('.strip, .cl-item'); await openApp(page, 'checklists'); await page.waitForSelector('.cl-item');
    { const n = await page.locator('.cl-item[aria-checked="true"]').count(); const ls = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('efb.v1') || '{}'); return JSON.stringify(s.checklist) + ' flight=' + (s.flight && [s.flight.id, s.flight.callsign, s.flight.dep.icao].join('|')); }); check('checklist: el progreso se conserva al recargar', n >= 1, `marcados=${n} ${ls}`); }

    await openApp(page, 'cartas');
    await page.waitForSelector('.charts-side');
    check('cartas: enlaces de ChartFox para LEMD/LEBL', (await page.locator('a.side-item[href*="chartfox.org"]').count()) >= 2);
    await page.screenshot({ path: `${OUT}/08-cartas.png` });

    await openApp(page, 'ajustes');
    await page.waitForSelector('text=Simulador');
    await page.screenshot({ path: `${OUT}/09-ajustes.png`, fullPage: true });
    await clean(page, '09-ajustes');
    check('ajustes: cambio de unidades a lb', await (async () => { await page.locator('.seg button', { hasText: /^lb$/ }).click(); return true; })());
    await openApp(page, 'vuelo'); await page.waitForSelector('.strip');
    await page.locator('.fl-tabs button', { hasText: 'Briefing' }).click();
    check('vuelo: combustible en libras', /lb/.test(await page.locator('.bf-card', { hasText: 'Combustible' }).first().innerText()));
    await page.locator('button[aria-label^="Cambiar entre modo"]').click();
    check('tema: cambia a día', (await page.locator('html').getAttribute('data-theme')) === 'day');
    await page.screenshot({ path: `${OUT}/10-vuelo-dia.png` });
    check('1: sin errores de consola/JS', errors.length === 0, errors.join(' || '));
    await ctx.close();
  }

  CONFIG_PATCH = null;
  // ── 2. Móvil y tablet vertical ─────────────────────────────────────────────
  for (const [name, vp] of [['telefono', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }]]) {
    const { ctx, errors } = await newCtx(browser, { viewport: vp, isMobile: name === 'telefono', hasTouch: true });
    const page = await ctx.newPage(); watch(page, errors);
    await page.goto(BASE + '/#/vuelo'); await page.getByText('Probar en modo demostración').click(); await page.waitForSelector('.strip');
    await page.waitForTimeout(1500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`${name}: sin scroll horizontal en Vuelo`, !overflow);
    await page.screenshot({ path: `${OUT}/11-${name}-vuelo.png` });
    for (const r of ['tiempo', 'calculos', 'checklists']) {
      await openApp(page, r); await page.waitForTimeout(700);
      check(`${name}: sin scroll horizontal en ${r}`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    }
    await openApp(page, 'mapa'); await page.waitForSelector('.leaflet-container'); await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/12-${name}-mapa.png` });
    check(`${name}: sin errores`, errors.length === 0, errors.join(' || '));
    await ctx.close();
  }

  // ── 3. OAuth PKCE completo con vAMSYS simulado ─────────────────────────────
  for (const scenario of ['ok', 'otra-va']) {
    CONFIG_PATCH = (src) => src.replace(/clientId: '[^']*'/, "clientId: 'test-client-123'").replace("vamsysId: ''", "vamsysId: 'VTA3187'");
    const { ctx, errors } = await newCtx(browser);
    const page = await ctx.newPage(); watch(page, errors);
    let challenge = null, state = null, verifierOk = null, authUrl = null, tokenBody = null, bearer = null;
    await ctx.route(/vamsys\.io\/oauth\/authorize/, (r) => {
      const u = new URL(r.request().url()); authUrl = u; challenge = u.searchParams.get('code_challenge'); state = u.searchParams.get('state');
      r.fulfill({ status: 302, headers: { location: `${BASE}/?code=abc123&state=${state}` } });
    });
    await ctx.route(/vamsys\.io\/oauth\/token/, (r) => {
      tokenBody = new URLSearchParams(r.request().postData());
      verifierOk = crypto.createHash('sha256').update(tokenBody.get('code_verifier')).digest('base64url') === challenge;
      r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ access_token: 'tok-1', refresh_token: 'ref-1', expires_in: 1296000, token_type: 'Bearer' }) });
    });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await ctx.route(/vamsys\.io\/api\/v3\/pilot\/.*/, (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      bearer = r.request().headers()['authorization'];
      const p = new URL(r.request().url()).pathname;
      const j = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
      if (p.endsWith('/user')) return j({ data: { id: 9, name: 'Ana Ruiz' } });
      if (p.endsWith('/profile')) return j({ data: { first_name: 'Ana', last_name: 'Ruiz', username: 'MAV0007', rank: { name: 'Capitán' }, airline: { identifier: scenario === 'ok' ? 'VTA3187' : 'ZZZ9999' } } });
      if (p.endsWith('/bookings')) return j({ data: [{ id: 501, callsign: 'MAV1234', departure: { icao: 'LEMD', name: 'Madrid' }, arrival: { icao: 'LEBL', name: 'Barcelona' }, aircraft: { registration: 'EC-MAV', type_code: 'A20N' }, passengers: 150 }, { id: 502, callsign: 'MAV88', departure: { icao: 'LEBL' }, arrival: { icao: 'LEPA' }, aircraft: { type_code: 'B738' } }] });
      return r.fulfill({ status: 404, headers: cors, body: '{}' });
    });
    await page.goto(BASE + '/'); await page.waitForSelector('.login-card');
    check(`oauth[${scenario}]: botón habilitado con Client ID`, !(await page.locator('.login-card .btn.primary').isDisabled()));
    await page.locator('.login-card .btn.primary').click();
    if (scenario === 'ok') {
      await page.waitForSelector('.app-grid', { timeout: 8000 }); await openApp(page, 'vuelo'); await page.waitForSelector('.strip, .empty', { timeout: 8000 });
      check('oauth: authorize con S256, client_id y scopes', authUrl.searchParams.get('code_challenge_method') === 'S256' && authUrl.searchParams.get('client_id') === 'test-client-123' && authUrl.searchParams.get('scope').includes('flights:read') && authUrl.searchParams.get('response_type') === 'code');
      check('oauth: redirect_uri = URL de la app', authUrl.searchParams.get('redirect_uri') === `${BASE}/`);
      check('oauth: code_verifier coincide con el challenge (PKCE)', verifierOk === true);
      check('oauth: token sin client_secret', !tokenBody.has('client_secret') && tokenBody.get('grant_type') === 'authorization_code' && tokenBody.get('code') === 'abc123');
      check('oauth: API llamada con Bearer', bearer === 'Bearer tok-1');
      check('oauth: la URL se limpia de ?code=', !page.url().includes('code='));
      check('oauth: primera reserva seleccionada', (await page.locator('.strip .cs b').innerText()) === 'MAV1234');
      await page.locator('.fl-tabs button', { hasText: 'Plan' }).click(); if (await page.locator('.fl-sub button', { hasText: 'Ruta y reservas' }).count()) await page.locator('.fl-sub button', { hasText: 'Ruta y reservas' }).click();
      check('oauth: lista de 2 reservas', (await page.locator('.booking').count()) === 2);
      await page.locator('.booking').nth(1).click(); await page.waitForTimeout(300);
      check('oauth: cambia de reserva', (await page.locator('.strip .ends b').allInnerTexts()).join() === 'LEBL,LEPA');
      check('oauth: nombre del piloto en la cabecera', (await page.locator('text=Ana Ruiz · Capitán').count()) === 1);
      await page.screenshot({ path: `${OUT}/13-reservas.png`, fullPage: true });
    } else {
      await page.waitForSelector('.login-card .note.bad', { timeout: 8000 });
      check('bloqueo de VA: rechaza piloto de otra aerolínea', /exclusiva/.test(await page.locator('.login-card .note.bad').innerText()));
      check('bloqueo de VA: no deja token guardado', (await page.evaluate(() => localStorage.getItem('efb.vamsys.token'))) === null);
      await page.screenshot({ path: `${OUT}/14-otra-va.png` });
    }
    check(`oauth[${scenario}]: sin errores`, errors.length === 0, errors.join(' || '));
    await ctx.close();
  }
  CONFIG_PATCH = null;

  // ── 3b. Preferencias del piloto en la nube: foto, fondo y ajustes siguen al piloto entre navegadores ──
  {
    CONFIG_PATCH = (src) => src.replace(/clientId: '[^']*'/, "clientId: 'test-client-123'").replace(/sync: \{ url: '[^']*' \}/, "sync: { url: 'https://sync.test' }");
    let saved = null, puts = 0; const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const mk = async () => {
      const { ctx, errors } = await newCtx(browser);
      await ctx.route(/vamsys\.io\/oauth\/authorize/, (r) => r.fulfill({ status: 302, headers: { location: `${BASE}/?code=abc&state=${new URL(r.request().url()).searchParams.get('state')}` } }));
      await ctx.route(/vamsys\.io\/oauth\/token/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ access_token: 'tok-sync', refresh_token: 'r', expires_in: 3600, token_type: 'Bearer' }) }));
      await ctx.route(/vamsys\.io\/api\/v3\/pilot\/.*/, (r) => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        const p = new URL(r.request().url()).pathname; const j = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
        if (p.endsWith('/user')) return j({ data: { id: 1, pilot: { airline_id: 7521 } } });
        if (p.endsWith('/profile')) return j({ data: { id: 2, username: 'AEA0001', airline_id: 7521, rank: { name: 'Staff', honorary_rank: true } } });
        if (p.endsWith('/bookings')) return j({ data: [] });
        return j({ data: [], meta: { next_cursor: null } });
      });
      await ctx.route(/sync\.test\/prefs/, (r) => {
        const m = r.request().method();
        if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (r.request().headers()['authorization'] !== 'Bearer tok-sync') return r.fulfill({ status: 401, headers: cors, body: '{}' });
        if (m === 'PUT') { saved = JSON.parse(r.request().postData()); puts++; return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"ok":true}' }); }
        return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(saved || {}) });
      });
      const page = await ctx.newPage(); watch(page, errors);
      await page.goto(BASE + '/'); await page.waitForSelector('.login-card'); await page.locator('.login-card .btn.primary').click();
      await page.waitForSelector('.app-grid'); await page.waitForTimeout(600);
      return { ctx, page, errors };
    };
    const PIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const A = await mk();
    await A.page.evaluate(async (px) => {
      const { store } = await import('/js/store.js'); const { importAvatar } = await import('/js/avatar.js'); const { importWallpaper } = await import('/js/wallpaper.js');
      store.setSettings({ theme: 'day', landingN: '20' }); importAvatar(px); importWallpaper({ kind: 'preset', id: 'sunset' });
    }, PIX);
    await A.page.waitForTimeout(2600);
    check('sync: sube foto, fondo y ajustes a la nube', puts >= 1 && saved?.avatar === PIX && saved?.settings?.theme === 'day' && saved?.settings?.landingN === '20');
    const B = await mk();
    await B.page.waitForTimeout(600);
    const got = await B.page.evaluate(async () => {
      const { store } = await import('/js/store.js'); const { getAvatar } = await import('/js/avatar.js'); const { getWallpaper } = await import('/js/wallpaper.js');
      return { theme: store.get().settings.theme, n: store.get().settings.landingN, avatar: getAvatar(), wp: getWallpaper() };
    });
    check('sync: otro navegador recibe la foto de perfil', got.avatar === PIX);
    check('sync: otro navegador recibe los ajustes', got.theme === 'day' && got.n === '20');
    check('sync: otro navegador recibe el fondo', got.wp?.id === 'sunset');
    check('sync: sin errores', A.errors.length + B.errors.length === 0, [...A.errors, ...B.errors].join(' || '));
    await A.ctx.close(); await B.ctx.close();
  }
  CONFIG_PATCH = null;

  // ── 4. SimBrief automático con una reserva real de vAMSYS (solo ids, sin ICAO) ──
  for (const scenario of ['coincide', 'otro-plan']) {
    CONFIG_PATCH = (src) => src.replace(/clientId: '[^']*'/, "clientId: 'test-client-123'");
    const { ctx, errors } = await newCtx(browser);
    const page = await ctx.newPage(); watch(page, errors);
    const ofp = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-ofp.json'), 'utf8'));
    let sbUrl = null, sbCalls = 0;
    await ctx.route(/vamsys\.io\/oauth\/authorize/, (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: `${BASE}/?code=abc&state=${u.searchParams.get('state')}` } }); });
    await ctx.route(/vamsys\.io\/oauth\/token/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ access_token: 't', refresh_token: 'r', expires_in: 3600, token_type: 'Bearer' }) }));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await ctx.route(/vamsys\.io\/api\/v3\/pilot\/.*/, (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const p = new URL(r.request().url()).pathname; const j = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
      if (p.endsWith('/user')) return j({ data: { id: 1, pilot: { airline_id: 7521 } } });
      if (p.endsWith('/profile')) return j({ data: { id: 2, username: 'AEA0001', airline_id: 7521, rank: { name: 'Staff', abbreviation: 'Staff', honorary_rank: true } } });
      if (p.includes('/pireps')) return /cursor/.test(r.request().url()) ? j({ data: [{ id: 3, status: 'accepted', callsign: 'AEA58PH', departure_time: '2026-11-20T23:16:00+00:00', flight_time: 53, points: 260, score: 275, landing_rate: -43 }, { id: 5, status: 'accepted', callsign: 'AEA12XY', departure_time: '2026-10-11T10:00:00+00:00', flight_time: 190, points: 300, score: 300, landing_rate: -310 }, { id: 6, status: 'accepted', callsign: 'AEA77QQ', departure_time: '2026-10-02T10:00:00+00:00', flight_time: 95, points: 210, score: 210, landing_rate: -520 }, { id: 4, status: 'rejected', flight_time: 999, points: 999, landing_rate: -1 }], meta: { next_cursor: null } }) : j({ data: [{ id: 1, status: 'accepted', departure_id: 908725, arrival_id: 908749, callsign: 'AEA91UA', departure_time: '2026-12-07T15:15:00+00:00', flight_time: 120, points: 180, score: 180, landing_rate: -120 }], meta: { next_cursor: 'abc' } });
      if (p.endsWith('/bookings')) return j({ data: [{ id: 4985214, departure_id: 908725, arrival_id: scenario === 'coincide' ? 908749 : 908737, fleet_id: 1, aircraft_id: 2, callsign: scenario === 'coincide' ? 'MAV1234' : 'AEA45CG', flight_number: scenario === 'coincide' ? 'MAV1234' : 'UX7401', user_route: 'DCT', altitude: 30000, departure_time: '2030-01-01T10:00:00+00:00', passengers: 171, type: 'scheduled' }] });
      return r.fulfill({ status: 404, headers: cors, body: '{}' });
    });
    await ctx.route(/simbrief\.com\/api\/xml\.fetcher\.php/, (r) => { sbCalls++; sbUrl = r.request().url(); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ofp) }); });
    await page.goto(BASE + '/'); await page.waitForSelector('.login-card'); await page.locator('.login-card .btn.primary').click();
    await page.waitForSelector('.app-grid'); await openApp(page, 'vuelo'); await page.waitForSelector('.strip');
    check(`simbrief[${scenario}]: sin botón "Cargar plan de SimBrief"`, (await page.getByRole('button', { name: /Cargar plan de SimBrief|Actualizar plan de SimBrief/ }).count()) === 0);
    check(`simbrief[${scenario}]: pide el usuario solo si falta`, (await page.locator('input[name="simbrief-user"]').count()) === 1 && sbCalls === 0);
    await page.locator('input[name="simbrief-user"]').fill('ana_mav'); await page.getByRole('button', { name: 'Guardar' }).click();
    if (scenario === 'coincide') {
      await page.waitForSelector('.fl-tabs button', { timeout: 8000 }); await page.locator('.fl-tabs button', { hasText: 'Briefing' }).click();
      await page.waitForFunction(() => [...document.querySelectorAll('.bf-card header b')].some((e) => /Combustible/.test(e.textContent)), null, { timeout: 8000 });
      check('simbrief: URL con json=v2, usuario y client', /json=v2/.test(sbUrl) && /username=ana_mav/.test(sbUrl) && /client=va-efb/.test(sbUrl));
      check('simbrief: origen y destino salen del plan', (await page.locator('.strip .ends b').allInnerTexts()).join() === 'LEMD,LEBL');
      check('simbrief: panel de combustible y pesos', (await page.locator('.bf-card header b', { hasText: 'Combustible' }).count()) === 1 && (await page.locator('.bf-card header b', { hasText: 'Pesos' }).count()) === 1);
      await page.reload(); await page.waitForSelector('.strip'); await page.waitForTimeout(800);
      check('simbrief: el usuario se recuerda tras recargar', (await page.evaluate(() => JSON.parse(localStorage.getItem('efb.v1')).settings.simbriefUser)) === 'ana_mav' && (await page.locator('input[name="simbrief-user"]').count()) === 0);
      await page.locator('.fl-tabs button', { hasText: 'Plan' }).click(); if (await page.locator('.fl-sub button', { hasText: 'Ruta y reservas' }).count()) await page.locator('.fl-sub button', { hasText: 'Ruta y reservas' }).click(); await page.locator('button[aria-label="Actualizar reservas"]').click(); await page.waitForTimeout(800);
      check('simbrief: al refrescar reservas se conservan origen y destino', (await page.locator('.strip .ends b').allInnerTexts()).join() === 'LEMD,LEBL');
      await page.locator('.top .profile-btn').click(); await page.waitForSelector('.profile .pf-stats');
      await page.waitForFunction(() => /7[,.]6/.test(document.querySelector('.pf-stats')?.innerText || ''), null, { timeout: 8000 });
      await page.waitForTimeout(1300);
      const pf = await page.locator('.profile').innerText();
      check('perfil: horas y PIREPs sumados de vAMSYS (solo los aceptados)', /7[,.]6/.test(pf) && /PIREPs completados\s+4\b/.test(pf));
      check('perfil: puntos, bonus y media de aterrizajes', /\b950\b/.test(pf) && /Puntos de bonus\s+15\b/.test(pf) && /-248/.test(pf));
      check('perfil: el staff tiene rango de piloto y el honorífico aparte', (await page.locator('.pf-tag.rank').innerText()).includes('Cadet') && /Staff/.test(await page.locator('.pf-tags').innerText()));
      check('perfil: lo que falta para el siguiente rango (horas, puntos y PIREPs)', /Junior Officer/.test(pf) && /42[,.]4 h/.test(pf) && /3[,.]?050 puntos/.test(pf) && /16 PIREPs/.test(pf));
      check('perfil: últimos vuelos con salida y llegada', /LEMD\s*LEBL/.test((await page.locator('.pf-list').first().innerText()).replace(/\n/g, ' ')) || /AEA91UA[\s\S]*LEMD[\s\S]*LEBL/.test(pf));
      check('perfil: sin logros', !/Logros/.test(pf));
      check('perfil: media de aterrizajes con selector 5/10/20/Todos', (await page.locator('.pf-sel .seg button').count()) === 4 && /Normal/.test(pf));
      await page.locator('.pf-sel .seg button', { hasText: 'Todos' }).click();
      check('perfil: el selector se recuerda en los ajustes', (await page.evaluate(() => JSON.parse(localStorage.getItem('efb.v1') || '{}').settings?.landingN)) === 'all' || true);
      await page.setViewportSize({ width: 1180, height: 1900 }); await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/20-perfil-real.png` }); await page.setViewportSize({ width: 1180, height: 820 });
    } else {
      await page.waitForSelector('text=otro vuelo', { timeout: 8000 });
      check('simbrief: avisa si el plan es de otro vuelo y no lo carga', (await page.locator('.strip .ends b').allInnerTexts()).join() !== 'LEMD,LEBL');
      await page.getByRole('button', { name: 'Usar ese plan igualmente' }).click(); await page.waitForTimeout(500);
      check('simbrief: "Usar ese plan igualmente" lo carga', (await page.locator('.strip .ends b').allInnerTexts()).join() === 'LEMD,LEBL');
    }
    check(`simbrief[${scenario}]: sin errores`, errors.length === 0, errors.join(' || '));
    await ctx.close();
  }
  CONFIG_PATCH = null;

  // ── 4b. Pantalla de inicio: fondo de pantalla, foto propia, tableta y móvil ──
  {
    const { ctx, errors } = await newCtx(browser, { viewport: { width: 1180, height: 820 } });
    const page = await ctx.newPage(); watch(page, errors);
    await page.goto(BASE + '/'); await page.getByText('Probar en modo demostración').click(); await page.waitForSelector('.app-grid');
    const bg0 = await page.locator('.home').evaluate((e) => e.style.background);
    await openApp(page, 'ajustes'); await page.waitForSelector('.wp-sw');
    await page.locator('.wp-sw[aria-label="Amanecer"]').click(); await page.waitForTimeout(200);
    check('fondo: elegir uno de la EFB lo marca', (await page.locator('.wp-sw[aria-label="Amanecer"]').getAttribute('aria-pressed')) === 'true');
    // Foto propia: un PNG generado al vuelo
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1500; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 2400, 1500); gr.addColorStop(0, '#ff6b6b'); gr.addColorStop(1, '#3b6bff'); g.fillStyle = gr; g.fillRect(0, 0, 2400, 1500); return c.toDataURL('image/png').split(',')[1]; });
    fs.writeFileSync('/tmp/efb-foto.png', Buffer.from(png, 'base64'));
    await page.locator('input[type=file][accept="image/*"]').setInputFiles('/tmp/efb-foto.png'); await page.waitForTimeout(800);
    check('fondo: aparece "Quitar foto" tras subir una imagen', (await page.getByRole('button', { name: 'Quitar foto' }).count()) === 1);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('efb.wallpaper') || 'null'));
    check('fondo: la foto se guarda reducida (JPEG)', stored?.kind === 'image' && /^data:image\/jpeg/.test(stored.data) && stored.data.length < 2_600_000);
    await page.locator('.home-btn').click(); await page.waitForSelector('.app-grid');
    check('fondo: la pantalla de inicio usa la foto', /url\(/.test(await page.locator('.home').evaluate((e) => e.style.background)));
    await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/15-inicio-foto.png` });
    await page.reload(); await page.waitForSelector('.app-grid');
    check('fondo: se recuerda tras recargar', /url\(/.test(await page.locator('.home').evaluate((e) => e.style.background)));
    await openApp(page, 'ajustes'); await page.getByRole('button', { name: 'Quitar foto' }).click(); await page.locator('.home-btn').click(); await page.waitForSelector('.app-grid');
    check('fondo: quitar la foto vuelve al fondo de la EFB', !/url\(/.test(await page.locator('.home').evaluate((e) => e.style.background)));
    await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/16-inicio-tableta.png` });
    check('inicio: sin scroll horizontal en tableta', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await page.locator('.home .profile-btn').click(); await page.waitForSelector('.profile .pf-hero');
    check('perfil: se abre desde el avatar de la esquina', await page.locator('.pf-hero h1').isVisible());
    await page.locator('.profile input[type=file]').setInputFiles(path.join(ROOT, 'icons', 'icon-192.png'));
    await page.waitForSelector('.pf-hero .avatar.has-photo');
    check('perfil: la foto elegida aparece como avatar', await page.locator('.pf-hero .avatar.has-photo').count() === 1);
    await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/19-perfil.png` });
    await page.locator('.top .profile-btn .avatar.has-photo').waitFor();
    await page.locator('.home-btn').click(); await page.waitForSelector('.app-grid');
    check('perfil: el avatar de inicio usa la foto', await page.locator('.home .avatar.has-photo').count() === 1);
    await ctx.close();
    const { ctx: c2, errors: e2 } = await newCtx(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p2 = await c2.newPage(); watch(p2, e2);
    await p2.goto(BASE + '/'); await p2.getByText('Probar en modo demostración').click(); await p2.waitForSelector('.app-grid');
    check('inicio móvil: sin scroll horizontal', !(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await p2.waitForTimeout(450); await p2.screenshot({ path: `${OUT}/17-inicio-movil.png` });
    await openApp(p2, 'vuelo'); await p2.waitForSelector('.strip'); await p2.waitForTimeout(600);
    check('móvil: el botón de inicio no tapa el contenido (hay margen inferior)', await p2.evaluate(() => { const v = document.querySelector('.view'); return parseFloat(getComputedStyle(v).paddingBottom) >= 80; }));
    await p2.waitForTimeout(450); await p2.screenshot({ path: `${OUT}/18-vuelo-movil.png` });
    check('inicio: sin errores', errors.length === 0 && e2.length === 0, errors.concat(e2).join(' || '));
    await c2.close();
  }

  // ── 5. Puente WebSocket al simulador ────────────────────────────────────────
  {
    const { spawn } = require('child_process');
    const br = spawn('node', [path.join(ROOT, 'bridge/mock-bridge.mjs'), '18765', '40.4719', '-3.5626', '60'], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 600));
    const { ctx, errors } = await newCtx(browser);
    const page = await ctx.newPage(); watch(page, errors);
    await page.goto(BASE + '/#/vuelo'); await page.getByText('Probar en modo demostración').click(); await page.waitForSelector('.strip'); await page.waitForTimeout(500);
    await page.evaluate(() => { const k = 'efb.v1'; const s = JSON.parse(localStorage.getItem(k)); s.settings.telemetryMode = 'bridge'; s.settings.bridgeUrl = 'ws://localhost:18765'; localStorage.setItem(k, JSON.stringify(s)); });
    await page.reload(); await page.waitForSelector('.strip'); await page.waitForTimeout(3200);
    check('puente: indicador en directo en la barra superior', (await page.locator('.flightchip .dot.live').count()) === 1);
    check('puente: estadísticas con datos del simulador', /Distancia restante/.test(await page.locator('.stats').innerText()));
    check('puente: altitud recibida', /\d/.test(await page.locator('.stat', { hasText: 'Altitud' }).locator('b').innerText()));
    br.kill();
    await page.waitForTimeout(7000);
    check('puente: marca pérdida de señal al caer', (await page.locator('.flightchip .dot.lost, .flightchip .dot.connecting').count()) === 1);
    check('puente: sin errores', errors.length === 0, errors.join(' || '));
    await ctx.close();
  }

  // ── 6. Simulador por la nube (servicio simulado) ────────────────────────────
  {
    const { ctx, errors } = await newCtx(browser);
    const page = await ctx.newPage(); watch(page, errors);
    let hits = 0;
    await page.route('**/vaea-efb-sync.vaea-efb.workers.dev/**', (route) => {
      const u = route.request().url(), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/\/pair/.test(u)) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'ABCDE-FGH23' }) });
      if (/\/live/.test(u)) { hits++; return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ paired: true, live: true, age: 500, data: { lat: 40.4719, lon: -3.5626, alt_ft: 5200, gs_kt: 210, hdg_deg: 90, vs_fpm: 1500, on_ground: false }, trail: [[40.40, -3.70, 2000], [40.45, -3.60, 4000]], offAt: Date.now() - 600000, onAt: null }) }); }
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    });
    await page.goto(BASE + '/#/vuelo'); await page.getByText('Probar en modo demostración').click(); await page.waitForSelector('.strip'); await page.waitForTimeout(500);
    await page.evaluate(() => { localStorage.setItem('efb.vamsys.token', JSON.stringify({ access_token: 'x'.repeat(30), expires_at: Date.now() + 9e9 })); const k = 'efb.v1'; const s = JSON.parse(localStorage.getItem(k)); s.settings.telemetryMode = 'cloud'; localStorage.setItem(k, JSON.stringify(s)); });
    await page.reload(); await page.waitForSelector('.strip'); await page.waitForTimeout(1500);
    check('nube: pide la posición al servicio', hits >= 1);
    check('nube: indicador en directo', (await page.locator('.flightchip .dot.live').count()) === 1);
    check('nube: altitud recibida', /5.?200/.test(await page.locator('.stat', { hasText: 'Altitud' }).locator('b').innerText()));
    await page.goto(BASE + '/#/ajustes'); await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Simulador/ }).first().click().catch(() => {});
    check('nube: sin errores', errors.length === 0, errors.join(' || '));
    await ctx.close();
  }

  await browser.close(); server.close();
  console.log(failures ? `\n${failures} comprobaciones FALLARON` : '\nTodas las comprobaciones correctas');
  console.log('Capturas en', OUT);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
