// Vocabulario del tiempo y posición del sol.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wxText } from '../js/wxwords.js';
import { sunPos, sunTimes, dayPhase } from '../js/sun.js';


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
