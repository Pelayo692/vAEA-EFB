// Dibujos y esquemas de la pantalla de fallos del Zibo. Cada apartado es un lienzo de 900 × 460 con fallos colocados sobre un esquema.
// Un fallo se nombra con «categoría:posición» (la lista del Zibo y el lugar que ocupa). «fx» es el efecto que se enciende en el dibujo.
const L = { eng1: [0, 2, 4, 6, 8, 10, 12, 14, 16, 23, 25], eng2: [1, 3, 5, 7, 9, 11, 13, 15, 17, 24, 26] };
const FLAME = '<path class="a-flame" d="M458 206 C466 178 486 172 480 140 C510 160 534 176 526 206 Z"/><path class="a-flame b" d="M520 214 C528 190 546 186 542 160 C566 178 584 190 578 214 Z"/><path class="a-flame c" d="M412 210 C416 190 430 184 428 164 C446 178 456 190 452 210 Z"/>';
const ENG_ART = (t) => `
<defs><linearGradient id="zfg-fire" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff3d2e"/><stop offset=".55" stop-color="#ff9a1f"/><stop offset="1" stop-color="#ffe27a"/></linearGradient></defs>
<path class="a-fill" opacity=".55" d="M120 112 H900 V126 H120 Z"/>
<text class="a-txt" x="700" y="106">${t('Ala', 'Wing')}</text>
<path class="a-fill a-pylon" d="M424 126 H506 L520 196 H416 Z"/>
<g class="art-eng">
  <path class="a-fill" d="M262 198 C330 186 520 184 600 204 L668 230 L668 250 L600 276 C520 296 330 294 262 282 Z"/>
  <ellipse class="a-fill" cx="262" cy="240" rx="15" ry="44"/>
  <ellipse cx="272" cy="240" rx="9" ry="36" fill="#0b0f15" stroke="#45566e"/>
  <path class="a-line" d="M272 208 V272 M266 214 V266 M278 214 V266"/>
  <path class="a-line" d="M300 214 C380 206 520 206 600 218 M300 266 C380 274 520 274 600 262"/>
  <path class="a-fill" d="M650 230 L748 240 L650 250 Z"/>
  <circle class="a-core" cx="470" cy="240" r="24"/>
  <g class="art-dmg"><path d="M330 196 L346 214 L334 226 L352 246 M356 286 L372 268 L362 258" /></g>
  <g class="art-hot"><ellipse cx="700" cy="240" rx="46" ry="12"/></g>
  <g class="art-fire">${FLAME}</g>
</g>
<g class="art-oil"><path d="M510 304 q6 12 0 18 q-6 -6 0 -18 M540 300 q6 12 0 18 q-6 -6 0 -18 M480 306 q5 10 0 15 q-5 -5 0 -15"/></g>
`;
const engNodes = (ids, side) => [
  [`eng:${ids[0]}`, 120, 60, { a: [440, 232], fx: 'fire', w: 200 }], [`eng:${ids[1]}`, 120, 160, { a: [400, 240], fx: 'flame', w: 200 }],
  [`eng:${ids[2]}`, 120, 260, { a: [330, 214], fx: 'dmg', w: 200 }], [`eng:${ids[3]}`, 120, 360, { a: [470, 150], fx: 'sep', w: 200 }],
  [`eng:${ids[4]}`, 790, 48, { a: [520, 270] }], [`eng:${ids[5]}`, 790, 132, { a: [500, 284] }], [`eng:${ids[6]}`, 790, 216, { a: [520, 296], fx: 'oil' }],
  [`eng:${ids[7]}`, 790, 300, { a: [590, 214] }], [`eng:${ids[8]}`, 790, 384, { a: [600, 230] }],
  [`eng:${ids[9]}`, 380, 420, { a: [560, 250] }], [`eng:${ids[10]}`, 640, 420, { a: [690, 252], fx: 'hot' }],
];

