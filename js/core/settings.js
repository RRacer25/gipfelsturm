// Grafikstufen und gespeicherte Einstellungen.

export const QUALITY = {
  niedrig: {
    label: 'Niedrig', pixelRatio: 0.85, antialias: false, shadows: false, shadowSize: 512, shadowRange: 30,
    viewDist: 620, lod0: 110, lod1: 300, treeSpacing: 9.5, maxTrees: 6000, maxRocks: 300, treeHiDist: 80,
    snowfall: 0, particles: 0.5,
  },
  mittel: {
    label: 'Mittel', pixelRatio: 1.25, antialias: false, shadows: true, shadowSize: 1024, shadowRange: 32,
    viewDist: 900, lod0: 150, lod1: 420, treeSpacing: 7.2, maxTrees: 13000, maxRocks: 550, treeHiDist: 140,
    snowfall: 500, particles: 0.8,
  },
  hoch: {
    label: 'Hoch', pixelRatio: 1.6, antialias: true, shadows: true, shadowSize: 2048, shadowRange: 42,
    viewDist: 1250, lod0: 210, lod1: 600, treeSpacing: 5.6, maxTrees: 22000, maxRocks: 850, treeHiDist: 220,
    snowfall: 1000, particles: 1,
  },
  ultra: {
    label: 'Ultra', pixelRatio: 2, antialias: true, shadows: true, shadowSize: 4096, shadowRange: 55,
    viewDist: 1700, lod0: 300, lod1: 820, treeSpacing: 4.7, maxTrees: 32000, maxRocks: 1200, treeHiDist: 330,
    snowfall: 1600, particles: 1,
  },
};

export const isTouchDevice = () =>
  (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || 'ontouchstart' in globalThis;

export function defaultSettings() {
  const touch = isTouchDevice();
  return {
    quality: touch ? 'mittel' : 'hoch',
    resolution: 1,
    snowfall: true,
    autoQuality: true, // automatische Qualität: bei zu wenig FPS Auflösung/Schatten/Sichtweite senken
    showFps: false,
    cameraShake: true,
    cameraDistance: 1,
    master: 0.8,
    music: 0.5,
    sfx: 0.9,
    touchControls: 'auto', // auto | an | aus
    menuMusic: true,
    speedFx: true,
    ghost: true,
    steerAssist: 35, // Lenkhilfe 0–100 %
    boost: false, // Shift-Boost (Arcade); aus = nur echte Physik
  };
}

// effektive Grafikwerte aus Stufe + Optionen
export function resolveQuality(settings) {
  const base = QUALITY[settings.quality] || QUALITY.mittel;
  const q = { ...base };
  if (!settings.snowfall) q.snowfall = 0;
  return q;
}
