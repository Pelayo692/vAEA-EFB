import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVatspy, ctrPrefixes } from '../js/fir.js';
import { netForAirports } from '../js/flightlive.js';

const DAT = `[Airports]
LEMD|Adolfo Suarez Madrid-Barajas|40.47|-3.56||LECM|0
LEBL|Barcelona- El Prat|41.29|2.07||LECB|0
KJFK|JFK|40.6|-73.7|JFK|KZNY|0
[FIRs]
;ICAO|NAME|CALLSIGN PREFIX|FIR BOUNDARY
LECM|Madrid|LEMD|LECM
LECM-N|Madrid N|LECM_N|LECM-N
LECB|Barcelona|LEBL|LECB
KZNY|New York|NY|KZNY
`;

test('parseVatspy: aeropuerto → FIR y prefijos', () => {
  const t = parseVatspy(DAT);
  assert.equal(t.apt.LEMD, 'LECM');
  assert.deepEqual([...ctrPrefixes(t, 'LEMD')].sort(), ['LECM', 'LEMD']);
  assert.ok(ctrPrefixes(t, 'KJFK').has('NY'));
  assert.equal(ctrPrefixes(t, 'XXXX').size, 0);
});

test('netForAirports: añade los _CTR de la FIR y no los de otra', () => {
  const t = parseVatspy(DAT);
  const feed = { atis: [], controllers: [
    { callsign: 'LECM_N_CTR', facility: 6, frequency: '135.250' },
    { callsign: 'LECB_CTR', facility: 6, frequency: '131.000' },
    { callsign: 'LEMD_TWR', facility: 4, frequency: '118.150' },
    { callsign: 'LECM_FSS', facility: 1, frequency: '120.000' },
  ] };
  const n = netForAirports(feed, ['LEMD', 'LEBL'], t);
  assert.deepEqual(n.LEMD.atc.map((a) => a.call || a.kind), ['LEMD_TWR', 'LECM_N_CTR']);
  assert.deepEqual(n.LEBL.atc.map((a) => a.call), ['LECB_CTR']);
  assert.equal(netForAirports(feed, ['LEMD'], null).LEMD.atc.length, 1, 'sin tabla de FIR no hay CTR');
});

test('netForAirports: aproximación con prefijo de FIR (LIRR_AET_APP → LIRF)', () => {
  const t = parseVatspy(`[Airports]\nLIRF|Roma-Fiumicino|41.8|12.2|LIRR|LIRR|0\n[FIRs]\nLIRR|Roma||LIRR\nLIRR-NE|Roma NE - Roma|LIRR_NE|LIRR-NE\n`);
  const feed = { atis: [], controllers: [
    { callsign: 'LIRR_AET_APP', facility: 5, frequency: '127.950' },
    { callsign: 'LIRR_NE1_CTR', facility: 6, frequency: '126.000' },
    { callsign: 'LIRF_TWR', facility: 4, frequency: '118.700' },
    { callsign: 'LIMM_APP', facility: 5, frequency: '120.000' },
  ] };
  const a = netForAirports(feed, ['LIRF'], t).LIRF.atc;
  assert.deepEqual(a.map((x) => x.call).sort(), ['LIRF_TWR', 'LIRR_AET_APP', 'LIRR_NE1_CTR']);
});