const APU_ART = (t) => `
<defs><linearGradient id="zfg-fire" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff3d2e"/><stop offset=".55" stop-color="#ff9a1f"/><stop offset="1" stop-color="#ffe27a"/></linearGradient></defs>
<path class="a-fill" d="M300 160 C520 150 700 190 820 250 C700 310 520 350 300 340 Z"/>
<path class="a-fill" d="M560 170 L690 40 L730 40 L706 205 Z"/>
<text class="a-txt" x="380" y="256">${t('Fuselaje trasero', 'Rear fuselage')}</text>
<rect class="a-fill" x="620" y="215" width="110" height="64" rx="12"/>
<g class="art-apu"><circle class="a-core" cx="660" cy="247" r="18"/><path class="a-line" d="M660 229 V265 M642 247 H678 M647 234 L673 260 M673 234 L647 260"/>
<path class="a-line" d="M680 247 H735 L800 247"/></g>
<text class="a-txt" x="622" y="206">APU</text>
<g class="art-fire"><path class="a-flame" d="M630 215 C634 180 654 176 650 140 C684 160 704 180 696 215 Z"/><path class="a-flame b" d="M690 218 C694 196 708 192 706 170 C726 184 736 198 730 218 Z"/></g>
<g class="art-ovs"><circle cx="660" cy="247" r="30"/><circle cx="660" cy="247" r="42"/></g>
<g class="art-oil"><path d="M640 292 q6 12 0 18 q-6 -6 0 -18 M668 296 q6 12 0 18 q-6 -6 0 -18 M696 292 q5 10 0 15 q-5 -5 0 -15"/></g>`;

const HYD_ART = (t) => {
  const tank = (x, lbl, leak) => `<g class="art-tank${leak ? ' ' + leak : ''}"><rect class="a-fill" x="${x - 50}" y="170" width="100" height="130" rx="16"/><rect class="a-fluid" x="${x - 42}" y="214" width="84" height="78" rx="10"/>
  <text class="a-txt c" x="${x}" y="196">${lbl}</text><path class="a-drip" d="M${x - 14} 304 q6 14 0 22 q-6 -8 0 -22 M${x + 8} 308 q5 11 0 17 q-5 -6 0 -17"/></g>
  <path class="a-line" d="M${x} 300 V344"/><circle class="a-pump" cx="${x}" cy="322" r="11"/>`;
  return `${tank(180, t('Sistema A', 'System A'), 'leakA')}${tank(450, t('Sistema B', 'System B'), 'leakB')}${tank(720, 'STBY', '')}
  <path class="a-line" d="M180 344 V372 H720 V344"/><rect class="a-fill" x="320" y="360" width="260" height="30" rx="8"/><text class="a-txt c" x="450" y="380">${t('Mandos, tren y frenos', 'Controls, gear and brakes')}</text>`;
};

const BLEED_ART = (t) => `
<path class="a-line pipe" d="M200 235 H700"/>
<path class="a-line pipe" d="M110 100 V135 H200 V235 M290 100 V135 H200 M790 100 V135 H700 V235 M610 100 V135 H700"/>
<path class="a-line pipe" d="M250 235 V300 M650 235 V300"/>
<rect class="a-fill" x="190" y="404" width="120" height="34" rx="10"/><text class="a-txt c" x="250" y="426">PACK L</text>
<rect class="a-fill" x="590" y="404" width="120" height="34" rx="10"/><text class="a-txt c" x="650" y="426">PACK R</text>
<path class="a-line pipe" d="M250 380 V404 M650 380 V404"/>
<text class="a-txt c" x="450" y="214">${t('Colector de aire', 'Air manifold')}</text>
<g class="art-leakair"><circle cx="450" cy="235" r="40"/></g>`;

const ELECGEN_ART = (t) => `<text class="a-txt" x="40" y="26">${t('Generadores', 'Generators')}</text><text class="a-txt" x="300" y="26">${t('Distribución', 'Distribution')}</text><text class="a-txt" x="540" y="26">${t('Conversión a DC', 'DC conversion')}</text>`;
const ELECBUS_ART = (t) => `
<text class="a-txt" x="36" y="144">${t('Barras AC', 'AC buses')}</text><rect class="a-bus" x="40" y="196" width="820" height="8" rx="4"/>
<text class="a-txt" x="36" y="346">${t('Barras DC', 'DC buses')}</text><rect class="a-bus" x="40" y="262" width="820" height="8" rx="4"/>
<g class="a-tr"><path class="a-line" d="M250 204 V258 M450 204 V258 M650 204 V258"/><text class="a-txt c" x="250" y="236">TR1</text><text class="a-txt c" x="450" y="236">TR2</text><text class="a-txt c" x="650" y="236">TR3</text></g>`;

