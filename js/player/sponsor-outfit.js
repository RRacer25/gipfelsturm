// Sponsor-Kleidung: Team- und Pro-Outfits der erfundenen Sponsoren als Canvas-Texturen auf den vorhandenen
// Kleidungsteilen (UV-Flächen der Stoffröhren). Logo auf der Brust, großer Schriftzug auf dem Rücken,
// Name am Ärmel, Streifen und Logo an der Hose, Logo auf Helm bzw. Mütze, Name auf dem Brillenband.
// Alle Texturen werden einmal gemalt und zwischengespeichert (max. 512 px), damit das iPad nicht leidet.

import * as THREE from 'three';
import { outfitById, sponsorById, drawEmblem, drawWordmark, pattern, GOLD } from '../game/sponsors.js';
import { seams } from './cloth.js';

const hasDom = typeof document !== 'undefined';
const cache = new Map();

// { sp, pro } für eine Outfit-ID oder null (eigene Kleidung)
export function outfitInfo(id) {
  const o = id && id !== 'none' ? outfitById(id) : null;
  const sp = o && sponsorById(o.sponsor);
  return sp ? { sp, pro: o.pro, id: o.id } : null;
}

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
function mix(a, b, k) {
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  const f = (s) => Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k);
  return `#${((1 << 24) | (f(16) << 16) | (f(8) << 8) | f(0)).toString(16).slice(1)}`;
}

// Farbschema eines Outfits
export function outfitColors(info) {
  const c = info.sp.colors;
  if (info.pro) {
    const body = mix(c.dark, '#000000', 0.25);
    return { body, panel: mix(c.dark, c.main, 0.28), pants: mix(c.dark, '#000000', 0.45), helmet: body, trim: GOLD, line: GOLD, text: GOLD, text2: '#ffffff', stroke: '#000000', gloves: '#111317', cuff: GOLD, strap: '#0b0c0f' };
  }
  const lightMain = lum(c.main) > 0.62;
  return {
    body: c.main, panel: c.dark, pants: c.dark, helmet: c.main, trim: c.accent, line: c.accent,
    text: lightMain ? c.dark : c.light, text2: c.accent, stroke: lightMain ? null : c.dark, gloves: c.dark, cuff: c.dark, strap: c.dark,
  };
}

// Farben, die das Outfit in der Optik ersetzt (Gesicht, Haare, Schnitt und Brillenglas bleiben)
export function applyOutfit(look) {
  const info = outfitInfo(look.outfit);
  if (!info) return look;
  const k = outfitColors(info);
  return { ...look, jacket: k.body, pants: k.pants, helmet: k.helmet, gloves: k.gloves, accent: k.panel, pattern: 'sponsor', trim: k.trim, sponsorOutfit: info.id };
}

// Firmenmuster in Kacheln, damit es auf großen Flächen fein bleibt
function tiled(g, x0, y0, w, h, sp, col, alpha, tile = 64) {
  g.save();
  g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  for (let x = x0; x < x0 + w; x += tile) {
    g.save(); g.translate(x, y0); pattern(g, tile, h, sp, col, alpha); g.restore();
  }
  g.restore();
}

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

// Fläche auf der Röhre bemalen: Mitte (u, v), Größe in Metern. circ/height: Umfang und Höhe der Röhre in Metern.
// fn(g, w, h) malt in ein Rechteck 0..w × 0..h. Über die Naht (u = 0/1) wird doppelt gemalt.
function stamp(g, W, H, circ, height, u, v, wm, hm, fn, rot = 0) {
  const w = (wm / circ) * W, h = (hm / height) * H;
  for (const off of [-W, 0, W]) {
    const cx = u * W + off, cy = (1 - v) * H;
    if (cx + Math.max(w, h) < 0 || cx - Math.max(w, h) > W) continue;
    g.save();
    g.translate(cx, cy);
    if (rot) {
      // gedreht: Breite/Höhe beziehen sich auf die gedrehte Schrift, Umrechnung über die Achsen
      g.rotate(rot);
      const ww = (wm / height) * H, hh = (hm / circ) * W;
      g.translate(-ww / 2, -hh / 2);
      fn(g, ww, hh);
    } else {
      g.translate(-w / 2, -h / 2);
      fn(g, w, h);
    }
    g.restore();
  }
}

