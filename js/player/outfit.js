// Geometrie-Bausteine für die Kleidung: Stoffröhren aus Ringen (Rumpf, Ärmel, Hosenbeine, Kragen)
// mit prozeduralen Falten, dazu die Regenbogen-Textur für verspiegelte Brillengläser.

import * as THREE from 'three';

const hasDom = typeof document !== 'undefined';
const TAU = Math.PI * 2;
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

// Ringe: { y, rx, rf, rb, z = 0, drop = 0 } – rx halbe Breite, rf/rb Tiefe nach vorne/hinten,
// drop senkt den Ring hinten ab (längerer Rücken). Querschnitt ist eine Superellipse (pow > 2 = kantiger).
// fold(a, t, y) liefert eine radiale Abweichung (Falten), t = 0..1 entlang der Ringe.
// u läuft ab vorne (+z) über links (+x) rundherum, v von unten nach oben (passt zum Jackenmuster).
export function shellGeo(rings, { segs = 24, pow = 2, fold = null, sub = 1, aStart = 0, aLen = TAU, capTop = false } = {}) {
  // Ringe linear verfeinern, damit Falten genug Auflösung haben
  const R = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    for (let k = 0; k < sub; k++) {
      const f = k / sub;
      const m = (p, d = 0) => (a[p] ?? d) + ((b[p] ?? d) - (a[p] ?? d)) * f;
      R.push({ y: m('y'), rx: m('rx'), rf: m('rf'), rb: m('rb'), z: m('z'), drop: m('drop') });
    }
  }
  const last = rings[rings.length - 1];
  R.push({ z: 0, drop: 0, ...last });
  let yMin = Infinity, yMax = -Infinity;
  for (const r of R) { yMin = Math.min(yMin, r.y); yMax = Math.max(yMax, r.y); }
  const full = aLen >= TAU - 1e-6;
  const e = 2 / pow;
  const pos = [], uv = [], idx = [];
  const row = segs + 1;
  R.forEach((r, i) => {
    const t = i / (R.length - 1);
    for (let j = 0; j <= segs; j++) {
      const a = aStart + (j / segs) * aLen;
      const s = Math.sin(a), c = Math.cos(a);
      let k = 1 + (fold ? fold(a, t, r.y) : 0);
      const x = spow(s, e) * r.rx * k;
      const z = spow(c, e) * (c > 0 ? r.rf : r.rb) * k + r.z;
      const y = r.y - (r.drop || 0) * (1 - c) * 0.5;
      pos.push(x, y, z);
      uv.push(full ? j / segs : (a / TAU) % 1, (r.y - yMin) / (yMax - yMin || 1));
    }
  });
  for (let i = 0; i < R.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * row + j, b = a + row;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  let top = -1;
  if (capTop) {
    const r = R[R.length - 1];
    top = pos.length / 3;
    pos.push(0, r.y, r.z || 0);
    uv.push(0.5, 1);
    const base = (R.length - 1) * row;
    for (let j = 0; j < segs; j++) idx.push(base + j, top, base + j + 1);
  }
  // Wicklung prüfen: Normale des ersten Vierecks muss nach außen zeigen
  const P = (n) => new THREE.Vector3(pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2]);
  const q = Math.floor(segs / 4);
  const p0 = P(q), p1 = P(q + row), p2 = P(q + 1);
  const n = new THREE.Vector3().crossVectors(p1.sub(p0), p2.sub(p0));
  const out = new THREE.Vector3(p0.x, 0, p0.z - (R[0].z || 0));
  if (n.dot(out) < 0) for (let i = 0; i < idx.length; i += 3) { const tmp = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = tmp; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Naht vorne glätten (erste und letzte Spalte teilen sich die Normale)
  if (full) {
    const nm = g.attributes.normal;
    for (let i = 0; i < R.length; i++) {
      const a = i * row, b = a + segs;
      const x = nm.getX(a) + nm.getX(b), y = nm.getY(a) + nm.getY(b), z = nm.getZ(a) + nm.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      nm.setXYZ(a, x / l, y / l, z / l);
      nm.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}

// Kugelsegment mit Knautsch-Falten (Kapuze, Taschen)
export function crumple(geo, amt, seed = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amt * (Math.sin(x * 37 + y * 23 + seed) * 0.6 + Math.sin(z * 41 - y * 17 + seed * 2.3) * 0.4);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

// Regenbogen-Verlauf für verspiegelte Gläser (v = unten → oben)
let iriTex = null;
export function iridiumTexture() {
  if (!hasDom) return null;
  if (iriTex) return iriTex;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#6a3cff');
  gr.addColorStop(0.3, '#ff3fb4');
  gr.addColorStop(0.55, '#ff9a1f');
  gr.addColorStop(0.8, '#2fe0a0');
  gr.addColorStop(1, '#1fa8ff');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 64);
  iriTex = new THREE.CanvasTexture(c);
  iriTex.colorSpace = THREE.SRGBColorSpace;
  return iriTex;
}

// Spiegelglas: oben hell (Himmel), harte Horizontkante, unten dunkler (Schnee/Schatten) – mit der Brillenfarbe getönt
let mirTex = null;
export function mirrorLensTexture() {
  if (!hasDom) return null;
  if (mirTex) return mirTex;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.42, '#e2e2e2');
  gr.addColorStop(0.5, '#9a9a9a');
  gr.addColorStop(0.62, '#8a8a8a');
  gr.addColorStop(1, '#666666');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 64);
  mirTex = new THREE.CanvasTexture(c);
  mirTex.colorSpace = THREE.SRGBColorSpace;
  return mirTex;
}