const PRESS_ART = (t) => `
<path class="a-fill" d="M60 250 C60 190 150 150 300 150 H720 C800 150 850 200 860 250 C850 300 800 340 720 340 H300 C150 340 60 310 60 250Z"/>
<path class="a-cabin" d="M80 250 C84 200 160 164 300 164 H720 C790 164 836 204 846 250 C836 296 790 326 720 326 H300 C160 326 84 300 80 250Z"/>
<path class="a-line" d="M110 252 H830"/>
<g class="a-win">${[190, 240, 290, 340, 390, 440, 490, 540, 590, 640, 690, 740].map((x) => `<circle cx="${x}" cy="206" r="7"/>`).join('')}</g>
<g class="art-mask">${[250, 400, 550, 700].map((x) => `<path d="M${x} 220 v22 M${x - 8} 242 h16 v10 h-16 z"/>`).join('')}</g>
<path class="a-fill" d="M706 332 h60 l-6 14 h-48 z"/><text class="a-txt c" x="736" y="368">OUTFLOW</text>
<text class="a-txt c" x="450" y="298">${t('Cabina presurizada', 'Pressurized cabin')}</text>`;

const NAV_ART = (t) => `
${[[190, 50], [450, 38], [710, 50]].map(([x, y]) => `<g class="a-sat"><rect class="a-fill" x="${x - 20}" y="${y - 8}" width="40" height="16" rx="3"/><path class="a-line" d="M${x - 32} ${y - 6} v12 M${x + 32} ${y - 6} v12 M${x - 20} ${y} h-12 M${x + 20} ${y} h12"/></g><path class="a-sig" d="M${x} ${y + 10} L330 232"/>`).join('')}
<g class="art-jam"><circle cx="190" cy="50" r="34"/><circle cx="450" cy="38" r="34"/><circle cx="710" cy="50" r="34"/><circle cx="330" cy="236" r="52"/></g>
<path class="a-fill" d="M300 236 h60 l22 -10 l4 10 l-4 10 l-22 -10 z"/>
<rect class="a-fill" x="520" y="394" width="360" height="22" rx="4"/><path class="a-dash" d="M540 405 H860"/>
<path class="a-gs" d="M590 392 L330 240"/>
<text class="a-txt" x="560" y="440">${t('Aproximación automática', 'Automatic approach')}</text>`;

const BIRDS_ART = (t) => {
  const bird = (cls, x, y) => `<g class="art-bird ${cls}" style="--x:${x}px;--y:${y}px"><path d="M-22 0 Q-11 -14 0 0 Q11 -14 22 0 Q11 -6 0 6 Q-11 -6 -22 0Z"/></g><g class="art-burst ${cls}"><path d="M${x - 30} ${y - 20} l16 14 M${x + 30} ${y - 22} l-16 14 M${x} ${y - 40} v22 M${x - 36} ${y + 6} h20 M${x + 36} ${y + 6} h-20"/></g>`;
  return `<path class="a-fill" d="M120 270 H780 V282 H120Z" opacity=".55"/>
  <ellipse class="a-fill" cx="450" cy="230" rx="84" ry="110"/>
  <path class="a-wind" d="M392 150 C420 138 480 138 508 150 L498 190 C470 182 430 182 402 190 Z"/>
  <text class="a-txt c" x="450" y="236">${t('Cabina', 'Cockpit')}</text><text class="a-txt c" x="270" y="254">${t('Motor 2', 'Engine 2')}</text><text class="a-txt c" x="630" y="254">${t('Motor 1', 'Engine 1')}</text>
  ${[[270, 320], [630, 320]].map(([x, y]) => `<g class="a-nac"><circle class="a-fill" cx="${x}" cy="${y}" r="56"/><circle cx="${x}" cy="${y}" r="38" fill="#0b0f15" stroke="#45566e"/><path class="a-line" d="M${x} ${y - 38} V${y + 38} M${x - 38} ${y} H${x + 38} M${x - 27} ${y - 27} L${x + 27} ${y + 27} M${x + 27} ${y - 27} L${x - 27} ${y + 27}"/></g>`).join('')}
  ${bird('l', 630, 320)}${bird('r', 270, 320)}
  <g class="a-flock"><path d="M70 70 q8 -9 16 0 q8 -9 16 0 M150 100 q8 -9 16 0 q8 -9 16 0 M760 60 q8 -9 16 0 q8 -9 16 0 M820 110 q8 -9 16 0 q8 -9 16 0"/></g>`;
};

