// Genera data/demo-ofp.json con la estructura de un OFP de SimBrief (json=v2): números como texto, navlog.fix[], etc.
// Los fijos son sintéticos (DM001…): es solo una demostración, NO sirve para navegar.
import { writeFileSync } from 'node:fs';
import { gcDistanceNm, intermediatePoint, bearingDeg } from '../js/calc.js';

const A = [40.4719, -3.5626], B = [41.2971, 2.0785];
const total = gcDistanceNm(...A, ...B) * 1.04; // ruta algo más larga que la ortodrómica
const names = ['LEMD', 'DM001', 'DM002', 'DM003', 'TOC', 'DM004', 'DM005', 'DM006', 'TOD', 'DM007', 'DM008', 'LEBL'];
const fr = [0, 0.07, 0.15, 0.24, 0.30, 0.42, 0.55, 0.68, 0.76, 0.86, 0.94, 1];
const alts = [2000, 12000, 24000, 31000, 34000, 34000, 34000, 34000, 34000, 18000, 9000, 1700];
const stages = ['CLB', 'CLB', 'CLB', 'CLB', 'CLB', 'CRZ', 'CRZ', 'CRZ', 'DSC', 'DSC', 'DSC', 'DSC'];

let prev = null, cum = 0, tcum = 0;
const fix = names.map((id, i) => {
  const [la0, lo0] = intermediatePoint(...A, ...B, fr[i]);
  const bend = Math.sin(fr[i] * Math.PI) * 0.12; // pequeña curva para que no sea una recta perfecta
  const lat = la0 + bend, lon = lo0;
  const leg = prev ? gcDistanceNm(prev[0], prev[1], lat, lon) : 0;
  const tas = alts[i] > 25000 ? 440 : alts[i] > 10000 ? 360 : 250;
  const t = prev ? (leg / tas) * 3600 : 0;
  const prev0 = prev || [lat, lon];
  cum += leg; tcum += t; prev = [lat, lon];
  return {
    ident: id, name: id === 'LEMD' ? 'ADOLFO SUAREZ MADRID-BARAJAS' : id === 'LEBL' ? 'BARCELONA EL PRAT' : id,
    type: id === 'LEMD' || id === 'LEBL' ? 'apt' : 'wpt', via_airway: i === 0 ? 'DCT' : i < 3 ? 'SID' : i > 9 ? 'STAR' : 'DCT',
    is_sid_star: i < 3 || i > 9 ? '1' : '0', altitude_feet: String(alts[i]), pos_lat: lat.toFixed(6), pos_long: lon.toFixed(6),
    stage: stages[i], distance: String(Math.round(leg)), time_leg: String(Math.round(t)), time_total: String(Math.round(tcum)),
    wind_dir: String(250 + i * 3), wind_spd: String(alts[i] > 25000 ? 38 + i : 12 + i), oat: String(Math.round(15 - alts[i] * 0.002)),
    track_true: String(i ? Math.round(bearingDeg(prev0[0], prev0[1], lat, lon)) : 0), track_mag: String(i ? Math.round(bearingDeg(prev0[0], prev0[1], lat, lon)) + 1 : 0), mora: String(i % 3 === 0 ? 62 : i % 3 === 1 ? 48 : 71), fir: i < 6 ? 'LECM' : 'LECB',
    wind_data: { level: [18000, 24000, 30000, 34000, 38000, 41000].map((ft, k) => ({ altitude: String(ft), wind_dir: String(250 + i * 3 + k * 4), wind_spd: String(15 + k * 9 + i), oat: String(Math.round(15 - ft * 0.0021)) })) },
    true_airspeed: String(tas),
  };
});
// Combustible por punto: el consumo pesa más en el ascenso y menos en el descenso; acaba en el aterrizaje previsto (4300 − 1620 = 2680).
// fuel_min_onboard es lo que quedaría saliendo con el combustible mínimo (sin extra): 205 menos.
{ const flow = { CLB: 1.9, CRZ: 1, DSC: 0.35 }; let acc = 0; const cumw = fix.map((f, i) => (acc += i ? Number(f.time_leg) * (flow[f.stage] || 1) : 0)); fix.forEach((f, i) => { const rem = Math.round(4300 - 1620 * (cumw[i] / acc)); f.fuel_plan_onboard = String(rem); f.fuel_min_onboard = String(rem - 205); }); }

