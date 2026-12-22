// Kandidat A: Firnwand – lange hochalpine Abfahrt.
// Ablauf: technischer Einstieg am Grat -> weite Firnfelder -> zwei Steilwände neben der Klamm -> langes, ruhiges Auslaufen.
// Koordinaten in Metern. Talrichtung ist +z. Punkte: [x, z, Breite].

const bump = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));
const sig = (z, c, w) => 1 / (1 + Math.exp(-(z - c) / w));

// Felsgruppe neben der Linie: mehrere Brocken schräg versetzt
const fels = (path, near, lateral, sizes) =>
  sizes.map((r, i) => ({ path, near: [near[0], near[1] + i * 3.2], lateral: lateral + Math.sign(lateral) * i * 1.4, r }));

export default {
  id: 'firnwand',
  name: 'Firnwand',
  subtitle: 'Hochalpine Abfahrt · 4,7 km',
  difficulty: 'schwarz',
  description:
    'Vom Gipfelgrat durch Felsblöcke hinab auf weite Firnfelder, dann zwei Steilwände entlang der Klamm und ein langes, fließendes Auslaufen bis in den Zirbenwald.',
  seed: 9137,
  timeOfDay: 'abend',
  bounds: { minX: -500, maxX: 500, minZ: -200, maxZ: 4450 },
  cell: 2,
  ice: 0.6,

  terrain: {
    top: 1500,
    grade(z) {
      return (
        0.1 + // Grat: technisch, eher langsam
        0.055 * sig(z, 450, 60) + // Firnfelder
        0.115 * sig(z, 1600, 70) - // Steilwände
        0.14 * bump(z, 2130, 110) - // Zwischenboden zwischen den Wänden
        0.13 * sig(z, 2730, 80) - // Auslauf
        0.035 * sig(z, 3700, 150) -
        0.045 * sig(z, 4230, 40) + // Zielhang
        0.02 * Math.sin(z / 190) -
        0.18 * bump(z, -90, 80)
      );
    },
    valleyWidth: 380,
    valleyRise: 140,
    ridgeAmp: 75,
    mods: [
      // Klamm rechts neben den Steilwänden
      { type: 'drop', x: 120, z: 2100, rx: 34, rz: 390, depth: 28 },
      // kleine Felsrinne links am Grat
      { type: 'drop', x: -95, z: 200, rx: 26, rz: 70, depth: 14 },
      // Graben im Wald neben dem Zirbenpfad
      { type: 'drop', x: 118, z: 3620, rx: 24, rz: 60, depth: 10 },
    ],
  },

  paths: [
    {
      id: 'main',
      name: 'Firnwand',
      difficulty: 'schwarz',
      margin: 14,
      points: [
        // Einstieg am Grat: eng, kurvig, zwischen Felsen
        [0, -60, 18], [0, 0, 18], [20, 60, 17], [55, 110, 16], [60, 170, 16], [25, 230, 16],
        [-20, 280, 17], [-40, 340, 18], [-20, 410, 20],
        // weite Firnfelder
        [10, 480, 26], [60, 560, 32], [110, 660, 38], [120, 770, 42], [70, 880, 44], [-10, 980, 44],
        [-80, 1080, 42], [-110, 1190, 40], [-80, 1300, 36], [-45, 1400, 30], [20, 1500, 26],
        // Steilwände neben der Klamm
        [40, 1600, 24], [50, 1700, 22], [30, 1800, 22], [-10, 1900, 22], [-30, 2000, 22],
        [-20, 2100, 24], [20, 2200, 24], [50, 2300, 24], [50, 2400, 24], [20, 2500, 25],
        [-20, 2600, 26], [-40, 2700, 28],
        // langes Auslaufen
        [-50, 2800, 30], [-20, 2920, 32], [50, 3040, 32], [100, 3160, 32], [90, 3290, 32],
        [30, 3410, 32], [-40, 3530, 30], [-70, 3660, 30], [-40, 3790, 32], [20, 3910, 34],
        [40, 4040, 38], [30, 4170, 44], [20, 4300, 50],
      ],
      profile: [
        // Firnfelder: zwei Kicker mit Landehang
        { type: 'step', near: [85, 610], offset: 11, drop: 2.4, length: 22 },
        { type: 'step', near: [-64, 1350], offset: 11, drop: 2.4, length: 22 },
        // Wellen vor der ersten Wand
        { type: 'rollers', near: [5, 1450], length: 90, amp: 0.9, wave: 22 },
        // Klammsprung am Ende des Zwischenbodens
        { type: 'step', near: [25, 2215], offset: 14, drop: 5, length: 40 },
        // Steilkurve unten an der zweiten Wand
        { type: 'bank', near: [-30, 2650], length: 120, bank: 0.12 },
        // Auslauf: Wellen und zwei Kicker
        { type: 'step', near: [70, 3090], offset: 10, drop: 2.2, length: 22 },
        { type: 'rollers', near: [60, 3440], length: 110, amp: 0.8, wave: 20 },
        { type: 'step', near: [-60, 3700], offset: 10, drop: 2.2, length: 22 },
      ],
    },
    {
      // unpräparierter Tiefschnee quer über die Firnfelder
      id: 'pulver',
      name: 'Pulverhang',
      difficulty: 'schwarz',
      offpiste: true,
      margin: 18,
      from: [10, 480],
      to: [-10, 980],
      points: [[15, 570, 22], [45, 650, 26], [20, 730, 28], [50, 810, 26], [25, 900, 22]],
      profile: [{ type: 'rollers', near: [30, 700], length: 120, amp: 1.0, wave: 20 }],
    },
    {
      id: 'kicker',
      name: 'Kickerlinie',
      difficulty: 'rot',
      margin: 12,
      from: [70, 880],
      to: [20, 1500],
      points: [[45, 980, 20], [25, 1080, 20], [10, 1180, 20], [5, 1290, 20], [0, 1400, 20]],
      profile: [
        { type: 'step', near: [40, 1000], offset: 10, drop: 2.0, length: 20 },
        { type: 'step', near: [22, 1100], offset: 10, drop: 2.2, length: 22 },
        { type: 'step', near: [9, 1200], offset: 11, drop: 2.4, length: 24 },
        { type: 'rollers', near: [5, 1300], length: 80, amp: 0.9, wave: 18 },
      ],
    },
    {
      // schmale Gasse zwischen Felsblöcken links der zweiten Wand
      id: 'felsgasse',
      name: 'Felsgasse',
      difficulty: 'rot',
      margin: 10,
      from: [-30, 2000],
      to: [-50, 2800],
      points: [[-75, 2110, 14], [-95, 2250, 13], [-92, 2400, 13], [-82, 2560, 14], [-72, 2700, 14]],
      profile: [{ type: 'rollers', near: [-92, 2330], length: 100, amp: 0.8, wave: 20 }],
    },
    {
      id: 'zirben',
      name: 'Zirbenpfad',
      difficulty: 'rot',
      margin: 7,
      forest: 1,
      from: [30, 3410],
      to: [20, 3910],
      points: [[60, 3520, 9], [62, 3640, 8], [45, 3770, 9]],
      profile: [{ type: 'rollers', near: [62, 3600], length: 90, amp: 0.7, wave: 15 }],
    },
    {
      // versteckt: durch den Grund der Klamm, mit natürlicher Felsstufe
      id: 'klamm',
      name: 'Versteckte Klamm',
      difficulty: 'schwarz',
      hidden: true,
      margin: 8,
      from: [50, 1700],
      to: [20, 2500],
      points: [[95, 1780, 8], [118, 1880, 8], [120, 2100, 8], [118, 2320, 8], [100, 2420, 8]],
      profile: [{ type: 'step', near: [120, 2000], offset: 0, drop: 3.2, length: 14 }],
    },
  ],

  ramps: [
    { path: 'main', near: [85, 610], lateral: -1.5, length: 6, lip: 16, width: 7, style: 'snow' },
    { path: 'main', near: [-64, 1350], lateral: 1.5, length: 6, lip: 16, width: 7, style: 'snow' },
    { path: 'main', near: [25, 2215], lateral: 0, length: 8, lip: 16, width: 10, style: 'wood' },
    { path: 'main', near: [70, 3090], lateral: 1.5, length: 6, lip: 16, width: 7, style: 'snow' },
    { path: 'main', near: [-60, 3700], lateral: -1.5, length: 6, lip: 16, width: 7, style: 'snow' },
    { path: 'kicker', near: [40, 1000], lateral: 0, length: 5.5, lip: 15, width: 6, style: 'snow' },
    { path: 'kicker', near: [22, 1100], lateral: 0, length: 6.5, lip: 16, width: 6.5, style: 'snow' },
    { path: 'kicker', near: [9, 1200], lateral: 0, length: 7.5, lip: 17, width: 7, style: 'snow' },
  ],

  // Felsformationen: am Grat auch auf der Piste, sonst neben der Linie
  obstacles: [
    { path: 'main', near: [20, 60], lateral: 4, r: 1.4 },
    { path: 'main', near: [60, 170], lateral: -4, r: 1.6 },
    { path: 'main', near: [-20, 280], lateral: 3.5, r: 1.3 },
    ...fels('main', [40, 90], -12, [2.4, 1.6, 1.2]),
    ...fels('main', [45, 200], 12, [2.8, 1.8]),
    ...fels('main', [-35, 320], -13, [2.2, 1.5, 1.0]),
    ...fels('main', [115, 720], 25, [3.0, 2.0, 1.4]),
    ...fels('main', [-100, 1150], -25, [2.6, 1.8]),
    ...fels('main', [45, 1650], 15, [2.4, 1.6, 1.2]),
    ...fels('main', [-25, 1960], -15, [2.8, 1.8]),
    ...fels('main', [50, 2350], 16, [2.2, 1.5]),
    ...fels('felsgasse', [-95, 2250], 9, [2.4, 1.6, 1.1]),
    ...fels('felsgasse', [-90, 2450], -9, [2.6, 1.7]),
    ...fels('klamm', [119, 2200], 6, [1.6, 1.1]),
    ...fels('main', [-55, 2760], -18, [2.4, 1.6]),
  ],

  hazards: {
    paths: {
      main: {
        gap: [60, 95], pair: 0.2, triple: 0, trees: 0, minGap: 8,
        clear: [
          { near: [-20, 2100], before: 60, after: 160 }, // Zwischenboden und Klammsprung
          { near: [-30, 2650], before: 70, after: 70 }, // Steilkurve
        ],
      },
      felsgasse: { gap: [22, 34], pair: 0.3, triple: 0, trees: 0, minGap: 5 },
      zirben: { gap: [30, 45], pair: 0, trees: 0, minGap: 4 },
    },
  },

  coins: {
    paths: {
      main: { gap: [80, 120], count: 6 },
      kicker: { gap: [40, 55], count: 5 },
      felsgasse: { gap: [45, 60], count: 5 },
      zirben: { gap: [40, 55], count: 5 },
      klamm: { gap: [50, 70], count: 5 },
    },
    big: [
      { path: 'pulver', near: [20, 730], lateral: 0 },
      { path: 'klamm', near: [120, 2100], lateral: 0 },
      { path: 'felsgasse', near: [-92, 2400], lateral: 2 },
      { path: 'zirben', near: [62, 3640], lateral: 0 },
    ],
  },

  bonusGates: [
    { path: 'main', near: [-20, 280], lateral: -4 },
    { path: 'main', near: [120, 790], lateral: 10 },
    { path: 'main', near: [-10, 1900], lateral: -5 },
    { path: 'klamm', near: [118, 2300], lateral: 0 },
    { path: 'main', near: [-60, 3620], lateral: 6 },
  ],

  live: [
    { type: 'deer', path: 'main', near: [-110, 1190] },
    { type: 'deer', path: 'main', near: [90, 3290] },
    { type: 'deer', path: 'zirben', near: [55, 3720] },
    { type: 'groomer', path: 'main', near: [-20, 2920], lateral: 6, length: 60 },
  ],

  medals: { gold: 193, silver: 216, bronze: 245 },
  challenges: [
    { type: 'clean', label: 'Ohne Sturz ins Ziel' },
    { type: 'trick', value: 1500, label: 'Ein Trick mit über 1.500 Punkten' },
    { type: 'coins', value: 50, label: '50 Münzen in einer Fahrt' },
  ],

  checkpoints: [
    { path: 'main', near: [-20, 410] },
    { path: 'main', near: [-10, 980] },
    { path: 'kicker', near: [25, 1080] },
    { path: 'main', near: [20, 1500] },
    { path: 'main', near: [-30, 2000] },
    { path: 'main', near: [50, 2400] },
    { path: 'felsgasse', near: [-92, 2400] },
    { path: 'main', near: [-50, 2800] },
    { path: 'main', near: [30, 3410] },
    { path: 'main', near: [20, 3910] },
  ],

  start: { near: [0, -40] },
  finish: { near: [30, 4170] },

  signs: [
    { path: 'main', near: [45, 1640], lateral: -14, text: 'ACHTUNG KLAMM' },
    { path: 'main', near: [10, 2175], lateral: 9, text: 'SCHANZE' },
  ],
  fences: [
    { path: 'main', from: [35, 1780], to: [-10, 1900], side: 1 },
    { path: 'main', from: [20, 2200], to: [52, 2390], side: 1 },
  ],

  forest: { density: 0.55, treeLine: 1000 },
  lift: { from: [190, 4250], to: [240, 60] },
};