// Iconos de 24 × 24 (trazo) de cada apartado, para la lista lateral y los botones del avión.
const P = (d) => d;
const ICO = {
  ov: P('M12 2.5c.9 0 1.5 1 1.5 2.7V9l7.5 4.6v1.9l-7.5-2.3v4.4l2.3 1.7v1.5L12 19.6l-3.8.9V19l2.3-1.7v-4.4L3 15.2v-1.9L10.500 9V5.200C10.500 3.500 11.100 2.500 12 2.500z'),
  eng: P('M12 3a9 9 0 100 18 9 9 0 000-18zM12 10.200a1.800 1.800 0 100 3.600 1.800 1.800 0 000-3.600zM12 3.500v5M12 15.500v5M3.500 12h5M15.500 12h5M5.800 5.800l3.500 3.500M14.700 14.700l3.500 3.500M18.200 5.800l-3.500 3.500M9.300 14.700l-3.500 3.500'),
  apu: P('M3 7h10l8 5-8 5H3zM7 7v10M11 7.500v9'),
  elecgen: P('M12 3a9 9 0 100 18 9 9 0 000-18zM13.200 6.500L8.500 13h3.200l-1 4.500 4.800-6.500h-3.300z'),
  elecbus: P('M3 7h18M3 17h18M7 7v10M12 7v10M17 7v10'),
  hyd: P('M12 3c3.600 4.400 6 7.500 6 10.500a6 6 0 01-12 0C6 10.500 8.400 7.400 12 3zM9.300 14.200a2.700 2.700 0 002.500 2.600'),
  bleed: P('M3 9h10a2.500 2.500 0 10-2.500-2.500M3 13h15a3 3 0 11-3 3M3 17h7'),
  press: P('M4.500 16.500a7.500 7.500 0 1115 0M12 16.500l3.800-5M12 8.800V7.300M6.900 10.600l-1-.9M17.100 10.600l1-.9M3 19.500h18'),
  nav: P('M12 12.800a1.600 1.600 0 100-3.200 1.600 1.600 0 000 3.200zM8.200 7.600a5.400 5.400 0 000 7.600M15.800 7.600a5.400 5.400 0 010 7.600M5.400 4.800a9.200 9.200 0 000 13.200M18.600 4.800a9.200 9.200 0 010 13.200'),
  birds: P('M2 9c3-3.500 6.500-3.500 10 1.500C15.500 5.500 19 5.500 22 9M12 10.500V17M9.500 20.500l2.500-3.500 2.500 3.500'),
  fire: P('M12 3c.5 3.500 4.500 5.500 4.500 10a4.500 4.500 0 01-9 0c0-1.800.8-3 1.800-4 .2 1.300.9 2 1.700 2.300C11 9.500 11.300 6 12 3z'),
  ok: P('M4.500 12.500l5 5 10-11'),
  close: P('M6 6l12 12M18 6L6 18'),
  dice: P('M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01'),
  nodice: P('M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM8.500 8.500h.01M15.500 15.500h.01M4 20L20 4'),
};
export const ico = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICO[n]}"/></svg>`;

// Etiquetas cortas (siglas) de los fallos que se dibujan como parte del esquema eléctrico.
export const SHORT = {
  'elec:0': 'AC T1', 'elec:1': 'AC T2', 'elec:2': 'AC M1', 'elec:3': 'AC M2', 'elec:4': 'AC STBY', 'elec:5': 'GS 1', 'elec:6': 'GS 2',
  'elec:7': 'HOT BAT', 'elec:8': 'SW HOT', 'elec:9': 'BAT', 'elec:10': 'DC 1', 'elec:11': 'DC 2', 'elec:12': 'DC GS', 'elec:13': 'DC STBY',
  'elec:14': 'TR1', 'elec:15': 'TR2', 'elec:16': 'TR3', 'elec:17': 'IDG 1', 'elec:18': 'IDG 2', 'elec:19': 'APU GEN', 'elec:20': 'BPCU', 'elec:21': 'BTB 1', 'elec:22': 'BTB 2', 'elec:23': 'TRU3',
  'hyd:0': 'A', 'hyd:1': 'B', 'hyd:2': 'STBY',
};

