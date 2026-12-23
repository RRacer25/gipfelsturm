// Shop-Kleidung: Anzüge/Outfits, Helme & Mützen, Brillengläser, Handschuhe und Rucksäcke.
// Eigene Entwürfe, als Canvas-Texturen auf den vorhandenen Kleidungsteilen (gleiche UV-Abwicklung wie die
// Sponsor-Kleidung in sponsor-outfit.js, die hierher weiterleitet). Texturen werden einmal gemalt und
// zwischengespeichert (max. 512 px, iPad-tauglich). Ohne Browser (Tests) gibt es nur die Farben.

import * as THREE from 'three';
import { carbon } from '../game/rracer-logo.js';
import { seams } from './cloth.js';

const hasDom = typeof document !== 'undefined';
const TAU = Math.PI * 2;
const cache = new Map();

// ---------- Kataloge ----------
// k: Farben (body Jacke, panel Zweitfarbe, pants Hose, helmet, gloves, trim Akzent)
// cut: erzwungener Schnitt (Gesicht, Haare, Kopfbedeckung bleiben)
export const SHOP_OUTFITS = [
  { id: 'of_freeride', name: 'Freeride-Shell', short: 'Freeride', desc: 'Olivgrüne Hardshell mit hellen, verklebten Nähten und Kniepolstern', rarity: 'common', price: 220,
    k: { body: '#55613f', panel: '#3c4530', pants: '#2c3036', helmet: '#3c4530', gloves: '#22262b', trim: '#d9c27a' }, cut: { jacketStyle: 'shell', fit: 'free', pantsStyle: 'baggy' } },
  { id: 'of_camo', name: 'Schnee-Tarnanzug', short: 'Schnee-Tarn', desc: 'Winter-Tarnmuster in Weiß und Grau, Hose passend', rarity: 'common', price: 240,
    k: { body: '#e4e8ed', panel: '#8d98a5', pants: '#b9c2cc', helmet: '#e4e8ed', gloves: '#5f6b78', trim: '#5f6b78' }, cut: { fit: 'free' } },
  { id: 'of_flannel', name: 'Holzfäller-Anorak', short: 'Holzfäller', desc: 'Rot-schwarz kariert mit Flanellfutter, dazu eine dunkle Hose', rarity: 'common', price: 260,
    k: { body: '#b3262b', panel: '#1a1a1d', pants: '#2b3a55', helmet: '#1a1a1d', gloves: '#5a3a22', trim: '#e9d7b0' }, cut: { jacketStyle: 'anorak', fit: 'free', pantsStyle: 'baggy' } },
  { id: 'of_neon', name: 'Neon-Verlauf', short: 'Neon', desc: 'Verlauf von Pink über Orange zu Gelb, Hose in Tiefviolett', rarity: 'rare', price: 420,
    k: { body: '#ff3b8d', panel: '#ffb21f', pants: '#2a1550', helmet: '#ff3b8d', gloves: '#2a1550', trim: '#ffe94d' }, cut: {} },
  { id: 'of_retro', name: 'Retro-Einteiler 86', short: 'Retro 86', desc: 'Einteiler wie in den 80ern: Türkis mit Pink- und Gelbbändern', rarity: 'rare', price: 460,
    k: { body: '#14b8a6', panel: '#ff3bd4', pants: '#14b8a6', helmet: '#ffe94d', gloves: '#ffffff', trim: '#ffe94d' }, cut: { fit: 'race', pantsStyle: 'slim', jacketStyle: 'shell' } },
  { id: 'of_puffer', name: 'Expeditions-Daune', short: 'Expedition', desc: 'Leuchtorange Daune mit schwarzen Schulterflächen, gemacht für 8000 m', rarity: 'rare', price: 480,
    k: { body: '#ff6a13', panel: '#16181c', pants: '#16181c', helmet: '#16181c', gloves: '#16181c', trim: '#ffd400' }, cut: { jacketStyle: 'puffer', fit: 'free', pantsStyle: 'baggy' } },
  { id: 'of_aero', name: 'Aero-Rennanzug', short: 'Aero', desc: 'Enger Rennanzug mit Aero-Paneelen und Tempo-Pfeilen, glänzend', rarity: 'epic', price: 780, gloss: 0.32,
    k: { body: '#f4f6f8', panel: '#111418', pants: '#f4f6f8', helmet: '#f4f6f8', gloves: '#111418', trim: '#e8352b' }, cut: { fit: 'race', pantsStyle: 'slim', jacketStyle: 'shell' } },
  { id: 'of_carbon', name: 'Carbon-Tech', short: 'Carbon', desc: 'Kohlefaser-Optik mit leuchtend türkisen Linien', rarity: 'epic', price: 860, gloss: 0.36,
    k: { body: '#121216', panel: '#1d1d22', pants: '#121216', helmet: '#121216', gloves: '#121216', trim: '#22f0d8' }, cut: { fit: 'race', pantsStyle: 'slim' } },
  { id: 'of_stealth', name: 'Stealth Black', short: 'Stealth', desc: 'Komplett schwarz, Ton-in-Ton-Paneele, feine Reflexlinien. Nur im Tagesangebot.', rarity: 'legendary', price: 1500, rotation: true,
    k: { body: '#0d0e10', panel: '#1b1d22', pants: '#0d0e10', helmet: '#0d0e10', gloves: '#0d0e10', trim: '#6c7480' }, cut: { jacketStyle: 'shell' } },
  { id: 'of_guide', name: 'Bergführer-Jacke', short: 'Bergführer', desc: 'Belohnung für 8 Sterne: Rot-Schwarz mit Reflexstreifen, wie bei den Profis am Berg', rarity: 'epic', reward: true, stars: 8,
    k: { body: '#d92b2b', panel: '#15171b', pants: '#15171b', helmet: '#d92b2b', gloves: '#15171b', trim: '#c9d1d9' }, cut: { jacketStyle: 'shell', fit: 'free' } },
];

