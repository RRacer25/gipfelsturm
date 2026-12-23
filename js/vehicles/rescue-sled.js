// Bergrettungs-Schlitten (Owner-Fahrzeug): komplett prozedural in Three.js gebaut, keine externen Modelle.
// Eigenes Design: Nachtblau/Schwarz mit Signal-Orange und Reflexstreifen, RRacer-Studios-Logo, Verkleidung mit Fugen, Scheibe, LED-Scheinwerfer, Lenker mit Protektoren,
// gesteppter Sitz, Heck-Rettungsbox mit Warnmarkierung, Schaufel + Sonde, Lichtbalken mit drehenden Rundumleuchten
// (orange/blau, langsam, < 1 Hz), Kufen mit Querlenkern und Federbeinen, Raupe mit Laufrädern, Auspuff,
// Reflexstreifen, Kennzeichen „OWNER-1“ und ein angehängter Akja (Rettungswanne) mit Trage.
// Koordinaten: vorne = +z, oben = +y, links = +x, Ursprung = Boden unter der Fahrzeugmitte.

import * as THREE from 'three';
import { drawRREmblem, drawRRWordmark, drawRRLines } from '../game/rracer-logo.js';

const hasDom = typeof document !== 'undefined';
const TAU = Math.PI * 2;

export const SLED_DIM = {
  seat: new THREE.Vector3(0, 0.80, -0.38), // Sitzfläche (Becken des Fahrers)
  hitch: new THREE.Vector3(0, 0.30, -1.66), // Anhängerkupplung
  akjaLen: 2.15,
  towLen: 0.95,
  frontSki: 1.18, // z der Kufen-Achse
  rearTrack: -1.32,
  halfWidth: 0.62,
};

// ---------- Texturen (Canvas, max. 1024) ----------
function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  if (!hasDom) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

const ORANGE = '#f2461b', ORANGE_D = '#c8350f', WHITE = '#f4f6f8', GRAPHITE = '#22262c', REFLECT = '#dfe66a';
const NAVY = '#16213a', NAVY_D = '#0d1424', SKY = '#4aa3ff';

// Verkleidung: u = rundherum (0 links, 0,25 oben, 0,5 rechts, 0,75 unten), v = von der Nase nach hinten
function fairingTex() {
  return canvasTex(1024, 512, (g, W, H) => {
    g.fillStyle = NAVY; g.fillRect(0, 0, W, H);
    // leichter Verlauf (Lack)
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.10)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.06)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.10)');
    gr.addColorStop(0.75, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // Bauchwanne graphit
    g.fillStyle = GRAPHITE; g.fillRect(W * 0.6, 0, W * 0.3, H);
    // weiße Hauben-Streifen mit Graphit-Kante
    const stripe = (u0, u1, col) => { g.fillStyle = col; g.fillRect(W * u0, 0, W * (u1 - u0), H); };
    stripe(0.175, 0.325, NAVY_D); stripe(0.18, 0.32, ORANGE); stripe(0.19, 0.31, NAVY); stripe(0.2, 0.3, NAVY_D);
    // Seiten: hellblauer Keil + Orange-Pfeil (läuft nach hinten breiter)
    for (const [u0, dir] of [[0.12, -1], [0.38, 1]]) {
      g.fillStyle = SKY; g.beginPath(); g.moveTo(u0 * W, H * 0.12); g.lineTo((u0 + dir * 0.06) * W, H); g.lineTo((u0 + dir * 0.03) * W, H); g.closePath(); g.fill();
      g.fillStyle = ORANGE; g.beginPath(); g.moveTo((u0 + dir * 0.015) * W, H * 0.3); g.lineTo((u0 + dir * 0.1) * W, H); g.lineTo((u0 + dir * 0.075) * W, H); g.closePath(); g.fill();
    }
    // Reflexstreifen unten an den Seiten
    stripe(0.555, 0.575, REFLECT); stripe(0.925, 0.945, REFLECT);
    // Fugen (Panel Lines)
    g.strokeStyle = 'rgba(10,10,12,0.85)'; g.lineWidth = 3;
    const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0 * W, y0 * H); g.lineTo(x1 * W, y1 * H); g.stroke(); };
    line(0.07, 0.3, 0.43, 0.3); line(0.07, 0.3, 0.06, 1); line(0.43, 0.3, 0.44, 1); // Haube
    line(0.0, 0.62, 0.07, 0.62); line(0.43, 0.62, 0.6, 0.62); line(0.9, 0.62, 1, 0.62); // Seitenteile
    line(0.6, 0, 0.6, 1); line(0.9, 0, 0.9, 1); // Kante zur Bauchwanne
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
    line(0.07, 0.305, 0.43, 0.305);
    // Lüftungsschlitze seitlich
    for (const u of [0.03, 0.47]) {
      for (let i = 0; i < 7; i++) {
        const v = 0.42 + i * 0.045;
        g.fillStyle = '#121418';
        g.beginPath();
        g.moveTo((u - 0.018) * W, v * H); g.lineTo((u + 0.018) * W, (v - 0.02) * H); g.lineTo((u + 0.018) * W, (v - 0.005) * H); g.lineTo((u - 0.018) * W, (v + 0.015) * H);
        g.closePath(); g.fill();
      }
    }
    // Schrauben an der Haube
    g.fillStyle = '#9aa1ab';
    for (const [u, v] of [[0.09, 0.33], [0.41, 0.33], [0.09, 0.9], [0.41, 0.9], [0.62, 0.1], [0.88, 0.1]]) { g.beginPath(); g.arc(u * W, v * H, 4, 0, TAU); g.fill(); }
    // RRacer-Studios-Bildmarke oben auf der Haube. Die Textur liegt in v gespiegelt auf der Haube (flipY),
    // darum wird hier gespiegelt gezeichnet: von der Verfolgerkamera aus steht das Logo richtig herum.
    g.save(); g.translate(0.25 * W, 0.6 * H); g.scale(1, -1);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(0, 0, 66, 0, TAU); g.fill();
    drawRREmblem(g, 0, 0, 62);
    g.restore();
  });
}

// Schriftzug „BERGRETTUNG“ für die Tunnel-Seiten
function textDecal(text, sub, w = 1024, h = 160) {
  return canvasTex(w, h, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.font = `italic 900 ${H * 0.56}px Arial Black, Arial, sans-serif`;
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = H * 0.09; g.strokeStyle = GRAPHITE; g.strokeText(text, W * 0.03, H * 0.38);
    g.fillStyle = WHITE; g.fillText(text, W * 0.03, H * 0.38);
    // Reflexstreifen mit Schachbrett-Ende
    const y = H * 0.76, hh = H * 0.14;
    g.fillStyle = REFLECT; g.fillRect(W * 0.03, y, W * 0.7, hh);
    for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? REFLECT : ORANGE_D; g.fillRect(W * (0.74 + i * 0.023), y, W * 0.023, hh); }
    if (sub) { g.font = `700 ${H * 0.16}px Arial, sans-serif`; g.fillStyle = WHITE; g.fillText(sub, W * 0.74, H * 0.42); }
  });
}

// RRacer-Studios-Logo als Aufkleber (Bildmarke + Schriftzug + Linien), transparenter Hintergrund
function rrDecal(w = 512, h = 256) {
  return canvasTex(w, h, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    drawRREmblem(g, H * 0.5, H * 0.5, H * 0.44);
    drawRRWordmark(g, H * 1.02, H * 0.46, W - H * 1.08, H * 0.27, WHITE, '#ff2a1f', 'left', '#05070a');
    drawRRLines(g, H * 1.02, W - H * 0.06, H * 0.7, Math.max(2, H * 0.03));
  });
}