export const DIVS = [
  { id: 'eng1', vb: [170, 84, 660, 280], n: '1', icon: 'eng', es: 'Motor 1', en: 'Engine 1', sub: ['Fuego, daño, aceite y arranques', 'Fire, damage, oil and starts'], art: ENG_ART, nodes: engNodes(L.eng1) },
  { id: 'eng2', vb: [170, 84, 660, 280], n: '2', icon: 'eng', es: 'Motor 2', en: 'Engine 2', sub: ['Fuego, daño, aceite y arranques', 'Fire, damage, oil and starts'], art: ENG_ART, nodes: engNodes(L.eng2) },
  { id: 'apu', vb: [250, 30, 620, 340], icon: 'apu', es: 'APU', en: 'APU', sub: ['Unidad de potencia auxiliar', 'Auxiliary power unit'], art: APU_ART, nodes: [
    ['eng:18', 120, 60, { a: [660, 240], fx: 'fire' }], ['eng:19', 120, 140, { a: [650, 250] }], ['eng:20', 120, 220, { a: [670, 236], fx: 'ovs' }], ['eng:21', 120, 300, { a: [672, 292], fx: 'oil' }], ['eng:22', 120, 380, { a: [650, 292], fx: 'oil' }],
    ['pres:6', 470, 420, { a: [640, 270] }], ['pres:15', 730, 420, { a: [700, 270] }]] },
  { id: 'elecgen', vb: [20, 10, 860, 420], icon: 'elecgen', diagram: true, es: 'Generación eléctrica', en: 'Electrical generation', sub: ['Generadores y convertidores', 'Generators and converters'], art: ELECGEN_ART, nodes: [
    ['elec:17', 100, 80], ['elec:19', 100, 230], ['elec:18', 100, 380],
    ['elec:21', 350, 140], ['elec:20', 350, 230], ['elec:22', 350, 320],
    ['elec:14', 610, 80], ['elec:15', 610, 200], ['elec:16', 610, 320], ['elec:23', 810, 320]],
    links: [['elec:17', 'elec:21'], ['elec:18', 'elec:22'], ['elec:19', 'elec:20'], ['elec:21', 'elec:20'], ['elec:22', 'elec:20'], ['elec:20', 'elec:14'], ['elec:20', 'elec:15'], ['elec:20', 'elec:16'], ['elec:16', 'elec:23']] },
  { id: 'elecbus', vb: [20, 112, 860, 250], icon: 'elecbus', es: 'Barras eléctricas', en: 'Electrical buses', sub: ['AC y DC', 'AC and DC'], art: ELECBUS_ART, nodes: [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => [`elec:${i}`, 78 + i * 124, 120, { tag: [78 + i * 124, 176], a: [78 + i * 124, 200] }]),
    ...[7, 8, 9, 10, 11, 12, 13].map((i) => [`elec:${i}`, 78 + (i - 7) * 124, 345, { tag: [78 + (i - 7) * 124, 304], a: [78 + (i - 7) * 124, 266] }])] },
  { id: 'hyd', vb: [90, 130, 720, 290], icon: 'hyd', es: 'Hidráulico', en: 'Hydraulic', sub: ['Sistemas A, B y standby', 'Systems A, B and standby'], art: HYD_ART, nodes: [
    ['hyd:0', 180, 70, { a: [180, 170] }], ['hyd:1', 450, 70, { a: [450, 170], tag: [450, 154] }], ['hyd:2', 720, 70, { a: [720, 170], tag: [720, 154] }],
    ['hyd:3', 180, 430, { fx: 'leakA', a: [146, 312] }], ['hyd:4', 450, 430, { fx: 'leakB', a: [416, 312] }]] },
  { id: 'bleed', vb: [60, 66, 780, 390], icon: 'bleed', es: 'Sangrado de aire', en: 'Bleed air', sub: ['Válvulas, precoolers y packs', 'Valves, precoolers and packs'], art: BLEED_ART, nodes: [
    ['pres:11', 110, 60, { a: [110, 100] }], ['pres:13', 290, 60, { a: [290, 100] }], ['pres:14', 610, 60, { a: [610, 100] }], ['pres:12', 790, 60, { a: [790, 100] }],
    ['pres:7', 200, 160, { a: [200, 190] }], ['pres:8', 700, 160, { a: [700, 190] }], ['pres:5', 450, 300, { a: [450, 238], fx: 'leakair' }],
    ['pres:3', 250, 350, { a: [250, 320] }], ['pres:4', 650, 350, { a: [650, 320] }]] },
  { id: 'press', vb: [40, 126, 840, 270], icon: 'press', es: 'Presurización', en: 'Pressurisation', sub: ['Cabina y válvula de salida', 'Cabin and outflow valve'], art: PRESS_ART, nodes: [
    ['pres:9', 190, 80, { a: [250, 250] }], ['pres:10', 400, 80, { a: [400, 250] }], ['pres:2', 736, 420, { a: [736, 340] }],
    ['pres:0', 170, 400, { fx: 'depr', a: [320, 276] }], ['pres:1', 400, 400, { fx: 'depr', a: [580, 276] }]] },
  { id: 'nav', vb: [110, 10, 790, 440], icon: 'nav', es: 'Autoland y GPS', en: 'Autoland and GPS', sub: ['Aproximación automática y señal GPS', 'Automatic approach and GPS signal'], art: NAV_ART, nodes: [
    ['sys:3', 110, 150, { a: [318, 240] }], ['sys:2', 450, 130, { fx: 'jam', a: [450, 38] }], ['sys:4', 790, 150, { a: [352, 232] }], ['sys:0', 600, 330, { fx: 'noland', a: [640, 405] }], ['sys:1', 790, 330, { fx: 'noland', a: [760, 405] }]] },
  { id: 'birds', vb: [40, 40, 820, 390], icon: 'birds', es: 'Impacto de ave', en: 'Bird strike', sub: ['En cada motor', 'On each engine'], art: BIRDS_ART, nodes: [
    ['eng:27', 770, 420, { a: [630, 360], fx: 'birdl' }], ['eng:28', 130, 420, { a: [270, 360], fx: 'birdr' }]] },
];