const emblem = (sp) => (g, w, h) => {
  g.save();
  g.translate(w / 2, h / 2);
  g.scale(w / h, 1);
  drawEmblem(g, sp, 0, 0, h * 0.48);
  g.restore();
};
const word = (text, fill, stroke, align = 'center') => (g, w, h) => drawWordmark(g, text, align === 'center' ? w / 2 : 0, h / 2, w, h * 0.92, fill, stroke, align);

// Nähte/Reißverschlüsse der Jackenart einrechnen (wie beim normalen Jackenmuster)
function applySeams(g, S, style) {
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let py = 0; py < S; py++) {
    const v = 1 - (py + 0.5) / S;
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const k = seams(style, u, v, Math.sin(u * Math.PI * 2));
      if (k === 1) continue;
      const i = (py * S + px) * 4;
      const lo = k < 0.3 ? 22 : 0;
      d[i] = lo + d[i] * k; d[i + 1] = lo + d[i + 1] * k; d[i + 2] = lo + d[i + 2] * k;
    }
  }
  g.putImageData(img, 0, 0);
}

// Jacke (Rumpf): u rundherum ab vorne über links, v vom Saum (hemY) bis zum Kragen (0.565)
export function jacketTexture(id, style, hemY) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`j|${id}|${style}|${hemY.toFixed(3)}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const S = 512, CIRC = 1.25, HM = 0.565 - hemY;
    const vy = (y) => (y - hemY) / HM;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const py = (y) => (1 - vy(y)) * S;
    g.fillStyle = k.body; g.fillRect(0, 0, S, S);
    // Seitenteile mit Firmenmuster
    g.save();
    for (const u of [0.25, 0.75]) {
      g.save();
      g.beginPath(); g.rect((u - 0.06) * S, 0, 0.12 * S, S); g.clip();
      g.fillStyle = k.panel; g.fillRect((u - 0.06) * S, 0, 0.12 * S, S);
      g.translate((u - 0.06) * S, 0);
      pattern(g, 0.12 * S, S, sp, pro ? GOLD : sp.colors.main, pro ? 0.18 : 0.3);
      g.restore();
      g.fillStyle = k.line;
      g.fillRect((u - 0.062) * S, 0, 0.006 * S, S); g.fillRect((u + 0.056) * S, 0, 0.006 * S, S);
    }
    g.restore();
    // Schulterpasse (oben) in der Zweitfarbe, Zierlinie darunter; Saumband unten
    const yokeY = py(0.43);
    g.fillStyle = k.panel; g.fillRect(0, 0, S, yokeY);
    tiled(g, 0, 0, S, yokeY, sp, pro ? GOLD : sp.colors.main, pro ? 0.12 : 0.2, 48);
    g.fillStyle = k.line; g.fillRect(0, yokeY, S, S * 0.012);
    if (pro) g.fillRect(0, yokeY + S * 0.02, S, S * 0.004);
    const hemTop = py(hemY + 0.05);
    g.fillStyle = k.panel; g.fillRect(0, hemTop, S, S - hemTop);
    g.fillStyle = k.line; g.fillRect(0, hemTop - S * 0.008, S, S * 0.006);
    // Brust: Logo rechts (links sitzt bei der Shell die Brusttasche), darunter klein der Name
    stamp(g, S, S, CIRC, HM, 0.915, vy(0.3), 0.085, 0.085, emblem(sp));
    stamp(g, S, S, CIRC, HM, 0.915, vy(0.235), 0.115, 0.026, word(sp.name.toUpperCase(), k.text, k.stroke));
    if (pro) stamp(g, S, S, CIRC, HM, 0.085, vy(0.3), 0.06, 0.03, word('PRO', GOLD, '#000'));
    // Rücken: großes Logo, Name quer darunter, Pro mit Goldschrift
    stamp(g, S, S, CIRC, HM, 0.5, vy(0.33), 0.13, 0.13, emblem(sp));
    stamp(g, S, S, CIRC, HM, 0.5, vy(0.19), 0.31, 0.065, word(sp.name.toUpperCase(), k.text, k.stroke || (pro ? '#000' : null)));
    stamp(g, S, S, CIRC, HM, 0.5, vy(0.125), 0.16, 0.035, word(pro ? 'PRO TEAM' : 'TEAM RIDER', k.text2, pro ? '#000' : null));
    applySeams(g, S, style);
    return texture(c);
  });
}

// Ärmel: side 1 = links (+x, Außenseite u = 0.25), -1 = rechts (u = 0.75). v vom Bündchen zur Schulter.
export function sleeveTexture(id, side) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`s|${id}|${side}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const W = 256, H = 256, CIRC = 0.47, LEN = 0.617, Y0 = -0.545;
    const vy = (y) => (y - Y0) / LEN;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = k.body; g.fillRect(0, 0, W, H);
    // Schulter in der Passenfarbe, Bündchen-Band
    const sh = (1 - vy(0.0)) * H;
    g.fillStyle = k.panel; g.fillRect(0, 0, W, sh);
    g.fillStyle = k.line; g.fillRect(0, sh, W, H * 0.012);
    const cuff = (1 - vy(-0.49)) * H;
    g.fillStyle = k.panel; g.fillRect(0, cuff, W, H - cuff);
    g.fillStyle = k.line; g.fillRect(0, cuff - H * 0.01, W, H * 0.008);
    const u = side > 0 ? 0.25 : 0.75;
    // Streifen außen am Arm entlang
    g.fillStyle = k.line;
    for (const d of [-0.075, 0.075]) g.fillRect((u + d) * W - W * 0.006, sh, W * 0.012, cuff - sh);
    if (side > 0) {
      // Name längs am Oberarm (von der Schulter nach unten lesbar)
      stamp(g, W, H, CIRC, LEN, u, vy(-0.15), 0.25, 0.05, word(sp.name.toUpperCase(), k.text, k.stroke || (pro ? '#000' : null)), Math.PI / 2);
    } else {
      stamp(g, W, H, CIRC, LEN, u, vy(-0.1), 0.07, 0.07, emblem(sp));
      if (pro) stamp(g, W, H, CIRC, LEN, u, vy(-0.2), 0.06, 0.028, word('PRO', GOLD, '#000'));
    }
    return texture(c);
  });
}