// head: Art der Kopfbedeckung; color: Grundfarbe (Farbe ohne Textur, z. B. in Tests)
export const SHOP_HATS = [
  { id: 'hat_bommel', name: 'Ringel-Bommelmütze', desc: 'Gestreifte Strickmütze mit dickem Bommel', rarity: 'common', price: 120, head: 'beanie', color: '#e8352b', pom: '#f4f6f8' },
  { id: 'hat_nordic', name: 'Norweger-Mütze', desc: 'Strickmütze mit Sternen- und Zackenmuster', rarity: 'rare', price: 260, head: 'beanie', color: '#1d3b6b', pom: '#f4f0e6' },
  { id: 'hat_racer', name: 'Renn-Helm', desc: 'Weißer Helm mit rotem Doppelstreifen und Nummer', rarity: 'rare', price: 300, head: 'helmet', color: '#f4f6f8' },
  { id: 'hat_flame', name: 'Flammen-Helm', desc: 'Freeride-Helm mit handgemalten Flammen', rarity: 'epic', price: 520, head: 'skate', color: '#111418' },
  { id: 'hat_carbon', name: 'Carbon-Helm', desc: 'Kohlefaser mit türkiser Kante, leicht und schnell', rarity: 'epic', price: 600, head: 'helmet', color: '#141418', gloss: true },
  { id: 'hat_gold', name: 'Gold-Helm', desc: 'Polierter Goldhelm. Nur im Tagesangebot.', rarity: 'legendary', price: 1200, rotation: true, head: 'helmet', color: '#d4af37', metal: true },
  { id: 'hat_edel', name: 'Edelweiß-Mütze', desc: 'Belohnung für 5 Sterne: Strickmütze mit Edelweiß', rarity: 'rare', reward: true, stars: 5, head: 'beanie', color: '#f4f0e6', pom: '#2f6b3a' },
];

// Brillengläser (look.lens): stops = Verlauf oben → unten, metal = Spiegel
export const SHOP_LENSES = [
  { id: 'ln_gold', name: 'Gold verspiegelt', desc: 'Warmer Goldspiegel, gut bei Sonne', rarity: 'common', price: 110, stops: ['#fff3b0', '#e8b923', '#7a5a10'] },
  { id: 'ln_rose', name: 'Rosé', desc: 'Kontrastglas in Rosé für flaches Licht', rarity: 'common', price: 120, stops: ['#ffd1e1', '#ff6fa3', '#8a1f4a'] },
  { id: 'ln_emerald', name: 'Smaragd', desc: 'Grün verspiegelt mit Blaustich', rarity: 'rare', price: 220, stops: ['#c8ffe8', '#19c27a', '#0b4f5f'] },
  { id: 'ln_ice', name: 'Eisblau', desc: 'Kühler Blauspiegel', rarity: 'rare', price: 240, stops: ['#ffffff', '#5fd0ff', '#1a3f8f'] },
  { id: 'ln_fire', name: 'Feuer', desc: 'Verlauf von Gelb über Rot zu Violett', rarity: 'epic', price: 420, stops: ['#ffe94d', '#ff4a12', '#5a1a8a'] },
  { id: 'ln_night', name: 'Nachtschwarz Chrom', desc: 'Tiefschwarzer Chrom mit violettem Schimmer. Nur im Tagesangebot.', rarity: 'legendary', price: 900, rotation: true, stops: ['#7b6bff', '#15121f', '#000000'] },
];

// Handschuhe (look.glove): Farbe und Stoff
export const SHOP_GLOVES = [
  { id: 'gl_leather', name: 'Lederhandschuhe', desc: 'Braunes Leder, eingefettet', rarity: 'common', price: 100, color: '#6b4426', rough: 0.45 },
  { id: 'gl_neon', name: 'Neon-Gelb', desc: 'Leuchtend gelb, im Nebel gut zu sehen', rarity: 'common', price: 110, color: '#e6ff1f', rough: 0.7 },
  { id: 'gl_race', name: 'Renn-Handschuhe', desc: 'Rot mit Schutzschale', rarity: 'rare', price: 220, color: '#e8352b', rough: 0.35, metal: 0.1 },
  { id: 'gl_camo', name: 'Tarn-Fäustlinge', desc: 'Schneegrau, dick gefüttert', rarity: 'rare', price: 200, color: '#8d98a5', rough: 0.9 },
  { id: 'gl_chrome', name: 'Chrom-Handschuhe', desc: 'Silbern glänzend. Nur im Tagesangebot.', rarity: 'legendary', price: 700, rotation: true, color: '#d8dde3', rough: 0.18, metal: 0.9 },
];

// Rucksäcke (look.packStyle, mit look.pack = 'pack')
export const SHOP_PACKS = [
  { id: 'pk_alpine', name: 'Alpin-Rucksack', desc: 'Rot mit grauen Gurten', rarity: 'common', price: 140, color: '#c9302c', accent: '#3b4452' },
  { id: 'pk_retro', name: 'Retro-Rucksack', desc: 'Türkis mit gelber Klappe', rarity: 'rare', price: 240, color: '#14b8a6', accent: '#ffe94d' },
  { id: 'pk_tech', name: 'Carbon-Rucksack', desc: 'Schwarz mit türkiser Kante', rarity: 'epic', price: 460, color: '#141418', accent: '#22f0d8' },
  { id: 'pk_gold', name: 'Expeditions-Rucksack Gold', desc: 'Goldene Hülle, schwarze Gurte. Nur im Tagesangebot.', rarity: 'legendary', price: 950, rotation: true, color: '#c9a032', accent: '#111418' },
];

export const shopOutfitById = (id) => SHOP_OUTFITS.find((o) => o.id === id) || null;
export const hatById = (id) => SHOP_HATS.find((o) => o.id === id) || null;
export const lensById = (id) => SHOP_LENSES.find((o) => o.id === id) || null;
export const gloveById = (id) => SHOP_GLOVES.find((o) => o.id === id) || null;
export const packById = (id) => SHOP_PACKS.find((o) => o.id === id) || null;
export const isShopOutfit = (id) => !!shopOutfitById(id);