// Avión visto desde arriba (lienzo de 900 × 420).
const half = (d) => `<path class="a-plane" d="${d}"/>`;
const mir = (d) => d.replace(/([ML])(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g, (m, c, x, y) => `${c}${900 - Number(x)} ${y}`);
export const HUB_ART = `<defs><linearGradient id="zfg-plane" x1="0" x2="1"><stop offset="0" stop-color="#3b5276"/><stop offset=".5" stop-color="#6486b4"/><stop offset="1" stop-color="#3b5276"/></linearGradient></defs>
${half('M428 190 L262 268 L255 286 L428 262 Z')}${half(mir('M428 190 L262 268 L255 286 L428 262 Z'))}
${half('M428 352 L350 382 L346 394 L428 380 Z')}${half(mir('M428 352 L350 382 L346 394 L428 380 Z'))}
<path class="a-plane" d="M450 10 C464 10 472 34 472 68 L472 318 C472 354 464 388 450 410 C436 388 428 354 428 318 L428 68 C428 34 436 10 450 10Z"/>
<path class="a-plane eng" d="M345 201 C353 201 357 212 357 226 C357 240 353 251 345 251 C337 251 333 240 333 226 C333 212 337 201 345 201Z"/>
<path class="a-plane eng" d="M555 201 C563 201 567 212 567 226 C567 240 563 251 555 251 C547 251 543 240 543 226 C543 212 547 201 555 201Z"/>
<path class="a-win" d="M438 44 Q450 36 462 44 L459 55 L441 55 Z"/>
<path class="a-seam" d="M444 90 V308 M456 90 V308"/>`;
export const HUB = [
  // [apartado, lado, fila, punto del avión]
  ['nav', 'l', 0, [450, 34]], ['eng1', 'l', 1, [345, 226]], ['hyd', 'l', 2, [394, 240]], ['elecgen', 'l', 3, [450, 266]], ['apu', 'l', 4, [450, 394]],
  ['press', 'r', 0, [450, 150]], ['birds', 'r', 1, [555, 206]], ['eng2', 'r', 2, [555, 230]], ['bleed', 'r', 3, [506, 242]], ['elecbus', 'r', 4, [450, 308]],
];