// Hosenbein: Seitenstreifen, auf dem linken Oberschenkel vorne-außen das Logo. shinBot: Unterkante des Beins.
export function legTexture(id, shinBot, logo) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`l|${id}|${shinBot.toFixed(3)}|${logo ? 1 : 0}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const W = 256, H = 512, LEN = 0.06 - shinBot, CIRC = 0.7;
    const vy = (y) => (y - shinBot) / LEN;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = k.pants; g.fillRect(0, 0, W, H);
    const stripe = pro ? GOLD : sp.colors.main;
    for (const u of [0.25, 0.75]) {
      g.fillStyle = stripe; g.fillRect((u - 0.018) * W, 0, 0.036 * W, H);
      g.fillStyle = pro ? '#000' : sp.colors.accent; g.fillRect((u - 0.004) * W, 0, 0.008 * W, H);
    }
    // Bündchen unten
    g.fillStyle = mix(k.pants, stripe, 0.35); g.fillRect(0, H * 0.965, W, H * 0.035);
    if (logo) {
      stamp(g, W, H, CIRC, LEN, 0.13, vy(-0.29), 0.075, 0.075, emblem(sp));
      stamp(g, W, H, CIRC, LEN, 0.13, vy(-0.35), 0.1, 0.022, word(sp.name.toUpperCase(), pro ? GOLD : sp.colors.main, null));
    }
    return texture(c);
  });
}

// Helmschale (domeGeometry: u = 0 hinten, 0.5 vorne, 0.75 links; v = 1 oben, 0 am Rand)
export function helmetTexture(id) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`h|${id}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const W = 512, H = 256, CIRC = 0.74, HM = 0.2;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = k.helmet; g.fillRect(0, 0, W, H);
    // Mittelstreifen über den Scheitel (hinten endet er über dem Schriftzug)
    const stripe = pro ? GOLD : sp.colors.dark;
    g.fillStyle = stripe;
    g.fillRect(W * (0.5 - 0.028), 0, W * 0.056, H * 0.75);
    g.fillRect(0, 0, W * 0.028, H * 0.22); g.fillRect(W * (1 - 0.028), 0, W * 0.028, H * 0.22);
    g.fillStyle = pro ? '#000' : sp.colors.accent;
    g.fillRect(W * (0.5 - 0.006), 0, W * 0.012, H * 0.75);
    // Randband unten
    g.fillStyle = stripe; g.fillRect(0, H * 0.9, W, H * 0.1);
    for (const u of [0.25, 0.75]) stamp(g, W, H, CIRC, HM, u, 0.4, 0.07, 0.07, emblem(sp));
    // hinten über dem Brillenband: Name, beim Pro darüber „PRO“
    stamp(g, W, H, CIRC, HM, 0, 0.52, 0.12, 0.028, word(sp.name.toUpperCase(), k.text, k.stroke || (pro ? '#000' : null)));
    if (pro) stamp(g, W, H, CIRC, HM, 0, 0.67, 0.05, 0.022, word('PRO', GOLD, '#000'));
    return texture(c);
  });
}

