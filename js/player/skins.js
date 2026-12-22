// Skins für Ski und Snowboard: prozedural gemalte Oberflächen (Canvas-Texturen) mit eigenem Material.
// Anders als die normalen Farben: Muster, Leuchteffekte, Metall und Schillern.
// Ohne Browser (Tests) gibt es keine Texturen, nur die Grundfarbe.

import * as THREE from 'three';

export const EQUIP = {
  ski: { id: 'ski', name: 'Ski', desc: 'Klassisch mit zwei Ski und Stöcken. Präzise Kurven, stabil bei hohem Tempo.' },
  board: { id: 'board', name: 'Snowboard', desc: 'Seitlich auf einem Brett. Mehr Pop beim Sprung, schnellere Drehungen, weicher in Kurven.' },
};

// price: Münzen; stars: wird mit Sternen freigeschaltet; glow: Leuchten; metal/rough: Oberfläche; holo: schillernd
export const SKINS = [
  { id: 'std', name: 'Standard', desc: 'Deine Ski-Farbe aus dem Charakter', price: 0 },
  { id: 'race', name: 'Rennstreifen', desc: 'Weiß mit roten und blauen Streifen', price: 0 },
  { id: 'logo', name: 'Logo-Druck', desc: 'Schwarz mit großem weißem Schriftzug', price: 0 },
  { id: 'tag', name: 'Graffiti', desc: 'Bunte Sprühschrift auf Weiß', price: 120 },
  { id: 'peak', name: 'Sonnengipfel', desc: 'Sonnenuntergang über den Bergen', price: 180 },
  { id: 'camo', name: 'Schnee-Tarn', desc: 'Winter-Tarnmuster', price: 80 },
  { id: 'tiger', name: 'Tiger', desc: 'Orange mit schwarzen Streifen', price: 140 },
  { id: 'flame', name: 'Flammen', desc: 'Lodernde Flammen auf Schwarz', price: 160 },
  { id: 'carbon', name: 'Carbon', desc: 'Kohlefaser-Geflecht mit Glanz', price: 200, metal: 0.35, rough: 0.28 },
  { id: 'aurora', name: 'Polarlicht', desc: 'Leuchtende Nordlichter', price: 240, glow: 0.55 },
  { id: 'galaxy', name: 'Galaxie', desc: 'Sterne und Nebel, leicht leuchtend', price: 300, glow: 0.4 },
  { id: 'neon', name: 'Neon-Puls', desc: 'Pulsierende Neonlinien im Dunkeln', price: 380, glow: 1.4, pulse: true },
  { id: 'lava', name: 'Lava', desc: 'Glühende Risse in schwarzem Gestein', price: 450, glow: 1.2, pulse: true },
  { id: 'holo', name: 'Hologramm', desc: 'Schillert je nach Blickwinkel', price: 600, holo: true, metal: 0.55, rough: 0.18 },
  { id: 'gold', name: 'Gold-Chrom', desc: 'Polierter Goldspiegel', stars: 6, metal: 1, rough: 0.16 },
  { id: 'ice', name: 'Diamant-Eis', desc: 'Kristallklares Eis, funkelt', stars: 10, metal: 0.4, rough: 0.08, glow: 0.25 },
];

export const skinById = (id) => SKINS.find((s) => s.id === id) || SKINS[0];

const hasDom = typeof document !== 'undefined';
const cache = new Map();