// Eigenes Emblem (ohne Kreuz, ohne echtes Logo): Schild, zwei Gipfel, Seilbogen, Puls-Linie
export function drawEmblem(g, cx, cy, R) {
  g.save();
  g.translate(cx, cy);
  const shield = () => {
    g.beginPath();
    g.moveTo(-R * 0.82, -R * 0.9); g.lineTo(R * 0.82, -R * 0.9);
    g.quadraticCurveTo(R * 0.92, R * 0.1, 0, R);
    g.quadraticCurveTo(-R * 0.92, R * 0.1, -R * 0.82, -R * 0.9);
    g.closePath();
  };
  shield(); g.fillStyle = WHITE; g.fill();
  g.lineWidth = R * 0.1; g.strokeStyle = GRAPHITE; g.stroke();
  g.save(); shield(); g.clip();
  g.fillStyle = '#1d3d6b'; g.fillRect(-R, -R, 2 * R, R * 0.9);
  // Gipfel
  g.fillStyle = WHITE;
  g.beginPath(); g.moveTo(-R, R * 0.1); g.lineTo(-R * 0.3, -R * 0.62); g.lineTo(0, -R * 0.3); g.lineTo(R * 0.3, -R * 0.75); g.lineTo(R, R * 0.1); g.closePath(); g.fill();
  g.fillStyle = ORANGE;
  g.beginPath(); g.moveTo(-R, R * 0.1); g.lineTo(-R * 0.3, -R * 0.2); g.lineTo(0, R * 0.0); g.lineTo(R * 0.3, -R * 0.32); g.lineTo(R, R * 0.1); g.lineTo(R, R); g.lineTo(-R, R); g.closePath(); g.fill();
  // Puls-Linie
  g.strokeStyle = WHITE; g.lineWidth = R * 0.09; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(-R * 0.75, R * 0.35); g.lineTo(-R * 0.25, R * 0.35); g.lineTo(-R * 0.1, R * 0.05); g.lineTo(R * 0.08, R * 0.62); g.lineTo(R * 0.22, R * 0.35); g.lineTo(R * 0.75, R * 0.35); g.stroke();
  g.restore();
  // Seilbogen oben
  g.strokeStyle = ORANGE; g.lineWidth = R * 0.08;
  g.beginPath(); g.arc(0, -R * 0.9, R * 0.5, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
  g.restore();
}

function emblemTex() {
  return canvasTex(256, 256, (g, W) => { g.clearRect(0, 0, W, W); drawEmblem(g, W / 2, W / 2 + 10, W * 0.42); });
}

function plateTex() {
  return canvasTex(512, 128, (g, W, H) => {
    g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = '#1d3d6b'; g.fillRect(10, 10, 64, H - 20);
    g.fillStyle = '#fff'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText('GS', 42, H - 26);
    g.fillStyle = '#111'; g.font = 'bold 78px "DIN Alternate", Arial Narrow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('OWNER-1', W / 2 + 34, H / 2 + 4);
  });
}

// Rettungstasche: Cordura-Gewebe in Signal-Orange, zwei Reflexbänder rundherum
function bagTex() {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 4) { g.fillStyle = y % 8 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; g.fillRect(0, y, W, 2); }
    for (let x = 0; x < W; x += 4) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(x, 0, 2, H); }
    for (const v of [0.3, 0.7]) {
      g.fillStyle = '#cfd6dd'; g.fillRect(0, H * v - 9, W, 18);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(0, H * v - 9, W, 3);
    }
    // Reißverschluss
    g.fillStyle = '#20242b'; g.fillRect(W * 0.24, 0, 5, H);
  });
}

function labelTex(text) {
  return canvasTex(512, 96, (g, W, H) => {
    g.fillStyle = NAVY; g.fillRect(0, 0, W, H);
    g.strokeStyle = REFLECT; g.lineWidth = 6; g.strokeRect(4, 4, W - 8, H - 8);
    g.fillStyle = WHITE; g.font = 'italic 900 56px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, W / 2, H / 2 + 2);
  });
}

// Sitzbezug mit Steppnähten (Rautenmuster) + Bump
function seatTex(bump = false) {
  return canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = bump ? '#808080' : '#1c1d21'; g.fillRect(0, 0, W, H);
    if (!bump) {
      // feine Narbung
      for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
      // orange Seitenwangen
      g.fillStyle = NAVY; g.fillRect(0, 0, W * 0.12, H); g.fillRect(W * 0.88, 0, W * 0.12, H);
    }
    const n = 8;
    for (let i = -n; i < n * 2; i++) {
      for (const dir of [1, -1]) {
        g.beginPath();
        g.moveTo(W * 0.14, (i / n) * H); g.lineTo(W * 0.86, (i / n) * H + dir * W * 0.72);
        if (bump) { g.strokeStyle = '#3a3a3a'; g.lineWidth = 9; g.stroke(); }
        g.setLineDash(bump ? [] : [7, 6]);
        g.strokeStyle = bump ? '#5a5a5a' : SKY; g.lineWidth = bump ? 3 : 2.2; g.stroke();
        g.setLineDash([]);
      }
    }
    // Randnaht
    g.setLineDash([8, 6]); g.strokeStyle = bump ? '#444' : '#d9d9d9'; g.lineWidth = 2.5;
    for (const x of [0.12, 0.88]) { g.beginPath(); g.moveTo(W * x, 0); g.lineTo(W * x, H); g.stroke(); }
    g.setLineDash([]);
  }, { repeat: true, srgb: !bump });
}

// Raupe: Gummistollen mit Metall-Krallen
function trackTex() {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#161719'; g.fillRect(0, 0, W, H);
    for (let r = 0; r < 4; r++) {
      const y = r * (H / 4);
      g.fillStyle = '#2b2d31';
      g.fillRect(W * 0.04, y + 4, W * 0.4, H / 4 - 22);
      g.fillRect(W * 0.56, y + 4 + (r % 2 ? 10 : 0), W * 0.4, H / 4 - 22);
      g.fillStyle = '#3a3d42'; g.fillRect(W * 0.04, y + 4, W * 0.4, 4); g.fillRect(W * 0.56, y + 4 + (r % 2 ? 10 : 0), W * 0.4, 4);
      g.fillStyle = '#a7adb5';
      g.fillRect(W * 0.26, y + 10, 12, 10); g.fillRect(W * 0.7, y + 10, 12, 10);
    }
  }, { repeat: true });
}

function treadPlateTex() {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#7d848d'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = '#2a2e33'; g.beginPath(); g.ellipse(x * 32 + 16, y * 32 + 16, 9, 6, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x * 32 + 4, y * 32 + 2, 22, 2);
    }
  }, { repeat: true });
}

// ---------- Geometrie-Helfer ----------
const se = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), 2 / p);