// Umschlag der Mütze (gleiche Abwicklung wie die Helmschale, nur ein schmales Band)
export function cuffTexture(id) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`c|${id}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const W = 512, H = 64, CIRC = 0.6, HM = 0.05;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = k.cuff === GOLD ? k.body : k.cuff; g.fillRect(0, 0, W, H);
    g.fillStyle = pro ? GOLD : sp.colors.main;
    g.fillRect(0, 0, W, H * 0.08); g.fillRect(0, H * 0.92, W, H * 0.08);
    stamp(g, W, H, CIRC, HM, 0.435, 0.5, 0.036, 0.036, emblem(sp));
    stamp(g, W, H, CIRC, HM, 0.53, 0.5, 0.1, 0.026, word(sp.name.toUpperCase(), pro ? GOLD : (lum(k.cuff) > 0.6 ? sp.colors.dark : sp.colors.light), null));
    stamp(g, W, H, CIRC, HM, 0, 0.5, 0.11, 0.024, word(pro ? `${sp.name.toUpperCase()} PRO` : sp.name.toUpperCase(), pro ? GOLD : sp.colors.main, null));
    return texture(c);
  });
}

// Brillenband: Name wiederholt (CylinderGeometry, u rundherum ab vorne)
export function strapTexture(id) {
  const info = outfitInfo(id);
  if (!info) return null;
  return cached(`b|${id}`, () => {
    const { sp, pro } = info;
    const k = outfitColors(info);
    const W = 512, H = 32;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = k.strap; g.fillRect(0, 0, W, H);
    g.fillStyle = pro ? GOLD : sp.colors.main;
    g.fillRect(0, 0, W, 2); g.fillRect(0, H - 2, W, 2);
    const n = 3, step = W / n;
    const text = pro ? `${sp.name.toUpperCase()} PRO` : sp.name.toUpperCase();
    for (let i = 0; i < n; i++) {
      drawWordmark(g, text, i * step + step / 2, H / 2, step * 0.78, H * 0.62, pro ? GOLD : (lum(k.strap) > 0.6 ? sp.colors.dark : sp.colors.light), null, 'center');
      g.fillStyle = pro ? GOLD : sp.colors.accent;
      g.beginPath(); g.arc(i * step, H / 2, H * 0.12, 0, Math.PI * 2); g.fill();
    }
    return texture(c, 2);
  });
}

// Vorschau-Kachel für Menüs: Logo mit Team/Pro-Band (Data-URL, zwischengespeichert)
const chipCache = new Map();
export function outfitChipUrl(id) {
  if (!hasDom) return '';
  if (chipCache.has(id)) return chipCache.get(id);
  const info = outfitInfo(id);
  if (!info) return '';
  const { sp, pro } = info;
  const k = outfitColors(info);
  const c = canvas(96, 96);
  const g = c.getContext('2d');
  // kleine Jacken-Silhouette in den Outfit-Farben
  g.fillStyle = k.body;
  g.beginPath();
  g.moveTo(30, 12); g.lineTo(66, 12); g.lineTo(90, 30); g.lineTo(82, 52); g.lineTo(72, 46); g.lineTo(72, 88); g.lineTo(24, 88); g.lineTo(24, 46); g.lineTo(14, 52); g.lineTo(6, 30); g.closePath();
  g.fill();
  g.fillStyle = k.panel; g.fillRect(24, 78, 48, 10);
  g.fillStyle = k.line; g.fillRect(24, 76, 48, 2);
  drawEmblem(g, sp, 48, 44, 15);
  if (pro) drawWordmark(g, 'PRO', 48, 68, 30, 12, GOLD, '#000', 'center');
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(30, 12); g.lineTo(66, 12); g.lineTo(90, 30); g.lineTo(82, 52); g.lineTo(72, 46); g.lineTo(72, 88); g.lineTo(24, 88); g.lineTo(24, 46); g.lineTo(14, 52); g.lineTo(6, 30); g.closePath();
  g.stroke();
  const url = c.toDataURL();
  chipCache.set(id, url);
  return url;
}
