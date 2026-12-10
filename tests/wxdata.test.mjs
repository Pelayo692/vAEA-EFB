// TAF por periodos y posición del sol.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTaf, effectiveAt, sampleTaf, wxText, parseConds } from '../js/taf.js';
import { sunPos, sunTimes, dayPhase } from '../js/sun.js';

const NOW = Date.UTC(2026, 11, 7, 11, 30);
const Z = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m);
const TAF = 'TAF LEBL 071100Z 0712/0818 25012KT 9999 FEW020 BECMG 0715/0717 VRB03KT TEMPO 0717/0721 4000 BR BKN010 FM080300 36008KT CAVOK PROB30 0806/0809 0800 FG VV002';

test('TAF: cabecera, validez y periodos', () => {
  const t = parseTaf(TAF, NOW);
  assert.equal(t.icao, 'LEBL');
  assert.equal(t.issued, Z(7, 11));
  assert.equal(t.from, Z(7, 12)); assert.equal(t.to, Z(8, 18));
  assert.deepEqual(t.periods.map((p) => p.type), ['BASE', 'BECMG', 'TEMPO', 'FM', 'PROB30']);
  assert.equal(t.periods[3].from, Z(8, 3));
  assert.equal(t.periods[4].from, Z(8, 6)); assert.equal(t.periods[4].to, Z(8, 9));
});

test('TAF: condiciones a una hora (base, BECMG, TEMPO, FM, PROB)', () => {
  const t = parseTaf(TAF, NOW);
  let e = effectiveAt(t, Z(7, 13));
  assert.equal(e.prev.wind.dir, 250); assert.equal(e.prev.category, 'VFR'); assert.equal(e.overlays.length, 0);
  // durante el BECMG hay un estado "después"; a la mitad de la transición ya se toma ese
  e = effectiveAt(t, Z(7, 16));
  assert.ok(e.becoming); assert.equal(e.prev.wind.vrb, true);
  // tras el BECMG, el viento variable se hereda con la visibilidad y las nubes del grupo base
  e = effectiveAt(t, Z(7, 18));
  assert.equal(e.prev.wind.vrb, true); assert.equal(e.prev.vis_m, 9999); assert.equal(e.prev.clouds[0].base_ft, 2000);
  // el TEMPO se mezcla sobre lo que predomina: 4 km son 2,5 SM, o sea IFR
  e = effectiveAt(t, Z(7, 19));
  assert.equal(e.overlays.length, 1); assert.equal(e.overlays[0].conds.vis_m, 4000); assert.equal(e.overlays[0].conds.category, 'IFR'); assert.equal(e.worst, 'IFR');
  // FM lo sustituye todo: CAVOK, sin nubes
  e = effectiveAt(t, Z(8, 4));
  assert.equal(e.prev.cavok, true); assert.equal(e.prev.clouds.length, 0); assert.equal(e.prev.wind.dir, 360); assert.equal(e.prev.category, 'VFR');
  // PROB30 de niebla con cielo oscurecido: LIFR como peor caso, pero lo que predomina sigue VFR
  e = effectiveAt(t, Z(8, 7));
  assert.equal(e.prev.category, 'VFR'); assert.equal(e.worst, 'LIFR'); assert.match(e.overlays[0].type, /PROB30/);
  // fuera de validez
  assert.equal(effectiveAt(t, Z(9, 1)), null); assert.equal(effectiveAt(t, Z(7, 9)), null);
});

