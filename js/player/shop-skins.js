// Shop-Skins für Ski und Snowboard: eigene, prozedural gemalte Designs (Oberseite + Belag).
// Wird von skins.js eingebunden (SKINS-Liste und Malfunktionen). Alle Muster sind eigene Entwürfe.
// w x h: Breite quer, Höhe entlang des Geräts (y = 0 Spitze). glow: zweiter Durchgang nur für Leuchtteile.

const TAU = Math.PI * 2;

// shop: nur über den Shop (bzw. als Belohnung über stars). for: wofür das Design gemalt ist (nutzbar auf beidem)
export const SHOP_SKINS = [
  // ---- Ski ----
  { id: 'sh_speed', for: 'ski', name: 'Tempolinie', desc: 'Weiß mit schrägen Tempo-Linien in Rot und Schwarz', shop: true, price: 160, rarity: 'common', side: '#e8352b', pole: '#111418', bind: '#e8352b' },
  { id: 'sh_sun', for: 'ski', name: 'Sonnenstrahl', desc: 'Strahlen einer Wintersonne in Orange und Gelb', shop: true, price: 180, rarity: 'common', side: '#ff8a00', pole: '#ffd400', bind: '#ff8a00' },
  { id: 'sh_glacier', for: 'ski', name: 'Gletscherspalte', desc: 'Tiefblaues Eis mit Rissen, leicht glänzend', shop: true, price: 320, rarity: 'rare', rough: 0.2, metal: 0.2, side: '#bfeaff', pole: '#5fb8ff', bind: '#dff6ff' },
  { id: 'sh_retro', for: 'ski', name: 'Neon-Welle 80', desc: 'Zickzack und Konfetti wie im Jahr 1986, Freestyle-Form', shop: true, price: 340, rarity: 'rare', twin: true, side: '#ff3bd4', pole: '#14e0d4', bind: '#ffe94d' },
  { id: 'sh_alpen', for: 'ski', name: 'Alpenrose', desc: 'Gemalte Bergblumen auf Tannengrün, wie ein Bauernschrank', shop: true, price: 560, rarity: 'epic', side: '#c8a04a', pole: '#1f4a2e', bind: '#d8344a' },
  { id: 'sh_circuit', for: 'ski', name: 'Platine', desc: 'Leiterbahnen, die im Dunkeln türkis leuchten', shop: true, price: 640, rarity: 'epic', glow: 1.1, side: '#22f0d8', pole: '#0b1a1c', bind: '#22f0d8' },
  { id: 'sh_obsidian', for: 'ski', name: 'Obsidian-Gold', desc: 'Schwarzer Spiegel mit goldenen Bruchlinien', shop: true, price: 1250, rarity: 'legendary', rotation: true, metal: 0.85, rough: 0.14, side: '#d4af37', pole: '#d4af37', bind: '#d4af37' },
  // ---- Snowboard ----
  { id: 'sh_pixel', for: 'board', name: 'Pixel-Gipfel', desc: 'Ein Berg in 8-Bit-Pixeln', shop: true, price: 170, rarity: 'common', side: '#2f6bff', pole: '#ffffff', bind: '#ffd400' },
  { id: 'sh_check', for: 'board', name: 'Wackel-Schach', desc: 'Verbogenes Schachbrett in Schwarz-Weiß', shop: true, price: 190, rarity: 'common', side: '#111418', pole: '#f4f6f8', bind: '#ff3b6b' },
  { id: 'sh_wave', for: 'board', name: 'Große Welle', desc: 'Eine eingerollte Schneewelle mit Gischt', shop: true, price: 360, rarity: 'rare', side: '#163a6b', pole: '#f2ecd8', bind: '#e8352b' },
  { id: 'sh_stealth', for: 'board', name: 'Tarnkappe', desc: 'Mattschwarz mit reflektierenden Linien', shop: true, price: 380, rarity: 'rare', rough: 0.75, side: '#2b2f36', pole: '#111418', bind: '#9aa3ad' },
  { id: 'sh_storm', for: 'board', name: 'Gewitter', desc: 'Leuchtende Blitze über dunklen Wolken', shop: true, price: 620, rarity: 'epic', glow: 1.3, pulse: true, side: '#9fd8ff', pole: '#2a3550', bind: '#9fd8ff' },
  { id: 'sh_glass', for: 'board', name: 'Kirchenfenster', desc: 'Buntglas-Mosaik mit Bleistegen', shop: true, price: 700, rarity: 'epic', rough: 0.25, side: '#ffd400', pole: '#1b1d22', bind: '#1a5fd0' },
  { id: 'sh_dragon', for: 'board', name: 'Eisdrache', desc: 'Drachenschuppen aus Eis, glühende Augen', shop: true, price: 1400, rarity: 'legendary', rotation: true, glow: 0.9, metal: 0.4, rough: 0.2, side: '#7fe6ff', pole: '#0d2a3a', bind: '#7fe6ff' },
  // ---- Belohnung (nicht im Shop) ----
  { id: 'sh_summit', for: 'ski', name: 'Gipfelkreuz', desc: 'Belohnung für 14 Sterne: Holzkreuz im Abendrot', shop: true, reward: true, stars: 14, side: '#ffb347', pole: '#5a3a22', bind: '#ffb347' },
];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (id, k = 0) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 17 + k);

