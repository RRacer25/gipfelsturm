// Skins für Ski und Snowboard: prozedural gemalte Oberflächen (Canvas-Texturen) mit eigenem Material.
// Anders als die normalen Farben: Muster, Leuchteffekte, Metall und Schillern.
// Ohne Browser (Tests) gibt es keine Texturen, nur die Grundfarbe.

import * as THREE from 'three';
import { SPONSOR_SKINS, paintSponsorGear } from '../game/sponsors.js';
import { SHOP_SKINS, paintShopSkin, paintShopBase } from './shop-skins.js';

export const EQUIP = {
  ski: { id: 'ski', name: 'Ski', desc: 'Klassisch mit zwei Ski und Stöcken. Präzise Kurven, stabil bei hohem Tempo.' },
  board: { id: 'board', name: 'Snowboard', desc: 'Seitlich auf einem Brett. Mehr Pop beim Sprung, schnellere Drehungen, weicher in Kurven.' },
};

// price: Münzen; stars: wird mit Sternen freigeschaltet; glow: Leuchten; metal/rough: Oberfläche; holo: schillernd
// twin: Freestyle-Form (Ski mit hochgezogenem Ende); side: Seitenwange; pole: Stockfarbe; bind: Bindungsfarbe
export const SKINS = [
  { id: 'std', name: 'Standard', desc: 'Deine Ski-Farbe aus dem Charakter', price: 0 },
  { id: 'race', name: 'Rennstreifen', desc: 'Weiß mit roten und blauen Streifen', price: 0, side: '#e8352b', pole: '#e8352b', bind: '#e8352b' },
  { id: 'logo', name: 'Logo-Druck', desc: 'Schwarz mit großem weißem Schriftzug', price: 0, side: '#f4f6f8', bind: '#ff4b2b' },
  { id: 'fade', name: 'Abendrot', desc: 'Farbverlauf mit Rasterpunkten, Belag mit Pfeilen', price: 90, side: '#2fd3ff', pole: '#ff3b8d', bind: '#2fd3ff' },
  { id: 'camo', name: 'Schnee-Tarn', desc: 'Winter-Tarnmuster, Freestyle-Form', price: 80, twin: true, side: '#5f6b78', pole: '#8d98a5' },
  { id: 'tag', name: 'Graffiti', desc: 'Bunte Sprühschrift auf Weiß, Freestyle-Form', price: 120, twin: true, side: '#ff3b6b', pole: '#2fd3ff', bind: '#ffd400' },
  { id: 'splat', name: 'Farbkleckse', desc: 'Farbspritzer mit Tropfen, Freestyle-Form', price: 130, twin: true, side: '#ffd400', pole: '#35e08a', bind: '#ff3bd4' },
  { id: 'tiger', name: 'Tiger', desc: 'Orange mit schwarzen Streifen', price: 140, side: '#ff8a00', bind: '#ff8a00' },
  { id: 'topo', name: 'Höhenlinien', desc: 'Landkarten-Höhenlinien auf Waldgrün', price: 150, side: '#e9dcb8', pole: '#ff7a1a', bind: '#ff7a1a' },
  { id: 'flame', name: 'Flammen', desc: 'Lodernde Flammen auf Schwarz', price: 160, side: '#ff8a00', pole: '#e8352b', bind: '#ffd400' },
  { id: 'geo', name: 'Geometrie', desc: 'Dreiecke und Kreise in kräftigen Farben, Freestyle-Form', price: 170, twin: true, side: '#ffd400', pole: '#1a5fd0', bind: '#e8352b' },
  { id: 'peak', name: 'Sonnengipfel', desc: 'Sonnenuntergang über den Bergen', price: 180, side: '#ff5f6d', pole: '#ffc371', bind: '#ff5f6d' },
  { id: 'carbon', name: 'Carbon', desc: 'Kohlefaser-Geflecht mit Glanz', price: 200, metal: 0.35, rough: 0.28, side: '#e8352b', pole: '#2c3038', bind: '#e8352b' },
  { id: 'wood', name: 'Holzkern', desc: 'Nussbaum-Furnier mit hellem Mittelstreifen', price: 220, side: '#d8b07a', pole: '#6b4426', bind: '#d8b07a', rough: 0.5 },
  { id: 'aurora', name: 'Polarlicht', desc: 'Leuchtende Nordlichter', price: 240, glow: 0.55, side: '#35e08a', pole: '#2fd3ff', bind: '#35e08a' },
  { id: 'galaxy', name: 'Galaxie', desc: 'Sterne und Nebel, leicht leuchtend, Freestyle-Form', price: 300, glow: 0.4, twin: true, side: '#b26bff', pole: '#b26bff', bind: '#b26bff' },
  { id: 'neon', name: 'Neon-Puls', desc: 'Pulsierende Neonlinien im Dunkeln, Freestyle-Form', price: 380, glow: 1.4, pulse: true, twin: true, side: '#ff3bd4', pole: '#2fd3ff', bind: '#ff3bd4' },
  { id: 'lava', name: 'Lava', desc: 'Glühende Risse in schwarzem Gestein', price: 450, glow: 1.2, pulse: true, side: '#ff4a12', pole: '#1b1311', bind: '#ff4a12' },
  { id: 'holo', name: 'Hologramm', desc: 'Schillert je nach Blickwinkel', price: 600, holo: true, metal: 0.55, rough: 0.18, side: '#d4a6ff', pole: '#a6c8ff', bind: '#f4f6f8' },
  { id: 'gold', name: 'Gold-Chrom', desc: 'Polierter Goldspiegel', stars: 6, metal: 1, rough: 0.16, side: '#d4af37', pole: '#d4af37', bind: '#d4af37' },
  { id: 'ice', name: 'Diamant-Eis', desc: 'Kristallklares Eis, funkelt', stars: 10, metal: 0.4, rough: 0.08, glow: 0.25, side: '#dff6ff', pole: '#9fdcff', bind: '#f4f6f8' },
];