// Loft aus Superellipsen-Querschnitten entlang z. sec: {z, w, top, bot, p}
function loft(sections, segs = 28, { a0 = 0, a1 = TAU, capStart = false, capEnd = false } = {}) {
  const pos = [], uv = [], idx = [];
  const ring = segs + 1;
  sections.forEach((s, j) => {
    const cy = (s.top + s.bot) / 2, hh = (s.top - s.bot) / 2;
    for (let i = 0; i <= segs; i++) {
      const th = a0 + (a1 - a0) * (i / segs);
      pos.push(se(Math.cos(th), s.p || 2.4) * s.w, cy + se(Math.sin(th), s.p || 2.4) * hh, s.z);
      uv.push(th / TAU, j / (sections.length - 1));
    }
  });
  for (let j = 0; j < sections.length - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * ring + i, b = a + 1, c = a + ring, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (j, flip) => {
    const s = sections[j];
    const ci = pos.length / 3;
    pos.push(0, (s.top + s.bot) / 2, s.z); uv.push(0.5, j / (sections.length - 1));
    for (let i = 0; i < segs; i++) {
      const a = j * ring + i, b = a + 1;
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(sections.length - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Rohr entlang Punkten
function tube(points, r = 0.018, seg = 24, radial = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p))), closed, 'catmullrom', 0.2);
  return new THREE.TubeGeometry(curve, seg, r, radial, closed);
}

// Schraubenfeder
function coil(len, r, wire, turns) {
  const pts = [];
  const n = turns * 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector3(Math.cos(t * turns * TAU) * r, t * len, Math.sin(t * turns * TAU) * r));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, wire, 5, false);
}

// abgerundete Box als Extrusion (Profil in xy, extrudiert entlang z)
function roundBox(w, h, d, r = 0.03) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: r * 0.6, bevelSize: r * 0.6, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -d / 2);
  return g;
}

