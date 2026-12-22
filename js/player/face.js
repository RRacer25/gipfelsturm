// Realistischer Kopf: modellierter Schädel mit Kiefer, Wangenknochen, Nase, Lippen, Ohren und Hals,
// dazu eine prozedural gemalte Haut-Textur (Brauen, Lidstrich, Lippen, Röte, Bart) und echte Augäpfel.
// Alles im Code erzeugt; Geometrien und Texturen werden zwischen Fahrern geteilt (Cache).
// Kopf-Koordinaten: +z vorne, +y oben, +x links; Ursprung etwa auf Augenhöhe.

import * as THREE from 'three';

const hasDom = typeof document !== 'undefined';
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (dx, dy, sx, sy) => { const e = (dx * dx) / (sx * sx) + (dy * dy) / (sy * sy); return e > 10 ? 0 : Math.exp(-e); };

// Hauttöne: Grundfarbe, Röte (Wangen/Lippen), Lippenfarbe, Unterton für Schatten
export const SKIN_TONES = {
  fair: { base: [246, 206, 178], blush: [236, 150, 140], lip: [196, 112, 110], shade: [176, 110, 96] },
  light: { base: [234, 182, 146], blush: [222, 132, 116], lip: [184, 98, 92], shade: [160, 96, 78] },
  medium: { base: [210, 150, 106], blush: [200, 112, 90], lip: [166, 88, 80], shade: [138, 82, 58] },
  olive: { base: [180, 134, 94], blush: [178, 104, 80], lip: [148, 82, 72], shade: [118, 74, 50] },
  brown: { base: [138, 92, 62], blush: [140, 74, 58], lip: [112, 60, 54], shade: [86, 52, 36] },
  dark: { base: [94, 62, 44], blush: [100, 54, 44], lip: [84, 46, 42], shade: [56, 34, 24] },
};

// Gesichtsformen: Breite, Kieferverjüngung, Kinn, Wangenknochen, Länge des Untergesichts, Brauenform
export const FACE_SHAPES = {
  oval: { w: 1, jaw: 0.13, chin: 1, chinW: 1.3, cheek: 1, len: 1, brow: 'soft' },
  square: { w: 1.04, jaw: 0.05, chin: 1.1, chinW: 1.8, cheek: 1.2, len: 0.97, brow: 'straight' },
  narrow: { w: 0.95, jaw: 0.2, chin: 0.9, chinW: 1.05, cheek: 0.8, len: 1.08, brow: 'arched' },
};

const IRIS = {
  brown: ['#86592f', '#4a2c14'],
  blue: ['#7aa6d2', '#34608c'],
  green: ['#6f8f4e', '#33492a'],
  grey: ['#8b97a2', '#465360'],
};

// Augen-Layout (Kopf-Koordinaten)
const EYE_X = 0.031, EYE_Y = 0.0, EYE_HW = 0.0128, EYE_UP = 0.0047, EYE_LO = 0.0037;

// Gitter mit höherer Dichte im Gesicht: Dichtefunktion → Stützstellen über die Verteilungsfunktion
function warp(n, dens) {
  const M = 1024, cdf = new Float64Array(M + 1);
  for (let i = 1; i <= M; i++) cdf[i] = cdf[i - 1] + dens((i - 0.5) / M);
  const tot = cdf[M];
  for (let i = 0; i <= M; i++) cdf[i] /= tot;
  // u (0..1, gleichmäßig) → x (Domäne, verdichtet)
  const xAt = (u) => {
    let lo = 0, hi = M;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] < u) lo = m; else hi = m; }
    const f = (u - cdf[lo]) / Math.max(1e-12, cdf[hi] - cdf[lo]);
    return (lo + f) / M;
  };
  const xs = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) xs[i] = xAt(i / n);
  return { xs, xAt };
}

const AZ = warp(54, (x) => 0.3 + 1.7 * Math.exp(-(((x - 0.5) / 0.13) ** 2)));
const PO = warp(48, (x) => 0.35 + 1.8 * Math.exp(-(((x - 0.6) / 0.15) ** 2)));

