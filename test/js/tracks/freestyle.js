// Strecke 3: Freestyle-Park Kristallhang – flach, breit, voll mit Hindernissen. Spaß durch Obstacles, nicht durch Tempo.
// Koordinaten in Metern. Talrichtung ist +z. Punkte: [x, z, Breite].

const bump = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));

export default {
  id: 'freestyle',
  name: 'Freestyle-Park Kristallhang',
  subtitle: 'Park · 1,5 km',
  difficulty: 'rot',
  description:
    'Großer Park mit wenig Tempo: Wellen, Kicker in drei Größen, Rail-Garten mit geraden, gebogenen, abfallenden und Regenbogen-Rails, Schneetunnel, Holz-Tisch, Steilkurve mit Wallride und Quarterpipe, Halfpipe und Jib-Linie.',
  seed: 4417,
  bounds: { minX: -460, maxX: 460, minZ: -200, maxZ: 1700 },
  cell: 1.5,
  ice: 0,

  terrain: {
    top: 560,
    grade(z) {
      return 0.125 + 0.012 * Math.sin(z / 170) - 0.12 * bump(z, -80, 90) - 0.1 * bump(z, 1560, 80);
    },
    valleyWidth: 280,
    valleyRise: 110,
    ridgeAmp: 60,
    mods: [],
  },

  paths: [
    {
      id: 'main',
      name: 'Parklinie',
      difficulty: 'rot',
      margin: 14,
      points: [
        [0, -60, 40], [0, 0, 44], [8, 120, 48], [20, 250, 54], [10, 380, 54], [-14, 500, 50],
        [-40, 620, 46], [-24, 740, 44], [16, 840, 44], [30, 960, 30], [30, 1060, 28], [26, 1160, 30],
        [8, 1260, 42], [0, 1380, 52], [0, 1500, 60],
      ],
      profile: [
        { type: 'rollers', near: [4, 70], length: 90, amp: 0.9, wave: 14 },
        // Kicker-Linie (klein, mittel, groß nebeneinander)
        { type: 'step', near: [20, 250], offset: 10, drop: 2.6, length: 22 },
        // Steilkurve
        { type: 'bank', near: [-40, 580], length: 110, bank: 0.32 },
        // natürliche Sprünge hintereinander
        { type: 'step', near: [16, 840], offset: 8, drop: 2.2, length: 18 },
        { type: 'step', near: [24, 900], offset: 8, drop: 2.4, length: 18 },
        // Halfpipe
        { type: 'pipe', near: [30, 970], length: 170, radius: 5, height: 3.4 },
        // großer Abschlusssprung
        { type: 'step', near: [8, 1290], offset: 12, drop: 7, length: 40 },
      ],
    },
    {
      id: 'jib',
      name: 'Jib-Linie',
      difficulty: 'schwarz',
      margin: 10,
      from: [16, 280],
      to: [-30, 760],
      points: [[70, 380, 18], [72, 500, 18], [46, 640, 18]],
      profile: [],
    },
  ],

  ramps: [
    // Kicker-Linie
    { path: 'main', near: [20, 250], lateral: -15, length: 4.5, lip: 22, width: 5, style: 'snow' },
    { path: 'main', near: [20, 250], lateral: 0, length: 6.5, lip: 26, width: 6, style: 'snow' },
    { path: 'main', near: [20, 250], lateral: 15, length: 8.5, lip: 30, width: 7, style: 'wood' },
    // Holz-Plattform (Tisch) neben dem Tunnel
    { path: 'main', near: [-14, 490], lateral: 12, length: 4, lip: 18, width: 6, deck: 6, style: 'wood' },
    // Steilkurve: Wallride außen, Quarterpipe innen
    { path: 'main', near: [-38, 600], lateral: -19, length: 3.4, lip: 62, width: 18, facing: 'out', style: 'wood' },
    { path: 'main', near: [-30, 680], lateral: 18, length: 3.8, lip: 70, width: 12, facing: 'out', style: 'snow' },
    // natürliche Sprünge
    { path: 'main', near: [16, 840], lateral: -6, length: 6, lip: 24, width: 7, style: 'snow' },
    { path: 'main', near: [24, 900], lateral: 6, length: 6.5, lip: 25, width: 7, style: 'snow' },
    // Abschlusssprung
    { path: 'main', near: [8, 1290], lateral: 0, length: 9, lip: 28, width: 9, style: 'wood' },
    { path: 'main', near: [8, 1290], lateral: 14, length: 6, lip: 24, width: 6, style: 'snow' },
    // Jib-Linie: Kicker zwischen den Rails
    { path: 'jib', near: [72, 470], lateral: 0, length: 5, lip: 24, width: 5, style: 'snow' },
  ],

  rails: [
    // Rail-Garten
    { path: 'main', near: [10, 340], lateral: -19, length: 12, height: 0.55 },
    { path: 'main', near: [10, 340], lateral: -9, length: 12, height: 0.5, drop: 0.9 },
    { path: 'main', near: [10, 340], lateral: 0, length: 16, height: 0.5, style: 'box' },
    { path: 'main', near: [10, 340], lateral: 9, length: 16, height: 0.55, curve: 3, segments: 10 },
    { path: 'main', near: [8, 390], lateral: 18, length: 11, height: 0.4, arc: 0.9, segments: 10, style: 'box' },
    // Jib-Linie: Rail → Kicker → Box → Regenbogen
    { path: 'jib', near: [70, 400], lateral: 0, length: 14, height: 0.55 },
    { path: 'jib', near: [72, 520], lateral: 0, length: 14, height: 0.5, style: 'box' },
    { path: 'jib', near: [62, 590], lateral: 0, length: 12, height: 0.45, arc: 1.1, segments: 10 },
    // Down-Rail vor der Halfpipe
    { path: 'main', near: [24, 780], lateral: -10, length: 12, height: 0.5, drop: 1.0 },
  ],

  tunnels: [{ path: 'main', near: [-14, 470], lateral: -12, length: 30, radius: 3.6 }],

  obstacles: [],
  hazards: { paths: {} },

  coins: {
    paths: {
      main: { gap: [60, 90], count: 5 },
      jib: { gap: [40, 60], count: 4 },
    },
    big: [
      { path: 'main', near: [-14, 485], lateral: -12 },
      { path: 'main', near: [30, 1060], lateral: 0 },
    ],
  },

  bonusGates: [
    { path: 'main', near: [8, 160], lateral: 10 },
    { path: 'main', near: [-24, 740], lateral: 0 },
    { path: 'main', near: [4, 1340], lateral: -10 },
  ],

  live: [],

  checkpoints: [
    { path: 'main', near: [8, 200] },
    { path: 'main', near: [-30, 560] },
    { path: 'main', near: [16, 820] },
    { path: 'main', near: [28, 1200] },
  ],

  start: { near: [0, -30] },
  finish: { near: [0, 1440] },

  medals: { gold: 77, silver: 86, bronze: 100 },
  challenges: [
    { type: 'score', value: 15000, label: '15.000 Punkte in einer Fahrt' },
    { type: 'grind', value: 6, label: '6 Sekunden auf Rails in einer Fahrt' },
    { type: 'clean', label: 'Ohne Sturz ins Ziel' },
  ],

  forest: { density: 0.8, treeLine: 600 },
  lift: { from: [110, 1420], to: [160, 20] },
};