// Raupenbahn: konvexe Hülle um Kreise, gleichmäßig neu abgetastet (yz-Ebene)
function beltPath(circles, n = 120) {
  const pts = [];
  for (const [z, y, r] of circles) for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; pts.push([z + Math.cos(a) * r, y + Math.sin(a) * r]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
  // Länge und gleichmäßige Abtastung
  const L = [0];
  for (let i = 1; i <= hull.length; i++) { const a = hull[i - 1], b = hull[i % hull.length]; L.push(L[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = L[L.length - 1];
  const out = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const d = (i / n) * total;
    while (L[k + 1] < d) k++;
    const a = hull[k], b = hull[(k + 1) % hull.length];
    const t = (d - L[k]) / (L[k + 1] - L[k] || 1);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { pts: out, length: total };
}

function beltGeo(path, half, thick = 0.035) {
  const { pts, length } = path;
  const n = pts.length;
  const pos = [], uv = [], idx = [];
  // Mittelpunkt für die Außenrichtung
  let cz = 0, cy = 0;
  for (const p of pts) { cz += p[0]; cy += p[1]; }
  cz /= n; cy /= n;
  let acc = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n], q = pts[(i + 1) % n];
    if (i > 0) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    // Normale nach außen
    let tz = q[0] - p[0], ty = q[1] - p[1];
    const tl = Math.hypot(tz, ty) || 1; tz /= tl; ty /= tl;
    let nz = ty, ny = -tz;
    if ((p[0] - cz) * nz + (p[1] - cy) * ny < 0) { nz = -nz; ny = -ny; }
    const v = acc / 0.25;
    for (const [x, o] of [[half, thick], [-half, thick], [half, 0], [-half, 0]]) {
      pos.push(x, p[1] + ny * o, p[0] + nz * o);
      uv.push(x > 0 ? 0 : 1, v);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = i * 4, b = (i + 1) * 4;
    idx.push(a, b, a + 1, a + 1, b, b + 1); // außen
    idx.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2); // innen
    idx.push(a, a + 2, b, a + 2, b + 2, b); // Seite links
    idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3); // Seite rechts
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.length = length;
  return g;
}

// Statische Teile mit gleichem Material zu einem Mesh zusammenfassen (weniger Draw-Calls)
function mergeStatic(group) {
  const bins = new Map();
  for (const o of group.children) {
    if (!o.isMesh || o.children.length || Array.isArray(o.material) || o.name) continue;
    const key = `${o.material.uuid}:${o.renderOrder}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(o);
  }
  const nm = new THREE.Matrix3();
  for (const list of bins.values()) {
    if (list.length < 2) continue;
    const P = [], N = [], U = [];
    for (const o of list) {
      o.updateMatrix();
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(o.matrix);
      nm.getNormalMatrix(o.matrix);
      P.push(g.attributes.position.array);
      N.push(g.attributes.normal.array);
      U.push(g.attributes.uv ? g.attributes.uv.array : new Float32Array(g.attributes.position.count * 2));
      g.dispose();
      o.geometry.dispose();
      group.remove(o);
    }
    const cat = (arrs) => { const n = arrs.reduce((a, b) => a + b.length, 0); const out = new Float32Array(n); let k = 0; for (const a of arrs) { out.set(a, k); k += a.length; } return out; };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(cat(P), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(cat(N), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(cat(U), 2));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, list[0].material);
    m.renderOrder = list[0].renderOrder;
    group.add(m);
  }
}

// ---------- Modell ----------
export class RescueSledModel {
  constructor({ envMap = null, shadows = true, akja = false } = {}) {
    this.envMap = envMap;
    this.group = new THREE.Group();
    this.group.name = 'rescue-sled';
    this.body = new THREE.Group(); // gefedert
    this.group.add(this.body);
    this.akja = new THREE.Group();
    this.akja.name = 'rescue-akja';
    this.wheels = [];
    this.beacons = [];
    this.skis = [];
    this.t = 0;
    this.trackOffset = 0;
    this.lightsOn = false;
    this.beaconOn = true;
    this.brake = 0;
    this.build();
    if (akja) this.buildAkja(); // der Akja bleibt bei Saltos/Loopings weg (würde mitfliegen)
    for (const g of [this.body, this.akja, this.trackGroup, this.bars, ...this.skis.map((s) => s.g)]) mergeStatic(g);
    for (const root of [this.group, this.akja]) {
      root.traverse((o) => {
        if (!o.isMesh) return;
        const tr = o.material.transparent || o.material.blending === THREE.AdditiveBlending;
        o.castShadow = shadows && !tr;
        o.receiveShadow = !tr;
      });
    }
  }

  std(color, rough = 0.5, metal = 0, extra = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMap: this.envMap, envMapIntensity: 0.7, ...extra });
  }

  add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  }

  build() {
    const B = this.body;
    // Materialien
    const paint = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: fairingTex(), roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12, envMap: this.envMap, envMapIntensity: 0.9 });
    const orange = new THREE.MeshPhysicalMaterial({ color: ORANGE, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15, envMap: this.envMap, envMapIntensity: 0.8 });
    const navy = new THREE.MeshPhysicalMaterial({ color: NAVY, roughness: 0.3, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.1, envMap: this.envMap, envMapIntensity: 0.9 });
    const graphite = this.std(GRAPHITE, 0.55, 0.2);
    const black = this.std('#101114', 0.7, 0.1);
    const rubber = this.std('#141416', 0.9, 0);
    const alu = this.std('#b9c0c8', 0.28, 0.9);
    const chrome = this.std('#e8ecf0', 0.08, 1);
    const steelDark = this.std('#3b4048', 0.4, 0.8);
    const springMat = this.std('#ffb21a', 0.35, 0.6);
    const reflect = this.std(REFLECT, 0.25, 0.5, { emissive: new THREE.Color(REFLECT), emissiveIntensity: 0.12 });
    const white = this.std(WHITE, 0.4, 0.05);
    this.mats = { paint, orange, graphite, black, rubber, alu, chrome };

    // --- Verkleidung (Nase bis Armaturenbrett) ---
    // flache, keilförmige Haube: tiefe Nase, steigt zur Scheibe an, fast senkrechte Seitenteile
    const secs = [
      { z: 1.72, w: 0.10, top: 0.50, bot: 0.38, p: 2.4 },
      { z: 1.66, w: 0.25, top: 0.57, bot: 0.29, p: 3.0 },
      { z: 1.52, w: 0.40, top: 0.65, bot: 0.22, p: 3.4 },
      { z: 1.30, w: 0.50, top: 0.75, bot: 0.20, p: 3.8 },
      { z: 1.05, w: 0.55, top: 0.84, bot: 0.20, p: 4.0 },
      { z: 0.80, w: 0.55, top: 0.92, bot: 0.22, p: 4.0 },
      { z: 0.58, w: 0.50, top: 0.98, bot: 0.28, p: 3.6 },
      { z: 0.42, w: 0.44, top: 0.99, bot: 0.34, p: 3.2 },
    ];
    this.fairingSecs = secs;
    this.add(B, loft(secs, 40, { capStart: true }), paint);
    // Armaturenbrett hinten zu (dunkel)
    const dash = loft([{ z: 0.42, w: 0.44, top: 0.99, bot: 0.34, p: 3.2 }, { z: 0.37, w: 0.40, top: 0.95, bot: 0.40, p: 3.2 }], 40, { capEnd: true });
    this.add(B, dash, graphite);
    // Instrument: Display mit Tacho-Ring
    const disp = this.add(B, new THREE.CylinderGeometry(0.075, 0.075, 0.03, 24), black, 0, 1.02, 0.43, -0.9);
    const dispFace = canvasTex(128, 128, (g) => {
      g.fillStyle = '#050608'; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#ff7a2a'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 48, Math.PI * 0.75, Math.PI * 2.1); g.stroke();
      g.fillStyle = '#9fe8ff'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText('112', 64, 74);
      g.font = '12px Arial'; g.fillText('BERG', 64, 96);
    });
    this.add(disp, new THREE.CircleGeometry(0.066, 24), new THREE.MeshBasicMaterial({ map: dispFace, toneMapped: false }), 0, 0.016, 0, -Math.PI / 2);

    // Scheinwerfer-Gruppe in der Nase: zwei kantige Linsen + V-förmiges Tagfahrlicht
    this.headMat = new THREE.MeshStandardMaterial({ color: '#dfe9f5', roughness: 0.05, metalness: 0.2, emissive: new THREE.Color('#eaf4ff'), emissiveIntensity: 0.15, envMap: this.envMap });
    this.drlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.4, 2.6), toneMapped: false });
    for (const s of [1, -1]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.05), this.headMat);
      lens.position.set(s * 0.17, 0.52, 1.6); lens.rotation.set(-0.35, s * 0.6, s * 0.1);
      B.add(lens);
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.04), black);
      bezel.position.copy(lens.position).add(new THREE.Vector3(s * 0.006, 0, -0.012)); bezel.rotation.copy(lens.rotation);
      B.add(bezel);
      // Tagfahrlicht-Streifen schräg (V)
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.014, 0.02), this.drlMat);
      drl.position.set(s * 0.15, 0.6, 1.54); drl.rotation.set(-0.45, s * 0.55, s * -0.3);
      B.add(drl);
    }
    // Lufteinlass unten in der Nase mit Gitter
    this.add(B, new THREE.BoxGeometry(0.36, 0.07, 0.05), black, 0, 0.36, 1.66, 0.35);
    for (let i = -3; i <= 3; i++) this.add(B, new THREE.BoxGeometry(0.012, 0.06, 0.04), graphite, i * 0.045, 0.36, 1.675, 0.35);
    // Frontbügel (Rammschutz)
    this.add(B, tube([[0.34, 0.26, 1.52], [0.33, 0.38, 1.78], [0.12, 0.42, 1.86], [-0.12, 0.42, 1.86], [-0.33, 0.38, 1.78], [-0.34, 0.26, 1.52]], 0.02, 30), alu);
    // Abschleppöse vorne
    this.add(B, new THREE.TorusGeometry(0.035, 0.009, 6, 14), steelDark, 0, 0.33, 1.84, 0, Math.PI / 2, 0);

    // Windschutzscheibe (getönt, durchsichtig) mit schwarzem Rand
    const glass = new THREE.MeshPhysicalMaterial({ color: '#a8c6dc', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.5, envMap: this.envMap, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
    const scr = loft([
      { z: 0.84, w: 0.42, top: 0.96, bot: 0.90, p: 3 },
      { z: 0.64, w: 0.37, top: 1.16, bot: 1.06, p: 3 },
      { z: 0.50, w: 0.30, top: 1.32, bot: 1.20, p: 3 },
    ], 24, { a0: 0.12, a1: Math.PI - 0.12 });
    const screen = this.add(B, scr, glass);
    screen.renderOrder = 2;
    const rimPts = [];
    for (const [z, w, y] of [[0.84, 0.42, 0.93], [0.64, 0.37, 1.12], [0.50, 0.30, 1.28]]) rimPts.push([w * 0.99, y, z]);
    this.add(B, tube(rimPts, 0.012, 12), black);
    this.add(B, tube(rimPts.map(([x, y, z]) => [-x, y, z]), 0.012, 12), black);
    this.add(B, tube([[0.29, 1.31, 0.5], [0.15, 1.35, 0.5], [0, 1.36, 0.5], [-0.15, 1.35, 0.5], [-0.29, 1.31, 0.5]], 0.012, 16), black);
    this.add(B, tube([[0.41, 0.95, 0.84], [0.2, 0.97, 0.85], [0, 0.975, 0.85], [-0.2, 0.97, 0.85], [-0.41, 0.95, 0.84]], 0.014, 16), black);

    // --- Tunnel über der Raupe ---
    const tShape = new THREE.Shape();
    tShape.moveTo(-0.3, 0.3); tShape.lineTo(-0.3, 0.6); tShape.quadraticCurveTo(-0.3, 0.66, -0.24, 0.66);
    tShape.lineTo(0.24, 0.66); tShape.quadraticCurveTo(0.3, 0.66, 0.3, 0.6); tShape.lineTo(0.3, 0.3); tShape.lineTo(0.27, 0.3);
    tShape.lineTo(0.27, 0.62); tShape.lineTo(-0.27, 0.62); tShape.lineTo(-0.27, 0.3); tShape.closePath();
    const tunnel = new THREE.ExtrudeGeometry(tShape, { depth: 1.9, bevelEnabled: false });
    tunnel.translate(0, 0, -1.55);
    this.add(B, tunnel, navy);
    // Trittbretter mit Lochblech + Reflexkante
    const plateMap = treadPlateTex();
    if (plateMap) plateMap.repeat.set(1.2, 4);
    const treadPlate = this.std('#c3c9cf', 0.4, 0.85, { map: plateMap });
    for (const s of [1, -1]) {
      this.add(B, new THREE.BoxGeometry(0.2, 0.02, 1.0), treadPlate, s * 0.4, 0.31, -0.25);
      this.add(B, new THREE.BoxGeometry(0.015, 0.06, 1.0), alu, s * 0.505, 0.33, -0.25);
      this.add(B, new THREE.BoxGeometry(0.004, 0.025, 0.9), reflect, s * 0.514, 0.335, -0.25);
      // Fußschlaufe vorn
      this.add(B, tube([[s * 0.32, 0.33, 0.22], [s * 0.42, 0.42, 0.25], [s * 0.5, 0.33, 0.2]], 0.014, 10), black);
    }
    // Schriftzug „BERGRETTUNG“ auf beiden Tunnel-Seiten
    const tx = textDecal('BERGRETTUNG', 'OWNER-1');
    const decalMat = new THREE.MeshStandardMaterial({ map: tx, transparent: true, roughness: 0.4, envMap: this.envMap, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    for (const s of [1, -1]) {
      // Text liest sich auf beiden Seiten von außen richtig
      this.add(B, new THREE.PlaneGeometry(1.5, 0.234), decalMat, s * 0.302, 0.47, -0.58, 0, s * Math.PI / 2, 0);
    }
    // Emblem an den Verkleidungs-Seiten
    const em = emblemTex();
    const emMat = new THREE.MeshStandardMaterial({ map: em, transparent: true, roughness: 0.35, envMap: this.envMap, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false });
    for (const s of [1, -1]) {
      const w = 0.55;
      this.add(B, new THREE.PlaneGeometry(0.22, 0.22), emMat, s * (w + 0.008), 0.54, 1.0, 0, s * Math.PI / 2, 0);
    }
    // Emblem vorne auf der Nase
    this.add(B, new THREE.PlaneGeometry(0.11, 0.11), emMat, 0, 0.6, 1.615, -0.75, 0, 0);

    // --- Sitz (gesteppt) ---
    const seatMap = seatTex(false), seatBump = seatTex(true);
    if (seatMap) { seatMap.repeat.set(1, 2.5); seatBump.repeat.set(1, 2.5); }
    const seatMat = this.std('#ffffff', 0.62, 0, { map: seatMap, bumpMap: seatBump, bumpScale: 1.2 });
    const seat = loft([
      { z: 0.30, w: 0.17, top: 0.86, bot: 0.66, p: 3 },
      { z: 0.18, w: 0.22, top: 0.86, bot: 0.64, p: 3.6 },
      { z: -0.2, w: 0.23, top: 0.82, bot: 0.64, p: 4 },
      { z: -0.7, w: 0.23, top: 0.84, bot: 0.64, p: 4 },
      { z: -1.0, w: 0.22, top: 0.86, bot: 0.64, p: 3.6 },
      { z: -1.08, w: 0.18, top: 0.84, bot: 0.66, p: 3 },
    ], 28, { a0: -0.2, a1: Math.PI + 0.2, capStart: true, capEnd: true });
    this.add(B, seat, seatMat);
    // Haltegriff hinten
    this.add(B, tube([[0.25, 0.66, -0.98], [0.28, 0.8, -1.12], [0, 0.84, -1.2], [-0.28, 0.8, -1.12], [-0.25, 0.66, -0.98]], 0.016, 24), black);

    // --- Heck: Gepäckträger, Rettungsbox, Schaufel, Sonde ---
    this.add(B, new THREE.BoxGeometry(0.56, 0.02, 0.45), alu, 0, 0.67, -1.33);
    for (const s of [1, -1]) this.add(B, tube([[s * 0.29, 0.67, -1.1], [s * 0.3, 0.75, -1.12], [s * 0.3, 0.75, -1.55], [s * 0.29, 0.67, -1.56]], 0.012, 12), alu);
    // Rettungstasche (orange, weich, mit Reflexband, Gurten und Griff) statt einer harten Box
    const bagMat = this.std('#ff6a13', 0.78, 0, { map: bagTex() });
    const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 6, 18), bagMat);
    bag.rotation.z = Math.PI / 2;
    bag.scale.set(1, 1, 1.25);
    bag.position.set(0, 0.86, -1.33);
    B.add(bag);
    // zweite, kleinere Tasche obenauf (Erste-Hilfe-Rolle)
    this.add(B, new THREE.PlaneGeometry(0.34, 0.064), this.std('#ffffff', 0.5, 0, { map: labelTex('BERGRETTUNG'), polygonOffset: true, polygonOffsetFactor: -2 }), 0, 0.88, -1.548, 0, Math.PI, 0);
    const roll = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.22, 4, 14), this.std('#d23a1b', 0.8));
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 1.07, -1.38);
    B.add(roll);
    const strapM = this.std('#141922', 0.85);
    for (const z of [-1.2, -1.46]) {
      this.add(B, new THREE.TorusGeometry(0.205, 0.012, 6, 24), strapM, 0, 0.86, z, 0, 0, 0).scale.set(1.25, 1, 1);
      this.add(B, new THREE.BoxGeometry(0.06, 0.035, 0.03), chrome, 0.24, 0.9, z);
    }
    this.add(B, tube([[0.12, 1.03, -1.33], [0.06, 1.1, -1.33], [-0.06, 1.1, -1.33], [-0.12, 1.03, -1.33]], 0.012, 10), strapM);
    // Schaufel links an der Box
    const shovel = new THREE.Group();
    shovel.position.set(0.31, 0.84, -1.33);
    B.add(shovel);
    const blade = new THREE.Shape();
    blade.moveTo(-0.11, 0); blade.lineTo(0.11, 0); blade.lineTo(0.12, 0.22); blade.quadraticCurveTo(0, 0.27, -0.12, 0.22); blade.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 0.008, bevelEnabled: false });
    this.add(shovel, bladeGeo, this.std('#ff8a1e', 0.35, 0.6), 0.004, -0.12, -0.02, 0, Math.PI / 2, Math.PI / 2);
    this.add(shovel, new THREE.CylinderGeometry(0.014, 0.014, 0.6, 10), alu, 0.012, 0, -0.32, Math.PI / 2, 0, 0);
    this.add(shovel, new THREE.BoxGeometry(0.03, 0.03, 0.11), black, 0.012, 0, -0.63, 0, 0, 0);
    // Sonde rechts (Segmente mit Markierungen)
    for (let i = 0; i < 6; i++) this.add(B, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), i % 2 ? alu : this.std('#d23a1b', 0.4, 0.5), -0.31, 0.78, -1.12 - i * 0.12, Math.PI / 2, 0, 0);
    // Haltegurte

    // --- Signalmast hinten links mit blauer Rundumleuchte (wie bei echten Einsatzschlitten, eigenes Design) ---
    this.add(B, new THREE.CylinderGeometry(0.014, 0.018, 0.95, 10), steelDark, 0.27, 1.12, -1.56, -0.12, 0, 0);
    this.add(B, new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10), black, 0.27, 0.68, -1.51);
    this.add(B, new THREE.TorusGeometry(0.02, 0.005, 6, 12), alu, 0.27, 1.0, -1.575, Math.PI / 2 - 0.12, 0, 0);
    this.mastBeacon = this.makeBeacon(B, '#1f6bff', 0.27, 1.6, -1.62, 1.35, 0, 1);
    // RRacer-Studios-Aufkleber (Seiten der Verkleidung, Heck)
    const rr = rrDecal();
    const rrMat = new THREE.MeshStandardMaterial({ map: rr, transparent: true, roughness: 0.35, envMap: this.envMap, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false });
    for (const s of [1, -1]) this.add(B, new THREE.PlaneGeometry(0.4, 0.2), rrMat, s * 0.556, 0.66, 0.72, 0, s * Math.PI / 2, 0.06 * s);
    this.add(B, new THREE.PlaneGeometry(0.36, 0.18), rrMat, 0, 0.42, -1.608, 0.1, Math.PI, 0);

    // --- Lichtbalken mit drehenden Rundumleuchten (offener Bügel) ---
    for (const s of [1, -1]) this.add(B, tube([[s * 0.3, 0.68, -1.06], [s * 0.3, 1.05, -1.06], [s * 0.27, 1.26, -1.08], [s * 0.2, 1.3, -1.08]], 0.019, 16), alu);
    this.add(B, new THREE.CylinderGeometry(0.019, 0.019, 0.42, 10), alu, 0, 1.3, -1.08, 0, 0, Math.PI / 2);
    const barGeo = roundBox(0.82, 0.07, 0.16, 0.025);
    this.add(B, barGeo, black, 0, 1.37, -1.08);
    const beaconCols = [['#ff8a00', 1], ['#1f6bff', 0.5], ['#1f6bff', -0.5], ['#ff8a00', -1]];
    beaconCols.forEach(([col, xs], i) => this.makeBeacon(B, col, xs * 0.3, 1.41, -1.08, 1, i % 2 ? Math.PI * 0.5 : 0, i < 2 ? 1 : -1));

    // --- Lenker (lenkt) ---
    const bars = new THREE.Group();
    bars.position.set(0, 1.0, 0.38);
    bars.rotation.x = -0.35;
    B.add(bars);
    this.bars = new THREE.Group();
    bars.add(this.bars);
    const hb = this.bars;
    const guardMat = orange.clone();
    guardMat.side = THREE.DoubleSide;
    this.add(hb, new THREE.CylinderGeometry(0.025, 0.03, 0.2, 10), steelDark, 0, 0.1, 0);
    this.add(hb, roundBox(0.12, 0.05, 0.08, 0.015), black, 0, 0.2, 0);
    this.add(hb, tube([[-0.5, 0.26, -0.06], [-0.3, 0.24, -0.02], [-0.08, 0.21, 0], [0.08, 0.21, 0], [0.3, 0.24, -0.02], [0.5, 0.26, -0.06]], 0.014, 24), black);
    for (const s of [1, -1]) {
      // Griffe (beheizt, mit Rillen)
      this.add(hb, new THREE.CylinderGeometry(0.019, 0.019, 0.13, 12), rubber, s * 0.44, 0.255, -0.05, 0, 0, Math.PI / 2 + s * 0.08);
      for (let k = 0; k < 4; k++) this.add(hb, new THREE.TorusGeometry(0.0195, 0.003, 4, 12), black, s * (0.39 + k * 0.03), 0.254, -0.05, 0, Math.PI / 2, 0);
      // Handprotektoren (geschwungene Schalen)
      const guard = loft([
        { z: 0.0, w: 0.012, top: 0.02, bot: -0.02, p: 2 },
        { z: 0.06, w: 0.06, top: 0.06, bot: -0.03, p: 2.5 },
        { z: 0.11, w: 0.075, top: 0.07, bot: -0.02, p: 2.5 },
        { z: 0.15, w: 0.05, top: 0.05, bot: 0.0, p: 2 },
      ], 16, { a0: -0.6, a1: Math.PI + 0.6 });
      this.add(hb, guard, guardMat, s * 0.43, 0.27, -0.0, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      // Spiegel am Stiel
      this.add(hb, tube([[s * 0.34, 0.27, -0.02], [s * 0.38, 0.38, 0.03], [s * 0.42, 0.44, 0.04]], 0.007, 8), black);
      const mir = this.add(hb, new THREE.CylinderGeometry(0.055, 0.055, 0.02, 18), black, s * 0.43, 0.46, 0.05, 1.35, 0, s * 0.3);
      this.add(mir, new THREE.CircleGeometry(0.048, 18), new THREE.MeshStandardMaterial({ color: '#cfe0ee', metalness: 1, roughness: 0.02, envMap: this.envMap }), 0, -0.0105, 0, Math.PI / 2, 0, 0);
      // Daumengas / Bremshebel
      this.add(hb, new THREE.BoxGeometry(0.03, 0.012, 0.05), alu, s * 0.36, 0.25, 0.03, 0, 0, 0);
    }

    // --- Kufen mit Querlenkern und Federbeinen ---
    for (const s of [1, -1]) {
      const sx = s * 0.52;
      // Querlenker (oben/unten), Doppelrohr
      for (const [y0, y1] of [[0.44, 0.47], [0.27, 0.25]]) {
        this.add(B, tube([[s * 0.2, y0, 1.02], [sx - s * 0.04, y1, SLED_DIM.frontSki]], 0.014, 4), graphite);
        this.add(B, tube([[s * 0.2, y0, 1.34], [sx - s * 0.04, y1, SLED_DIM.frontSki]], 0.014, 4), graphite);
      }
      // Achsschenkel
      this.add(B, new THREE.CylinderGeometry(0.025, 0.025, 0.28, 10), steelDark, sx, 0.33, SLED_DIM.frontSki);
      // Federbein: Dämpfer + gelbe Feder
      const shock = new THREE.Group();
      shock.position.set(sx - s * 0.03, 0.27, SLED_DIM.frontSki - 0.04);
      const top = new THREE.Vector3(s * 0.22, 0.66, 1.08);
      const dir = top.clone().sub(shock.position);
      const len = dir.length();
      shock.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      B.add(shock);
      this.add(shock, new THREE.CylinderGeometry(0.022, 0.022, len * 0.55, 10), chrome, 0, len * 0.3, 0);
      this.add(shock, new THREE.CylinderGeometry(0.03, 0.03, len * 0.5, 10), steelDark, 0, len * 0.72, 0);
      this.add(shock, coil(len * 0.62, 0.042, 0.008, 7), springMat, 0, len * 0.22, 0);
      // Kufe (eigene Gruppe, lenkt und folgt dem Boden)
      const ski = new THREE.Group();
      ski.position.set(sx, 0.0, SLED_DIM.frontSki);
      this.group.add(ski);
      const skiShape = loft([
        { z: -0.5, w: 0.07, top: 0.05, bot: 0.015, p: 4 },
        { z: -0.2, w: 0.085, top: 0.06, bot: 0.012, p: 4 },
        { z: 0.25, w: 0.085, top: 0.06, bot: 0.012, p: 4 },
        { z: 0.45, w: 0.08, top: 0.09, bot: 0.04, p: 4 },
        { z: 0.58, w: 0.07, top: 0.17, bot: 0.12, p: 4 },
        { z: 0.64, w: 0.055, top: 0.27, bot: 0.22, p: 4 },
      ], 16, { capStart: true, capEnd: true });
      this.add(ski, skiShape, black);
      // Kiel + Hartmetall-Läufer
      this.add(ski, new THREE.BoxGeometry(0.02, 0.025, 0.9), steelDark, 0, 0.0, 0.0);
      // Kufen-Griff vorne
      this.add(ski, new THREE.TorusGeometry(0.07, 0.011, 6, 16, Math.PI), alu, 0, 0.17, 0.5, -0.9, Math.PI / 2, 0);
      // Lager
      this.add(ski, new THREE.BoxGeometry(0.05, 0.08, 0.12), graphite, 0, 0.09, 0);
      this.add(ski, new THREE.PlaneGeometry(0.03, 0.5), reflect, s * 0.087, 0.04, -0.05, 0, s * Math.PI / 2, 0);
      this.skis.push({ g: ski, side: s });
    }

    // --- Raupe mit Laufrädern ---
    const track = new THREE.Group();
    this.group.add(track);
    this.trackGroup = track;
    const path = beltPath([[-1.32, 0.17, 0.17], [-0.05, 0.08, 0.08], [0.24, 0.34, 0.11]], 140);
    const tt = trackTex();
    if (tt) tt.repeat.set(1, 1);
    this.trackTex = tt;
    const belt = beltGeo(path, 0.22, 0.04);
    this.beltLength = path.length;
    this.add(track, belt, this.std('#ffffff', 0.85, 0.05, { map: tt, side: THREE.DoubleSide }));
    // Gleitschienen, Laufräder, hintere Spannrollen, Antriebsrad
    for (const s of [1, -1]) this.add(track, new THREE.BoxGeometry(0.03, 0.04, 1.3), alu, s * 0.11, 0.065, -0.65);
    const wheelGeo = (r, w) => { const g = new THREE.CylinderGeometry(r, r, w, 18); g.rotateZ(Math.PI / 2); return g; };
    const hubMat = this.std('#d8dde3', 0.3, 0.8);
    const addWheel = (x, y, z, r, w) => {
      const wg = new THREE.Group(); wg.position.set(x, y, z); track.add(wg);
      this.add(wg, wheelGeo(r, w), this.std('#202226', 0.6));
      this.add(wg, wheelGeo(r * 0.55, w + 0.006), hubMat);
      // Speichen sichtbar machen (drehen)
      for (let k = 0; k < 3; k++) this.add(wg, new THREE.BoxGeometry(w + 0.01, r * 1.5, r * 0.18), hubMat, 0, 0, 0, (k / 3) * Math.PI, 0, 0);
      this.wheels.push({ g: wg, r });
    };
    for (const s of [1, -1]) {
      addWheel(s * 0.15, 0.17, -1.32, 0.15, 0.04);
      addWheel(s * 0.15, 0.115, -0.88, 0.075, 0.035);
      addWheel(s * 0.15, 0.115, -0.5, 0.075, 0.035);
      addWheel(s * 0.06, 0.3, -0.62, 0.065, 0.03);
      addWheel(s * 0.12, 0.34, 0.24, 0.1, 0.05);
    }
    // hintere Federung: Schwinge, Dämpfer mit Feder
    for (const s of [1, -1]) this.add(track, tube([[s * 0.11, 0.3, -0.1], [s * 0.11, 0.15, -0.7], [s * 0.13, 0.17, -1.32]], 0.016, 8), graphite);
    const rs = new THREE.Group(); rs.position.set(0, 0.1, -0.85); rs.rotation.x = -0.9; track.add(rs);
    this.add(rs, new THREE.CylinderGeometry(0.025, 0.025, 0.42, 10), chrome, 0, 0.21, 0);
    this.add(rs, coil(0.32, 0.045, 0.009, 7), springMat, 0, 0.05, 0);
    // Schneeklappe hinten mit Emblem + Kennzeichen
    const flapMat = this.std('#141416', 0.85, 0, { side: THREE.DoubleSide });
    this.add(B, new THREE.PlaneGeometry(0.52, 0.28), flapMat, 0, 0.36, -1.6, 0.1, Math.PI, 0);
    const plate = this.add(B, new THREE.PlaneGeometry(0.34, 0.085), new THREE.MeshStandardMaterial({ map: plateTex(), roughness: 0.35, metalness: 0.2, envMap: this.envMap }), 0, 0.53, -1.606, 0, Math.PI, 0);
    plate.name = 'plate';
    // Rücklicht (hell beim Bremsen)
    this.tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.03, 0.02), toneMapped: false });
    this.add(B, roundBox(0.34, 0.035, 0.03, 0.01), this.tailMat, 0, 0.615, -1.57);
    for (const s of [1, -1]) this.add(B, new THREE.BoxGeometry(0.06, 0.03, 0.02), this.std('#ff9d00', 0.2, 0, { emissive: new THREE.Color('#ff7a00'), emissiveIntensity: 0.6 }), s * 0.23, 0.615, -1.575);
    // Reflex-Chevrons am Heck
    for (const s of [1, -1]) this.add(B, new THREE.PlaneGeometry(0.06, 0.2), reflect, s * 0.28, 0.42, -1.607, 0, Math.PI, 0);
    // Heckbügel + Anhängerkupplung
    this.add(B, tube([[0.3, 0.5, -1.45], [0.32, 0.36, -1.62], [0, 0.32, -1.66], [-0.32, 0.36, -1.62], [-0.3, 0.5, -1.45]], 0.018, 24), alu);
    this.add(B, new THREE.BoxGeometry(0.05, 0.05, 0.16), steelDark, 0, SLED_DIM.hitch.y, SLED_DIM.hitch.z + 0.06);
    this.add(B, new THREE.SphereGeometry(0.03, 12, 8), chrome, 0, SLED_DIM.hitch.y + 0.03, SLED_DIM.hitch.z);

    // --- Auspuff (rechts unten an der Verkleidung) ---
    this.add(B, tube([[-0.42, 0.3, 0.75], [-0.52, 0.27, 0.55], [-0.54, 0.26, 0.4]], 0.032, 10), steelDark);
    this.exhaustTip = this.add(B, new THREE.CylinderGeometry(0.04, 0.034, 0.1, 14, 1, true), chrome, -0.545, 0.26, 0.36, Math.PI / 2, 0, 0);
    this.add(B, new THREE.CircleGeometry(0.03, 12), black, -0.545, 0.26, 0.311, 0, Math.PI, 0);

    // --- Scheinwerfer-Licht: SpotLight (immer da, Helligkeit wird geschaltet → keine Shader-Neukompilierung) ---
    this.spot = new THREE.SpotLight('#fff6e8', 0, 70, 0.55, 0.45, 1.2);
    this.spot.position.set(0, 0.7, 1.6);
    this.spot.target.position.set(0, -0.6, 12);
    B.add(this.spot, this.spot.target);
    // weicher Lichtkegel (sichtbar bei Nebel/Dämmerung)
    this.coneMat = new THREE.MeshBasicMaterial({ color: '#fff4d8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    for (const s of [1, -1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7, 20, 1, true), this.coneMat);
      cone.rotation.x = -Math.PI / 2 + 0.08; cone.position.set(s * 0.17, 0.4, 5.1);
      cone.renderOrder = 4;
      B.add(cone);
    }
    this.white = white;
  }

  // Rundumleuchte: Kuppel, drehender Reflektor mit Lampe, weicher Lichtkegel
  makeBeacon(parent, col, x, y, z, size = 1, phase = 0, dir = 1) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(size);
    parent.add(g);
    const c = new THREE.Color(col);
    const domeMat = new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: 0.55, roughness: 0.1, emissive: c, emissiveIntensity: 0.3, depthWrite: false, envMap: this.envMap });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.025, 20), this.mats.black);
    g.add(base);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.08, 20), domeMat);
    dome.position.y = 0.04; dome.renderOrder = 3;
    g.add(dome);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 8, 0, TAU, 0, Math.PI / 2), domeMat);
    cap.position.y = 0.08; cap.renderOrder = 3;
    g.add(cap);
    const rot = new THREE.Group(); rot.position.y = 0.045; g.add(rot);
    const refl = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 12, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.1, envMap: this.envMap, side: THREE.DoubleSide }));
    rot.add(refl);
    const bulbMat = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(3), toneMapped: false });
    rot.add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), bulbMat));
    const beamMat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 12, 1, true), beamMat);
    beam.rotation.z = Math.PI / 2; beam.position.x = -0.29;
    beam.renderOrder = 4;
    rot.add(beam);
    const b = { rot, domeMat, bulbMat, beamMat, color: c, phase, dir, beam };
    this.beacons.push(b);
    return b;
  }

  // Akja (Rettungswanne) mit Trage, wird hinten angehängt (optional)
  buildAkja() {
    const A = this.akja;
    const hull = new THREE.MeshPhysicalMaterial({ color: '#e63d17', roughness: 0.38, clearcoat: 0.7, envMap: this.envMap, envMapIntensity: 0.7 });
    const inner = this.std('#d9dde2', 0.6, 0.05, { side: THREE.BackSide });
    const L = SLED_DIM.akjaLen / 2;
    const secs = [
      { z: L, w: 0.12, top: 0.36, bot: 0.24, p: 2 },
      { z: L - 0.12, w: 0.27, top: 0.36, bot: 0.06, p: 2.3 },
      { z: L - 0.4, w: 0.32, top: 0.34, bot: 0.0, p: 2.6 },
      { z: -L + 0.25, w: 0.32, top: 0.34, bot: 0.0, p: 2.6 },
      { z: -L + 0.05, w: 0.27, top: 0.34, bot: 0.04, p: 2.3 },
      { z: -L, w: 0.18, top: 0.34, bot: 0.14, p: 2 },
    ];
    // Wanne: offene Schale (unten herum), außen orange, innen hell
    const shell = loft(secs, 30, { a0: Math.PI * 0.98, a1: TAU + 0.02 * Math.PI, capStart: false });
    this.add(A, shell, hull);
    this.add(A, shell.clone(), inner);
    // Kante oben (Rohr-Handlauf)
    for (const s of [1, -1]) {
      this.add(A, tube(secs.map((q) => [s * (q.w + 0.012), q.top + 0.02, q.z]), 0.018, 30), this.std('#c8cdd3', 0.3, 0.85));
      // Griffe
      for (const z of [0.6, 0, -0.6]) this.add(A, new THREE.TorusGeometry(0.05, 0.01, 6, 12, Math.PI), this.std('#1d1f23', 0.7), s * 0.35, 0.36, z, 0, s * Math.PI / 2, 0);
    }
    // Kufen unter der Wanne
    for (const s of [1, -1]) this.add(A, new THREE.BoxGeometry(0.03, 0.025, 1.7), this.std('#2b2f35', 0.4, 0.7), s * 0.16, 0.01, 0);
    // Trage: gepolsterte Matratze, Kopfschutz, Gurte mit Schnallen
    const pad = this.std('#3d4a5c', 0.85);
    this.add(A, roundBox(0.48, 0.08, 1.7, 0.035), pad, 0, 0.12, -0.05);
    const head = loft([
      { z: 0.62, w: 0.22, top: 0.36, bot: 0.1, p: 2.4 },
      { z: 0.8, w: 0.24, top: 0.38, bot: 0.1, p: 2.4 },
    ], 16, { a0: -0.1, a1: Math.PI + 0.1, capEnd: true });
    this.add(A, head, this.std('#ff8a1e', 0.5, 0, { side: THREE.DoubleSide }));
    const strap = this.std('#2457b8', 0.75);
    for (const z of [0.4, 0.0, -0.45]) {
      this.add(A, new THREE.BoxGeometry(0.62, 0.012, 0.05), strap, 0, 0.18, z);
      this.add(A, new THREE.BoxGeometry(0.07, 0.02, 0.06), this.std('#c8cdd3', 0.3, 0.9), 0, 0.19, z);
    }
    // Schriftzug außen
    const tx = textDecal('BERGRETTUNG', '', 1024, 160);
    const dm = new THREE.MeshStandardMaterial({ map: tx, transparent: true, roughness: 0.4, envMap: this.envMap, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    for (const s of [1, -1]) this.add(A, new THREE.PlaneGeometry(1.1, 0.17), dm, s * 0.33, 0.2, -0.05, 0, s * Math.PI / 2, 0);
    // Deichsel: A-Rahmen zur Kupplung (Länge folgt SLED_DIM.towLen)
    const tow = new THREE.Group();
    tow.position.set(0, 0.25, L);
    A.add(tow);
    const steel = this.std('#c8cdd3', 0.3, 0.85);
    this.add(tow, tube([[0.22, 0, 0], [0.12, 0.03, SLED_DIM.towLen * 0.5], [0, 0.05, SLED_DIM.towLen]], 0.016, 10), steel);
    this.add(tow, tube([[-0.22, 0, 0], [-0.12, 0.03, SLED_DIM.towLen * 0.5], [0, 0.05, SLED_DIM.towLen]], 0.016, 10), steel);
    this.add(tow, new THREE.CylinderGeometry(0.025, 0.025, 0.06, 10), this.std('#1d1f23', 0.6), 0, 0.05, SLED_DIM.towLen);
    this.towBar = tow;
  }

  // Animation pro Frame. st: { dt, steer, trackSpeed, bob, pitch, roll, brake, lights, beacon, throttle, rpm, skiPitch:[l,r], skiDy:[l,r] }
  update(st) {
    const dt = st.dt || 0.016;
    this.t += dt;
    // Federung: Aufbau bewegt sich gegenüber Kufen/Raupe
    this.body.position.y = st.bob || 0;
    this.body.rotation.set(st.pitch || 0, 0, st.roll || 0);
    // Lenker + Kufen
    const steer = st.steer || 0;
    this.bars.rotation.y = -steer * 0.42; // rechts lenken (+1) dreht den Lenker nach rechts (-y)
    for (let i = 0; i < this.skis.length; i++) {
      const sk = this.skis[i];
      sk.g.rotation.set(-(st.skiPitch?.[i] || 0), -steer * 0.32, 0);
      sk.g.position.y = st.skiDy?.[i] || 0;
    }
    // Raupe: Textur läuft, Räder drehen
    const v = st.trackSpeed || 0;
    this.trackOffset = (this.trackOffset + v * dt / 0.25) % 1000;
    if (this.trackTex) this.trackTex.offset.y = -this.trackOffset;
    for (const w of this.wheels) w.g.rotation.x += (v / w.r) * dt;
    // Licht
    const lights = !!st.lights;
    this.spot.intensity = lights ? 38 : 0;
    this.coneMat.opacity = lights ? 0.018 : 0;
    this.headMat.emissiveIntensity = lights ? 3.2 : 0.15;
    const br = st.brake ? 1 : 0;
    this.brake += (br - this.brake) * Math.min(1, dt * 12);
    this.tailMat.color.setRGB(0.7 + this.brake * 3, 0.03 + this.brake * 0.08, 0.02);
    // Rundumleuchten: langsame Drehung (0,8 Umdrehungen/s → Aufblitzen < 1 Hz, weit unter 3 Hz)
    const on = st.beacon !== false;
    for (const b of this.beacons) {
      b.rot.rotation.y += on ? b.dir * TAU * 0.8 * dt : 0;
      b.rot.visible = true;
      b.beam.visible = on;
      // weiches Pulsieren der Kuppel mit dem Reflektor (kein hartes Blitzen)
      const k = on ? 0.5 + 0.5 * Math.cos(b.rot.rotation.y + b.phase) : 0;
      b.domeMat.emissiveIntensity = on ? 0.6 + k * 2.2 : 0.15;
      b.bulbMat.color.copy(b.color).multiplyScalar(on ? 3 : 0.4);
      b.beamMat.opacity = on ? 0.05 + k * 0.1 : 0;
    }
    this.drlMat.color.setRGB(2.2, 2.4, 2.6);
  }

  // Akja an der Kupplung ausrichten: pos = Mittelpunkt, quat = Ausrichtung
  placeAkja(pos, quat) {
    this.akja.position.copy(pos);
    this.akja.quaternion.copy(quat);
  }

  dispose() {
    for (const root of [this.group, this.akja]) {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { if (m.map) m.map.dispose(); if (m.bumpMap) m.bumpMap.dispose(); m.dispose(); }
      });
      root.removeFromParent();
    }
  }
}