function lin(g, stops, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
}
// Schriftzug längs des Geräts
function text(g, w, h, str, color, size, y, { max = 0.8, stroke = 0, strokeColor = '#000', font = 'italic 900' } = {}) {
  g.save();
  g.translate(w / 2, y);
  g.rotate(-Math.PI / 2);
  g.font = `${font} ${size}px "Arial Black", Impact, Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(str).width;
  if (m > h * max) g.scale((h * max) / m, 1);
  if (stroke) { g.lineWidth = stroke; g.strokeStyle = strokeColor; g.lineJoin = 'round'; g.strokeText(str, 0, 0); }
  if (color) { g.fillStyle = color; g.fillText(str, 0, 0); }
  g.restore();
}
// Feine Glanzkante an der Spitze und dunkles Ende, damit jedes Design wie ein echtes Gerät wirkt
function finish(g, w, h) {
  g.fillStyle = lin(g, [[0, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']], 0, 0, 0, h * 0.06);
  g.fillRect(0, 0, w, h * 0.06);
  g.fillStyle = lin(g, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.28)']], 0, h * 0.93, 0, h);
  g.fillRect(0, h * 0.93, w, h * 0.07);
}
// Blitz (verzweigt)
function bolt(g, x, y, a, len, wd, r, depth = 0) {
  let px = x, py = y;
  g.lineWidth = wd;
  g.beginPath(); g.moveTo(px, py);
  const n = 7;
  for (let i = 0; i < n; i++) {
    px += Math.sin(a) * len / n + (r() - 0.5) * len * 0.18;
    py += Math.cos(a) * len / n;
    g.lineTo(px, py);
    if (depth < 2 && r() < 0.22) { g.stroke(); bolt(g, px, py, a + (r() < 0.5 ? 0.7 : -0.7), len * 0.45, wd * 0.55, r, depth + 1); g.lineWidth = wd; g.beginPath(); g.moveTo(px, py); }
  }
  g.stroke();
}
// Blume mit Blütenblättern (Bauernmalerei)
function flower(g, x, y, s, petal, center, n = 5) {
  g.fillStyle = petal;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    g.beginPath(); g.ellipse(x + Math.cos(a) * s * 0.55, y + Math.sin(a) * s * 0.55, s * 0.5, s * 0.3, a, 0, TAU); g.fill();
  }
  g.fillStyle = center; g.beginPath(); g.arc(x, y, s * 0.28, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(x - s * 0.08, y - s * 0.08, s * 0.09, 0, TAU); g.fill();
}

// Oberseite
export function paintShopSkin(id, g, w, h, base, glow, kind) {
  const r = rng(seedOf(id));
  const board = kind === 'board';
  const fill = (c) => { g.fillStyle = c; g.fillRect(0, 0, w, h); };
  fill(glow ? '#000' : base);
  switch (id) {
    case 'sh_speed': {
      if (glow) return;
      fill('#f4f6f8');
      for (let i = 0; i < 9; i++) {
        const y = h * (0.12 + i * 0.085);
        g.fillStyle = i % 3 === 2 ? '#111418' : '#e8352b';
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y - w * 0.9); g.lineTo(w, y - w * 0.9 + w * (0.18 + (i % 3) * 0.08)); g.lineTo(0, y + w * (0.18 + (i % 3) * 0.08)); g.fill();
      }
      g.fillStyle = '#111418'; g.fillRect(0, h * 0.86, w, h * 0.14);
      text(g, w, h, 'TEMPO', '#ffffff', w * 0.7, h * 0.93, { max: 0.12 });
      break;
    }
    case 'sh_sun': {
      if (glow) return;
      fill(lin(g, [[0, '#ffe066'], [0.5, '#ff9a1f'], [1, '#e8352b']], 0, 0, 0, h));
      const cx = w / 2, cy = h * 0.38;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU;
        g.fillStyle = i % 2 ? 'rgba(255,255,255,0.28)' : 'rgba(255,120,0,0.25)';
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * h, cy + Math.sin(a) * h); g.lineTo(cx + Math.cos(a + 0.09) * h, cy + Math.sin(a + 0.09) * h); g.fill();
      }
      g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(cx, cy, w * 0.34, 0, TAU); g.fill();
      g.strokeStyle = '#ff7a00'; g.lineWidth = Math.max(1.5, w * 0.04); g.beginPath(); g.arc(cx, cy, w * 0.42, 0, TAU); g.stroke();
      text(g, w, h, 'SONNE', '#7a1d00', w * 0.62, h * 0.75, { max: 0.3 });
      break;
    }
    case 'sh_glacier': {
      if (glow) return;
      fill(lin(g, [[0, '#e8fbff'], [0.35, '#7fd0ff'], [0.75, '#1a5fd0'], [1, '#0b2a6b']], 0, 0, 0, h));
      // Risse, darunter tiefes Blau
      g.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        const rr = rng(seedOf(id, 3));
        g.strokeStyle = pass ? 'rgba(255,255,255,0.9)' : '#06204f';
        for (let i = 0; i < 9; i++) {
          let x = rr() * w, y = rr() * h;
          g.lineWidth = pass ? 0.8 : 1 + rr() * w * 0.05;
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 6; k++) { x += (rr() - 0.5) * w * 0.6; y += h * 0.03 + rr() * h * 0.03; g.lineTo(x + (pass ? 1 : 0), y); }
          g.stroke();
        }
      }
      for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(r() * w, r() * h * 0.6, 1.5, 1.5); }
      text(g, w, h, 'FIRN', 'rgba(255,255,255,0.85)', w * 0.6, h * 0.8, { max: 0.2 });
      break;
    }
    case 'sh_retro': {
      if (glow) return;
      fill('#1b1036');
      const cols = ['#ff3bd4', '#14e0d4', '#ffe94d', '#7b5cff'];
      g.lineJoin = 'miter';
      for (let i = 0; i < 7; i++) {
        g.strokeStyle = cols[i % 4]; g.lineWidth = w * 0.12;
        g.beginPath();
        const y0 = h * (0.06 + i * 0.14);
        for (let k = 0; k <= 4; k++) g.lineTo((k / 4) * w, y0 + (k % 2 ? w * 0.35 : 0));
        g.stroke();
      }
      // Konfetti: Dreiecke, Kreise, Kringel
      for (let i = 0; i < 60; i++) {
        g.fillStyle = cols[i % 4];
        const x = r() * w, y = r() * h, s = 1.5 + r() * w * 0.08;
        if (i % 3 === 0) { g.beginPath(); g.arc(x, y, s * 0.6, 0, TAU); g.fill(); }
        else if (i % 3 === 1) { g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y + s); g.lineTo(x - s, y + s); g.fill(); }
        else { g.fillRect(x - s, y - s * 0.3, s * 2, s * 0.6); }
      }
      text(g, w, h, 'RAD!', '#ffffff', w * 0.8, h * 0.5, { max: 0.2, stroke: w * 0.12, strokeColor: '#ff3bd4' });
      break;
    }
    case 'sh_alpen': {
      if (glow) return;
      fill(lin(g, [[0, '#1f4a2e'], [1, '#12301d']], 0, 0, w, 0));
      // Zierrahmen und Ranken
      g.strokeStyle = '#c8a04a'; g.lineWidth = Math.max(1.2, w * 0.03);
      g.strokeRect(w * 0.1, h * 0.04, w * 0.8, h * 0.92);
      g.strokeStyle = '#3d7a4a'; g.lineWidth = Math.max(1, w * 0.025);
      g.beginPath();
      for (let y = h * 0.06; y < h * 0.94; y += 2) g.lineTo(w / 2 + Math.sin(y / h * 26) * w * 0.22, y);
      g.stroke();
      for (let y = h * 0.1; y < h * 0.92; y += h * 0.075) {
        const x = w / 2 + Math.sin(y / h * 26) * w * 0.22;
        g.fillStyle = '#4f9a5a';
        g.beginPath(); g.ellipse(x + w * 0.12, y + 6, w * 0.12, w * 0.05, 0.6, 0, TAU); g.fill();
        g.beginPath(); g.ellipse(x - w * 0.12, y - 6, w * 0.12, w * 0.05, -0.6, 0, TAU); g.fill();
      }
      for (let y = h * 0.14; y < h * 0.9; y += h * 0.15) {
        const x = w / 2 + Math.sin(y / h * 26) * w * 0.22;
        flower(g, x, y, w * 0.2, '#d8344a', '#ffd84d', 5);
        flower(g, w - x, y + h * 0.075, w * 0.13, '#f4f0e6', '#ffd84d', 6);
      }
      break;
    }
    case 'sh_circuit': {
      fill(glow ? '#000' : '#0b1a1c');
      if (!glow) for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(40,90,80,${0.2 + r() * 0.3})`; g.fillRect(r() * w, r() * h, 2, 2); }
      const rr = rng(seedOf(id, 9));
      g.strokeStyle = glow ? '#22f0d8' : '#1fbfaa'; g.fillStyle = glow ? '#22f0d8' : '#a8fff2';
      g.lineWidth = Math.max(1.2, w * 0.03); g.lineJoin = 'round';
      for (let i = 0; i < 18; i++) {
        let x = Math.round(rr() * 6) / 6 * w, y = rr() * h;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          if (k % 2) x = Math.min(w * 0.92, Math.max(w * 0.08, x + (rr() < 0.5 ? -1 : 1) * w * (0.15 + rr() * 0.25)));
          y += h * (0.02 + rr() * 0.05);
          g.lineTo(x, y);
        }
        g.stroke();
        g.beginPath(); g.arc(x, y, Math.max(1.6, w * 0.045), 0, TAU); g.fill();
      }
      // Chip in der Mitte
      if (!glow) { g.fillStyle = '#111c1e'; g.fillRect(w * 0.2, h * 0.45, w * 0.6, h * 0.1); g.strokeStyle = '#3fe8d2'; g.lineWidth = 1; g.strokeRect(w * 0.2, h * 0.45, w * 0.6, h * 0.1); }
      else { g.fillStyle = 'rgba(34,240,216,0.35)'; g.fillRect(w * 0.2, h * 0.45, w * 0.6, h * 0.1); }
      break;
    }
    case 'sh_obsidian': {
      if (glow) return;
      fill(lin(g, [[0, '#2a2a30'], [0.4, '#070708'], [0.7, '#1a1a20'], [1, '#050506']], 0, 0, w, h * 0.4));
      // Goldene Bruchlinien (verzweigt)
      g.lineCap = 'round';
      const crack = (x, y, a, len, wd) => {
        if (len < 5 || wd < 0.5) return;
        const nx = x + Math.sin(a) * len, ny = y + Math.cos(a) * len;
        g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        crack(nx, ny, a + (r() - 0.5) * 1.1, len * 0.85, wd * 0.85);
        if (r() < 0.3) crack(nx, ny, a + (r() < 0.5 ? 1 : -1) * (0.7 + r() * 0.5), len * 0.6, wd * 0.6);
      };
      g.strokeStyle = '#7a5a10';
      for (let i = 0; i < 4; i++) crack(w * (0.2 + r() * 0.6), h * (i / 4), (r() - 0.5) * 0.8, h / 12, w * 0.07);
      g.strokeStyle = '#ffd86b';
      g.globalAlpha = 0.9;
      for (let i = 0; i < 4; i++) crack(w * (0.2 + r() * 0.6), h * (i / 4) + 20, (r() - 0.5) * 0.8, h / 14, w * 0.035);
      g.globalAlpha = 1;
      text(g, w, h, 'OBSIDIAN', null, w * 0.55, h * 0.88, { max: 0.22, stroke: 1.2, strokeColor: '#d4af37' });
      break;
    }
    case 'sh_pixel': {
      if (glow) return;
      const px = w / (board ? 16 : 8);
      fill('#5fb8ff');
      for (let y = 0; y < h; y += px) {
        for (let x = 0; x < w; x += px) {
          const k = y / h;
          // Himmel → Berg (Dreieck in der Mitte) → Schnee → Wald
          const peak = Math.abs((x + px / 2) / w - 0.5) * 2;
          let c = k < 0.2 ? '#8fd4ff' : '#5fb8ff';
          if (k > 0.18 + peak * 0.35) c = k < 0.3 + peak * 0.25 ? '#f4f6f8' : '#7a8696';
          if (k > 0.62) c = ((x / px + y / px) % 3 === 0) ? '#1f6b3a' : '#2b8a4a';
          if (k > 0.85) c = '#f4f6f8';
          if (r() < 0.04 && k < 0.18) c = '#ffffff';
          g.fillStyle = c; g.fillRect(x, y, px + 0.5, px + 0.5);
        }
      }
      g.fillStyle = '#ffd400'; g.fillRect(w * 0.75, h * 0.04, px * 2, px * 2);
      text(g, w, h, '1-UP', '#ffffff', w * 0.4, h * 0.93, { max: 0.12, font: '900', stroke: 3, strokeColor: '#2f6bff' });
      break;
    }
    case 'sh_check': {
      if (glow) return;
      fill('#f4f6f8');
      const n = board ? 6 : 4;
      const s = w / n;
      for (let y = -s; y < h + s; y += 2) {
        const off = Math.sin(y / h * TAU * 2.2) * s * 0.6;
        const row = Math.floor(y / s);
        for (let i = -1; i <= n; i++) {
          if ((i + row) % 2) continue;
          g.fillStyle = '#111418';
          g.fillRect(i * s + off, y, s, 2.2);
        }
      }
      g.fillStyle = '#ff3b6b'; g.fillRect(0, h * 0.48, w, h * 0.04);
      break;
    }
    case 'sh_wave': {
      if (glow) return;
      fill(lin(g, [[0, '#f2ecd8'], [1, '#e2d6b4']], 0, 0, 0, h));
      // Welle: Bögen mit Krallen-Gischt (eigene Linienführung)
      const blue = ['#0e2c57', '#1d4f8f', '#4f86c6'];
      for (let row = 0; row < 3; row++) {
        g.fillStyle = blue[row];
        g.beginPath();
        g.moveTo(0, h);
        const top = h * (0.3 + row * 0.18);
        for (let y = h; y >= top; y -= 4) g.lineTo(w * (0.1 + 0.5 * Math.sin((y - top) / (h - top) * Math.PI) * (row === 0 ? 1.4 : 1)), y);
        g.quadraticCurveTo(w * 1.05, top - h * 0.05, w * 0.85, top + h * 0.08);
        g.lineTo(w, top + h * 0.08); g.lineTo(w, h); g.closePath(); g.fill();
        // Gischt-Finger
        g.fillStyle = '#ffffff';
        for (let k = 0; k < 5; k++) {
          const x = w * (0.55 + k * 0.08), y = top - h * 0.015 + k * h * 0.01;
          g.beginPath(); g.arc(x, y, w * 0.035, 0, TAU); g.fill();
        }
      }
      // Schaumflocken
      for (let i = 0; i < 40; i++) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(r() * w, h * (0.1 + r() * 0.3), 1 + r() * w * 0.02, 0, TAU); g.fill(); }
      g.fillStyle = '#e8352b'; g.beginPath(); g.arc(w * 0.25, h * 0.12, w * 0.12, 0, TAU); g.fill();
      break;
    }
    case 'sh_stealth': {
      if (glow) return;
      fill('#16181c');
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
      const s = w * 0.14;
      for (let y = 0; y < h + s; y += s * 0.87) for (let x = (Math.round(y / (s * 0.87)) % 2) * s * 0.75; x < w + s; x += s * 1.5) {
        g.beginPath(); for (let k = 0; k <= 6; k++) { const a = k / 6 * TAU; g.lineTo(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5); } g.stroke();
      }
      g.strokeStyle = '#9aa3ad'; g.lineWidth = Math.max(1, w * 0.012);
      for (const x of [0.18, 0.82]) { g.beginPath(); g.moveTo(w * x, h * 0.05); g.lineTo(w * x, h * 0.95); g.stroke(); }
      g.beginPath(); g.moveTo(w * 0.18, h * 0.3); g.lineTo(w * 0.82, h * 0.36); g.stroke();
      g.beginPath(); g.moveTo(w * 0.18, h * 0.7); g.lineTo(w * 0.82, h * 0.64); g.stroke();
      text(g, w, h, 'STEALTH', 'rgba(255,255,255,0.12)', w * 0.5, h * 0.5, { max: 0.5 });
      break;
    }
    case 'sh_storm': {
      if (!glow) {
        fill(lin(g, [[0, '#1a2033'], [0.5, '#2a3550'], [1, '#121626']], 0, 0, 0, h));
        for (let i = 0; i < 26; i++) {
          g.fillStyle = `rgba(${90 + r() * 40},${100 + r() * 40},${130 + r() * 40},0.35)`;
          g.beginPath(); g.ellipse(r() * w, r() * h, w * (0.2 + r() * 0.3), h * (0.03 + r() * 0.04), 0, 0, TAU); g.fill();
        }
      }
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (let pass = 0; pass < 2; pass++) {
        const r3 = rng(seedOf(id, 5));
        g.strokeStyle = pass ? '#ffffff' : glow ? '#9fd8ff' : '#6fb8ff';
        g.shadowColor = '#9fd8ff'; g.shadowBlur = glow || pass ? 0 : 6;
        for (let i = 0; i < 3; i++) bolt(g, w * (0.25 + r3() * 0.5), h * (0.05 + i * 0.32), (r3() - 0.5) * 0.5, h * 0.3, pass ? w * 0.02 : w * 0.06, r3);
      }
      g.shadowBlur = 0;
      break;
    }
    case 'sh_glass': {
      if (glow) return;
      fill('#1b1d22');
      const cols = ['#e8352b', '#1a5fd0', '#ffd400', '#2bb673', '#b26bff', '#ff8a00', '#14b8d4'];
      // Voronoi-artige Zellen über ein grobes Raster mit Zufallspunkten
      const pts = [];
      const cs = w / 3;
      for (let y = 0; y < h + cs; y += cs) for (let x = 0; x < w + cs; x += cs) pts.push([x + (r() - 0.5) * cs * 0.8, y + (r() - 0.5) * cs * 0.8, cols[Math.floor(r() * cols.length)]]);
      const step = 2;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
        let b = 1e9, b2 = 1e9, c = null;
        for (const p of pts) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < b) { b2 = b; b = d; c = p[2]; } else if (d < b2) b2 = d; }
        if (Math.sqrt(b2) - Math.sqrt(b) < 1.6) continue; // Bleisteg
        g.fillStyle = c; g.fillRect(x, y, step, step);
      }
      // Licht von oben
      g.fillStyle = lin(g, [[0, 'rgba(255,255,255,0.25)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.25)']], 0, 0, w, h);
      g.fillRect(0, 0, w, h);
      break;
    }
    case 'sh_dragon': {
      if (!glow) fill(lin(g, [[0, '#0d2a3a'], [0.5, '#164a63'], [1, '#081822']], 0, 0, w, h));
      // Schuppen: versetzte Halbkreise
      const s = w / (board ? 7 : 4);
      for (let y = -s; y < h; y += s * 0.55) {
        const row = Math.round(y / (s * 0.55));
        for (let x = (row % 2) * s / 2 - s; x < w + s; x += s) {
          const k = 0.5 + 0.5 * Math.sin(y / h * 9 + x / w * 3);
          if (glow) {
            g.strokeStyle = `rgba(127,230,255,${0.2 + k * 0.5})`; g.lineWidth = 1.2;
            g.beginPath(); g.arc(x, y, s * 0.5, 0, Math.PI); g.stroke();
          } else {
            g.fillStyle = `rgb(${20 + k * 40},${80 + k * 90},${110 + k * 100})`;
            g.beginPath(); g.arc(x, y, s * 0.5, 0, Math.PI); g.fill();
            g.strokeStyle = 'rgba(220,250,255,0.6)'; g.lineWidth = 1;
            g.beginPath(); g.arc(x, y, s * 0.5, 0.2, Math.PI - 0.2); g.stroke();
          }
        }
      }
      // Drachenauge
      const ey = h * 0.16;
      g.fillStyle = glow ? '#7fe6ff' : '#bff4ff';
      g.beginPath(); g.ellipse(w / 2, ey, w * 0.3, w * 0.14, 0, 0, TAU); g.fill();
      g.fillStyle = glow ? '#ffffff' : '#081822';
      g.beginPath(); g.ellipse(w / 2, ey, w * 0.05, w * 0.12, 0, 0, TAU); g.fill();
      if (!glow) text(g, w, h, 'EISDRACHE', null, w * 0.5, h * 0.8, { max: 0.3, stroke: 1.5, strokeColor: '#bff4ff' });
      break;
    }
    case 'sh_summit': {
      if (glow) return;
      fill(lin(g, [[0, '#ffe8b0'], [0.45, '#ffb347'], [0.8, '#d9485f'], [1, '#3a1d4a']], 0, 0, 0, h));
      g.fillStyle = '#2a1636';
      g.beginPath(); g.moveTo(0, h * 0.75); g.lineTo(w * 0.5, h * 0.55); g.lineTo(w, h * 0.72); g.lineTo(w, h); g.lineTo(0, h); g.fill();
      g.fillStyle = '#5a3a22';
      g.fillRect(w * 0.46, h * 0.38, w * 0.08, h * 0.18);
      g.fillRect(w * 0.3, h * 0.42, w * 0.4, w * 0.08);
      g.fillStyle = '#ffd86b'; g.beginPath(); g.arc(w * 0.5, h * 0.2, w * 0.22, 0, TAU); g.fill();
      break;
    }
    default: break;
  }
  if (!glow) finish(g, w, h);
}

