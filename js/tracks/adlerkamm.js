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
        0.235 +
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
    ],
  },

  paths: [
    {
      id: 'main',
      name: 'Hauptpiste',
      difficulty: 'rot',
      margin: 14,
      points: [
        [0, -70, 34], [0, -10, 32], [10, 80, 34], [60, 180, 36], [40, 300, 38],
        [-40, 400, 40], [-60, 520, 44], [-40, 640, 44], [10, 760, 40], [90, 860, 32],
        [200, 940, 28], [262, 1060, 24], [222, 1180, 24], [120, 1250, 24], [40, 1330, 28],
        [-20, 1450, 32], [-30, 1580, 34], [20, 1700, 36], [40, 1820, 40], [10, 1950, 36],
        [-60, 2060, 26], [-100, 2170, 22], [-60, 2290, 30], [20, 2400, 38], [30, 2520, 44],
        [20, 2640, 52], [20, 2780, 64],
      ],
      profile: [
        // Stufen nach den Kickern (Landehänge)
        { type: 'step', near: [-51, 455], offset: 11, drop: 2.6, length: 24 },
        { type: 'step', near: [-58, 535], offset: 11, drop: 3.0, length: 26 },
        { type: 'step', near: [-49, 612], offset: 12, drop: 3.6, length: 28 },
        // Wellenbahn
        { type: 'rollers', near: [-24, 1480], length: 120, amp: 1.25, wave: 24 },
        // Große Schanze: Knick und steiler Landehang
        { type: 'step', near: [2, 1655], offset: 13, drop: 24, length: 100 },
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
      to: [80, 1290],
      points: [
        [52, 880, 10], [62, 960, 9], [48, 1050, 8], [58, 1140, 8], [70, 1220, 9],
      ],
      profile: [{ type: 'rollers', near: [50, 1040], length: 70, amp: 0.7, wave: 14 }],
      forest: 1,
    },
    {
      id: 'umfahrung',
      name: 'Umfahrung',
      difficulty: 'blau',
      margin: 10,
      from: [-28, 1560],
      to: [24, 1890],
      points: [[-72, 1640, 14], [-72, 1740, 14], [-42, 1830, 14]],
      profile: [{ type: 'rollers', near: [-72, 1690], length: 80, amp: 0.8, wave: 20 }],
    },
  ],

  ramps: [
    { path: 'main', near: [-51, 455], lateral: -8, length: 7.5, lip: 27, width: 6, style: 'snow' },
    { path: 'main', near: [-58, 535], lateral: 7, length: 8.5, lip: 29, width: 6.5, style: 'snow' },
    { path: 'main', near: [-49, 612], lateral: 0, length: 9.5, lip: 31, width: 7.5, style: 'snow' },
    { path: 'main', near: [2, 1655], lateral: 0, length: 11, lip: 27, width: 10, style: 'wood' },
    { path: 'main', near: [22, 2430], lateral: -4, length: 8.5, lip: 29, width: 7, style: 'snow' },
    { path: 'main', near: [28, 2540], lateral: 8, length: 8, lip: 28, width: 6.5, style: 'snow' },
    { path: 'umfahrung', near: [-72, 1770], lateral: 0, length: 6, lip: 22, width: 5, style: 'snow' },
    { path: 'wald', near: [60, 965], lateral: 0, length: 5, lip: 24, width: 4, style: 'snow' },
  ],

  // Felsbrocken direkt im Streckenbereich
  obstacles: [
    { path: 'main', near: [40, 300], lateral: 12, r: 1.6 },
    { path: 'main', near: [-10, 360], lateral: -10, r: 1.3 },
    { path: 'main', near: [150, 905], lateral: -6, r: 1.4 },
    { path: 'main', near: [-20, 1450], lateral: 11, r: 1.5 },
    { path: 'main', near: [-80, 2110], lateral: 4, r: 1.2 },
    { path: 'main', near: [-95, 2190], lateral: -5, r: 1.4 },
    { path: 'main', near: [-75, 2260], lateral: 6, r: 1.1 },
    { path: 'wald', near: [55, 1100], lateral: 2.5, r: 0.9 },
  ],

  checkpoints: [
    { path: 'main', near: [50, 240] },
    { path: 'main', near: [-30, 690] },
    { path: 'main', near: [215, 960] },
    { path: 'wald', near: [52, 1010] },
    { path: 'main', near: [10, 1385] },
    { path: 'main', near: [30, 1770] },
    { path: 'umfahrung', near: [-72, 1700] },
    { path: 'main', near: [-85, 2120] },
    { path: 'main', near: [12, 2385] },
  ],

  start: { near: [0, -40] },
  finish: { near: [22, 2660] },

  signs: [{ path: 'main', near: [240, 1010], lateral: -8, text: 'ACHTUNG ABGRUND' }],
  fences: [{ path: 'main', from: [215, 975], to: [252, 1140], side: 1 }],

  forest: { density: 1, treeLine: 700 },
  lift: { from: [140, 2720], to: [250, 40] },
};
