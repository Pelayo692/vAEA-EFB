// País de un aeropuerto a partir de su código ICAO (los dos primeros caracteres identifican al país; en EE. UU., Canadá,
// Australia, etc. basta la primera letra). Las Canarias (GC) y Melilla (GE) son España. Devuelve el código ISO 3166 o ''.
const P2 = {
  // Europa
  LE: 'ES', GC: 'ES', GE: 'ES', LP: 'PT', LF: 'FR', LI: 'IT', LS: 'CH', LO: 'AT', LK: 'CZ', LZ: 'SK', LH: 'HU', LJ: 'SI', LD: 'HR', LQ: 'BA', LY: 'RS',
  LW: 'MK', LA: 'AL', LG: 'GR', LB: 'BG', LR: 'RO', LU: 'MD', LM: 'MT', LC: 'CY', LT: 'TR', LV: 'PS', LL: 'IL', LX: 'GI', LN: 'MC',
  EG: 'GB', EI: 'IE', EH: 'NL', EB: 'BE', EL: 'LU', ED: 'DE', ET: 'DE', EK: 'DK', EN: 'NO', ES: 'SE', EF: 'FI', EP: 'PL', EY: 'LT', EV: 'LV', EE: 'EE',
  BI: 'IS', BG: 'GL', BK: 'XK', UK: 'UA', UM: 'BY', UU: 'RU', UL: 'RU', UH: 'RU', US: 'RU', UN: 'RU', UW: 'RU', UR: 'RU', UD: 'AM', UG: 'GE', UB: 'AZ', UA: 'KZ',
  // África y Oriente Medio
  GM: 'MA', DA: 'DZ', DT: 'TN', HL: 'LY', HE: 'EG', GO: 'SN', GV: 'CV', GQ: 'MR', DG: 'GH', DN: 'NG', FA: 'ZA', FB: 'BW', FD: 'SZ', FY: 'NA', FQ: 'MZ',
  FV: 'ZW', FL: 'ZM', FN: 'AO', FZ: 'CD', FC: 'CG', FK: 'CM', HK: 'KE', HT: 'TZ', HU: 'UG', HA: 'ET', FI: 'MU', FM: 'MG', FS: 'SC',
  OJ: 'JO', OL: 'LB', OS: 'SY', OI: 'IR', OR: 'IQ', OK: 'KW', OE: 'SA', OB: 'BH', OT: 'QA', OM: 'AE', OO: 'OM', OY: 'YE', OP: 'PK', OA: 'AF',
  // Asia y Oceanía
  VI: 'IN', VA: 'IN', VE: 'IN', VO: 'IN', VT: 'TH', VV: 'VN', VH: 'HK', VM: 'MO', VG: 'BD', VN: 'NP', VR: 'MV', VC: 'LK', VD: 'KH', VL: 'LA',
  WS: 'SG', WM: 'MY', WI: 'ID', WA: 'ID', WB: 'MY', RJ: 'JP', RO: 'JP', RK: 'KR', RC: 'TW', RP: 'PH', ZB: 'CN', ZS: 'CN', ZG: 'CN', ZU: 'CN', ZH: 'CN', ZL: 'CN', ZY: 'CN', ZW: 'CN', ZP: 'CN',
  NZ: 'NZ', NF: 'FJ',
  // Américas
  MM: 'MX', MG: 'GT', MH: 'HN', MR: 'CR', MP: 'PA', MN: 'NI', MS: 'SV', MZ: 'BZ', MU: 'CU', MY: 'BS', MK: 'JM', MT: 'HT', MD: 'DO', TJ: 'PR', TI: 'VI', TN: 'NL', TF: 'FR', TT: 'TT', TB: 'BB', TL: 'LC', TA: 'AG',
  SB: 'BR', SS: 'BR', SD: 'BR', SN: 'BR', SI: 'BR', SJ: 'BR', SW: 'BR', SA: 'AR', SC: 'CL', SK: 'CO', SV: 'VE', SE: 'EC', SP: 'PE', SL: 'BO', SG: 'PY', SU: 'UY', SM: 'SR', SY: 'GY', SO: 'GF',
  PA: 'US', PH: 'US', PG: 'US', PW: 'US', PM: 'US', PJ: 'US',
};
const P1 = { K: 'US', C: 'CA', Y: 'AU', Z: 'CN', U: 'RU' };

export function countryOf(icao) {
  const c = String(icao || '').toUpperCase();
  if (c.length < 3) return '';
  return P2[c.slice(0, 2)] || P1[c[0]] || '';
}

const names = new Map();
/** Nombre del país en el idioma de la interfaz («España» / «Spain»). */
export function countryName(code, loc = 'es-ES') {
  if (!code) return '';
  const key = `${loc}|${code}`;
  if (!names.has(key)) {
    let n = code;
    try { n = new Intl.DisplayNames([loc], { type: 'region' }).of(code) || code; } catch { /* sin Intl.DisplayNames */ }
    names.set(key, n);
  }
  return names.get(key);
}
