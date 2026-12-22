// Strecke: Sturmkessel – Freeride-Kessel mit vielen Linien.
// Koordinaten in Metern. Talrichtung ist +z. Punkte: [x, z, Breite].
// "near" verankert ein Element am nächstgelegenen Punkt eines Pfades.

const bump = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));

export default {
  id: 'sturmkessel',
  name: 'Sturmkessel',
  subtitle: 'Freeride · 4 km',
  difficulty: 'schwarz',
  description:
    'Vom Kesselrand über die Steilwand in einen weiten Kessel: freie Linienwahl zwischen Felsgarten, Pulverfeld und Hauptpiste, Felsstufen mit Landehängen, eine versteckte Schattenrinne und ein schneller Auslauf durch die Klamm.',
  seed: 1111,
  timeOfDay: 'nachmittag',
  bounds: { minX: -600, maxX: 600, minZ: -200, maxZ: 3900 },
  cell: 2,

  terrain: {
    top: 1040,
    grade(z) {
      return (
        0.15 +
        0.03 * Math.sin(z / 230) +
        0.15 * bump(z, 760, 240) + // Steilwand in den Kessel
        0.05 * bump(z, 1300, 160) + // Kesseleinfahrt
        0.06 * bump(z, 2040, 90) + // Kesselausgang
        0.1 * bump(z, 2330, 150) + // Klamm
        0.05 * bump(z, 3050, 220) -
        0.17 * bump(z, 3780, 100) -
        0.22 * bump(z, -80, 90)
      );
    },
    valleyWidth: 520,
    valleyRise: 150,
    ridgeAmp: 45,
    mods: [
      // Schlucht der Schattenrinne
      { type: 'drop', x: 110, z: 780, rx: 30, rz: 150, depth: 10 },
      // Pulvermulde im Westen des Kessels
      { type: 'drop', x: -85, z: 1475, rx: 45, rz: 85, depth: 12 },
      // Klamm am Kesselausgang (neben der Hauptpiste)
      { type: 'drop', x: 60, z: 2280, rx: 40, rz: 110, depth: 28 },
    ],
  },

  paths: [
    {
      id: 'main',
      name: 'Kesselpiste',
      difficulty: 'rot',
      margin: 16,
      points: [
        [0, -60, 20], [0, 0, 20], [20, 90, 22], [70, 200, 24], [90, 330, 24], [50, 460, 22],
        [-30, 540, 22], [-80, 620, 22], [-60, 710, 20], [0, 780, 20], [25, 860, 22], [0, 950, 24],
        [-20, 1030, 26], [-15, 1120, 30], [5, 1250, 32], [20, 1400, 34], [5, 1550, 34], [25, 1700, 32],
        [20, 1850, 28], [-10, 1980, 24], [-50, 2100, 20], [-40, 2230, 17], [0, 2340, 17],
        [60, 2440, 18], [80, 2560, 19], [50, 2690, 21], [0, 2800, 23], [-40, 2920, 24],
        [-30, 3050, 26], [10, 3180, 26], [40, 3320, 28], [30, 3460, 30], [10, 3600, 36],
        [0, 3740, 44],
      ],
      profile: [
        // Gratwellen am Kesselrand
        { type: 'rollers', near: [87, 274], length: 120, amp: 0.9, wave: 24 },
        // überhöhte Kurven in der Steilwand
        { type: 'bank', near: [-80, 620], length: 90, bank: 0.14 },
        { type: 'bank', near: [25, 860], length: 90, bank: 0.14 },
        // Kesselkante: natürliche Stufe am Fuß der Steilwand
        { type: 'step', near: [5, 934], offset: 0, drop: 4, length: 30 },
        // Kicker-Linie im Kessel (Landehänge)
        { type: 'step', near: [9, 1279], offset: 12, drop: 3, length: 36 },
        { type: 'step', near: [19, 1428], offset: 13, drop: 3, length: 38 },
        // Kesselwellen
        { type: 'rollers', near: [6, 1527], length: 110, amp: 1.0, wave: 22 },
        // Klamm: überhöhte Kurven
        { type: 'bank', near: [-50, 2130], length: 80, bank: 0.12 },
        { type: 'bank', near: [76, 2500], length: 90, bank: 0.12 },
        // Kesselsprung
        { type: 'step', near: [33, 2730], offset: 14, drop: 4.5, length: 44 },
        // Schlusswellen und Zielkicker
        { type: 'rollers', near: [-27, 3065], length: 100, amp: 0.9, wave: 22 },
        { type: 'step', near: [17, 3208], offset: 12, drop: 3, length: 34 },
        { type: 'step', near: [37, 3405], offset: 12, drop: 3, length: 34 },
      ],
    },
    {
      // leichter Umweg über den Westgrat
      id: 'grat',
      name: 'Gratweg',
      difficulty: 'blau',
      margin: 12,
      from: [70, 200],
      to: [-20, 1030],
      points: [[-30, 330, 14], [-110, 470, 14], [-150, 640, 14], [-120, 820, 14], [-50, 950, 14]],
      profile: [{ type: 'rollers', near: [-145, 600], length: 100, amp: 0.7, wave: 22 }],
    },
    {
      // versteckte, schmale Rinne in der Schlucht (zwei Felsstufen)
      id: 'rinne',
      name: 'Schattenrinne',
      difficulty: 'schwarz',
      hidden: true,
      margin: 8,
      from: [90, 330],
      to: [0, 1210],
      points: [[108, 450, 10], [114, 600, 8], [110, 750, 7], [104, 880, 7], [72, 985, 8], [32, 1065, 10], [10, 1135, 12]],
      profile: [
        { type: 'step', near: [114, 600], offset: 0, drop: 4, length: 18 },
        { type: 'step', near: [104, 880], offset: 0, drop: 4, length: 20 },
      ],
    },
    {
      // unpräpariertes Pulverfeld im Westen des Kessels
      id: 'pulver',
      name: 'Pulverfeld',
      difficulty: 'schwarz',
      offpiste: true,
      margin: 22,
      from: [-15, 1120],
      to: [-51, 2110],
      points: [[-55, 1220, 28], [-80, 1380, 32], [-85, 1550, 34], [-65, 1700, 30], [-70, 1860, 26], [-70, 1995, 22]],
      profile: [
        { type: 'rollers', near: [-90, 1460], length: 150, amp: 1.2, wave: 18 },
        { type: 'step', near: [-77, 1757], offset: 0, drop: 3.5, length: 22 },
      ],
    },
    {
      // Felsgarten im Osten: Felsblöcke und kleine Stufen
      id: 'felsgarten',
      name: 'Felsgarten',
      difficulty: 'schwarz',
      margin: 12,
      from: [5, 1250],
      to: [20, 1850],
      points: [[65, 1330, 16], [100, 1450, 16], [105, 1600, 16], [85, 1750, 16]],
      profile: [
        { type: 'step', near: [83, 1376], offset: 0, drop: 3, length: 20 },
        { type: 'step', near: [106, 1524], offset: 7, drop: 3, length: 26 },
      ],
    },
    {
      // Klippenlinie westlich der Klamm
      id: 'klippen',
      name: 'Klippenlinie',
      difficulty: 'schwarz',
      margin: 10,
      from: [-50, 2165],
      to: [-40, 2920],
      points: [[-75, 2240, 14], [-105, 2330, 14], [-100, 2440, 14], [-72, 2540, 14], [-58, 2640, 14], [-62, 2760, 14], [-58, 2850, 14]],
      profile: [
        { type: 'step', near: [-107, 2239], offset: 0, drop: 4, length: 22 },
      ],
    },
  ],

  ramps: [
    { path: 'main', near: [9, 1279], lateral: 0, length: 6, lip: 16, width: 8, style: 'snow' },
    { path: 'main', near: [19, 1428], lateral: 0, length: 7, lip: 17, width: 8, style: 'snow' },
    { path: 'main', near: [33, 2730], lateral: 0, length: 9, lip: 17, width: 10, style: 'wood' },
    { path: 'main', near: [17, 3208], lateral: 0, length: 6, lip: 15, width: 8, style: 'snow' },
    { path: 'main', near: [37, 3405], lateral: 0, length: 6.5, lip: 16, width: 8, style: 'snow' },
    { path: 'felsgarten', near: [106, 1524], lateral: 0, length: 5, lip: 14, width: 6, style: 'snow' },
    // Absprung an der Klippe (Landung im steilen Hang darunter)
    { path: 'klippen', near: [-58, 2676], lateral: 0, length: 7, lip: 12, width: 7, style: 'snow' },
  ],
  // Felsformationen: Blöcke am Rand der Linien, im Felsgarten auch auf der Piste
  obstacles: [
    // Schattenrinne: Felswände
    { path: 'rinne', near: [112, 700], lateral: -6, r: 1.4 },
    { path: 'rinne', near: [110, 750], lateral: 6, r: 1.7 },
    { path: 'rinne', near: [108, 820], lateral: 6.5, r: 1.9 },
    { path: 'rinne', near: [106, 860], lateral: -6, r: 1.3 },
    // Kessel: Felsgruppen am Pistenrand
    { path: 'main', near: [20, 1400], lateral: 21, r: 2.6 },
    { path: 'main', near: [20, 1408], lateral: 23.5, r: 1.6 },
    { path: 'main', near: [5, 1550], lateral: -21, r: 2.2 },
    { path: 'main', near: [25, 1700], lateral: 19, r: 2.0 },
    // Felsgarten
    { path: 'felsgarten', near: [65, 1330], lateral: 12, r: 2.4 },
    { path: 'felsgarten', near: [70, 1340], lateral: -12, r: 1.8 },
    { path: 'felsgarten', near: [100, 1450], lateral: 12.5, r: 2.8 },
    { path: 'felsgarten', near: [104, 1470], lateral: -11.5, r: 1.6 },
    { path: 'felsgarten', near: [105, 1600], lateral: -12, r: 2.2 },
    { path: 'felsgarten', near: [92, 1723], lateral: 12, r: 2.5 },
    // Klamm: Felsen auf der Bergseite
    { path: 'main', near: [-14, 2310], lateral: -12.5, r: 2.4 },
    { path: 'main', near: [0, 2340], lateral: -12, r: 1.8 },
    // Klippenlinie
    { path: 'klippen', near: [-100, 2440], lateral: 9, r: 2.0 },
    { path: 'klippen', near: [-58, 2640], lateral: -9, r: 2.3 },
  ],

  // Zufällig verteilte Felsen auf den Pisten (keine Bäume auf Pisten)
  hazards: {
    paths: {
      main: {
        gap: [40, 70], pair: 0.15, triple: 0.05, trees: 0, minGap: 6,
        clear: [
          { near: [-30, 540], before: 60, after: 200 }, // Kurven in der Steilwand
          { near: [-40, 2230], before: 140, after: 420 }, // Klamm
        ],
      },
      felsgarten: { gap: [18, 28], pair: 0.35, triple: 0.1, trees: 0, minGap: 4.5 },
      grat: { gap: [40, 60], pair: 0.1, trees: 0, minGap: 5 },
    },
  },

  coins: {
    paths: {
      main: { gap: [70, 110], count: 6 },
      grat: { gap: [50, 70], count: 5 },
      rinne: { gap: [45, 60], count: 4 },
      pulver: { gap: [40, 60], count: 5 },
      felsgarten: { gap: [30, 45], count: 5 },
      klippen: { gap: [40, 60], count: 5 },
    },
    big: [
      { path: 'rinne', near: [110, 750], lateral: 0 }, // mitten in der Schattenrinne
      { path: 'pulver', near: [-85, 1550], lateral: 8 },
      { path: 'klippen', near: [-58, 2630], lateral: 0 }, // oben an der Klippe
      { path: 'main', near: [13, 2363], lateral: 6 }, // am Rand der Klamm
    ],
  },

  bonusGates: [
    { path: 'main', near: [-80, 620], lateral: -5 },
    { path: 'main', near: [25, 860], lateral: 5 },
    { path: 'felsgarten', near: [104, 1624], lateral: 0 },
    { path: 'main', near: [13, 2363], lateral: 4 },
    { path: 'klippen', near: [-62, 2760], lateral: 0 },
    { path: 'main', near: [-27, 3065], lateral: -4 },
  ],

  live: [
    { type: 'groomer', path: 'main', near: [20, 1850], lateral: 6, length: 60 },
    { type: 'deer', path: 'main', near: [90, 330] },
    { type: 'deer', path: 'pulver', near: [-85, 1550] },
    { type: 'deer', path: 'klippen', near: [-100, 2440] },
  ],

  medals: { gold: 138, silver: 155, bronze: 176 },
  challenges: [
    { type: 'clean', label: 'Ohne Sturz ins Ziel' },
    { type: 'trick', value: 1500, label: 'Ein Trick mit über 1.500 Punkten' },
    { type: 'coins', value: 40, label: '40 Münzen in einer Fahrt' },
  ],

  checkpoints: [
    { path: 'main', near: [90, 330] },
    { path: 'main', near: [-60, 710] },
    { path: 'grat', near: [-150, 640] },
    { path: 'rinne', near: [110, 750] },
    { path: 'main', near: [-20, 1030] },
    { path: 'main', near: [20, 1400] },
    { path: 'pulver', near: [-85, 1550] },
    { path: 'felsgarten', near: [105, 1600] },
    { path: 'main', near: [-10, 1980] },
    { path: 'main', near: [60, 2440] },
    { path: 'klippen', near: [-110, 2400] },
    { path: 'main', near: [10, 3180] },
  ],

  start: { near: [0, -40] },
  finish: { near: [5, 3680] },

  signs: [{ path: 'main', near: [-20, 2290], lateral: -7, text: 'ACHTUNG KLAMM' }],
  fences: [{ path: 'main', from: [3, 2346], to: [40, 2400], side: 1 }],

  forest: { density: 0.6, treeLine: 640 },
  lift: { from: [180, 3700], to: [260, 40] },
};