const ofp = {
  OFP: {
    params: { units: 'KGS', time_generated: String(Math.floor(Date.now() / 1000)) },
    general: {
      icao_airline: 'MAV', flight_number: '1234', initial_altitude: '34000', costindex: '30', cruise_tas: '440',
      route: 'DCT DM001 DM002 DM003 DM004 DM005 DM006 DM007 DM008 DCT', route_distance: String(Math.round(total)),
      gc_distance: String(Math.round(gcDistanceNm(...A, ...B))), avg_wind_comp: '-12', stepclimb_string: 'LEMD/F340', passengers: '152',
    },
    origin: { icao_code: 'LEMD', name: 'Adolfo Suarez Madrid-Barajas', elevation: '1998', pos_lat: '40.471926', pos_long: '-3.562640', notam: [
{ location_icao: 'LEMD', notam_id: 'A1234/26', notam_text: 'Q) LECM/QMRLC/IV/NBO/A/000/999 A) LEMD E) RWY 14L/32R CLSD DUE WIP F) SFC G) UNL', date_effective: String(Math.floor(Date.now() / 1000) - 3600), date_expire: String(Math.floor(Date.now() / 1000) + 86400), notam_is_obstacle: '0' },
{ location_icao: 'LEMD', notam_id: 'A1300/26', notam_text: 'E) CRANE ERECTED 300FT AGL 2NM W OF THR 32L', date_effective: String(Math.floor(Date.now() / 1000) - 7200), date_expire: String(Math.floor(Date.now() / 1000) + 172800), notam_is_obstacle: '1' },
    ], plan_rwy: '32L', trans_alt: '13000', trans_level: '140', atis_letter: 'K' },
    destination: { icao_code: 'LEBL', name: 'Barcelona El Prat', elevation: '14', pos_lat: '41.297078', pos_long: '2.078464', notam: [
{ location_icao: 'LEBL', notam_id: 'A0456/26', notam_text: 'E) ILS RWY 25R U/S', date_effective: String(Math.floor(Date.now() / 1000) - 7200), date_expire: String(Math.floor(Date.now() / 1000) + 172800), notam_is_obstacle: '0' },
{ location_icao: 'LEBL', notam_id: 'A0460/26', notam_text: 'E) TWY K CLSD BTN TWY K1 AND TWY K2', date_effective: String(Math.floor(Date.now() / 1000) - 7200), date_expire: String(Math.floor(Date.now() / 1000) + 172800), notam_is_obstacle: '0' },
    ], plan_rwy: '25R', trans_alt: '6000', trans_level: '70', atis_letter: 'B' },
    alternate: { icao_code: 'LEZG', name: 'Zaragoza', elevation: '863', pos_lat: '41.666', pos_long: '-1.041', plan_rwy: '30R' },
    aircraft: { icaocode: 'A20N', name: 'Airbus A320-251N', reg: 'EC-MAV' },
    atc: { callsign: 'MAV1234' },
    times: { sched_out: String(Math.floor(Date.now() / 1000) + 1800), sched_in: String(Math.floor(Date.now() / 1000) + 1800 + 4200), est_time_enroute: '3300', taxi_out: '600', taxi_in: '300' },
    fuel: { taxi: '150', enroute_burn: '1620', contingency: '85', alternate_burn: '1340', reserve: '1050', extra: '0', min_takeoff: '4095', plan_takeoff: '4300', plan_ramp: '4450', plan_landing: '2680', avg_fuel_flow: '1850', max_tanks: '18720' },
    weights: { oew: '44300', payload: '14780', pax_count: '152', bag_count: '120', cargo: '0', est_zfw: '59080', max_zfw: '64300', est_tow: '63380', max_tow: '79000', est_ldw: '61760', max_ldw: '67400' },
    navlog: { fix },
    tlr: {
      takeoff: { conditions: { airport_icao: 'LEMD', planned_runway: '32L', planned_weight: '63380' }, runway: [{ identifier: '32L', length: '11483', flap_setting: 'CONF 1+F', thrust_setting: 'TOGA', speeds_v1: '139', speeds_vr: '141', speeds_v2: '145', max_weight: '74200', headwind_component: '4', crosswind_component: '3' }] },
      landing: { conditions: { airport_icao: 'LEBL', planned_runway: '25R', planned_weight: '61760' }, runway: [{ identifier: '25R', length: '10990', flap_setting: 'FULL', max_weight_dry: '67400', max_weight_wet: '66100', headwind_component: '6', crosswind_component: '4' }] },
    },
    files: { directory: 'https://www.simbrief.com/ofp/flightplans/', pdf: { link: 'LEMDLEBL_PDF_0000000000.pdf' } },
  },
};

writeFileSync(new URL('../data/demo-ofp.json', import.meta.url), JSON.stringify(ofp, null, 1));
console.log('data/demo-ofp.json generado:', fix.length, 'fijos,', Math.round(total), 'NM');