// Optik ergänzen: Shop-Outfit (Farben + Schnitt), Helm/Mütze, Handschuhe, Rucksack.
// eff: bereits berechnete Optik (z. B. mit Sponsor-Outfit); look: gespeicherte Auswahl
export function applyShopLook(look, eff) {
  let out = eff;
  const o = shopOutfitById(look.outfit);
  if (o) {
    out = { ...out, ...o.cut, jacket: o.k.body, pants: o.k.pants, helmet: o.k.helmet, gloves: o.k.gloves, accent: o.k.panel, pattern: 'sponsor', trim: o.k.trim, sponsorOutfit: o.id };
  }
  const hat = hatById(look.hat);
  if (hat) out = { ...out, head: hat.head, helmet: hat.color, hatId: hat.id, hatPom: hat.pom || null };
  const gl = gloveById(look.glove);
  if (gl) out = { ...out, gloves: gl.color, gloveRough: gl.rough, gloveMetal: gl.metal || 0 };
  const pk = look.pack === 'pack' ? packById(look.packStyle) : null;
  if (pk) out = { ...out, packColor: pk.color, packAccent: pk.accent };
  return out;
}

export function shopOutfitGloss(id) {
  return shopOutfitById(id)?.gloss ?? null;
}

// ---------- Malwerkzeug ----------
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function texture(c, repeatX = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeatX !== 1) { t.wrapS = THREE.RepeatWrapping; t.repeat.set(repeatX, 1); }
  return t;
}
function cached(key, make) {
  if (!hasDom) return null;
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function lin(g, stops, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
}
function word(g, str, x, y, maxW, size, fill, stroke = null, rot = 0) {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.font = `italic 900 ${size}px "Arial Black", Impact, Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(str).width;
  if (m > maxW) g.scale(maxW / m, 1);
  if (stroke) { g.lineWidth = size * 0.16; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(str, 0, 0); }
  if (fill) { g.fillStyle = fill; g.fillText(str, 0, 0); }
  g.restore();
}
// Tarnflecken (horizontal kachelbar: über den Rand doppelt gemalt)
function camo(g, W, H, cols, seed, scale = 1) {
  const r = rng(seed);
  for (let i = 0; i < 90; i++) {
    const cx = r() * W, cy = r() * H, rad = (0.03 + r() * 0.06) * W * scale;
    g.fillStyle = cols[i % cols.length];
    for (const off of [-W, 0, W]) {
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * TAU, rr = rad * (0.6 + 0.5 * Math.sin(k * 2.3 + i));
        g[k ? 'lineTo' : 'moveTo'](cx + off + Math.cos(a) * rr * 1.6, cy + Math.sin(a) * rr);
      }
      g.fill();
    }
  }
}
// Karomuster (Flanell): Grund, dunkle breite Balken, feine helle Linien, Stoffstruktur
function plaid(g, W, H, base, dark, line, cell) {
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.55; g.fillStyle = dark;
  for (let x = 0; x < W; x += cell) g.fillRect(x, 0, cell * 0.45, H);
  for (let y = 0; y < H; y += cell) g.fillRect(0, y, W, cell * 0.45);
  g.globalAlpha = 0.6; g.fillStyle = line;
  for (let x = cell * 0.72; x < W; x += cell) g.fillRect(x, 0, Math.max(1, cell * 0.05), H);
  for (let y = cell * 0.72; y < H; y += cell) g.fillRect(0, y, W, Math.max(1, cell * 0.05));
  g.globalAlpha = 0.08; g.fillStyle = '#000';
  for (let y = 0; y < H; y += 2) g.fillRect(0, y, W, 1);
  g.globalAlpha = 1;
}
// Verklebte Naht: helles Band mit dunklen Rändern
function tape(g, pts, wd, col) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = wd * 1.6;
  g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke();
  g.strokeStyle = col; g.lineWidth = wd;
  g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke();
}
// Reflexstreifen: silbern mit feinem Glanz
function reflect(g, x, y, w, h, col = '#c9d1d9') {
  g.fillStyle = col; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x, y, w, h * 0.3);
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x, y + h * 0.85, w, h * 0.15);
}
// Nähte/Reißverschlüsse der Jackenart
function applySeams(g, S, style) {
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let py = 0; py < S; py++) {
    const v = 1 - (py + 0.5) / S;
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const k = seams(style, u, v, Math.sin(u * TAU));
      if (k === 1) continue;
      const i = (py * S + px) * 4;
      const lo = k < 0.3 ? 22 : 0;
      d[i] = lo + d[i] * k; d[i + 1] = lo + d[i + 1] * k; d[i + 2] = lo + d[i + 2] * k;
    }
  }
  g.putImageData(img, 0, 0);
}
// Stoffgrund je Outfit (alle Teile gleich, damit Jacke, Ärmel und Hose zusammenpassen)
function fabric(o, g, W, H, part) {
  const k = o.k;
  const main = part === 'leg' ? k.pants : k.body;
  g.fillStyle = main; g.fillRect(0, 0, W, H);
  switch (o.id) {
    case 'of_camo': camo(g, W, H, part === 'leg' ? ['#8d98a5', '#e4e8ed', '#6f7a87', '#d3d9e0'] : ['#b9c2cc', '#8d98a5', '#d3d9e0', '#6f7a87'], part === 'leg' ? 11 : 7, part === 'sleeve' ? 2 : 1); break;
    case 'of_flannel': if (part !== 'leg') plaid(g, W, H, k.body, '#141416', '#e9d7b0', part === 'jacket' ? 40 : 32); break;
    case 'of_neon': if (part !== 'leg') { g.fillStyle = lin(g, [[0, '#ffe94d'], [0.45, '#ff8a1f'], [1, '#ff2f8d']], 0, 0, 0, H); g.fillRect(0, 0, W, H); } break;
    case 'of_carbon': carbon(g, 0, 0, W, H, part === 'jacket' ? 8 : 6, '#0c0c0f', '#1e1e24'); break;
    case 'of_stealth': {
      g.globalAlpha = 0.5;
      const r = rng(5);
      for (let i = 0; i < 1400; i++) { g.fillStyle = r() < 0.5 ? '#16181c' : '#08090a'; g.fillRect(r() * W, r() * H, 2, 2); }
      g.globalAlpha = 1;
      break;
    }
    case 'of_puffer': if (part !== 'leg') { g.fillStyle = lin(g, [[0, '#ff7f2a'], [1, '#e8560a']], 0, 0, 0, H); g.fillRect(0, 0, W, H); } break;
    default: break;
  }
}

// Jacke: u rundherum ab vorne (0.25 links, 0.5 hinten, 0.75 rechts), v vom Saum (hemY) bis zum Kragen (0.565)
export function shopJacketTexture(id, style, hemY) {
  const o = shopOutfitById(id);
  if (!o) return null;
  return cached(`j|${id}|${style}|${hemY.toFixed(3)}`, () => {
    const S = 512, HM = 0.565 - hemY;
    const vy = (y) => (y - hemY) / HM;
    const py = (y) => (1 - vy(y)) * S;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const k = o.k;
    fabric(o, g, S, S, 'jacket');
    const yokeY = py(0.43);
    switch (o.id) {
      case 'of_freeride': {
        g.fillStyle = k.panel; g.fillRect(0, 0, S, yokeY);
        const tw = S * 0.012;
        tape(g, [[0, yokeY], [S, yokeY]], tw, k.trim);
        for (const u of [0.25, 0.75]) tape(g, [[u * S, yokeY], [u * S, S]], tw, k.trim);
        // Brust-Lüftung (Pit-Zip) und Taschen-Klappen
        for (const u of [0.12, 0.88]) tape(g, [[u * S - S * 0.04, py(0.25)], [u * S + S * 0.04, py(0.25)]], tw * 0.8, k.trim);
        g.fillStyle = k.trim; word(g, 'FREERIDE', S * 0.5, py(0.3), S * 0.26, S * 0.06, k.trim);
        break;
      }
      case 'of_camo': {
        g.fillStyle = 'rgba(95,107,120,0.9)'; g.fillRect(0, py(hemY + 0.05), S, S);
        word(g, 'WHITEOUT', S * 0.5, py(0.3), S * 0.24, S * 0.05, '#5f6b78');
        break;
      }
      case 'of_flannel': {
        // Kragen mit Flanellfutter (hell), Brusttaschen mit Knopf
        g.fillStyle = k.trim; g.fillRect(0, 0, S, py(0.53));
        for (const u of [0.1, 0.9]) {
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(u * S - S * 0.04, py(0.38), S * 0.08, S * 0.12);
          g.fillStyle = '#1a1a1d'; g.beginPath(); g.arc(u * S, py(0.37), S * 0.008, 0, TAU); g.fill();
        }
        break;
      }
      case 'of_neon': {
        g.fillStyle = 'rgba(42,21,80,0.9)'; g.fillRect(0, py(hemY + 0.04), S, S);
        g.strokeStyle = '#ffffff'; g.lineWidth = S * 0.006;
        for (const d of [0, 0.02]) { g.beginPath(); for (let i = 0; i <= 64; i++) { const u = i / 64; g.lineTo(u * S, py(0.15 + d + 0.08 * Math.cos(u * TAU))); } g.stroke(); }
        word(g, 'NEON', S * 0.5, py(0.3), S * 0.2, S * 0.08, '#ffffff', '#2a1550');
        break;
      }
      case 'of_retro': {
        // breite Diagonalbänder rundherum (vorne hoch, hinten tief)
        const band = (y0, th, col) => {
          g.fillStyle = col; g.beginPath();
          for (let i = 0; i <= 64; i++) { const u = i / 64; g.lineTo(u * S, py(y0 + 0.11 * Math.sin(u * TAU))); }
          for (let i = 64; i >= 0; i--) { const u = i / 64; g.lineTo(u * S, py(y0 - th + 0.11 * Math.sin(u * TAU))); }
          g.fill();
        };
        band(0.33, 0.06, '#ff3bd4'); band(0.26, 0.035, '#ffe94d'); band(0.21, 0.02, '#7b5cff');
        g.fillStyle = '#ffe94d'; g.fillRect(0, 0, S, py(0.52));
        word(g, 'POWDER 86', S * 0.5, py(0.08), S * 0.3, S * 0.06, '#ffffff', '#7b5cff');
        break;
      }
      case 'of_puffer': {
        g.fillStyle = k.panel; g.fillRect(0, 0, S, py(0.38));
        g.fillStyle = k.trim; g.fillRect(0, py(0.38), S, S * 0.008);
        for (const u of [0.25, 0.75]) { g.fillStyle = k.panel; g.fillRect((u - 0.03) * S, py(0.38), S * 0.06, S); }
        word(g, '8000', S * 0.5, py(0.25), S * 0.18, S * 0.07, k.panel);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, 0, S, S * 0.05);
        break;
      }
      case 'of_aero': {
        // Aero-Paneele: schwarze geschwungene Flächen an den Seiten, rote Pfeile vorne, Schulter rot
        for (const u of [0.25, 0.75]) {
          g.fillStyle = k.panel;
          g.beginPath();
          g.moveTo((u - 0.03) * S, 0);
          g.bezierCurveTo((u - 0.12) * S, S * 0.35, (u - 0.02) * S, S * 0.7, (u - 0.09) * S, S);
          g.lineTo((u + 0.09) * S, S);
          g.bezierCurveTo((u + 0.02) * S, S * 0.7, (u + 0.12) * S, S * 0.35, (u + 0.03) * S, 0);
          g.fill();
          g.strokeStyle = k.trim; g.lineWidth = S * 0.007;
          g.beginPath(); g.moveTo((u - 0.05) * S, 0); g.bezierCurveTo((u - 0.14) * S, S * 0.35, (u - 0.04) * S, S * 0.7, (u - 0.11) * S, S); g.stroke();
        }
        g.fillStyle = k.trim; g.fillRect(0, 0, S, yokeY * 0.65);
        g.fillStyle = k.panel; g.fillRect(0, yokeY * 0.65, S, S * 0.012);
        // Tempo-Pfeile vorne (über die Naht bei u = 0)
        g.fillStyle = k.trim;
        for (let i = 0; i < 3; i++) for (const off of [0, S]) {
          const y = py(0.2 - i * 0.07);
          g.beginPath(); g.moveTo(off - S * 0.07, y + S * 0.05); g.lineTo(off, y); g.lineTo(off + S * 0.07, y + S * 0.05); g.lineTo(off + S * 0.07, y + S * 0.08); g.lineTo(off, y + S * 0.03); g.lineTo(off - S * 0.07, y + S * 0.08); g.fill();
        }
        word(g, 'AERO', S * 0.5, py(0.28), S * 0.22, S * 0.1, k.panel);
        word(g, '27', S * 0.5, py(0.12), S * 0.1, S * 0.09, k.trim, k.panel);
        break;
      }
      case 'of_carbon': {
        g.strokeStyle = k.trim; g.lineWidth = S * 0.006; g.shadowColor = k.trim; g.shadowBlur = 6;
        for (const u of [0.25, 0.75]) { g.beginPath(); g.moveTo((u - 0.06) * S, 0); g.lineTo((u - 0.02) * S, S * 0.5); g.lineTo((u - 0.06) * S, S); g.stroke(); g.beginPath(); g.moveTo((u + 0.06) * S, 0); g.lineTo((u + 0.02) * S, S * 0.5); g.lineTo((u + 0.06) * S, S); g.stroke(); }
        g.beginPath(); g.moveTo(0, yokeY); g.lineTo(S, yokeY); g.stroke();
        g.shadowBlur = 0;
        word(g, 'CARBON', S * 0.5, py(0.3), S * 0.24, S * 0.06, k.trim);
        g.fillStyle = lin(g, [[0, 'rgba(255,255,255,0.1)'], [0.4, 'rgba(255,255,255,0)']], 0, 0, 0, S); g.fillRect(0, 0, S, S);
        break;
      }
      case 'of_stealth': {
        g.fillStyle = k.panel; g.fillRect(0, 0, S, yokeY);
        for (const u of [0.25, 0.75]) { g.fillStyle = k.panel; g.fillRect((u - 0.05) * S, yokeY, S * 0.1, S); }
        g.fillStyle = k.trim;
        g.fillRect(0, yokeY, S, S * 0.003);
        for (const u of [0.25, 0.75]) { g.fillRect((u - 0.05) * S, yokeY, S * 0.003, S); g.fillRect((u + 0.047) * S, yokeY, S * 0.003, S); }
        word(g, 'STEALTH', S * 0.5, py(0.33), S * 0.2, S * 0.04, '#24272d');
        break;
      }
      case 'of_guide': {
        // oben rot, unten schwarz, Reflexstreifen über Brust und Rücken
        g.fillStyle = k.panel; g.fillRect(0, py(0.05), S, S);
        reflect(g, 0, py(0.16), S, S * 0.025, k.trim);
        reflect(g, 0, py(0.05) - S * 0.012, S, S * 0.012, k.trim);
        word(g, 'BERGFÜHRER', S * 0.5, py(0.29), S * 0.32, S * 0.06, '#ffffff', '#15171b');
        // Bergsymbol auf der Brust
        for (const off of [S * 0.9]) {
          g.fillStyle = '#ffffff';
          g.beginPath(); g.moveTo(off - S * 0.03, py(0.3)); g.lineTo(off, py(0.35)); g.lineTo(off + S * 0.015, py(0.325)); g.lineTo(off + S * 0.03, py(0.3)); g.fill();
        }
        break;
      }
      default: break;
    }
    applySeams(g, S, style);
    return texture(c);
  });
}

// Ärmel: side 1 = links (Außenseite u = 0.25), -1 = rechts (u = 0.75); v vom Bündchen zur Schulter
export function shopSleeveTexture(id, side) {
  const o = shopOutfitById(id);
  if (!o) return null;
  return cached(`s|${id}|${side}`, () => {
    const W = 256, H = 256, LEN = 0.617, Y0 = -0.545;
    const vy = (y) => (y - Y0) / LEN;
    const py = (y) => (1 - vy(y)) * H;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    const k = o.k;
    fabric(o, g, W, H, 'sleeve');
    const u = side > 0 ? 0.25 : 0.75;
    const sh = py(0), cuff = py(-0.49);
    switch (o.id) {
      case 'of_freeride': g.fillStyle = k.panel; g.fillRect(0, 0, W, sh); tape(g, [[0, sh], [W, sh]], W * 0.02, k.trim); tape(g, [[u * W, sh], [u * W, H]], W * 0.02, k.trim); break;
      case 'of_camo': g.fillStyle = '#5f6b78'; g.fillRect(0, cuff, W, H - cuff); break;
      case 'of_flannel': g.fillStyle = '#1a1a1d'; g.fillRect(0, cuff, W, H - cuff); break;
      case 'of_neon': g.fillStyle = '#2a1550'; g.fillRect(0, cuff, W, H - cuff); g.fillStyle = '#ffffff'; g.fillRect((u - 0.01) * W, sh, W * 0.02, cuff - sh); break;
      case 'of_retro': g.fillStyle = '#ffe94d'; g.fillRect(0, 0, W, sh); g.fillStyle = '#ff3bd4'; g.fillRect(0, py(-0.3), W, H * 0.08); g.fillStyle = '#7b5cff'; g.fillRect(0, py(-0.36), W, H * 0.03); break;
      case 'of_puffer': g.fillStyle = k.panel; g.fillRect(0, 0, W, py(-0.12)); g.fillStyle = k.trim; g.fillRect(0, py(-0.12), W, H * 0.012); g.fillStyle = k.panel; g.fillRect(0, cuff, W, H - cuff); break;
      case 'of_aero': {
        g.fillStyle = k.trim; g.fillRect(0, 0, W, sh + H * 0.05);
        g.fillStyle = k.panel;
        g.beginPath(); g.moveTo((u - 0.06) * W, sh); g.lineTo((u + 0.06) * W, sh); g.lineTo((u + 0.12) * W, H); g.lineTo((u - 0.12) * W, H); g.fill();
        g.fillStyle = k.panel; g.fillRect(0, cuff, W, H - cuff);
        break;
      }
      case 'of_carbon': g.strokeStyle = k.trim; g.lineWidth = W * 0.012; g.shadowColor = k.trim; g.shadowBlur = 5; g.beginPath(); g.moveTo(u * W, sh); g.lineTo(u * W, cuff); g.stroke(); g.shadowBlur = 0; break;
      case 'of_stealth': g.fillStyle = k.panel; g.fillRect(0, 0, W, sh); g.fillStyle = k.trim; g.fillRect((u - 0.004) * W, sh, W * 0.008, cuff - sh); g.fillRect(0, cuff, W, H * 0.006); break;
      case 'of_guide': g.fillStyle = k.panel; g.fillRect(0, py(-0.3), W, H); reflect(g, 0, py(-0.18), W, H * 0.04, k.trim); reflect(g, 0, py(-0.38), W, H * 0.03, k.trim); break;
      default: break;
    }
    return texture(c);
  });
}

// Hosenbein: v von unten (shinBot) bis zum Bund, Außenseite u = 0.25 / 0.75, vorne u ≈ 0.1
export function shopLegTexture(id, shinBot, logo) {
  const o = shopOutfitById(id);
  if (!o) return null;
  return cached(`l|${id}|${shinBot.toFixed(3)}|${logo ? 1 : 0}`, () => {
    const W = 256, H = 512, LEN = 0.06 - shinBot;
    const vy = (y) => (y - shinBot) / LEN;
    const py = (y) => (1 - vy(y)) * H;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    const k = o.k;
    fabric(o, g, W, H, 'leg');
    const knee = py(-0.47);
    switch (o.id) {
      case 'of_freeride': {
        // Kniepolster und verklebte Seitennähte
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, knee - H * 0.06, W * 0.22, H * 0.12); g.fillRect(W * 0.95, knee - H * 0.06, W * 0.05, H * 0.12);
        for (const u of [0.25, 0.75]) tape(g, [[u * W, 0], [u * W, H]], W * 0.02, k.trim);
        break;
      }
      case 'of_flannel': for (const u of [0.25, 0.75]) { g.fillStyle = '#c0a060'; g.fillRect((u - 0.004) * W, 0, W * 0.008, H); } break;
      case 'of_neon': for (const u of [0.25, 0.75]) { g.fillStyle = lin(g, [[0, '#ffe94d'], [1, '#ff2f8d']], 0, 0, 0, H); g.fillRect((u - 0.03) * W, 0, W * 0.06, H); } break;
      case 'of_retro': g.fillStyle = '#ff3bd4'; g.fillRect(0, H * 0.82, W, H * 0.06); g.fillStyle = '#ffe94d'; g.fillRect(0, H * 0.9, W, H * 0.03); g.fillStyle = '#7b5cff'; g.fillRect(0, H * 0.95, W, H * 0.015); break;
      case 'of_puffer': for (const u of [0.25, 0.75]) { g.fillStyle = k.trim; g.fillRect((u - 0.008) * W, 0, W * 0.016, H); } break;
      case 'of_aero': {
        for (const u of [0.25, 0.75]) {
          g.fillStyle = k.panel;
          g.beginPath(); g.moveTo((u - 0.04) * W, 0); g.bezierCurveTo((u - 0.14) * W, H * 0.4, (u + 0.02) * W, H * 0.7, (u - 0.1) * W, H); g.lineTo((u + 0.1) * W, H); g.bezierCurveTo((u + 0.02) * W, H * 0.7, (u + 0.14) * W, H * 0.4, (u + 0.04) * W, 0); g.fill();
        }
        g.fillStyle = k.trim; g.fillRect(0, knee - H * 0.015, W, H * 0.03);
        break;
      }
      case 'of_carbon': for (const u of [0.25, 0.75]) { g.strokeStyle = k.trim; g.lineWidth = W * 0.01; g.shadowColor = k.trim; g.shadowBlur = 5; g.beginPath(); g.moveTo(u * W, 0); g.lineTo(u * W, H); g.stroke(); g.shadowBlur = 0; } break;
      case 'of_stealth': for (const u of [0.25, 0.75]) { g.fillStyle = k.panel; g.fillRect((u - 0.05) * W, 0, W * 0.1, H); g.fillStyle = k.trim; g.fillRect((u - 0.002) * W, 0, W * 0.004, H); } break;
      case 'of_guide': reflect(g, 0, H * 0.84, W, H * 0.025, k.trim); for (const u of [0.25, 0.75]) { g.fillStyle = '#d92b2b'; g.fillRect((u - 0.02) * W, 0, W * 0.04, H * 0.84); } break;
      default: break;
    }
    // Bündchen unten
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, H * 0.965, W, H * 0.035);
    if (logo && o.id === 'of_aero') word(g, 'AERO', W * 0.13, py(-0.3), W * 0.2, H * 0.03, k.panel, null, -Math.PI / 2);
    return texture(c);
  });
}

// ---------- Helme und Mützen ----------
// Helmschale: u = 0 hinten, 0.5 vorne, 0.75 links; v = 1 oben (Canvas y = 0) … 0 am Rand
function paintHelmet(h, g, W, H) {
  switch (h.id) {
    case 'hat_racer': {
      g.fillStyle = h.color; g.fillRect(0, 0, W, H);
      for (const d of [-0.035, 0.035]) { g.fillStyle = '#e8352b'; g.fillRect(W * (0.5 + d - 0.012), 0, W * 0.024, H * 0.85); g.fillRect(W * (d < 0 ? 0 : 1 - 0.024), 0, W * 0.024, H * 0.4); }
      g.fillStyle = '#111418'; g.fillRect(0, H * 0.88, W, H * 0.12);
      for (const u of [0.25, 0.75]) word(g, '27', u * W, H * 0.45, W * 0.08, H * 0.26, '#111418');
      break;
    }
    case 'hat_flame': {
      g.fillStyle = h.color; g.fillRect(0, 0, W, H);
      // Flammen züngeln vom Rand nach oben (vorne höher)
      for (let layer = 0; layer < 3; layer++) {
        g.fillStyle = ['#e8352b', '#ff8a00', '#ffd400'][layer];
        g.beginPath(); g.moveTo(0, H);
        const n = 18;
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          const front = 0.5 + 0.5 * Math.cos((u - 0.5) * TAU);
          const top = H * (0.75 - front * 0.45 + layer * 0.12);
          g.quadraticCurveTo((u - 0.5 / n) * W, top + H * 0.2, u * W, top + (i % 2 ? H * 0.12 : 0));
        }
        g.lineTo(W, H); g.fill();
      }
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1; g.strokeRect(0, H * 0.94, W, 1);
      break;
    }
    case 'hat_carbon': {
      carbon(g, 0, 0, W, H, 8, '#0c0c0f', '#1e1e24');
      g.fillStyle = '#22f0d8'; g.fillRect(0, H * 0.9, W, H * 0.04);
      g.fillRect(W * 0.495, 0, W * 0.01, H * 0.9);
      g.fillStyle = lin(g, [[0, 'rgba(255,255,255,0.18)'], [0.5, 'rgba(255,255,255,0)']], 0, 0, 0, H); g.fillRect(0, 0, W, H);
      break;
    }
    case 'hat_gold': {
      g.fillStyle = lin(g, [[0, '#fff0a8'], [0.35, '#d4af37'], [0.7, '#a8780a'], [1, '#ffe27a']], 0, 0, W * 0.3, H); g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(90,60,0,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(W * 0.5, 0); g.lineTo(W * 0.5, H); g.stroke();
      break;
    }
    default: g.fillStyle = h.color; g.fillRect(0, 0, W, H);
  }
}
// Strickmütze (Kappe): u rundherum, v = 1 oben
function paintKnit(h, g, W, H, cuff) {
  g.fillStyle = h.color; g.fillRect(0, 0, W, H);
  if (h.id === 'hat_bommel') {
    const n = cuff ? 2 : 6;
    for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#f4f6f8' : '#1a5fd0'; g.fillRect(0, (i + 0.5) * H / n - H / n * 0.25, W, H / n * 0.5); }
  } else if (h.id === 'hat_nordic') {
    const y0 = cuff ? H * 0.5 : H * 0.62;
    g.fillStyle = '#f4f0e6';
    // Zackenband und Sterne
    const n = 24;
    g.beginPath(); g.moveTo(0, y0 + H * 0.1);
    for (let i = 0; i <= n; i++) g.lineTo((i / n) * W, y0 + (i % 2 ? -H * 0.06 : H * 0.06));
    g.lineTo(W, y0 + H * 0.1); g.closePath(); g.fill();
    if (!cuff) for (let i = 0; i < 8; i++) {
      const x = (i + 0.5) / 8 * W, y = H * 0.35, s = H * 0.1;
      for (let a = 0; a < 4; a++) { g.save(); g.translate(x, y); g.rotate(a * Math.PI / 4); g.fillRect(-s * 0.12, -s, s * 0.24, s * 2); g.restore(); }
    }
    g.fillStyle = '#c9302c'; g.fillRect(0, cuff ? H * 0.12 : H * 0.85, W, H * 0.05);
  } else if (h.id === 'hat_edel') {
    g.fillStyle = '#2f6b3a'; g.fillRect(0, cuff ? 0 : H * 0.88, W, cuff ? H * 0.12 : H * 0.12);
    if (cuff) for (const u of [0.5, 0]) {
      const x = u * W + (u === 0 ? 0 : 0), y = H * 0.55;
      for (const off of [0, W]) {
        g.fillStyle = '#ffffff';
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; g.beginPath(); g.ellipse(x + off + Math.cos(a) * H * 0.18, y + Math.sin(a) * H * 0.18, H * 0.16, H * 0.06, a, 0, TAU); g.fill(); }
        g.fillStyle = '#ffd84d'; g.beginPath(); g.arc(x + off, y, H * 0.08, 0, TAU); g.fill();
      }
    }
  }
  // Strickstruktur
  g.globalAlpha = 0.12; g.fillStyle = '#000';
  for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1, H);
  g.globalAlpha = 1;
}
export function hatHelmetTexture(id) {
  const h = hatById(id);
  if (!h || h.head === 'beanie') return null;
  return cached(`hh|${id}`, () => { const c = canvas(512, 256); paintHelmet(h, c.getContext('2d'), 512, 256); return texture(c); });
}
export function hatCapTexture(id) {
  const h = hatById(id);
  if (!h || h.head !== 'beanie') return null;
  return cached(`hc|${id}`, () => { const c = canvas(256, 128); paintKnit(h, c.getContext('2d'), 256, 128, false); return texture(c); });
}
export function hatCuffTexture(id) {
  const h = hatById(id);
  if (!h || h.head !== 'beanie') return null;
  return cached(`hu|${id}`, () => { const c = canvas(512, 64); paintKnit(h, c.getContext('2d'), 512, 64, true); return texture(c); });
}
// Material-Feinheiten des Helms (Gold glänzt metallisch, Carbon lackiert)
export function hatSurface(id) {
  const h = hatById(id);
  if (!h) return null;
  if (h.metal) return { rough: 0.16, metal: 1, env: 1.6 };
  if (h.gloss) return { rough: 0.15, metal: 0.1, env: 1.2 };
  return null;
}

// ---------- Brillengläser ----------
const lensTex = new Map();
export function shopLensMaterial(id, envMap) {
  const l = lensById(id);
  if (!l) return null;
  let t = null;
  if (hasDom) {
    if (!lensTex.has(id)) {
      const c = canvas(4, 64);
      const g = c.getContext('2d');
      g.fillStyle = lin(g, [[0, l.stops[0]], [0.48, l.stops[1]], [0.55, l.stops[1]], [1, l.stops[2]]], 0, 0, 0, 64);
      g.fillRect(0, 0, 4, 64);
      lensTex.set(id, texture(c));
    }
    t = lensTex.get(id);
  }
  return new THREE.MeshStandardMaterial({ color: t ? '#ffffff' : l.stops[1], map: t, roughness: 0.05, metalness: 0.85, envMap: envMap || null, envMapIntensity: 1.6 });
}

// ---------- Vorschaubilder für Karten (Data-URL) ----------
const chipCache = new Map();
function chip(key, draw) {
  if (!hasDom) return '';
  if (chipCache.has(key)) return chipCache.get(key);
  const c = canvas(96, 96);
  draw(c.getContext('2d'));
  const url = c.toDataURL();
  chipCache.set(key, url);
  return url;
}
const JACKET_PATH = [[30, 12], [66, 12], [90, 30], [82, 52], [72, 46], [72, 88], [24, 88], [24, 46], [14, 52], [6, 30]];
export function shopOutfitChipUrl(id) {
  const o = shopOutfitById(id);
  if (!o) return '';
  return chip(`o|${id}`, (g) => {
    const tex = hasDom ? shopJacketTexture(id, o.cut.jacketStyle || 'shell', -0.19) : null;
    g.save();
    g.beginPath(); JACKET_PATH.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.clip();
    g.fillStyle = o.k.body; g.fillRect(0, 0, 96, 96);
    // Vorderseite aus der Jackentextur (u um 0 herum)
    if (tex) { const img = tex.image; g.drawImage(img, img.width * 0.75, 0, img.width * 0.25, img.height, 0, 6, 48, 86); g.drawImage(img, 0, 0, img.width * 0.25, img.height, 48, 6, 48, 86); }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2;
    g.beginPath(); JACKET_PATH.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.stroke();
  });
}
export function hatChipUrl(id) {
  const h = hatById(id);
  if (!h) return '';
  return chip(`h|${id}`, (g) => {
    const tex = hasDom ? (h.head === 'beanie' ? hatCapTexture(id) : hatHelmetTexture(id)) : null;
    g.save();
    g.beginPath();
    if (h.head === 'beanie') { g.moveTo(14, 74); g.bezierCurveTo(14, 10, 82, 10, 82, 74); } else { g.moveTo(10, 70); g.bezierCurveTo(10, 8, 86, 8, 86, 70); }
    g.closePath(); g.clip();
    g.fillStyle = h.color; g.fillRect(0, 0, 96, 96);
    if (tex) g.drawImage(tex.image, tex.image.width * 0.25, 0, tex.image.width * 0.5, tex.image.height, 0, 8, 96, 70);
    g.restore();
    if (h.head === 'beanie') {
      const cu = hatCuffTexture(id);
      g.fillStyle = h.color; g.fillRect(12, 62, 72, 16);
      if (cu) g.drawImage(cu.image, cu.image.width * 0.3, 0, cu.image.width * 0.4, cu.image.height, 12, 62, 72, 16);
      g.fillStyle = h.pom || '#fff'; g.beginPath(); g.arc(48, 16, 11, 0, TAU); g.fill();
    } else {
      g.fillStyle = '#14171c'; g.fillRect(10, 66, 76, 6);
    }
  });
}
export function lensChipUrl(id) {
  const l = lensById(id);
  if (!l) return '';
  return chip(`l|${id}`, (g) => {
    g.fillStyle = '#14171c';
    g.beginPath(); g.roundRect(6, 26, 84, 44, 20); g.fill();
    g.fillStyle = lin(g, [[0, l.stops[0]], [0.5, l.stops[1]], [1, l.stops[2]]], 0, 30, 0, 66);
    g.beginPath(); g.roundRect(11, 31, 74, 34, 16); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath(); g.moveTo(20, 34); g.lineTo(40, 34); g.lineTo(28, 62); g.lineTo(16, 62); g.fill();
    g.fillStyle = '#2a2f37'; g.fillRect(0, 42, 6, 10); g.fillRect(90, 42, 6, 10);
  });
}
export function gloveChipUrl(id) {
  const gl = gloveById(id);
  if (!gl) return '';
  return chip(`g|${id}`, (g) => {
    const grad = lin(g, [[0, gl.metal ? '#ffffff' : gl.color], [0.5, gl.color], [1, '#000000']], 20, 10, 80, 90);
    g.fillStyle = gl.metal ? grad : gl.color;
    g.beginPath(); g.roundRect(26, 20, 44, 50, 14); g.fill();
    for (let i = 0; i < 4; i++) { g.beginPath(); g.roundRect(28 + i * 10.5, 8 + (i === 0 || i === 3 ? 6 : 0), 9, 26, 4.5); g.fill(); }
    g.beginPath(); g.ellipse(22, 46, 7, 14, -0.5, 0, TAU); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(26, 66, 44, 20);
    g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(30, 24, 12, 30);
  });
}
export function packChipUrl(id) {
  const p = packById(id);
  if (!p) return '';
  return chip(`p|${id}`, (g) => {
    g.fillStyle = p.color; g.beginPath(); g.roundRect(22, 12, 52, 74, 14); g.fill();
    g.fillStyle = p.accent; g.beginPath(); g.roundRect(22, 12, 52, 26, [14, 14, 4, 4]); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.roundRect(30, 48, 36, 28, 6); g.fill();
    g.fillStyle = p.accent; g.fillRect(34, 36, 28, 4);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(26, 16, 8, 64);
  });
}
