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
<text class="a-txt" x="36" y="24">${t('BARRAS AC', 'AC BUSES')}</text><rect class="a-bus" x="40" y="196" width="820" height="8" rx="4"/>
<text class="a-txt" x="36" y="438">${t('BARRAS DC', 'DC BUSES')}</text><rect class="a-bus" x="40" y="262" width="820" height="8" rx="4"/>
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

export const DIVS = [
  { id: 'eng1', es: 'Motor 1', en: 'Engine 1', sub: ['Fuego, daño, aceite y arranques', 'Fire, damage, oil and starts'], art: ENG_ART, nodes: engNodes(L.eng1) },
  { id: 'eng2', es: 'Motor 2', en: 'Engine 2', sub: ['Fuego, daño, aceite y arranques', 'Fire, damage, oil and starts'], art: ENG_ART, nodes: engNodes(L.eng2) },
  { id: 'apu', es: 'APU', en: 'APU', sub: ['Unidad de potencia auxiliar', 'Auxiliary power unit'], art: APU_ART, nodes: [
    ['eng:18', 120, 60, { a: [660, 240], fx: 'fire' }], ['eng:19', 120, 140, { a: [650, 250] }], ['eng:20', 120, 220, { a: [670, 236], fx: 'ovs' }], ['eng:21', 120, 300, { a: [672, 292], fx: 'oil' }], ['eng:22', 120, 380, { a: [650, 292], fx: 'oil' }],
    ['pres:6', 470, 420, { a: [640, 270] }], ['pres:15', 730, 420, { a: [700, 270] }]] },
  { id: 'elecgen', es: 'Generación eléctrica', en: 'Electrical generation', sub: ['Generadores y convertidores', 'Generators and converters'], art: ELECGEN_ART, nodes: [
    ['elec:17', 100, 80, { w: 170 }], ['elec:19', 100, 230, { w: 170 }], ['elec:18', 100, 380, { w: 170 }],
    ['elec:21', 350, 140, { w: 170 }], ['elec:20', 350, 230, { w: 170 }], ['elec:22', 350, 320, { w: 170 }],
    ['elec:14', 610, 80, { w: 170 }], ['elec:15', 610, 200, { w: 170 }], ['elec:16', 610, 320, { w: 170 }], ['elec:23', 810, 320, { w: 150 }]],
    links: [['elec:17', 'elec:21'], ['elec:18', 'elec:22'], ['elec:19', 'elec:20'], ['elec:21', 'elec:20'], ['elec:22', 'elec:20'], ['elec:20', 'elec:14'], ['elec:20', 'elec:15'], ['elec:20', 'elec:16'], ['elec:16', 'elec:23']] },
  { id: 'elecbus', es: 'Barras eléctricas', en: 'Electrical buses', sub: ['AC y DC', 'AC and DC'], art: ELECBUS_ART, nodes: [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => [`elec:${i}`, 78 + i * 124, 120, { w: 118, fs: .82, a: [78 + i * 124, 200] }]),
    ...[7, 8, 9, 10, 11, 12, 13].map((i) => [`elec:${i}`, 78 + (i - 7) * 124, 345, { w: 118, fs: .82, a: [78 + (i - 7) * 124, 266] }])] },
  { id: 'hyd', es: 'Hidráulico', en: 'Hydraulic', sub: ['Sistemas A, B y standby', 'Systems A, B and standby'], art: HYD_ART, nodes: [
    ['hyd:0', 180, 70, { a: [180, 170], w: 180 }], ['hyd:1', 450, 70, { a: [450, 170], w: 180 }], ['hyd:2', 720, 70, { a: [720, 170], w: 180 }],
    ['hyd:3', 180, 430, { fx: 'leakA', w: 180 }], ['hyd:4', 450, 430, { fx: 'leakB', w: 180 }]] },
  { id: 'bleed', es: 'Sangrado de aire', en: 'Bleed air', sub: ['Válvulas, precoolers y packs', 'Valves, precoolers and packs'], art: BLEED_ART, nodes: [
    ['pres:11', 110, 60, { w: 170 }], ['pres:13', 290, 60, { w: 170 }], ['pres:14', 610, 60, { w: 170 }], ['pres:12', 790, 60, { w: 170 }],
    ['pres:7', 200, 160, { w: 170 }], ['pres:8', 700, 160, { w: 170 }], ['pres:5', 450, 300, { w: 180, a: [450, 238], fx: 'leakair' }],
    ['pres:3', 250, 350, { w: 170, a: [250, 320] }], ['pres:4', 650, 350, { w: 170, a: [650, 320] }]] },
  { id: 'press', es: 'Presurización', en: 'Pressurisation', sub: ['Cabina y válvula de salida', 'Cabin and outflow valve'], art: PRESS_ART, nodes: [
    ['pres:9', 190, 80, { a: [250, 250] }], ['pres:10', 400, 80, { a: [400, 250] }], ['pres:2', 736, 420, { a: [736, 340], w: 190 }],
    ['pres:0', 170, 400, { fx: 'depr', w: 200 }], ['pres:1', 400, 400, { fx: 'depr', w: 200 }]] },
  { id: 'nav', es: 'Autoland y GPS', en: 'Autoland and GPS', sub: ['Aproximación automática y señal GPS', 'Automatic approach and GPS signal'], art: NAV_ART, nodes: [
    ['sys:3', 110, 150, { w: 150 }], ['sys:2', 450, 130, { w: 200, fx: 'jam' }], ['sys:4', 790, 150, { w: 150 }], ['sys:0', 600, 330, { w: 150, fx: 'noland' }], ['sys:1', 790, 330, { w: 150, fx: 'noland' }]] },
  { id: 'birds', es: 'Impacto de ave', en: 'Bird strike', sub: ['En cada motor', 'On each engine'], art: BIRDS_ART, nodes: [
    ['eng:28', 130, 420, { w: 210, a: [270, 360], fx: 'birdr' }], ['eng:27', 770, 420, { w: 210, a: [630, 360], fx: 'birdl' }]] },
];