// Handschuh-Faust um den Stockgriff (linke Hand; rechts per scale.x = -1): Handrücken außen (+x),
// gekrümmte Finger vorne (+z) mit Rillen, kleiner Finger schmaler, oben Übergang zur Stulpe.
// Fäustling: glatter, größerer Fingerteil ohne Rillen.
const gloveCache = {};
export function gloveGeometry(mitten = false) {
  const key = mitten ? 'm' : 'g';
  if (gloveCache[key]) return gloveCache[key];
  const g = new THREE.SphereGeometry(1, 22, 18);
  const p = g.attributes.position;
  const X = mitten ? 0.038 : 0.034, Y = mitten ? 0.056 : 0.05, Z = mitten ? 0.056 : 0.05;
  const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    // Superellipsoid: kantiger als eine Kugel
    let x = spow(p.getX(i), 0.75) * X, y = spow(p.getY(i), 0.8) * Y, z = spow(p.getZ(i), 0.7) * Z;
    const front = sm(0.0, 0.6 * Z, z);
    if (!mitten) {
      // Fingerrillen (vier Finger übereinander) und Knöchelreihe außen vorne
      const f = Math.abs(Math.sin(Math.PI * (y + Y * 0.9) / (Y * 0.45)));
      z += front * 0.005 * (f - 0.55);
      x += 0.003 * sm(0.4 * X, X, x) * sm(0.2 * Z, Z, z) * f;
    } else {
      z += front * 0.004 * Math.sin(Math.PI * (y + Y) / (2 * Y)); // Fingerteil bauscht sich
    }
    // kleiner Finger unten schmaler, Handrücken leicht gewölbt
    const low = sm(0, -Y, y);
    x *= 1 - 0.12 * low;
    z *= 1 - 0.14 * low * front;
    x += 0.003 * sm(0, X, x) * (1 - Math.abs(y / Y));
    // oben zum Handgelenk hin rund verjüngen
    const top = sm(0.45 * Y, Y, y);
    x *= 1 - 0.25 * top;
    z *= 1 - 0.3 * top;
    p.setXYZ(i, x, y, z - 0.006 * top);
  }
  g.computeVertexNormals();
  gloveCache[key] = g;
  return g;
}

// Daumen: gebogener Schlauch (zwei Glieder) aus Ringen
const thumbCache = {};
export function thumbGeometry(mitten = false) {
  const key = mitten ? 'm' : 'g';
  if (thumbCache[key]) return thumbCache[key];
  const r = mitten ? 0.019 : 0.0145, L = mitten ? 0.05 : 0.046;
  const g = new THREE.CapsuleGeometry(r, L, 4, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Biegung nach vorne (Gelenk in der Mitte), Spitze leicht abgeflacht
    const t = (y + L / 2 + r) / (L + 2 * r);
    const bend = 0.6 * Math.max(0, t - 0.45);
    p.setXYZ(i, x * (1 - 0.15 * t), y, z * (1 - 0.1 * t) + bend * 0.06 * t);
  }
  g.computeVertexNormals();
  thumbCache[key] = g;
  return g;
}