// Grundform (Schädel + Kiefer) für Azimut a (0 = vorne) und Polwinkel th (0 = oben)
function basePoint(a, th, S, o) {
  const st = Math.sin(th);
  let x = Math.sin(a) * st, y = Math.cos(th), z = Math.cos(a) * st;
  // Unterseite nach hinten kippen: Pol verschwindet im Hals, Kinn wandert nach vorne unten
  const g = 0.55 * sstep(0.05, -1, y);
  const cy = Math.cos(g), sy = Math.sin(g);
  const y2 = y * cy - z * sy, z2 = y * sy + z * cy;
  y = y2; z = z2;
  const up = sstep(-0.2, 0.2, y), fr = sstep(-0.25, 0.25, z);
  // Ellipsoid: oben 11,2 cm, unten länger (Kinn), hinten voller (Hinterkopf)
  const X = x * 0.075 * S.w * (1 + 0.05 * (1 - fr) * up);
  let Y = y * (0.113 * up + 0.118 * S.len * (1 - up));
  let Z = z * (0.094 * fr + 0.104 * (1 - fr));
  o.set(X, Y, Z);
  // Kiefer: Untergesicht wird nach vorne schmaler (Kinn), hinten bleibt der Kieferwinkel
  const low = sstep(-0.015, -0.115, Y);
  const front = sstep(-0.01, 0.07, Z);
  o.x *= 1 - low * (S.jaw * front + 0.06 * (1 - front));
  // Kinn nach vorne, Kinnunterseite flacher
  o.z += low * front * 0.014 * S.chin;
  // Stirn: vorne flacher, Schläfen leicht eingezogen
  const fh = sstep(0.0, 0.06, Y) * fr;
  o.z += fh * 0.004 * (1 - (X / 0.075) ** 2);
  o.x *= 1 - 0.06 * sstep(0.01, 0.06, Y) * sstep(0.0, 0.06, Z);
  // Wangen nach vorne: Gesicht flacher (kein Kugelkopf)
  const ax = Math.abs(o.x) / 0.075;
  o.z += 0.011 * S.cheek * Math.sin(Math.PI * clamp(ax, 0, 1)) ** 2 * gauss(0, o.y + 0.03, 1, 0.05) * fr;
  // Hinterkopf → Nacken: unten hinten etwas einziehen
  o.z += 0.012 * sstep(-0.02, -0.09, o.y) * (1 - fr);
  return o;
}

// Schädelpunkt der Grundform (für Haaransatz und Frisuren), th = Polwinkel ab Scheitel
export function skullPoint(a, th, shape, o) {
  return basePoint(a, th, FACE_SHAPES[shape] || FACE_SHAPES.oval, o);
}

// Augenöffnung (Mandelform): >0 innen, mit weicher Kante. Liefert auch die Lidkante für die Bemalung.
function almond(x, y) {
  const q = (Math.abs(x) - EYE_X) / EYE_HW;
  if (q <= -1 || q >= 1) return -1;
  const sh = 1 - q * q;
  // Oberlid innen höher (leicht schräg), Unterlid flacher
  const yu = EYE_Y + EYE_UP * Math.pow(sh, 0.8) + 0.0012 * q;
  const yl = EYE_Y - EYE_LO * Math.pow(sh, 0.9) + 0.0006 * q;
  return Math.min(yu - y, y - yl);
}