// Sponsor-Skins (Name und Logo der Firma, nur über Verträge): siehe js/game/sponsors.js
SKINS.push(...SPONSOR_SKINS);
// Shop-Skins (eigene Designs, nur im Shop bzw. als Belohnung): siehe js/player/shop-skins.js
SKINS.push(...SHOP_SKINS);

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

// ---------- Muster-Bausteine (Oberseite und Belag) ----------
const TAU = Math.PI * 2;
function gradient(g, h, stops, x1 = 0, y1 = h) {
  const gr = g.createLinearGradient(0, 0, x1, y1);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
}
// Höhenlinien: unregelmäßige Ringe um einige Gipfel
function topoLines(g, w, h, r, color, n = 4, lw = 1.2) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  for (let c = 0; c < n; c++) {
    const cx = r() * w, cy = (c + 0.5) / n * h + (r() - 0.5) * h * 0.1;
    const ph = [r() * TAU, r() * TAU, r() * TAU];
    for (let k = 1; k < 14; k++) {
      const rad = k * w * 0.12;
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * TAU;
        const q = 1 + 0.22 * Math.sin(a * 2 + ph[0] + k * 0.15) + 0.12 * Math.sin(a * 3 + ph[1]) + 0.07 * Math.sin(a * 5 + ph[2] - k * 0.2);
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rad * q, cy + Math.sin(a) * rad * q * 1.8);
      }
      g.globalAlpha = k % 5 === 0 ? 1 : 0.6;
      g.lineWidth = k % 5 === 0 ? lw * 1.8 : lw;
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}
// Holzmaserung längs, mit Ästen
function woodGrain(g, w, h, r, dark, light, mid) {
  g.fillStyle = gradient(g, h, [[0, mid], [0.5, light], [1, mid]], w, 0); g.fillRect(0, 0, w, h);
  const knots = [0, 1, 2].map(() => [r() * w, r() * h]);
  for (let i = 0; i < w * 0.9; i++) {
    const x0 = r() * w, ph = r() * TAU, amp = 1 + r() * 3;
    g.strokeStyle = dark;
    g.globalAlpha = 0.12 + r() * 0.3;
    g.lineWidth = 0.5 + r() * 1.6;
    g.beginPath();
    for (let y = 0; y <= h; y += 8) {
      let x = x0 + Math.sin(y / h * 9 + ph) * amp;
      for (const [kx, ky] of knots) { const d = Math.hypot(x - kx, (y - ky) * 0.4); if (d < 14) x += (x - kx) / (d + 1) * (14 - d) * 0.6; }
      g[y ? 'lineTo' : 'moveTo'](x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 0.5;
  for (const [kx, ky] of knots) {
    g.fillStyle = dark;
    g.beginPath(); g.ellipse(kx, ky, 2.5, 5, 0, 0, TAU); g.fill();
  }
  g.globalAlpha = 1;
}
// Rasterpunkte, die entlang des Geräts größer werden
function halftone(g, w, h, color, step, grow = true) {
  g.fillStyle = color;
  for (let y = step / 2; y < h; y += step) {
    const k = grow ? y / h : 1 - y / h;
    const rad = step * 0.48 * k * k;
    if (rad < 0.3) continue;
    for (let x = ((y / step) % 2 ? step / 2 : 0); x < w + step; x += step) { g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); }
  }
}
// Farbkleckse mit Spritzern und Tropfen
function splatter(g, w, h, r, cols, n = 10) {
  for (let i = 0; i < n; i++) {
    const cx = r() * w, cy = r() * h, rad = w * (0.18 + r() * 0.3);
    g.fillStyle = cols[i % cols.length];
    g.beginPath();
    for (let k = 0; k <= 16; k++) {
      const a = (k / 16) * TAU, rr = rad * (0.7 + r() * 0.5);
      g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 1.4);
    }
    g.fill();
    for (let k = 0; k < 9; k++) {
      const a = r() * TAU, d = rad * (1.2 + r() * 1.3);
      g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 1.4, 0.6 + r() * rad * 0.16, 0, TAU); g.fill();
    }
    // Tropfen laufen Richtung Ende
    for (let k = 0; k < 2; k++) {
      const x = cx + (r() - 0.5) * rad, len = rad * (1 + r() * 3), dw = 1 + r() * rad * 0.18;
      g.fillRect(x - dw / 2, cy, dw, len);
      g.beginPath(); g.arc(x, cy + len, dw * 0.8, 0, TAU); g.fill();
    }
  }
}
// Pfeile / Chevrons entlang des Geräts
function chevrons(g, w, h, color, step, lw) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineJoin = 'miter';
  for (let y = step; y < h; y += step) {
    g.beginPath(); g.moveTo(-2, y + w * 0.35); g.lineTo(w / 2, y); g.lineTo(w + 2, y + w * 0.35); g.stroke();
  }
}
// Dreiecke und Kreise (eigenes Mosaik)
function geoShapes(g, w, h, r, cols) {
  const s = w / 2;
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) {
      const c1 = cols[Math.floor(r() * cols.length)], c2 = cols[Math.floor(r() * cols.length)];
      g.fillStyle = c1; g.fillRect(x, y, s + 0.5, s + 0.5);
      g.fillStyle = c2;
      const t = Math.floor(r() * 4);
      g.beginPath();
      if (t === 0) { g.moveTo(x, y); g.lineTo(x + s, y); g.lineTo(x, y + s); }
      else if (t === 1) { g.moveTo(x + s, y + s); g.lineTo(x + s, y); g.lineTo(x, y + s); }
      else if (t === 2) { g.arc(x + s / 2, y + s / 2, s * 0.36, 0, TAU); }
      else { g.arc(x, y + s, s, -Math.PI / 2, 0); g.lineTo(x, y + s); }
      g.fill();
    }
  }
}
// Sechseck-Waben
function hexes(g, w, h, color, s, lw) {
  g.strokeStyle = color; g.lineWidth = lw;
  const dx = s * 1.5, dy = s * Math.sqrt(3);
  for (let i = -1, x = 0; x < w + s; i++, x = i * dx) {
    for (let y = (i % 2 ? dy / 2 : 0) - dy; y < h + dy; y += dy) {
      g.beginPath();
      for (let k = 0; k <= 6; k++) { const a = (k / 6) * TAU; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * s, y + Math.sin(a) * s); }
      g.stroke();
    }
  }
}
// Schneekristall
function flake(g, x, y, s) {
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU, c = Math.cos(a), sn = Math.sin(a);
    g.moveTo(x, y); g.lineTo(x + c * s, y + sn * s);
    for (const f of [0.45, 0.72]) {
      const px = x + c * s * f, py = y + sn * s * f, b = s * 0.22;
      g.moveTo(px, py); g.lineTo(px + Math.cos(a + 0.8) * b, py + Math.sin(a + 0.8) * b);
      g.moveTo(px, py); g.lineTo(px + Math.cos(a - 0.8) * b, py + Math.sin(a - 0.8) * b);
    }
  }
  g.stroke();
}
// Großer Schriftzug längs (für den Belag)
function bigText(g, w, h, str, fill, stroke, lw, y = h / 2, max = 0.8) {
  g.save();
  g.translate(w / 2, y);
  g.rotate(-Math.PI / 2);
  g.font = `italic 900 ${w * 0.8}px "Arial Black", Impact, Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(str).width;
  if (m > h * max) g.scale((h * max) / m, 1);
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(str, 0, 0); }
  if (fill) { g.fillStyle = fill; g.fillText(str, 0, 0); }
  g.restore();
}

// Belag (Unterseite): eigenes Motiv je Skin auf gesintertem Belag, Stahlkanten an den Rändern
function paintBase(id, ctx, w, h, base, kind) {
  const spk = skinById(id);
  if (spk.sponsor) return paintSponsorGear(ctx, w, h, spk, 'base', kind);
  if (spk.shop) return paintShopBase(id, ctx, w, h, kind);
  const r = rng(id.length * 131 + id.charCodeAt(id.length - 1) * 17 + 7);
  const g = ctx;
  const board = kind === 'board';
  const fill = (c) => { g.fillStyle = c; g.fillRect(0, 0, w, h); };
  switch (id) {
    case 'std': {
      fill('#16181d');
      g.fillStyle = base; g.globalAlpha = 0.9;
      g.fillRect(0, h * 0.62, w, h * 0.38);
      g.globalAlpha = 1;
      halftone(g, w, h * 0.62, base, w / 6, true);
      bigText(g, w, h, 'GIPFELSTURM', null, '#ffffff', Math.max(1.5, w * 0.03), h * 0.36, 0.6);
      break;
    }
    case 'race': {
      fill('#f4f6f8');
      g.fillStyle = '#1a5fd0';
      for (let y = h * 0.1; y < h * 0.95; y += h * 0.12) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y - w * 0.6); g.lineTo(w, y - w * 0.3); g.lineTo(0, y + w * 0.3); g.fill(); }
      g.fillStyle = '#e8352b'; g.fillRect(w * 0.44, 0, w * 0.12, h);
      break;
    }
    case 'logo': fill('#101216'); bigText(g, w, h, 'GIPFELSTURM', null, '#ffffff', Math.max(2, w * 0.05)); g.fillStyle = '#ff4b2b'; g.fillRect(0, h * 0.9, w, h * 0.03); break;
    case 'fade': {
      fill(gradient(g, h, [[0, '#14e0d4'], [0.5, '#6a3bff'], [1, '#ff3b8d']]));
      chevrons(g, w, h, 'rgba(255,255,255,0.85)', w * 0.9, Math.max(2, w * 0.07));
      break;
    }
    case 'camo': fill('#5f6b78'); hexes(g, w, h, '#d3d9e0', w * 0.14, Math.max(1, w * 0.025)); break;
    case 'tag': fill('#111418'); splatter(g, w, h, r, ['#ff3b6b', '#2fd3ff', '#ffd400', '#35e08a'], board ? 12 : 9); bigText(g, w, h, 'SHRED', '#ffffff', '#111418', w * 0.1, h * 0.5, 0.5); break;
    case 'splat': fill('#0d0f12'); splatter(g, w, h, r, ['#ff3bd4', '#35e08a', '#ffd400', '#2fd3ff'], board ? 14 : 10); break;
    case 'tiger': {
      fill('#121212');
      g.strokeStyle = '#ff8a00'; g.lineWidth = w * 0.09;
      for (let y = -w; y < h + w; y += w * 0.55) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + w * 0.6); g.stroke(); }
      break;
    }
    case 'topo': fill('#ff7a1a'); topoLines(g, w, h, r, '#3b2a12', board ? 3 : 4, 1); bigText(g, w, h, 'N 47°', '#3b2a12', null, 0, h * 0.85, 0.2); break;
    case 'flame': fill(gradient(g, h, [[0, '#ffd400'], [0.4, '#ff6a00'], [1, '#2a0b05']])); bigText(g, w, h, 'HEISS', null, '#2a0b05', Math.max(2, w * 0.06), h * 0.5, 0.5); break;
    case 'geo': {
      fill('#f4f1e8');
      for (let i = 0; i < 9; i++) { g.fillStyle = ['#1a5fd0', '#e8352b', '#ffd400'][i % 3]; g.fillRect(0, h * (i / 9), w, h * 0.04); }
      g.fillStyle = '#111418'; g.beginPath(); g.arc(w / 2, h * 0.5, w * 0.36, 0, TAU); g.fill();
      break;
    }
    case 'peak': {
      fill('#2a1650');
      topoLines(g, w, h, r, '#ffc371', 3, 1);
      break;
    }
    case 'carbon': fill('#0d0f12'); chevrons(g, w, h, '#e8352b', w * 0.7, Math.max(2, w * 0.05)); break;
    case 'wood': {
      woodGrain(g, w, h, r, '#5a3a1e', '#ecd3a5', '#d8b07a');
      bigText(g, w, h, 'NATUR', null, '#3b2410', Math.max(1.5, w * 0.035), h * 0.5, 0.45);
      break;
    }
    case 'aurora': {
      fill('#06121f');
      for (let i = 0; i < 6; i++) {
        g.strokeStyle = ['#35e08a', '#2fd3ff', '#b26bff'][i % 3]; g.lineWidth = w * 0.06; g.globalAlpha = 0.8;
        g.beginPath();
        for (let y = 0; y <= h; y += 6) g[y ? 'lineTo' : 'moveTo'](w * (i + 0.5) / 6 + Math.sin(y / h * 12 + i) * w * 0.08, y);
        g.stroke();
      }
      g.globalAlpha = 1;
      break;
    }
    case 'galaxy': {
      fill('#05030f');
      for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
      // Planet mit Ring
      const cx = w / 2, cy = h * 0.5, pr = w * 0.3;
      g.fillStyle = gradient(g, h, [[0, '#ff3b6b'], [1, '#6a3bff']], pr, pr);
      g.beginPath(); g.arc(cx, cy, pr, 0, TAU); g.fill();
      g.strokeStyle = '#ffd27a'; g.lineWidth = Math.max(1.5, w * 0.03);
      g.beginPath(); g.ellipse(cx, cy, pr * 1.6, pr * 0.45, -0.4, 0, TAU); g.stroke();
      break;
    }
    case 'neon': {
      fill('#0a0614');
      // Gitter mit Fluchtpunkt
      g.strokeStyle = '#ff3bd4'; g.lineWidth = 1.2;
      for (let i = 1; i < 18; i++) { const y = h * 0.45 + Math.pow(i / 18, 2) * h * 0.55; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      for (let i = -6; i <= 6; i++) { g.beginPath(); g.moveTo(w / 2, h * 0.45); g.lineTo(w / 2 + i * w * 0.3, h); g.stroke(); }
      g.fillStyle = gradient(g, h, [[0.2, '#ffd400'], [0.45, '#ff3b8d']]);
      g.beginPath(); g.arc(w / 2, h * 0.42, w * 0.38, Math.PI, TAU); g.fill();
      g.fillStyle = '#0a0614';
      for (let k = 0; k < 4; k++) g.fillRect(0, h * 0.42 - w * (0.06 + k * 0.08), w, w * 0.025);
      break;
    }
    case 'lava': fill(gradient(g, h, [[0, '#1b1311'], [0.7, '#5a1406'], [1, '#ff4a12']])); topoLines(g, w, h, r, '#ff8a3a', 2, 1); break;
    case 'holo': {
      fill('#f4f6f8');
      const cols = ['#ff9ad5', '#a6c8ff', '#9dffe0', '#fff3a6', '#d4a6ff'];
      const s = w / 2;
      for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
        g.fillStyle = cols[Math.floor(r() * 5)];
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + s / 2); g.lineTo(x, y + s); g.fill();
      }
      break;
    }
    case 'gold': {
      fill('#0e0e10');
      g.strokeStyle = '#d4af37'; g.lineWidth = Math.max(1, w * 0.02);
      for (let k = 0; k < 3; k++) {
        const cy = h * (0.2 + k * 0.3);
        for (let i = 1; i < 8; i++) { g.beginPath(); g.arc(w / 2, cy, i * w * 0.08, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
      }
      g.strokeRect(w * 0.1, h * 0.03, w * 0.8, h * 0.94);
      break;
    }
    case 'ice': {
      fill(gradient(g, h, [[0, '#0b2a44'], [1, '#1f6aa0']]));
      g.strokeStyle = 'rgba(220,245,255,0.9)'; g.lineWidth = 1;
      for (let i = 0; i < (board ? 16 : 9); i++) flake(g, r() * w, r() * h, w * (0.12 + r() * 0.2));
      break;
    }
    default: fill('#16181d');
  }
  // Stahlkanten an beiden Rändern
  const e = Math.max(1.5, w * (board ? 0.018 : 0.035));
  g.fillStyle = '#c9cfd6';
  g.fillRect(0, 0, e, h);
  g.fillRect(w - e, 0, e, h);
}

// Malt das Muster. w x h: Breite quer, Höhe entlang des Geräts. glow: zweiter Durchgang nur für Leuchtteile.
function paint(id, ctx, w, h, base, glow = false, kind = w > 80 ? 'board' : 'ski') {
  const spk = skinById(id);
  if (spk.sponsor) { paintSponsorGear(ctx, w, h, spk, glow ? 'glow' : 'top', kind); return; }
  if (spk.shop) { paintShopSkin(id, ctx, w, h, base, glow, kind); return; }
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
    case 'fade': {
      if (glow) break;
      g.fillStyle = lin([[0, '#ff3b8d'], [0.55, '#6a3bff'], [1, '#14e0d4']]); g.fillRect(0, 0, w, h);
      halftone(g, w, h, 'rgba(10,8,30,0.55)', w / 5, false);
      g.fillStyle = '#ffffff'; g.fillRect(w * 0.47, 0, w * 0.06, h);
      break;
    }
    case 'splat': {
      if (glow) break;
      g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, w, h);
      splatter(g, w, h, r, ['#ff3bd4', '#2fd3ff', '#111418', '#ffd400'], kind === 'board' ? 16 : 11);
      break;
    }
    case 'topo': {
      if (glow) break;
      g.fillStyle = lin([[0, '#1f3b2a'], [1, '#2e5a3c']]); g.fillRect(0, 0, w, h);
      topoLines(g, w, h, r, '#e9dcb8', kind === 'board' ? 4 : 5, 1);
      g.fillStyle = '#ff7a1a'; g.fillRect(0, h * 0.08, w, h * 0.015);
      break;
    }
    case 'geo': {
      if (glow) break;
      geoShapes(g, w, h, r, ['#1a5fd0', '#e8352b', '#ffd400', '#f4f1e8', '#111418']);
      break;
    }
    case 'wood': {
      if (glow) break;
      woodGrain(g, w, h, r, '#2a170a', '#8a5a32', '#5e3a1e');
      g.fillStyle = 'rgba(236,211,165,0.92)'; g.fillRect(w * 0.42, 0, w * 0.16, h);
      g.fillStyle = '#2a170a'; g.fillRect(w * 0.49, 0, w * 0.02, h);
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
  const w = kind === 'board' ? 128 : 64, h = 512;
  const make = (fn) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    fn(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const col = base || '#1a7cf0';
  const sk = skinById(id);
  const out = {
    map: make((g) => paint(id, g, w, h, col, false, kind)),
    glow: sk.glow ? make((g) => paint(id, g, w, h, col, true, kind)) : null,
    base: make((g) => paintBase(id, g, w, h, col, kind)),
  };
  out.canvas = out.map.image;
  out.baseCanvas = out.base.image;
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

// Material für den Belag (Unterseite): leicht glänzend
export function baseMaterial(id, kind, base, envMap) {
  const tex = skinTextures(id, kind, base);
  return new THREE.MeshStandardMaterial({ color: tex ? '#ffffff' : '#16181d', map: tex?.base || null, roughness: 0.32, metalness: 0.05, envMap: envMap || null, envMapIntensity: 0.9 });
}

// Vorschaubild als Data-URL (für das Inventar). which: 'top' | 'base'
export function skinPreview(id, kind, base, which = 'top') {
  const t = skinTextures(id, kind, base);
  return t ? (which === 'base' ? t.baseCanvas : t.canvas).toDataURL() : '';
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
