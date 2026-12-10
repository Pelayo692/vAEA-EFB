// Vigila que el traductor palabra a palabra no deje frases a medias ("Antes of la departure").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.localStorage = { getItem: () => JSON.stringify({ settings: { lang: 'en' } }), setItem() {} };
globalThis.document = { documentElement: {}, addEventListener() {} };
const { tr } = await import('../js/i18n.js');

const files = [...fs.readdirSync('js/views').map((f) => `js/views/${f}`), 'js/ui.js', 'js/flightlive.js', 'js/session.js', 'js/metar.js', 'js/telemetry.js', 'js/nav.js', 'js/windlimits.js', 'js/xpapi.js'];
// Una palabra inglesa traducida pegada a un artículo/preposición española = frase a medias.
const HALF = /(?<![\p{L}])(?:of|in|with|for|and|to|at|via|from|since|Before|Scheduled) (?:la|el|los|las|del|de|un|una|tu|tus|con|sin|que|se|es|hay|para|solo)(?![\p{L}])/u;

test('ninguna frase de las vistas queda a medias en inglés', () => {
  const bad = [];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.){4,}?)\1/g)) {
      const raw = m[2].replace(/\$\{[^}]*\}/g, '0');
      if (!/\s/.test(raw) || !/[A-Za-z]{3}/.test(raw)) continue;
      const out = tr(raw);
      if (HALF.test(out)) bad.push(`${raw} => ${out}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('frases concretas del vuelo', () => {
  assert.equal(tr('Antes de la salida'), 'Before departure');
  assert.equal(tr('En destino'), 'At destination');
  assert.equal(tr('Perfil de altitud del plan'), 'Planned altitude profile');
});