// Gesichtsdetails als Verschiebung nach vorne (Meter). bx/by sind Koordinaten der Grundform.
function featureDz(bx, by, S, beard) {
  const x = Math.abs(bx), y = by;
  let d = 0;
  // Brauenbogen, Augenhöhlen, Lider
  d += 0.0055 * gauss(x - 0.03, y - 0.027, 0.028, 0.01);
  d -= 0.0062 * gauss(x - 0.031, y - 0.003, 0.016, 0.011);
  d += 0.0016 * gauss(x - 0.031, y - 0.008, 0.012, 0.0035); // Oberlid-Wulst
  d += 0.0012 * gauss(x - 0.031, y + 0.0075, 0.012, 0.003); // Unterlid
  const am = almond(bx, by);
  if (am > -0.0015) d -= 0.0075 * sstep(-0.0012, 0.0012, am);
  // Wangenknochen
  d += 0.0045 * S.cheek * gauss(x - 0.047, y + 0.017, 0.017, 0.012);
  // Nasenwurzel, Rücken, Spitze, Flügel
  const ny = clamp((0.018 - y) / 0.062, 0, 1); // 0 an der Nasenwurzel, 1 an der Spitze
  const nh = y > 0.018 ? 0.0045 * gauss(0, y - 0.018, 1, 0.012) : 0.0045 + 0.0175 * Math.pow(ny, 1.2);
  const under = y < -0.044 ? sstep(-0.044, -0.05, y) : 0; // Unterseite fällt steil ab
  d += nh * (1 - under) * Math.exp(-(x * x) / ((0.0052 + 0.004 * ny) ** 2)) * (y > -0.052 ? 1 : 0);
  d += 0.0052 * gauss(x - 0.0108, y + 0.0405, 0.0068, 0.006); // Nasenflügel
  d += 0.0032 * gauss(x, y + 0.0375, 0.0068, 0.006); // Nasenspitze (Knorpel)
  d += 0.0045 * gauss(x, y + 0.046, 0.005, 0.0035); // Nasensteg
  d -= 0.0016 * gauss(x - 0.008, y + 0.0455, 0.0028, 0.0018); // Nasenloch
  // Nasolabialfalte leicht eingezogen
  d -= 0.0016 * gauss(x - 0.025, y + 0.05 - (x - 0.025) * 0.6, 0.004, 0.012);
  // Oberlippe mit Philtrum, Unterlippe, Mundspalte, Mundwinkel
  d += 0.0032 * gauss(x, y + 0.059, 0.02, 0.006);
  d -= 0.0012 * gauss(x, y + 0.054, 0.0035, 0.004); // Philtrum-Rinne
  d += 0.0045 * gauss(x, y + 0.0715, 0.018, 0.0062);
  d -= 0.0018 * gauss(x, y + 0.0655, 0.022, 0.0012) * sstep(0.028, 0.018, x);
  d -= 0.002 * gauss(x - 0.025, y + 0.0648, 0.004, 0.004);
  // Kinnfurche und Kinn
  d -= 0.0028 * gauss(x, y + 0.083, 0.016, 0.0045);
  d += 0.006 * S.chin * gauss(x / S.chinW, y + 0.1, 0.017, 0.012);
  // Vollbart trägt auf
  if (beard === 'beard') d += 0.004 * beardMask(bx, by, 0);
  return d;
}

// Bart-Bereich (0..1): Kinn, Kiefer, Oberlippe; Lippen und Wangen oben frei
function beardMask(x, y, z) {
  const ax = Math.abs(x);
  let m = sstep(-0.035, -0.06, y + ax * 0.35); // unterhalb der Wangenlinie
  m *= 1 - gauss(ax, y + 0.0655, 0.024, 0.0105) * 0.95; // Lippen frei
  m = Math.max(m, gauss(ax, y + 0.053, 0.022, 0.004)); // Schnurrbart
  m *= sstep(0.01, 0.045, z + 0.06); // nicht im Nacken
  return clamp(m, 0, 1);
}

