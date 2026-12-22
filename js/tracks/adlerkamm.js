// Strecke 1: Adlerkamm – lange, abwechslungsreiche Abfahrt.
// Koordinaten in Metern. Talrichtung ist +z. Punkte: [x, z, Breite].
// "near" verankert ein Element am nächstgelegenen Punkt eines Pfades.

const bump = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));

export default {
  id: 'adlerkamm',
  name: 'Adlerkamm',
  subtitle: 'Abfahrt · 3,2 km',
  difficulty: 'rot',
  description:
    'Weite Carving-Hänge, eine Kicker-Linie, eine Kurve am Abgrund, ein Waldtrail als Abkürzung, die große Schanze und eine steile Rinne bis ins Ziel.',
  seed: 4711,
  timeOfDay: 'nachmittag',
  bounds: { minX: -640, maxX: 640, minZ: -200, maxZ: 2900 },
  cell: 2,

  terrain: {
    top: 820,
    grade(z) {
      return (
        0.25 +
        0.05 * Math.sin(z / 260) +
        0.12 * bump(z, 1060, 150) +
        0.17 * bump(z, 2130, 110) -
        0.2 * bump(z, 2760, 90) -
        0.22 * bump(z, -80, 90)
      );
    },
    valleyWidth: 330,
    valleyRise: 170,
    ridgeAmp: 95,
    mods: [
      // Abgrund außen an der Kurve bei (260, 1060)
      { type: 'drop', x: 352, z: 1065, rx: 78, rz: 125, depth: 55 },
      // kleine Schlucht neben der Rinne
      { type: 'drop', x: -205, z: 2180, rx: 60, rz: 90, depth: 30 },
      // Waldschlucht: der Waldtrail taucht in eine flache Rinne ab
      { type: 'drop', x: 134, z: 1040, rx: 40, rz: 120, depth: 10 },
      { type: 'drop', x: 146, z: 1110, rx: 40, rz: 110, depth: 24 },
    ],
  },

  paths: [
    {
      id: 'main',
      name: 'Hauptpiste',
      difficulty: 'rot',
      margin: 14,
      points: [
        [0, -70, 20], [0, -10, 19], [10, 80, 20], [60, 180, 22], [40, 300, 23],
        [-40, 400, 24], [-60, 520, 26], [-40, 640, 26], [10, 760, 24], [90, 860, 19],
        [200, 940, 17], [262, 1060, 15], [222, 1180, 15], [120, 1250, 15], [40, 1330, 17],
        [-20, 1450, 19], [-30, 1580, 20], [20, 1700, 22], [40, 1820, 24], [10, 1950, 22],
        [-60, 2060, 16], [-100, 2170, 15], [-60, 2290, 18], [20, 2400, 23], [30, 2520, 26],
        [20, 2640, 37], [20, 2780, 46],
      ],
      profile: [
        // Stufen nach den Kickern (Landehänge)
        { type: 'step', near: [-51, 455], offset: 11, drop: 2.6, length: 24 },
        { type: 'step', near: [-58, 535], offset: 11, drop: 3.0, length: 26 },
        { type: 'step', near: [-49, 612], offset: 26, drop: 6.5, length: 60 },
        // Wellenbahn
        { type: 'rollers', near: [-24, 1480], length: 120, amp: 1.25, wave: 24 },
        // Große Schanze: Knick und steiler Landehang
        { type: 'step', near: [2, 1655], offset: 13, drop: 28, length: 120 },
        // Finale Kicker
        { type: 'step', near: [22, 2430], offset: 11, drop: 3.2, length: 26 },
        { type: 'step', near: [28, 2540], offset: 11, drop: 3.0, length: 24 },
      ],
    },
    {
      id: 'wald',
      name: 'Waldtrail',
      difficulty: 'schwarz',
      margin: 7,
      from: [55, 815],
      to: [124, 1246],
      // führt über die Hangschulter rechts, damit das Gefälle gleichmäßig bleibt
      points: [
        [68, 885, 8], [100, 955, 7], [128, 1030, 7], [146, 1105, 7], [152, 1175, 8],
      ],
      profile: [{ type: 'rollers', near: [130, 1040], length: 70, amp: 0.6, wave: 14 }],
      forest: 1,
    },
    {
      id: 'umfahrung',
      name: 'Umfahrung',
      difficulty: 'blau',
      margin: 10,
      from: [-28, 1560],
      to: [24, 1890],
      points: [[-72, 1640, 11], [-72, 1740, 11], [-42, 1830, 11]],
      profile: [{ type: 'rollers', near: [-72, 1690], length: 80, amp: 0.8, wave: 20 }],
    },
    {
      // unpräparierter Tiefschnee-Weg durch offenes Gelände
      id: 'tiefschnee',
      name: 'Tiefschnee-Hang',
      difficulty: 'schwarz',
      offpiste: true,
      margin: 18,
      from: [-40, 420],
      to: [10, 760],
      points: [[-125, 500, 22], [-150, 610, 26], [-95, 710, 20]],
      profile: [{ type: 'rollers', near: [-150, 600], length: 90, amp: 1.1, wave: 18 }],
    },
    {
      // versteckte, steile Abkürzung durch die Rinne (schmal, mit natürlichem Sprung)
      id: 'rinne',
      name: 'Versteckte Rinne',
      difficulty: 'schwarz',
      hidden: true,
      margin: 8,
      from: [10, 1950],
      to: [20, 2400],
      points: [[22, 2070, 7], [30, 2190, 6], [26, 2300, 7]],
      profile: [{ type: 'step', near: [30, 2160], offset: 6, drop: 3.4, length: 22 }],
    },
  ],

  ramps: [
    { path: 'main', near: [-51, 455], lateral: -5, length: 7.5, lip: 21, width: 6, style: 'snow' },
    { path: 'main', near: [-58, 535], lateral: 5, length: 8.5, lip: 23, width: 6.5, style: 'snow' },
    { path: 'main', near: [-49, 612], lateral: 0, length: 9.5, lip: 22, width: 7.5, style: 'snow' },
    { path: 'main', near: [2, 1655], lateral: 0, length: 11, lip: 20, width: 9, style: 'wood' },
    { path: 'main', near: [22, 2430], lateral: -3, length: 8.5, lip: 25, width: 7, style: 'snow' },
    { path: 'main', near: [28, 2540], lateral: 5, length: 8, lip: 24, width: 6.5, style: 'snow' },
    { path: 'umfahrung', near: [-72, 1770], lateral: 0, length: 6, lip: 22, width: 5, style: 'snow' },
    { path: 'wald', near: [102, 960], lateral: 0, length: 5, lip: 18, width: 4, style: 'snow' },
  ],

  // Felsbrocken direkt im Streckenbereich
  obstacles: [
    { path: 'main', near: [40, 300], lateral: 7, r: 1.6 },
    { path: 'main', near: [-10, 360], lateral: -6, r: 1.3 },
    { path: 'main', near: [150, 905], lateral: -6, r: 1.4 },
    { path: 'main', near: [-20, 1450], lateral: 6, r: 1.5 },
    { path: 'main', near: [-80, 2110], lateral: 4, r: 1.2 },
    { path: 'main', near: [-95, 2190], lateral: -5, r: 1.4 },
    { path: 'main', near: [-75, 2260], lateral: 6, r: 1.1 },
    { path: 'wald', near: [145, 1100], lateral: 1.8, r: 0.8 },
  ],

  // Zufällig verteilte Felsen auf der Piste, keine Bäume (fester Seed, also immer gleich)
  hazards: {
    paths: {
      main: {
        gap: [24, 40], pair: 0.25, triple: 0.08, trees: 0, minGap: 6,
        clear: [
          { near: [262, 1060], before: 45, after: 35 }, // Kurve am Abgrund
          { near: [124, 1246], before: 30, after: 45 }, // Einfahrt Waldtrail
        ],
      },
      wald: { gap: [16, 26], pair: 0, trees: 0, minGap: 3.5 },
      umfahrung: { gap: [18, 28], pair: 0.2, trees: 0, minGap: 5 },
    },
  },

  coins: {
    paths: {
      main: { gap: [70, 110], count: 6 },
      wald: { gap: [30, 45], count: 5 },
      umfahrung: { gap: [45, 60], count: 5 },
    },
    big: [
      { path: 'main', near: [262, 1060], lateral: 5 }, // außen an der Abgrund-Kurve
      { path: 'wald', near: [132, 1050], lateral: 0 },
      { path: 'umfahrung', near: [-72, 1700], lateral: 3 },
    ],
  },

  // goldene Bonus-Tore: im Rennen -2 s, bei der Trick-Attacke +5 s, bei der Lawine Vorsprung
  bonusGates: [
    { path: 'main', near: [-22, 700], lateral: -6 },
    { path: 'main', near: [245, 1110], lateral: 4 },
    { path: 'wald', near: [150, 1140], lateral: 0 },
    { path: 'main', near: [38, 1830], lateral: 6 },
    { path: 'main', near: [-100, 2170], lateral: -4 },
  ],

  // Leben auf der Strecke
  live: [
    { type: 'groomer', path: 'main', near: [10, 1960], lateral: 5, length: 60 },
    { type: 'deer', path: 'main', near: [-40, 400] },
    { type: 'deer', path: 'main', near: [30, 2520] },
    { type: 'deer', path: 'wald', near: [98, 950] },
  ],

  medals: { gold: 135, silver: 151, bronze: 171 },
  challenges: [
    { type: 'clean', label: 'Ohne Sturz ins Ziel' },
    { type: 'trick', value: 1500, label: 'Ein Trick mit über 1.500 Punkten' },
    { type: 'coins', value: 40, label: '40 Münzen in einer Fahrt' },
  ],

  checkpoints: [
    { path: 'main', near: [50, 240] },
    { path: 'main', near: [-30, 690] },
    { path: 'main', near: [215, 960] },
    { path: 'wald', near: [122, 1010] },
    { path: 'main', near: [10, 1385] },
    { path: 'main', near: [30, 1770] },
    { path: 'umfahrung', near: [-72, 1700] },
    { path: 'main', near: [-85, 2120] },
    { path: 'main', near: [12, 2385] },
  ],

  start: { near: [0, -40] },
  finish: { near: [22, 2660] },

  signs: [{ path: 'main', near: [240, 1010], lateral: -5, text: 'ACHTUNG ABGRUND' }],
  fences: [{ path: 'main', from: [215, 975], to: [252, 1140], side: 1 }],

  forest: { density: 0.7, treeLine: 700 },
  lift: { from: [140, 2720], to: [250, 40] },
};
