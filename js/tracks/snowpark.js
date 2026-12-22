// Strecke 2: Snowpark Sonnhang – kürzer, breiter, voller Kicker und Rails, Abendstimmung.
// Koordinaten in Metern. Talrichtung ist +z. Punkte: [x, z, Breite].

const bump = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));

export default {
  id: 'snowpark',
  name: 'Snowpark Sonnhang',
  subtitle: 'Park · 1,7 km',
  difficulty: 'blau',
  description:
    'Kicker-Linien in drei Größen, ein Rail-Garten, Wellenbahn, eine Profi-Linie mit großen Sprüngen und zum Schluss die große Schanze. Im Abendlicht.',
  seed: 9182,
  timeOfDay: 'abend',
  bounds: { minX: -560, maxX: 560, minZ: -200, maxZ: 1950 },
  cell: 2,

  terrain: {
    top: 640,
    grade(z) {
      return 0.232 + 0.03 * Math.sin(z / 210) - 0.2 * bump(z, 1760, 90) - 0.22 * bump(z, -80, 90);
    },
    valleyWidth: 300,
    valleyRise: 140,
    ridgeAmp: 80,
    mods: [],
  },

  paths: [
    {
      id: 'main',
      name: 'Parkpiste',
      difficulty: 'blau',
      margin: 16,
      points: [
        [0, -60, 30], [0, 0, 30], [15, 100, 32], [30, 220, 38], [12, 340, 36], [-28, 460, 36],
        [-40, 580, 36], [-12, 700, 40], [28, 820, 36], [38, 940, 38], [10, 1060, 36], [-28, 1180, 34],
        [-22, 1300, 32], [0, 1420, 34], [10, 1540, 42], [10, 1690, 56],
      ],
      profile: [
        // Kicker-Linie 1 (klein, mittel, groß)
        { type: 'step', near: [30, 220], offset: 12, drop: 3.4, length: 26 },
        // Kicker-Linie 2
        { type: 'step', near: [-28, 460], offset: 12, drop: 3.2, length: 26 },
        // Wellenbahn
        { type: 'rollers', near: [-40, 560], length: 110, amp: 1.2, wave: 22 },
        // Kicker-Linie 3
        { type: 'step', near: [38, 940], offset: 12, drop: 3.6, length: 28 },
        // Große Schanze
        { type: 'step', near: [0, 1420], offset: 13, drop: 24, length: 100 },
      ],
    },
    {
      id: 'profi',
      name: 'Profi-Linie',
      difficulty: 'schwarz',
      margin: 10,
      from: [-36, 520],
      to: [-24, 1250],
      points: [[-86, 610, 16], [-102, 760, 16], [-92, 920, 16], [-70, 1090, 16]],
      profile: [
        { type: 'step', near: [-92, 680], offset: 12, drop: 4.2, length: 28 },
        { type: 'step', near: [-102, 820], offset: 12, drop: 4.4, length: 28 },
        { type: 'step', near: [-90, 970], offset: 12, drop: 4.6, length: 30 },
      ],
    },
  ],

  ramps: [
    // Linie 1
    { path: 'main', near: [30, 220], lateral: -10, length: 6.5, lip: 25, width: 5.5, style: 'snow' },
    { path: 'main', near: [30, 220], lateral: 0, length: 8, lip: 28, width: 6.5, style: 'snow' },
    { path: 'main', near: [30, 220], lateral: 10, length: 9.5, lip: 31, width: 7.5, style: 'snow' },
    // Linie 2
    { path: 'main', near: [-28, 460], lateral: -7, length: 8, lip: 28, width: 6.5, style: 'snow' },
    { path: 'main', near: [-28, 460], lateral: 7, length: 9, lip: 30, width: 7, style: 'snow' },
    // Linie 3
    { path: 'main', near: [38, 940], lateral: -10, length: 7, lip: 26, width: 6, style: 'snow' },
    { path: 'main', near: [38, 940], lateral: 0, length: 9, lip: 30, width: 7, style: 'wood' },
    { path: 'main', near: [38, 940], lateral: 10, length: 9.5, lip: 31, width: 7.5, style: 'snow' },
    // große Schanze
    { path: 'main', near: [0, 1420], lateral: 0, length: 11, lip: 27, width: 10, style: 'wood' },
    // Profi-Linie
    { path: 'profi', near: [-92, 680], lateral: 0, length: 10, lip: 31, width: 7, style: 'snow' },
    { path: 'profi', near: [-102, 820], lateral: 0, length: 10, lip: 31, width: 7, style: 'snow' },
    { path: 'profi', near: [-90, 970], lateral: 0, length: 10.5, lip: 31, width: 7, style: 'wood' },
  ],

  rails: [
    { path: 'main', near: [14, 330], lateral: -8, length: 16, height: 0.55 },
    { path: 'main', near: [14, 330], lateral: 8, length: 22, height: 0.5, style: 'box' },
    { path: 'main', near: [-12, 690], lateral: -11, length: 14, height: 0.55 },
    { path: 'main', near: [-12, 690], lateral: 0, length: 26, height: 0.6, style: 'box' },
    { path: 'main', near: [-12, 690], lateral: 11, length: 14, height: 0.55 },
    { path: 'main', near: [12, 1050], lateral: -6, length: 28, height: 0.6 },
    { path: 'main', near: [12, 1050], lateral: 6, length: 28, height: 0.6 },
    { path: 'profi', near: [-62, 1150], lateral: 0, length: 20, height: 0.65 },
  ],

  obstacles: [],
  hazards: {
    paths: {
      main: { gap: [45, 80], pair: 0.15, trees: 0.25, minGap: 8 },
      profi: { gap: [40, 60], pair: 0, trees: 0.6, minGap: 6 },
    },
  },

  coins: {
    paths: {
      main: { gap: [55, 85], count: 6 },
      profi: { gap: [45, 60], count: 5 },
    },
    big: [
      { path: 'profi', near: [-102, 760], lateral: 5 },
      { path: 'main', near: [-40, 600], lateral: -12 },
      { path: 'main', near: [-24, 1250], lateral: 12 },
    ],
  },

  bonusGates: [
    { path: 'main', near: [20, 150], lateral: 9 },
    { path: 'main', near: [-38, 610], lateral: -9 },
    { path: 'main', near: [30, 870], lateral: 10 },
    { path: 'profi', near: [-96, 880], lateral: 0 },
    { path: 'main', near: [-24, 1260], lateral: -8 },
  ],

  live: [
    { type: 'groomer', path: 'main', near: [-28, 1180], lateral: 10, length: 60 },
  ],

  checkpoints: [
    { path: 'main', near: [15, 110] },
    { path: 'main', near: [-38, 640] },
    { path: 'profi', near: [-98, 880] },
    { path: 'main', near: [24, 870] },
    { path: 'main', near: [-28, 1180] },
    { path: 'main', near: [-6, 1370] },
  ],

  start: { near: [0, -30] },
  finish: { near: [10, 1630] },

  medals: { gold: 77, silver: 86, bronze: 101 },
  challenges: [
    { type: 'score', value: 12000, label: '12.000 Punkte in einer Fahrt' },
    { type: 'grind', value: 5, label: '5 Sekunden auf Rails in einer Fahrt' },
    { type: 'avalanche', label: 'Der Lawine entkommen' },
  ],

  forest: { density: 1, treeLine: 640 },
  lift: { from: [120, 1660], to: [190, 20] },
};