test('TAF: PROB con TEMPO, FM sin heredar, SM, MPS y fin de mes', () => {
  const t = parseTaf('TAF AMD EGLL 301100Z 3012/0118 VRB02KT 6SM SCT040 PROB40 TEMPO 3018/3023 2SM TSRA BKN020CB FM010200 27015G25KT P6SM BKN045', Date.UTC(2026, 10, 30, 11, 30));
  assert.equal(t.amended, 'AMD');
  assert.equal(t.to, Date.UTC(2026, 11, 1, 18));
  assert.equal(t.periods[1].type, 'PROB40 TEMPO');
  let e = effectiveAt(t, Date.UTC(2026, 10, 30, 14));
  assert.equal(e.prev.vis_m, 9656); assert.equal(e.prev.category, 'VFR');
  e = effectiveAt(t, Date.UTC(2026, 10, 30, 20));
  assert.equal(e.overlays.length, 1); assert.equal(e.worst, 'IFR'); assert.equal(e.overlays[0].conds.clouds[0].type, 'CB');
  e = effectiveAt(t, Date.UTC(2026, 11, 1, 4));
  assert.equal(e.prev.wind.gust, 25); assert.ok(e.prev.vis_m >= 9656); assert.equal(e.prev.category, 'VFR');
});

test('TAF: unidades y cosas raras', () => {
  const c = parseConds('05010MPS 3000 -RA BKN008 OVC015'.split(' '));
  assert.equal(c.wind.spd, 19); assert.equal(c.vis_m, 3000); assert.deepEqual(c.wx, ['-RA']); assert.equal(c.clouds.length, 2);
  assert.equal(parseTaf('', NOW), null); assert.equal(parseTaf('TAF LEBL 071100Z NIL', NOW), null); assert.equal(parseTaf('basura', NOW), null);
  const t = parseTaf('TAF LEMD 071100Z 0712/0818 36005KT CAVOK TX12/0714Z TN03/0806Z', NOW);
  assert.equal(t.periods.length, 1);
});

test('TAF: muestras para la cinta cubren el rango y respetan la categoría', () => {
  const t = parseTaf(TAF, NOW);
  const s = sampleTaf(t, Z(7, 12), Z(8, 18), 30);
  assert.equal(s.length, 60);
  assert.ok(s.every((x) => x.e));
  assert.equal(s.find((x) => x.t === Z(8, 7)).e.worst, 'LIFR');
});

test('Vocabulario: fenómenos en español e inglés', () => {
  assert.equal(wxText('+TSRA', false), 'fuerte tormenta con lluvia');
  assert.equal(wxText('-SHSN', true), 'light showers of snow');
  assert.equal(wxText('VCFG', true), 'nearby: fog');
});

test('Sol: salida y puesta en Madrid el 21 de junio (04:44 y 19:48 UTC) y altura al mediodía en el equinoccio', () => {
  const st = sunTimes(40.4719, -3.5626, Date.UTC(2026, 5, 21, 12));
  const min = (ms) => new Date(ms).getUTCHours() * 60 + new Date(ms).getUTCMinutes();
  assert.ok(Math.abs(min(st.sunrise) - (4 * 60 + 44)) <= 5, `salida ${new Date(st.sunrise).toISOString()}`);
  assert.ok(Math.abs(min(st.sunset) - (19 * 60 + 48)) <= 5, `puesta ${new Date(st.sunset).toISOString()}`);
  assert.ok(st.dawn < st.sunrise && st.dusk > st.sunset);
  let max = -90;
  for (let t = Date.UTC(2026, 2, 20, 8); t < Date.UTC(2026, 2, 20, 16); t += 300e3) max = Math.max(max, sunPos(40, -3.7, t).alt);
  assert.ok(Math.abs(max - 50) < 0.8, `altura máxima ${max}`);
  // a mediodía solar el sol está al sur en el hemisferio norte
  const noon = Date.UTC(2026, 2, 20, 12, 15), p = sunPos(40, -3.7, noon);
  assert.ok(p.az > 170 && p.az < 190);
  const polar = sunTimes(80, 10, Date.UTC(2026, 5, 21, 12));
  assert.equal(polar.sunrise, null);
  assert.equal(dayPhase(10), 'day'); assert.equal(dayPhase(-3), 'civil'); assert.equal(dayPhase(-20), 'night');
});