// Geometrie-Cache je Gesichtsform/Bart
const geoCache = new Map();
export function headGeometry(shape = 'oval', beard = 'none') {
  const key = `${shape}|${beard === 'beard' ? 'b' : ''}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const S = FACE_SHAPES[shape] || FACE_SHAPES.oval;
  const nA = AZ.xs.length - 1, nP = PO.xs.length - 1;
  const pos = [], uv = [], idx = [], base = [];
  const o = new THREE.Vector3();
  for (let j = 0; j <= nP; j++) {
    const th = PO.xs[j] * Math.PI;
    for (let i = 0; i <= nA; i++) {
      const a = (AZ.xs[i] - 0.5) * TAU;
      basePoint(a, th, S, o);
      base.push(o.x, o.y, o.z);
      // Details nur vorne
      const w = sstep(0.02, 0.06, o.z);
      const d = w > 0 ? featureDz(o.x, o.y, S, beard) * w : 0;
      pos.push(o.x, o.y, o.z + d);
      uv.push(i / nA, 1 - j / nP);
    }
  }
  const row = nA + 1;
  for (let j = 0; j < nP; j++) {
    for (let i = 0; i < nA; i++) {
      const p = j * row + i;
      idx.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Naht hinten: Normalen beider Spalten mitteln
  const nm = g.attributes.normal;
  for (let j = 0; j <= nP; j++) {
    const p = j * row, q = p + nA;
    const x = nm.getX(p) + nm.getX(q), y = nm.getY(p) + nm.getY(q), z = nm.getZ(p) + nm.getZ(q);
    const l = Math.hypot(x, y, z) || 1;
    nm.setXYZ(p, x / l, y / l, z / l);
    nm.setXYZ(q, x / l, y / l, z / l);
  }
  // Augen: Oberfläche der Grundform an der Augenmitte (für den Sitz der Augäpfel)
  let best = 1e9, eyeZ = 0.08;
  for (let k = 0; k < base.length; k += 3) {
    if (base[k + 2] < 0) continue;
    const dd = (base[k] - EYE_X) ** 2 + (base[k + 1] - EYE_Y) ** 2;
    if (dd < best) { best = dd; eyeZ = base[k + 2]; }
  }
  g.userData.eyeZ = eyeZ;
  geoCache.set(key, g);
  return g;
}

// Ohr: abgeflachtes Ellipsoid mit Krempe (Helix) und Mulde (Ohrmuschel), außen = +x
let earGeo = null;
export function earGeometry() {
  if (earGeo) return earGeo;
  const g = new THREE.SphereGeometry(1, 12, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = Math.hypot(y, z * 1.1);
    // Außenseite: Mulde in der Mitte, Rand als Wulst; Ohrläppchen unten voller
    const out = x > 0 ? x : 0;
    const dent = out * (0.75 * Math.exp(-((r / 0.55) ** 2)) - 0.25 * Math.exp(-(((r - 0.85) / 0.15) ** 2)));
    const lobe = y < -0.5 ? 1 + 0.15 * (-y - 0.5) : 1;
    p.setXYZ(i, (x - dent * 1.1) * 0.0055, y * 0.031, z * 0.018 * lobe * (y > 0.2 ? 1.08 : 1));
  }
  g.computeVertexNormals();
  earGeo = g;
  return earGeo;
}

// Augapfel: Kugel mit Pol nach vorne (Iris über die Textur)
let eyeGeo = null;
export function eyeGeometry() {
  if (eyeGeo) return eyeGeo;
  eyeGeo = new THREE.SphereGeometry(0.0118, 16, 12);
  eyeGeo.rotateX(Math.PI / 2); // Pol (v = 0) zeigt nach +z
  return eyeGeo;
}

// Hals: leicht konisch, Kehle vorne, Nacken hinten; unten im Halstuch
let neckGeo = null;
export function neckGeometry() {
  if (neckGeo) return neckGeo;
  const g = new THREE.CylinderGeometry(0.049, 0.056, 0.13, 20, 4, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const f = z > 0 ? 0.88 : 1.04; // vorne flacher, hinten Nackenmuskeln
    p.setXYZ(i, x * 1.06, y, z * f);
  }
  g.computeVertexNormals();
  neckGeo = g;
  return neckGeo;
}

// --- Texturen --------------------------------------------------------------

// Ganzzahl-Hash (schneller als sin-Hash)
const hash = (x, y) => {
  let h = Math.imul((x | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul((y | 0) + 0x3c6ef372, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3) * 0.17;
const hexRgb = (h) => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; };

// Brauen: Bogen über dem Auge; Haarstriche durch gerichtetes Rauschen
function browMask(x, y, style) {
  const ax = Math.abs(x);
  const t = (ax - 0.012) / 0.032; // 0 innen … 1 außen
  if (t < -0.15 || t > 1.12) return 0;
  const arch = style === 'arched' ? 0.0055 : style === 'straight' ? 0.002 : 0.0038;
  const cy = 0.0195 + arch * Math.sin(Math.PI * clamp(t * 0.85 + 0.1, 0, 1)) - 0.002 * t;
  const th = (style === 'straight' ? 0.0042 : 0.0036) * (1.15 - 0.6 * t);
  const along = sstep(-0.15, 0.08, t) * sstep(1.12, 0.85, t);
  const m = sstep(th, th * 0.45, Math.abs(y - cy)) * along;
  // Haarstriche: schräg nach außen oben
  const hair = vnoise(ax * 2600 + y * 900, y * 300 - ax * 200);
  return m * (0.55 + 0.45 * hair);
}

const LASH = [30, 20, 18], INNER = [150, 96, 90], NOSTRIL = [50, 28, 24], SLIT = [70, 26, 26], SLIT_D = [40, 26, 26], GLOSS = [255, 225, 220];
const texCache = new Map();
export function faceTexture(look) {
  if (!hasDom) return null;
  const shape = FACE_SHAPES[look.face] ? look.face : 'oval';
  const tone = SKIN_TONES[look.skin] ? look.skin : 'light';
  const beard = ['stubble', 'beard'].includes(look.beard) ? look.beard : 'none';
  const hair = typeof look.hairColor === 'string' && look.hairColor[0] === '#' ? look.hairColor : '#3a2a20';
  const key = `${shape}|${tone}|${beard}|${hair}`;
  if (texCache.has(key)) return texCache.get(key);
  const S = FACE_SHAPES[shape], T = SKIN_TONES[tone];
  const HR = hexRgb(hair);
  const W = 512, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const D = img.data;
  const o = new THREE.Vector3();
  const dark = tone === 'brown' || tone === 'dark';
  let r = 0, g = 0, b = 0;
  const mix = (c, t) => { if (t <= 0) return; r += (c[0] - r) * t; g += (c[1] - g) * t; b += (c[2] - b) * t; };
  // Winkel je Spalte/Zeile vorab (spart die Suche pro Pixel)
  const colA = new Float64Array(W);
  for (let px = 0; px < W; px++) colA[px] = (AZ.xAt((px + 0.5) / W) - 0.5) * TAU;
  for (let py = 0; py < H; py++) {
    const th = PO.xAt((py + 0.5) / H) * Math.PI;
    for (let px = 0; px < W; px++) {
      basePoint(colA[px], th, S, o);
      const x = o.x, y = o.y, z = o.z, ax = Math.abs(x);
      const front = sstep(0.02, 0.06, z);
      r = T.base[0]; g = T.base[1]; b = T.base[2];
      // Hautstruktur: leichte Fleckigkeit und Poren
      const n = fbm(x * 160 + 3, y * 160 + z * 90) - 0.5;
      const pore = hash(Math.floor(x * 2400), Math.floor(y * 2400 + z * 1700)) - 0.5;
      const k = 1 + n * 0.09 + pore * 0.035;
      r *= k; g *= k; b *= k;
      if (front > 0 && ax < 0.08 && y < 0.05) { // Gesichtsdetails nur im Gesichtsfeld
        // Röte: Wangen, Nasenspitze, Ohrennähe; Stirn etwas heller
        const blush = 0.32 * gauss(ax - 0.045, y + 0.03, 0.02, 0.018) + 0.28 * gauss(ax, y + 0.038, 0.009, 0.008) + 0.12 * gauss(ax, y + 0.1, 0.02, 0.012);
        mix(T.blush, blush * front);
        const fd = featureDz(x, y, S, beard);
        // Vertiefungen dunkler (Augenhöhle, Nasenflügel-Falte, Mundwinkel), Wölbungen heller
        if (fd < 0) mix(T.shade, clamp(-fd * 80, 0, 0.55) * front);
        // gebackene Verschattung: unter den Brauen, unter Nase, Unterlippe und Kinn
        const ao = 0.35 * gauss(ax - 0.028, y - 0.013, 0.014, 0.005) + 0.4 * gauss(ax, y + 0.0485, 0.012, 0.0028)
          + 0.3 * gauss(ax, y + 0.0795, 0.014, 0.0035) + 0.25 * gauss(ax - 0.022, y + 0.064, 0.005, 0.005);
        mix(T.shade, clamp(ao, 0, 0.6) * front);
        // Augen: Lidstrich (Wimpern) oben, feine Linie unten, Lidfalte, Augenringe
        const am = almond(x, y);
        if (am > -0.004) {
          const q = (ax - EYE_X) / EYE_HW;
          const sh = 1 - q * q;
          const yu = EYE_Y + EYE_UP * Math.pow(Math.max(0, sh), 0.8) + 0.0012 * q;
          const yl = EYE_Y - EYE_LO * Math.pow(Math.max(0, sh), 0.9) + 0.0006 * q;
          if (Math.abs(q) < 1.18) {
            const lashOut = sstep(-0.6, 0.9, q * Math.sign(x) * Math.sign(x)) * 0.3 + 0.7;
            const up = gauss(0, y - yu - 0.0004, 1, 0.0009) * sstep(1.18, 0.6, Math.abs(q)) * lashOut;
            const lo = gauss(0, y - yl + 0.0002, 1, 0.0006) * sstep(1.1, 0.4, Math.abs(q)) * 0.3;
            mix(LASH, clamp(up * 0.95 + lo, 0, 0.95));
            // Innenseite (falls die Höhle sichtbar ist): rosig-dunkel
            if (am > 0) mix(INNER, 0.55);
          }
        }
        const crease = gauss(ax - EYE_X, y - 0.0105, 0.012, 0.0012);
        mix(T.shade, crease * 0.35 * front);
        mix(T.shade, gauss(ax - 0.029, y + 0.0105, 0.013, 0.004) * 0.18 * front);
        // Brauen
        const bm = browMask(x, y, S.brow);
        if (bm > 0) mix(HR, clamp(bm, 0, 1) * 0.92);
        // Nasenflügel-Falte
        const alar = Math.hypot(ax - 0.0108, (y + 0.0405) * 1.1);
        mix(T.shade, gauss(0, alar - 0.0068, 1, 0.001) * sstep(0.008, 0.014, ax) * sstep(-0.048, -0.04, y) * 0.35 * front);
        // Nasenlöcher
        mix(NOSTRIL, gauss(ax - 0.0075, y + 0.0458, 0.0028, 0.0015) * 0.85 * front);
        // Lippen: Farbe mit scharfer Kontur (Lippenrot), Mundspalte dunkel, Glanzpunkt unten
        // Oberlippe mit Amorbogen, Unterlippe voller
        const lx = ax / 0.0235;
        const bow = 0.0012 * gauss(ax - 0.006, 0, 0.004, 1) - 0.0008 * gauss(ax, 0, 0.0025, 1);
        const ulTop = -0.0655 + 0.0062 * Math.sqrt(Math.max(0, 1 - lx * lx)) + bow;
        const ul = sstep(0.0009, -0.0005, y - ulTop) * sstep(-0.0662, -0.0652, y) * sstep(1.02, 0.85, lx);
        const llBot = -0.0655 - 0.0078 * Math.pow(Math.max(0, 1 - (ax / 0.021) ** 2), 0.7);
        const ll = sstep(-0.0009, 0.0006, y - llBot) * sstep(-0.0648, -0.0658, y) * sstep(1.0, 0.8, ax / 0.021);
        const lip = clamp(ul + ll, 0, 1);
        mix(T.lip, lip * 0.85);
        mix(dark ? SLIT_D : SLIT, gauss(0, y + 0.0655 - 0.0011 * (ax / 0.024) ** 2, 1, 0.0007) * sstep(0.026, 0.019, ax));
        mix(GLOSS, gauss(ax - 0.004, y + 0.0725, 0.008, 0.0016) * 0.12 * ll);
        // Bart: Dreitage-Stoppeln als Punkte, Vollbart als dichte Haarstruktur
        if (beard !== 'none') {
          const bmask = beardMask(x, y, z);
          if (bmask > 0) {
            if (beard === 'stubble') {
              const dot = hash(Math.floor(x * 3200), Math.floor(y * 3200 + z * 900)) > 0.55 ? 1 : 0;
              mix(HR, bmask * (0.22 + 0.25 * dot));
            } else {
              const strand = vnoise(x * 900, y * 2600 + x * 600) * 0.6 + vnoise(x * 2400, y * 5200) * 0.4;
              mix(HR, bmask * (0.78 + 0.2 * strand));
              const hl = (strand - 0.5) * 30 * bmask;
              r += hl; g += hl; b += hl;
            }
          }
        }
      }
      // Ohren-/Halsbereich hinten minimal dunkler (Umgebungsverdeckung unter dem Kiefer)
      mix(T.shade, 0.3 * sstep(-0.06, -0.11, y) * (1 - front * 0.6));
      const i4 = (py * W + px) * 4;
      D[i4] = clamp(r, 0, 255); D[i4 + 1] = clamp(g, 0, 255); D[i4 + 2] = clamp(b, 0, 255); D[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}

// Hautfarbe ohne Gesicht (Ohren, Hals)
export function skinTone(look) {
  const T = SKIN_TONES[look.skin] || SKIN_TONES.light;
  return new THREE.Color(`rgb(${T.base.map(Math.round).join(',')})`);
}

// Iris-Textur: Pupille, Iris mit radialen Fasern und dunklem Rand, Lederhaut leicht rötlich am Rand
const irisCache = new Map();
export function eyeTexture(color = 'brown') {
  if (!hasDom) return null;
  const c = IRIS[color] ? color : 'brown';
  if (irisCache.has(c)) return irisCache.get(c);
  const W = 64, H = 64;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const D = img.data;
  const [ia, ib] = IRIS[c].map(hexRgb);
  for (let py = 0; py < H; py++) {
    const v = (py + 0.5) / H; // 0 = Pol vorne
    for (let px = 0; px < W; px++) {
      const u = px / W;
      let col;
      const fib = vnoise(u * 48, v * 6) * 0.6 + vnoise(u * 96, v * 3) * 0.4;
      if (v < 0.055) col = [8, 6, 6];
      else if (v < 0.165) {
        const t = (v - 0.055) / 0.11;
        const m = clamp(t * 0.9 + (fib - 0.5) * 0.6, 0, 1);
        col = ia.map((q, k) => q + (ib[k] - q) * m);
        if (t > 0.82) col = col.map((q) => q * 0.55); // Limbusring
        if (t < 0.18) col = col.map((q) => q * 0.8);
      } else {
        const t = clamp((v - 0.165) / 0.35, 0, 1);
        const vein = vnoise(u * 40, v * 20) > 0.72 ? 1 : 0;
        col = [214 - 14 * t + vein * 6 * t, 206 - 28 * t - vein * 22 * t, 199 - 32 * t - vein * 22 * t]; // nicht reinweiß, sonst wirkt der Blick starr
      }
      // Schatten des Oberlids (oben, u ≈ 0.75) und der Augenwinkel
      const lid = 1 - 0.45 * Math.max(0, -Math.sin(TAU * u)) * sstep(0.05, 0.22, v) - 0.14 * Math.abs(Math.cos(TAU * u)) * sstep(0.14, 0.3, v);
      col = col.map((q) => q * lid);
      const i4 = (py * W + px) * 4;
      D[i4] = col[0]; D[i4 + 1] = col[1]; D[i4 + 2] = col[2]; D[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  irisCache.set(c, tex);
  return tex;
}

// Hautmaterial: leichte Streuung (Sheen) für weiche, warme Kanten, ohne teures Subsurface
export function skinMaterial(look, env, withFace) {
  const T = SKIN_TONES[look.skin] || SKIN_TONES.light;
  const map = withFace ? faceTexture(look) : null;
  const m = new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : skinTone(look),
    map,
    roughness: 0.52,
    metalness: 0,
    envMap: env,
    envMapIntensity: 0.35,
    sheen: 0.6,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(`rgb(${T.blush.map(Math.round).join(',')})`),
    specularIntensity: 0.55,
    // warme Grundhelligkeit wie durchscheinende Haut (billiger Ersatz für Subsurface)
    emissive: new THREE.Color(`rgb(${T.blush.map(Math.round).join(',')})`),
    emissiveIntensity: 0.07,
  });
  return m;
}

// Kopf zusammensetzen: Schädel/Gesicht, Ohren, Augen, Hals. Liefert die Meshes (für Ego-Sicht).
export function buildFace(H, look, env) {
  const shape = FACE_SHAPES[look.face] ? look.face : 'oval';
  const beard = ['stubble', 'beard'].includes(look.beard) ? look.beard : 'none';
  const faceMat = skinMaterial(look, env, true);
  const plainMat = skinMaterial(look, env, false);
  const geo = headGeometry(shape, beard);
  const head = new THREE.Mesh(geo, faceMat);
  head.castShadow = true;
  H.add(head);
  const S = FACE_SHAPES[shape];
  for (const s of [1, -1]) {
    const ear = new THREE.Mesh(earGeometry(), plainMat);
    ear.position.set(s * 0.0715 * S.w, -0.012, -0.006);
    ear.rotation.set(0.12, s * -0.32, s * 0.08);
    ear.scale.x = s; // Außenseite zeigt nach außen
    H.add(ear);
  }
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: eyeTexture(look.eyes), roughness: 0.08, metalness: 0, envMap: env, envMapIntensity: 0.9 });
  if (!eyeMat.map) eyeMat.color.set('#e8e4df');
  const ez = geo.userData.eyeZ - 0.0062 - 0.0118 + 0.0006;
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeometry(), eyeMat);
    eye.position.set(s * EYE_X, EYE_Y + 0.0004, ez);
    eye.rotation.y = s * 0.05; // leicht nach innen
    eye.scale.set(1.08, 1, 1);
    H.add(eye);
  }
  const neck = new THREE.Mesh(neckGeometry(), plainMat);
  neck.position.set(0, -0.12, -0.012);
  neck.rotation.x = -0.12;
  H.add(neck);
  return { head, neck, faceMat, plainMat, eyeMat };
}

// Kuppel für Mütze und Helme: Unterkante folgt edge(a) (Kopfhöhe je Azimut, a = 0 vorne),
// damit Mützen/Helme vorne über den Brauen enden und seitlich die Ohren bedecken.
// band > 0: nur ein Streifen dieser Höhe über der Kante (Mützen-Umschlag, Helmrand).
export function domeGeometry({ rx, ry, rz, y0 = 0, cz = 0, edge, band = 0, segW = 32, segH = 12 }) {
  const pos = [], uv = [], idx = [];
  const thAt = (y) => Math.acos(clamp((y - y0) / ry, -1, 1));
  for (let j = 0; j <= segH; j++) {
    const t = j / segH;
    for (let i = 0; i <= segW; i++) {
      const a = Math.PI + (i / segW) * TAU; // Naht hinten
      const e = edge(a);
      const th1 = thAt(e), th0 = band > 0 ? thAt(e + band) : 0;
      const th = th0 + (th1 - th0) * t;
      pos.push(rx * Math.sin(th) * Math.sin(a), y0 + ry * Math.cos(th), cz + rz * Math.sin(th) * Math.cos(a));
      uv.push(i / segW, 1 - t);
    }
  }
  const row = segW + 1;
  for (let j = 0; j < segH; j++) {
    for (let i = 0; i < segW; i++) {
      const p = j * row + i;
      idx.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nm = g.attributes.normal;
  for (let j = 0; j <= segH; j++) {
    const p = j * row, q = p + segW;
    const x = nm.getX(p) + nm.getX(q), y = nm.getY(p) + nm.getY(q), z = nm.getZ(p) + nm.getZ(q);
    const l = Math.hypot(x, y, z) || 1;
    nm.setXYZ(p, x / l, y / l, z / l);
    nm.setXYZ(q, x / l, y / l, z / l);
  }
  return g;
}

// Unterkante als Fourier-Reihe: vorne f, seitlich s, hinten b
export const edgeFn = (f, s, b) => {
  const c1 = (f - b) / 2, c0 = (f + b) / 4 + s / 2, c2 = (f + b) / 4 - s / 2;
  return (a) => c0 + c1 * Math.cos(a) + c2 * Math.cos(2 * a);
};