// Dibujo del avión visto desde arriba y dónde se pone cada apartado.
export const HUB_ART = `<defs><linearGradient id="zfg-plane" x1="0" x2="1"><stop offset="0" stop-color="#2a3748"/><stop offset=".5" stop-color="#3a4b61"/><stop offset="1" stop-color="#2a3748"/></linearGradient></defs>
<path class="a-plane" d="M430 138 L248 222 L248 240 L430 212 Z M470 138 L652 222 L652 240 L470 212 Z M430 298 L384 326 L384 338 L430 322 Z M470 298 L516 326 L516 338 L470 322 Z"/>
<path class="a-plane" d="M450 10 C463 12 471 30 471 54 L471 300 C471 318 463 338 450 350 C437 338 429 318 429 300 L429 54 C429 30 437 12 450 10Z"/>
<ellipse class="a-plane eng" cx="338" cy="192" rx="13" ry="29"/><ellipse class="a-plane eng" cx="562" cy="192" rx="13" ry="29"/>
<path class="a-plane" d="M437 36 q13 -14 26 0 l-4 12 h-18 z" opacity=".6"/>`;
export const HUB = [
  // [apartado, lado, y de la etiqueta, punto del avión]
  ['nav', 'l', 40, [446, 40]], ['elecbus', 'l', 110, [440, 92]], ['elecgen', 'l', 180, [440, 150]], ['eng1', 'l', 250, [338, 192]], ['hyd', 'l', 320, [400, 228]],
  ['press', 'r', 40, [462, 100]], ['birds', 'r', 110, [562, 160]], ['eng2', 'r', 180, [562, 192]], ['bleed', 'r', 250, [520, 218]], ['apu', 'r', 320, [452, 340]],
];