// Belag
export function paintShopBase(id, g, w, h, kind) {
  const r = rng(seedOf(id, 77));
  const fill = (c) => { g.fillStyle = c; g.fillRect(0, 0, w, h); };
  const motto = (str, col, stroke) => text(g, w, h, str, col, w * 0.8, h * 0.5, { max: 0.6, stroke: stroke ? Math.max(2, w * 0.05) : 0, strokeColor: stroke || '#000' });
  switch (id) {
    case 'sh_speed': fill('#111418'); g.fillStyle = '#e8352b'; for (let y = 0; y < h; y += h / 8) g.fillRect(0, y, w, h / 40); motto('TEMPO', '#ffffff'); break;
    case 'sh_sun': fill('#ff9a1f'); motto('WINTERSONNE', '#fff6c8', '#7a1d00'); break;
    case 'sh_glacier': fill(lin(g, [[0, '#0b2a6b'], [1, '#7fd0ff']], 0, 0, 0, h)); motto('GLETSCHER', 'rgba(255,255,255,0.9)'); break;
    case 'sh_retro': fill('#14e0d4'); for (let i = 0; i < 40; i++) { g.fillStyle = ['#ff3bd4', '#ffe94d', '#1b1036'][i % 3]; g.fillRect(r() * w, r() * h, 3 + r() * 6, 3 + r() * 6); } motto('TOTALLY RAD', '#1b1036', '#ffe94d'); break;
    case 'sh_alpen': fill('#d8344a'); g.fillStyle = '#f4f0e6'; for (let y = h * 0.1; y < h; y += h * 0.2) flower(g, w / 2, y, w * 0.25, '#f4f0e6', '#ffd84d', 6); break;
    case 'sh_circuit': fill('#0b1a1c'); motto('01001', '#22f0d8'); break;
    case 'sh_obsidian': fill('#d4af37'); motto('OBSIDIAN', '#1b1408'); break;
    case 'sh_pixel': fill('#2f6bff'); for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) if (r() < 0.15) { g.fillStyle = '#ffd400'; g.fillRect(x, y, 8, 8); } motto('PRESS START', '#ffffff', '#111418'); break;
    case 'sh_check': fill('#111418'); motto('CHECKMATE', '#ffffff', '#ff3b6b'); break;
    case 'sh_wave': fill('#0e2c57'); motto('WELLE', '#f2ecd8'); break;
    case 'sh_stealth': fill('#0b0c0e'); motto('UNSICHTBAR', 'rgba(255,255,255,0.18)'); break;
    case 'sh_storm': fill('#121626'); g.strokeStyle = '#9fd8ff'; bolt(g, w / 2, 0, 0, h, w * 0.06, r); break;
    case 'sh_glass': fill('#1a5fd0'); motto('LICHT', '#ffd400', '#1b1d22'); break;
    case 'sh_dragon': fill('#081822'); motto('EISDRACHE', '#7fe6ff'); break;
    case 'sh_summit': fill('#3a1d4a'); motto('GIPFELKREUZ', '#ffd86b'); break;
    default: fill('#16181d');
  }
  // Stahlkanten
  g.fillStyle = '#9aa3ad';
  const e = Math.max(1, w * 0.03);
  g.fillRect(0, 0, e, h); g.fillRect(w - e, 0, e, h);
}