// Zufallsgenerator mit festem Startwert, damit jedes Muster immer gleich aussieht
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Malt das Muster. w x h: Breite quer, Höhe entlang des Geräts. glow: zweiter Durchgang nur für Leuchtteile.
function paint(id, ctx, w, h, base, glow = false, kind = w > 80 ? 'board' : 'ski') {
  const r = rng(id.length * 977 + id.charCodeAt(0) * 31);
  const g = ctx;
  const lin = (stops, x0 = 0, y0 = 0, x1 = 0, y1 = h) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    return gr;
  };
  // Schriftzug längs des Geräts (liest sich von hinten nach vorne)
  const text = (str, color, size, y = h / 2, opts = {}) => {
    g.save();
    g.translate(w / 2 + (opts.dx || 0), y);
    g.rotate(-Math.PI / 2);
    g.font = `italic 900 ${size}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let s = 1;
    const m = g.measureText(str).width;
    const maxL = h * (opts.max || 0.86);
    if (m > maxL) s = maxL / m;
    g.scale(s, 1);
    if (opts.stroke) { g.lineWidth = opts.stroke; g.strokeStyle = opts.strokeColor || '#000'; g.lineJoin = 'round'; g.strokeText(str, 0, 0); }
    g.fillStyle = color;
    g.fillText(str, 0, 0);
    g.restore();
  };
  // Ski: Schriftzug vorne und hinten (die Mitte verdeckt die Bindung); Brett: einmal groß
  const brand = (color, size = w * 0.62) => {
    if (kind === 'board') return text('GIPFELSTURM', color, size, h * 0.5);
    text('GIPFEL', color, size, h * 0.27, { max: 0.36 });
    text('STURM', color, size, h * 0.73, { max: 0.36 });
  };
  g.fillStyle = glow ? '#000' : base;
  g.fillRect(0, 0, w, h);
  switch (id) {
    case 'std': {
      if (glow) break;
      // Grundfarbe mit dunkler Spitze, Schriftzug und kleinem Bergsymbol
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(0, 0, w, h * 0.12);
      g.fillRect(0, h * 0.9, w, h * 0.1);
      brand('rgba(255,255,255,0.92)', w * 0.5);
      g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(w * 0.2, h * 0.86); g.lineTo(w * 0.5, h * 0.8); g.lineTo(w * 0.8, h * 0.86); g.closePath(); g.fill();
      break;
    }
    case 'logo': {
      if (glow) break;
      g.fillStyle = '#101216'; g.fillRect(0, 0, w, h);
      brand('#ffffff', w * 0.8);
      g.fillStyle = '#ff4b2b'; g.fillRect(0, h * 0.06, w, h * 0.02);
      g.fillStyle = '#ffffff'; g.fillRect(0, h * 0.92, w, h * 0.012);
      break;
    }
    case 'tag': {
      if (glow) break;
      g.fillStyle = '#f2f4f7'; g.fillRect(0, 0, w, h);
      // Farbspritzer
      for (let i = 0; i < 60; i++) {
        g.fillStyle = ['#ff3b6b', '#2fd3ff', '#ffd400', '#35e08a', '#b26bff'][i % 5];
        g.globalAlpha = 0.25 + r() * 0.5;
        g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * w * 0.12, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      text('SHRED', '#ff3b6b', w * 0.95, h * 0.27, { max: 0.38, stroke: w * 0.16, strokeColor: '#111418' });
      text('SNOW', '#2fd3ff', w * 0.95, h * 0.73, { max: 0.38, stroke: w * 0.16, strokeColor: '#111418' });
      break;
    }
    case 'peak': {
      if (glow) break;
      g.fillStyle = lin([[0, '#2a1650'], [0.45, '#ff5f6d'], [0.7, '#ffc371'], [1, '#ffe8b0']]); g.fillRect(0, 0, w, h);
      // Sonne und Bergkette
      g.fillStyle = 'rgba(255,240,200,0.9)';
      g.beginPath(); g.arc(w * 0.5, h * 0.55, w * 0.32, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1b1030';
      g.beginPath(); g.moveTo(0, h);
      for (let y = h; y >= h * 0.6; y -= h * 0.04) g.lineTo(w * (0.15 + r() * 0.7), y);
      g.lineTo(w, h * 0.6); g.lineTo(w, h); g.closePath(); g.fill();
      text('GIPFEL', '#ffffff', w * 0.7, h * 0.24, { max: 0.36 });
      break;
    }
    case 'race': {
      if (glow) break;
      g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#e8352b'; g.fillRect(w * 0.18, 0, w * 0.16, h);
      g.fillStyle = '#1a5fd0'; g.fillRect(w * 0.66, 0, w * 0.16, h);
      g.fillStyle = '#111418'; g.fillRect(w * 0.47, 0, w * 0.06, h);
      for (let y = 0; y < h; y += h / 10) { g.fillStyle = 'rgba(17,20,24,0.12)'; g.fillRect(0, y, w, h / 40); }
      break;
    }
    case 'camo': {
      if (glow) break;
      g.fillStyle = '#e9edf2'; g.fillRect(0, 0, w, h);
      const cols = ['#b9c2cc', '#8d98a5', '#5f6b78', '#d3d9e0'];
      for (let i = 0; i < 70; i++) {
        g.fillStyle = cols[i % 4];
        g.beginPath();
        const cx = r() * w, cy = r() * h, rad = (0.15 + r() * 0.35) * w;
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2, rr = rad * (0.6 + r() * 0.6);
          g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 2.2);
        }
        g.fill();
      }
      break;
    }
    case 'tiger': {
      if (glow) break;
      g.fillStyle = lin([[0, '#ff8a00'], [0.5, '#ffb347'], [1, '#ff7a00']], 0, 0, w, 0); g.fillRect(0, 0, w, h);
      g.fillStyle = '#121212';
      for (let y = -20; y < h + 20; y += 18 + r() * 22) {
        const side = r() < 0.5;
        g.beginPath();
        const x0 = side ? 0 : w, dir = side ? 1 : -1, len = w * (0.45 + r() * 0.5), th = 4 + r() * 7;
        g.moveTo(x0, y);
        g.quadraticCurveTo(x0 + dir * len * 0.5, y + th * 2 + r() * 10, x0 + dir * len, y + th * 0.5 + r() * 14);
        g.quadraticCurveTo(x0 + dir * len * 0.5, y + th * 2.6, x0, y + th * 2.2);
        g.fill();
      }
      break;
    }
    case 'flame': {
      g.fillStyle = glow ? '#000' : '#121418'; g.fillRect(0, 0, w, h);
      // Flammen züngeln von der Spitze nach hinten
      for (let layer = 0; layer < 3; layer++) {
        const col = glow ? ['rgba(255,80,0,0.55)', 'rgba(255,160,0,0.6)', 'rgba(255,240,150,0.7)'][layer] : ['#e8352b', '#ff8a00', '#ffd400'][layer];
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(0, h);
        const top = h * (0.15 + layer * 0.12);
        const n = 7;
        g.lineTo(0, h * 0.75);
        for (let i = 0; i <= n; i++) {
          const x = (i / n) * w;
          const peak = top + r() * h * 0.22;
          const valley = h * (0.55 + layer * 0.08) + r() * h * 0.1;
          g.quadraticCurveTo(x - w / n / 2, peak, x, i % 2 ? valley : peak + h * 0.05);
        }
        g.lineTo(w, h);
        g.closePath();
        g.fill();
      }
      break;
    }
    case 'carbon': {
      if (glow) break;
      g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h);
      const s = Math.max(4, w / 8);
      for (let y = 0; y < h; y += s) {
        for (let x = 0; x < w; x += s) {
          const flip = ((x + y) / s) % 2 === 0;
          g.fillStyle = lin(flip ? [[0, '#2c3038'], [1, '#0d0f12']] : [[0, '#0d0f12'], [1, '#2c3038']], x, y, flip ? x + s : x, flip ? y : y + s);
          g.fillRect(x + 0.5, y + 0.5, s - 1, s - 1);
        }
      }
      g.fillStyle = '#e8352b'; g.fillRect(0, h * 0.62, w, h * 0.012);
      break;
    }
    case 'aurora': {
      g.fillStyle = glow ? '#000' : lin([[0, '#081428'], [1, '#14082a']]); g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5; i++) {
        const cols = ['#35e08a', '#2fd3ff', '#b26bff', '#35e08a', '#7dffcf'];
        g.strokeStyle = cols[i];
        g.globalAlpha = glow ? 0.7 : 0.85;
        g.lineWidth = w * (0.12 + r() * 0.12);
        g.beginPath();
        const ph = r() * 6, amp = w * (0.25 + r() * 0.2), cx = w * (0.2 + r() * 0.6);
        for (let y = 0; y <= h; y += 6) g[y ? 'lineTo' : 'moveTo'](cx + Math.sin(y / h * 7 + ph) * amp, y);
        g.stroke();
      }
      g.globalAlpha = 1;
      if (!glow) for (let i = 0; i < 40; i++) { g.fillStyle = '#fff'; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
      break;
    }
    case 'galaxy': {
      if (!glow) {
        g.fillStyle = lin([[0, '#0a0420'], [0.5, '#1a0b3d'], [1, '#04122b']]); g.fillRect(0, 0, w, h);
      }
      for (let i = 0; i < 9; i++) {
        const cx = r() * w, cy = r() * h, rad = w * (0.4 + r() * 0.9);
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
        const c = ['rgba(178,107,255,', 'rgba(255,59,107,', 'rgba(47,211,255,'][i % 3];
        gr.addColorStop(0, c + (glow ? '0.35)' : '0.55)'));
        gr.addColorStop(1, c + '0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, w, h);
      }
      for (let i = 0; i < 160; i++) {
        const s = r() < 0.08 ? 2.4 : 1.1;
        g.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`;
        g.fillRect(r() * w, r() * h, s, s);
      }
      break;
    }
    case 'neon': {
      g.fillStyle = glow ? '#000' : '#07080c'; g.fillRect(0, 0, w, h);
      const cols = ['#ff3bd4', '#2fd3ff', '#35e08a'];
      g.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = cols[i];
        g.lineWidth = Math.max(2, w * 0.05);
        g.shadowColor = cols[i];
        g.shadowBlur = glow ? 0 : 8;
        g.beginPath();
        let x = w * (0.25 + i * 0.25);
        g.moveTo(x, 0);
        for (let y = 0; y < h; y += h / 14) {
          x = Math.min(w * 0.9, Math.max(w * 0.1, x + (r() - 0.5) * w * 0.5));
          g.lineTo(x, y + h / 28);
          g.lineTo(x, y + h / 14);
        }
        g.stroke();
      }
      g.shadowBlur = 0;
      break;
    }
    case 'lava': {
      g.fillStyle = glow ? '#000' : '#1b1311'; g.fillRect(0, 0, w, h);
      if (!glow) for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${40 + r() * 30},${25 + r() * 15},${20},0.6)`; g.fillRect(r() * w, r() * h, 3, 3); }
      // Risse als verzweigte Linien
      const crack = (x, y, a, len, wd) => {
        if (len < 6 || wd < 0.6) return;
        const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
        g.lineWidth = wd;
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        crack(nx, ny, a + (r() - 0.5) * 1.2, len * 0.8, wd * 0.8);
        if (r() < 0.35) crack(nx, ny, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), len * 0.6, wd * 0.6);
      };
      g.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        g.strokeStyle = pass ? '#ffd27a' : '#ff4a12';
        const keep = r;
        for (let i = 0; i < 6; i++) crack(r() * w, (i / 6) * h + r() * 20, Math.PI / 2 + (r() - 0.5), h / 10, pass ? w * 0.03 : w * 0.08);
        void keep;
      }
      break;
    }
    case 'holo': {
      if (glow) break;
      g.fillStyle = lin([[0, '#ff9ad5'], [0.2, '#a6c8ff'], [0.4, '#9dffe0'], [0.6, '#fff3a6'], [0.8, '#d4a6ff'], [1, '#ff9ad5']], 0, 0, w, h); g.fillRect(0, 0, w, h);
      g.globalAlpha = 0.25;
      for (let y = 0; y < h; y += 10) { g.fillStyle = y % 20 ? '#fff' : '#9ab'; g.fillRect(0, y, w, 4); }
      g.globalAlpha = 1;
      break;
    }
    case 'gold': {
      if (glow) break;
      g.fillStyle = lin([[0, '#b8860b'], [0.3, '#ffe27a'], [0.5, '#d4af37'], [0.75, '#fff0a8'], [1, '#a8780a']], 0, 0, w, h * 0.3); g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(90,60,0,0.45)'; g.lineWidth = Math.max(1, w * 0.02);
      g.strokeRect(w * 0.12, h * 0.05, w * 0.76, h * 0.9);
      break;
    }
    case 'ice': {
      g.fillStyle = glow ? '#000' : lin([[0, '#dff6ff'], [0.5, '#9fdcff'], [1, '#e8fbff']], 0, 0, w, h); g.fillRect(0, 0, w, h);
      // Kristall-Facetten
      g.strokeStyle = glow ? 'rgba(150,230,255,0.6)' : 'rgba(255,255,255,0.85)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 40; i++) {
        const x = r() * w, y = r() * h, s = w * (0.2 + r() * 0.4);
        g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.5, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.5, y); g.closePath(); g.stroke();
      }
      if (!glow) for (let i = 0; i < 50; i++) { g.fillStyle = '#fff'; g.fillRect(r() * w, r() * h, 2, 2); }
      break;
    }
  }
}

// Textur(en) für ein Skin. kind: 'ski' | 'board'. base: Grundfarbe (für Standard)
export function skinTextures(id, kind, base) {
  if (!hasDom) return null;
  const key = `${id}:${kind}:${id === 'std' ? base : ''}`;
  if (cache.has(key)) return cache.get(key);
  const w = kind === 'board' ? 128 : 48, h = 512;
  const make = (glow) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(id, c.getContext('2d'), w, h, base || '#1a7cf0', glow);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const sk = skinById(id);
  const out = { map: make(false), glow: sk.glow ? make(true) : null, canvas: null };
  out.canvas = out.map.image;
  cache.set(key, out);
  return out;
}

// Material für die Oberseite
export function skinMaterial(id, kind, base, envMap) {
  const sk = skinById(id);
  const tex = skinTextures(id, kind, base);
  const opts = {
    color: tex ? '#ffffff' : (id === 'gold' ? '#d4af37' : base || '#1a7cf0'),
    map: tex?.map || null,
    roughness: sk.rough ?? 0.42,
    metalness: sk.metal ?? 0.08,
    envMap: envMap || null,
    envMapIntensity: sk.metal ? 1.4 : 0.7,
  };
  if (sk.glow && tex?.glow) {
    opts.emissive = new THREE.Color('#ffffff');
    opts.emissiveMap = tex.glow;
    opts.emissiveIntensity = sk.glow;
  }
  let m;
  if (sk.holo) {
    m = new THREE.MeshPhysicalMaterial({ ...opts, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [180, 700], clearcoat: 1, clearcoatRoughness: 0.1 });
  } else {
    m = new THREE.MeshStandardMaterial(opts);
  }
  m.userData.skin = sk;
  return m;
}

// Vorschaubild als Data-URL (für das Inventar)
export function skinPreview(id, kind, base) {
  const t = skinTextures(id, kind, base);
  return t ? t.canvas.toDataURL() : '';
}

// Kleine Umgebungs-Spiegelung (Himmel, Horizont, Schnee), damit Metall und Lack echt glänzen
export function makeGearEnv(renderer) {
  if (!hasDom || !renderer) return null;
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const cols = [];
  const pos = geo.attributes.position;
  const top = new THREE.Color('#3f7fd6'), hor = new THREE.Color('#e9f2ff'), snow = new THREE.Color('#f7fbff'), dark = new THREE.Color('#8d9bb0');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    const c = y > 0 ? hor.clone().lerp(top, Math.pow(y, 0.6)) : snow.clone().lerp(dark, Math.min(1, -y * 1.6));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // Sonne als heller Fleck
  const sun = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.6, 5) }));
  sun.position.set(5, 6, 4);
  scene.add(sun);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.02);
  pm.dispose();
  return rt.texture;
}
