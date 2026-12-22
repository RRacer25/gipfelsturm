// Haare: Haaransatz-Kappe plus Strähnen-Karten mit gemalter Alpha-Textur (Kurz, Pferdeschwanz, lang offen,
// Zöpfe, Locken). Lange Haare hängen an wenigen Knochenketten: eine kleine Verlet-Physik im Rumpf-Raum
// rechnet Schwerkraft, Fahrtwind, Bremsen/Beschleunigen und Luftphasen; Kollision mit Kopf, Mütze/Helm,
// Kragen, Rücken und Rucksack. Feines Flattern der Spitzen zusätzlich im Vertex-Shader.
// Kopf-Koordinaten wie face.js: +z vorne, +y oben, +x links, Ursprung etwa auf Augenhöhe.

import * as THREE from 'three';
import { skullPoint, FACE_SHAPES } from './face.js';

const hasDom = typeof document !== 'undefined';
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const HAIR_STYLES = ['short', 'ponytail', 'long', 'braids', 'curls'];
// Haarfarben: natürliche Töne und zwei bunte
export const HAIR_COLORS = [
  ['#16120f', 'Schwarz'], ['#3a2a20', 'Dunkelbraun'], ['#7a5232', 'Hellbraun'], ['#d1ac70', 'Blond'],
  ['#a2502a', 'Rot'], ['#a9a5a0', 'Grau'], ['#e0569a', 'Pink'], ['#3f86d8', 'Eisblau'],
];

// Lage der Kopfbedeckungen (Ellipsoide für die Kollision; Unterkante wie in skier-model.js)
const HATS = {
  beanie: { c: [0, 0, -0.006], r: [0.09, 0.15, 0.112] },
  helmet: { c: [0, 0.02, -0.008], r: [0.12, 0.132, 0.138] },
  skate: { c: [0, 0.022, -0.01], r: [0.122, 0.125, 0.139] },
  hood: { c: [0, -0.005, -0.01], r: [0.17, 0.185, 0.18] },
};

// ---------- Texturen ----------
const texCache = new Map();
export function hairTexture(kind) {
  if (!hasDom) return null;
  if (texCache.has(kind)) return texCache.get(kind);
  const cap = kind === 'cap', curl = kind === 'curl', braid = kind === 'braid';
  const W = 256, H = cap ? 256 : 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let sd = kind.length * 7919 + 17;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  g.lineCap = 'round';
  if (cap) { g.fillStyle = 'rgba(150,150,150,0.55)'; g.fillRect(0, 0, W, H); }
  if (braid) { g.fillStyle = 'rgb(130,130,130)'; g.fillRect(0, 0, W, H); }
  const n = cap ? 1500 : braid ? 700 : curl ? 560 : 520;
  // Locken: Strähnen in Büscheln mit gleicher Phase, damit Korkenzieher entstehen
  const clumpPh = Array.from({ length: 12 }, () => rnd() * TAU);
  for (let i = 0; i < n; i++) {
    let x0, y0, len;
    if (cap) { x0 = rnd() * W; y0 = rnd() * H - 30; len = 25 + rnd() * 60; }
    else if (braid) { x0 = rnd() * W; y0 = -20; len = H + 40; }
    else {
      // Kartenmitte dichter, Ränder ausgefranst; unterschiedlich lange Spitzen
      x0 = ((rnd() + rnd() + rnd()) / 3) * W * 1.1 - W * 0.05;
      y0 = -8 + rnd() * 10;
      len = H * (0.4 + 0.6 * Math.sqrt(rnd()));
    }
    const L = (curl ? 165 : 185) + ((rnd() * (curl ? 90 : 70)) | 0);
    const alpha = 0.55 + rnd() * 0.45;
    const amp = curl ? 8 + rnd() * 7 : cap ? 1 + rnd() * 2 : 1.5 + rnd() * 3.5;
    const fq = (curl ? 5.5 + rnd() * 1.5 : 0.5 + rnd() * 1.5) * TAU / H;
    const ph = curl ? clumpPh[Math.floor((x0 / W) * 12 + 12) % 12] + rnd() * 0.6 : rnd() * TAU;
    const drift = (rnd() - 0.5) * (cap ? 10 : 14);
    g.lineWidth = 0.8 + rnd() * (curl ? 2.2 : 1.7);
    const segs = curl ? 40 : 16;
    let px = 0, py = 0;
    for (let k = 0; k <= segs; k++) {
      const f = k / segs, y = y0 + f * len;
      const x = x0 + Math.sin(y * fq + ph) * amp + drift * f;
      if (k > 0) {
        const ex = x / W;
        const a = alpha * (braid ? 1 : Math.min(1, (1 - f) * 3)) * (cap || braid ? 1 : sstep(0, 0.22, ex) * sstep(1, 0.78, ex));
        g.strokeStyle = `rgba(${L},${L},${L},${a.toFixed(3)})`;
        for (const o of cap || braid ? [-W, 0, W] : [0]) {
          g.beginPath(); g.moveTo(px + o, py); g.lineTo(x + o, y); g.stroke();
        }
      }
      px = x; py = y;
    }
  }
  // Ansatz dunkler, dazu helle und dunkle Bahnen (Strähnchen)
  g.globalCompositeOperation = 'source-atop';
  if (!cap && !braid) {
    const gr = g.createLinearGradient(0, 0, 0, H * 0.3);
    gr.addColorStop(0, 'rgba(0,0,0,0.28)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }
  for (let i = 0; i < 14; i++) {
    const x = rnd() * W, w = 6 + rnd() * 22;
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${(0.08 + rnd() * 0.12).toFixed(3)})` : `rgba(255,255,255,${(0.05 + rnd() * 0.1).toFixed(3)})`;
    g.fillRect(x, 0, w, H);
  }
  g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (cap || braid) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  texCache.set(kind, tex);
  return tex;
}

// Strähnen-Material: doppelseitig, Alpha-Test/Alpha-to-Coverage, anisotroper Glanz quer zur Strähne,
// Flattern der Spitzen im Vertex-Shader (aHair.x = Anteil der Länge, aHair.y = Zufall)
function strandMaterial(color, tex, env, wind, flut, opaque = false) {
  const c = new THREE.Color(color);
  const m = new THREE.MeshPhysicalMaterial({
    color: c, map: tex, roughness: 0.46, metalness: 0, envMap: env, envMapIntensity: 0.3,
    side: opaque ? THREE.FrontSide : THREE.DoubleSide,
    anisotropy: 0.8, // Glanz quer zur Strähne gestreckt (Tangente = quer)
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.35),
    specularIntensity: 0.7,
  });
  if (tex && !opaque) { m.alphaTest = 0.42; m.alphaToCoverage = true; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind.uWind;
    sh.uniforms.uTime = wind.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nuniform float uTime;\nattribute vec2 aHair;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float s = aHair.x, sd = aHair.y;
        float w = max(uWind, 0.06);
        float ph = uTime * (6.0 + 17.0 * w) - s * 9.0 + sd * 6.283;
        float f = sin(ph) * 0.65 + sin(ph * 2.13 + sd * 3.0) * 0.35;
        float amp = s * s * (0.002 + 0.016 * w * w) * ${flut.toFixed(2)};
        transformed += objectNormal * f * amp;
        transformed.x += sin(ph * 0.71 + 1.3) * amp * 0.5;
      }`);
  };
  m.customProgramCacheKey = () => `hair${flut}${opaque ? 'o' : ''}`;
  return m;
}

// ---------- Geometrie-Baukasten ----------
class Geo {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.tan = []; this.hair = []; this.si = []; this.sw = []; this.idx = []; this.col = null;
  }
  get count() { return this.pos.length / 3; }
  vert(p, n, t, u, v, s, seed, w) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.tan.push(t.x, t.y, t.z, 1);
    this.uv.push(u, v);
    this.hair.push(s, seed);
    for (let k = 0; k < 4; k++) { this.si.push(w ? w[k * 2] : 0); this.sw.push(w ? w[k * 2 + 1] : k === 0 ? 1 : 0); }
    return this.count - 1;
  }
  quad(a, b, c, d) { this.idx.push(a, b, c, b, d, c); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('tangent', new THREE.Float32BufferAttribute(this.tan, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aHair', new THREE.Float32BufferAttribute(this.hair, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    return g;
  }
}

// Gewichte sammeln (max. 4 Knochen, gleiche zusammenfassen, normieren)
function packWeights(list) {
  const m = new Map();
  for (const [i, w] of list) if (w > 1e-4) m.set(i, (m.get(i) || 0) + w);
  const arr = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const tot = arr.reduce((s, e) => s + e[1], 0) || 1;
  const out = [0, 1, 0, 0, 0, 0, 0, 0];
  arr.forEach(([i, w], k) => { out[k * 2] = i; out[k * 2 + 1] = w / tot; });
  return out;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

export class Hair {
  // opts: { look, head ('beanie'|'helmet'|'skate'|'hood'), edge (Kopfhöhe der Hutkante je Azimut), env, wind, torsoR, hemY, pack }
  constructor(H, opts) {
    this.H = H;
    this.o = opts;
    const L = opts.look;
    this.style = HAIR_STYLES.includes(L.hair) ? L.hair : 'long';
    this.shape = FACE_SHAPES[L.face] ? L.face : 'oval';
    this.sw = FACE_SHAPES[this.shape].w;
    this.hat = HATS[opts.head] || HATS.beanie;
    this.hood = opts.head === 'hood';
    this.color = typeof L.hairColor === 'string' && L.hairColor[0] === '#' ? L.hairColor : '#3a2a20';
    this.chains = [];
    this.meshes = [];
    this.root = new THREE.Bone();
    H.add(this.root);
    this.bones = [this.root];
    this.Mh = new THREE.Matrix4();
    this.MhI = new THREE.Matrix4();
    this.g = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.acc = new THREE.Vector3();
    this.qT = new THREE.Quaternion();
    this.qR = new THREE.Quaternion();
    this.started = false;
    this.buildCap();
    const st = this.style;
    if (st === 'short') this.buildShort();
    else if (!this.hood) {
      if (st === 'long') this.buildFlowing(false);
      else if (st === 'curls') this.buildFlowing(true);
      else if (st === 'ponytail') this.buildPonytail();
      else if (st === 'braids') this.buildBraids();
    } else if (st === 'long' || st === 'curls') this.buildFront(st === 'curls', new Geo());
    this.finish();
  }

  // Bindungs-Lage des Kopfes im Rumpf (wie in skier-model.js)
  toTorso(v) { return v.multiplyScalar(1.05).setY(v.y + 0.705); }
  toHead(v) { v.y -= 0.705; return v.multiplyScalar(1 / 1.05); }

  // Kollision im Kopf-Raum: Schädel; Mütze/Helm nur oberhalb der Hutkante (Haare kommen darunter hervor)
  collideHead(v, off, withHat) {
    const r = this.sw;
    let hit = pushEllipsoid(v, 0, -0.004, -0.004, 0.077 * r + off, 0.118 + off, 0.1 + off);
    if (withHat) {
      const a = Math.atan2(v.x, v.z);
      if (v.y > this.o.edge(a) - 0.004) {
        const h = this.hat;
        hit = pushEllipsoid(v, h.c[0], h.c[1], h.c[2], h.r[0] + off * 0.5, h.r[1] + off * 0.5, h.r[2] + off * 0.5) || hit;
      }
    }
    return hit;
  }

  // Kollision im Rumpf-Raum: Jacke (Querschnitt als Ellipse), Kragen, Rucksack
  collideTorso(v, off) {
    const y = v.y, o = this.o;
    const hit = o.hood && pushEllipsoid(v, 0, 0.515, -0.13, 0.15 + off, 0.085 + off, 0.085 + off); // Kapuze im Nacken
    if (y > 0.64 || y < o.hemY) return hit;
    let rx = o.torsoR(y, 'rx'), rf = o.torsoR(y, 'rf'), rb = o.torsoR(y, 'rb');
    if (y > 0.47) {
      const k = sstep(0.47, 0.52, y);
      rx = Math.max(rx, 0.112 * k); rf = Math.max(rf, 0.1 * k); rb = Math.max(rb, 0.128 * k);
    }
    if (o.pack) rb = Math.max(rb, o.pack * sstep(0.04, 0.12, y) * sstep(0.56, 0.46, y));
    const rz = v.z > 0 ? rf : rb;
    const ex = v.x / (rx + off), ez = v.z / (rz + off);
    const e = ex * ex + ez * ez;
    if (e < 1 && e > 1e-8) { const k = 1 / Math.sqrt(e); v.x *= k; v.z *= k; return true; }
    return hit;
  }

  // Baut eine hängende Strähne von p0 aus (Kopf-Raum): Schritt für Schritt nach unten (leicht nach hinten),
  // dabei aus Kopf, Hut und Jacke herausgedrückt. Liefert Punkte im gleichen Abstand.
  drape(p0, d0, len, steps, offF, grav = 0.35) {
    const offAt = typeof offF === 'function' ? offF : () => offF;
    const pts = [p0.clone()];
    const p = p0.clone(), d = d0.clone().normalize(), prev = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, -0.22).normalize();
    const ds = len / steps;
    for (let i = 1; i <= steps; i++) {
      prev.copy(p);
      d.addScaledVector(down, grav).normalize();
      p.addScaledVector(d, ds);
      const off = offAt(i * ds);
      for (let it = 0; it < 2; it++) {
        this.collideHead(p, off, i * ds > 0.05);
        this.toTorso(p); this.collideTorso(p, off * 1.05 + 0.012); this.toHead(p);
        p.sub(prev).setLength(ds).add(prev);
      }
      d.copy(p).sub(prev).normalize();
      pts.push(p.clone());
    }
    return pts;
  }

  // Punkt auf der Kopfhaut unter der Hutkante (Azimut a, Höhe y), um off nach außen versetzt
  scalpAt(a, y, off) {
    const p = new THREE.Vector3(Math.sin(a) * (0.077 * this.sw + off), y, -0.004 + Math.cos(a) * (0.1 + off));
    const k = Math.sqrt(Math.max(0.05, 1 - ((y + 0.004) / 0.118) ** 2));
    p.x *= k; p.z = -0.004 + (p.z + 0.004) * k;
    return p;
  }

  // Haaransatz: Kappe auf dem Schädel mit Koteletten, Bogen über den Ohren und Nacken; ausgefranster Rand
  buildCap() {
    const hlPts = [[0, 0.075], [0.6, 0.066], [0.95, 0.036], [1.15, 0.012], [1.27, -0.016], [1.37, 0.014], [1.56, 0.03], [1.8, -0.004], [2.05, -0.06], [2.5, -0.088], [Math.PI, -0.095]];
    const hairline = (a) => {
      const x = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI);
      for (let i = 0; i < hlPts.length - 1; i++) {
        const [a0, y0] = hlPts[i], [a1, y1] = hlPts[i + 1];
        if (x <= a1) { const t = (x - a0) / (a1 - a0); const s = t * t * (3 - 2 * t); return y0 + (y1 - y0) * s; }
      }
      return hlPts[hlPts.length - 1][1];
    };
    const o = new THREE.Vector3();
    // Polwinkel zur Zielhöhe (Bisektion auf der Grundform)
    const thAt = (a, y) => {
      let lo = 0.02, hi = Math.PI * 0.85;
      for (let i = 0; i < 22; i++) {
        const m = (lo + hi) / 2;
        skullPoint(a, m, this.shape, o);
        if (o.y > y) lo = m; else hi = m;
      }
      return (lo + hi) / 2;
    };
    const segW = 48, segH = 9;
    const pos = [], uv = [], col = [], idx = [];
    for (let i = 0; i <= segW; i++) {
      const a = Math.PI + (i / segW) * TAU;
      const th1 = thAt(a, hairline(a));
      for (let j = 0; j <= segH; j++) {
        const t = j / segH;
        skullPoint(a, Math.max(0.03, th1 * Math.pow(t, 0.85)), this.shape, o);
        o.y += 0.005; o.z += 0.005;
        o.multiplyScalar(1.022);
        o.y -= 0.005; o.z -= 0.005;
        pos.push(o.x, o.y, o.z);
        uv.push((i / segW) * 6, t * 1.6);
        col.push(1, 1, 1, 1 - 0.6 * sstep(0.5, 1, t)); // Haaransatz breit ausgefranst statt harter Kante
      }
    }
    const row = segH + 1;
    for (let i = 0; i < segW; i++) {
      for (let j = 0; j < segH; j++) {
        const p = i * row + j;
        idx.push(p, p + 1, p + row, p + 1, p + row + 1, p + row);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    const tex = hairTexture('cap');
    const m = new THREE.MeshStandardMaterial({ color: this.color, map: tex, roughness: 0.62, envMap: this.o.env, envMapIntensity: 0.25, vertexColors: true });
    if (tex) m.alphaTest = 0.45;
    const cap = new THREE.Mesh(g, m);
    cap.castShadow = false;
    this.H.add(cap);
    this.capMesh = cap;
    this.hairline = hairline;
  }

  // Knochenkette an den Ruhepunkten (Kopf-Raum) anlegen
  addChain(pts, N, off, stiff = 900) {
    const c = this.chains.length;
    const step = (pts.length - 1) / N;
    const rest = new Float32Array((N + 1) * 3);
    for (let k = 0; k <= N; k++) {
      const p = pts[Math.round(k * step)];
      rest.set([p.x, p.y, p.z], k * 3);
    }
    let segLen = 0;
    for (let k = 0; k < N; k++) segLen += Math.hypot(rest[k * 3 + 3] - rest[k * 3], rest[k * 3 + 4] - rest[k * 3 + 1], rest[k * 3 + 5] - rest[k * 3 + 2]);
    segLen /= N;
    const bones = [];
    let parent = this.root, px = 0, py = 0, pz = 0;
    for (let k = 0; k < N; k++) {
      const b = new THREE.Bone();
      b.position.set(rest[k * 3] - px, rest[k * 3 + 1] - py, rest[k * 3 + 2] - pz);
      px = rest[k * 3]; py = rest[k * 3 + 1]; pz = rest[k * 3 + 2];
      parent.add(b);
      parent = b;
      bones.push(b);
      this.bones.push(b);
    }
    const ks = new Float32Array(N + 1);
    for (let k = 1; k <= N; k++) ks[k] = stiff * (1 - k / N) ** 3 + 5;
    const dirs = new Float32Array(N * 3);
    for (let k = 0; k < N; k++) {
      _a.set(rest[k * 3 + 3] - rest[k * 3], rest[k * 3 + 4] - rest[k * 3 + 1], rest[k * 3 + 5] - rest[k * 3 + 2]).normalize();
      dirs.set([_a.x, _a.y, _a.z], k * 3);
    }
    this.chains.push({
      N, rest, bones, ks, dirs, off, segLen, lenT: segLen * 1.05, idx: c,
      boneBase: this.bones.length - N,
      p: new Float32Array((N + 1) * 3), q: new Float32Array((N + 1) * 3), t: new Float32Array((N + 1) * 3), d: new Float32Array((N + 1) * 3),
    });
    return c;
  }

  // Gewichte für Kette c an Bogenlänge l; rootBlend: Ansatz bleibt am Kopf
  chainW(c, l, scale = 1) {
    const ch = this.chains[c];
    const u = l / ch.segLen;
    const x = clamp(u - 0.5, 0, ch.N - 1);
    const k0 = Math.floor(x), f = x - k0, k1 = Math.min(k0 + 1, ch.N - 1);
    return [[ch.boneBase + k0, (1 - f) * scale], [ch.boneBase + k1, f * scale]];
  }

  // Offenes langes Haar bzw. schulterlange Locken: Karten in Lagen rund um den Hinterkopf
  buildFlowing(curly) {
    const o = this.o;
    const C = 7, N = curly ? 4 : 5;
    const len = curly ? 0.21 : 0.36;
    const a0 = 1.3, span = TAU - 2 * a0;
    const chainOff = curly ? 0.016 : 0.014;
    const rootY = (a) => o.edge(a) + 0.012;
    const dir0 = (a, k) => new THREE.Vector3(Math.sin(a) * k, -1, Math.cos(a) * k);
    // Ketten
    for (let c = 0; c < C; c++) {
      const a = a0 + (span * c) / (C - 1);
      const pts = this.drape(this.scalpAt(a, rootY(a), chainOff), dir0(a, curly ? 0.35 : 0.3), len, N * 4, chainOff);
      this.addChain(pts, N, chainOff);
    }
    const geo = new Geo();
    let sd = 4242;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const layers = curly ? 4 : 3, cols = curly ? 20 : 22, S = curly ? 10 : 12;
    const hc = new THREE.Vector3(), out = new THREE.Vector3(), tg = new THREE.Vector3(), lat = new THREE.Vector3(), pc = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (let ly = 0; ly < layers; ly++) {
      const off = (curly ? 0.007 : 0.005) + ly * (curly ? 0.006 : 0.0065);
      for (let j = 0; j < cols; j++) {
        const a = a0 - 0.08 + ((span + 0.16) * (j + 0.5 + (rnd() - 0.5) * 0.7)) / cols;
        const l = len * (0.84 + 0.16 * rnd()) * (1 - ly * 0.05) * (curly ? 1 + 0.15 * (rnd() - 0.5) : 1);
        // Ansatz dicht am Kopf unter der Mütze, Lagen spreizen sich erst darunter auf
        const offF = (d) => 0.004 + (off - 0.004) * sstep(0.0, curly ? 0.1 : 0.06, d);
        const pts = this.drape(this.scalpAt(a, rootY(a) + 0.006, 0.004), dir0(a, curly ? 0.4 : 0.3), l, S, offF);
        const cf = clamp(((a - a0) / span) * (C - 1), 0, C - 1);
        const c0 = Math.min(C - 2, Math.floor(cf)), gl = cf - c0;
        const width = ((span + 0.16) / cols) * 0.095 * (curly ? 2.6 : 2.3);
        const flip = rnd() < 0.5, u0 = flip ? 1 : 0, uw = flip ? -1 : 1;
        const seed = rnd();
        const ph = rnd() * TAU;
        let rowPrev = -1;
        for (let i = 0; i <= S; i++) {
          const s = i / S, arc = l * s;
          pc.copy(pts[i]);
          tg.copy(pts[Math.min(S, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
          // außen: vom Kopfmittelpunkt weg, unterhalb des Kopfes waagrecht vom Rumpf weg
          const below = sstep(-0.06, -0.16, pc.y);
          hc.set(0, -0.01, -0.005);
          out.copy(pc).sub(hc).normalize();
          tmp.set(pc.x, 0, pc.z + 0.01).normalize();
          out.lerp(tmp, below);
          lat.crossVectors(tg, out).normalize();
          out.crossVectors(lat, tg).normalize();
          if (curly) {
            // Korkenzieher-Locken: Strähne schraubt sich um ihre Mittellinie
            const r = Math.sqrt(s), ang = s * TAU * 2.6 + ph;
            pc.addScaledVector(lat, Math.cos(ang) * r * 0.003).addScaledVector(out, Math.sin(ang) * r * 0.005);
          }
          const w = width * (0.85 + (curly ? 0.9 : 0.7) * s) * (1 - 0.45 * s * s * s); // Spitzen laufen zusammen
          const rw = 1 - sstep(0, 0.7, arc / this.chains[c0].segLen);
          const wr = packWeights([[0, rw], ...this.chainW(c0, arc, (1 - gl) * (1 - rw)), ...this.chainW(c0 + 1, arc, gl * (1 - rw))]);
          const v = 1 - s;
          const b = geo.count;
          for (let x = 0; x < 3; x++) {
            const fx = x / 2 - 0.5;
            _b.copy(pc).addScaledVector(lat, fx * w).addScaledVector(out, (x === 1 ? 0.0025 : 0) + 0.002 * s);
            geo.vert(_b, out, lat, u0 + uw * (x / 2), v, s, seed, wr);
          }
          if (rowPrev >= 0) { geo.quad(rowPrev, rowPrev + 1, b, b + 1); geo.quad(rowPrev + 1, rowPrev + 2, b + 1, b + 2); }
          rowPrev = b;
        }
      }
    }
    this.buildFront(curly, geo);
  }

  // Strähnen vorne an den Schläfen (rahmen das Gesicht), nur Kopf + Shader-Flattern
  buildFront(curly, geo) {
    const o = this.o;
    let sd = 777;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const tg = new THREE.Vector3(), out = new THREE.Vector3(), lat = new THREE.Vector3(), pc = new THREE.Vector3();
    for (const side of [1, -1]) {
      for (const a1 of [1.08, 1.2, 1.32]) {
        const a = side * a1;
        const off = 0.006 + rnd() * 0.004;
        const l = (curly ? 0.1 : 0.15) * (0.85 + rnd() * 0.25);
        const S = 6;
        const pts = this.drape(this.scalpAt(a, o.edge(a) + 0.008, off), new THREE.Vector3(Math.sin(a) * 0.25, -1, Math.cos(a) * 0.1), l, S, off, 0.2);
        const seed = rnd(), u0 = rnd() * 0.4;
        let rowPrev = -1;
        for (let i = 0; i <= S; i++) {
          const s = i / S;
          pc.copy(pts[i]);
          tg.copy(pts[Math.min(S, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
          out.set(pc.x, 0, pc.z).normalize();
          lat.crossVectors(tg, out).normalize();
          out.crossVectors(lat, tg).normalize();
          const w = 0.02 * (1 - 0.4 * s);
          const b = geo.count;
          for (let x = 0; x < 2; x++) {
            _b.copy(pc).addScaledVector(lat, (x - 0.5) * w).addScaledVector(out, 0.001);
            geo.vert(_b, out, lat, x, 1 - s, s * 1.4, seed + u0, null);
          }
          if (rowPrev >= 0) geo.quad(rowPrev, rowPrev + 1, b, b + 1);
          rowPrev = b;
        }
      }
    }
    this.addSkinned(geo, strandMaterial(this.color, hairTexture(curly ? 'curl' : 'strands'), o.env, o.wind, 1.2));
  }

  // Kurz: kurze Büschel, die sich an den Schädel legen (Koteletten, über den Ohren, Nacken), dazu die Kappe
  buildShort() {
    const o = this.o;
    const geo = new Geo();
    let sd = 99;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const tg = new THREE.Vector3(), out = new THREE.Vector3(), lat = new THREE.Vector3(), q = new THREE.Vector3();
    const pts = [0, 1, 2, 3].map(() => new THREE.Vector3());
    const thOf = (a, y) => {
      let lo = 0.02, hi = Math.PI * 0.85;
      for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; skullPoint(a, m, this.shape, q); if (q.y > y) lo = m; else hi = m; }
      return (lo + hi) / 2;
    };
    for (let a = 1.0; a < TAU - 1.0; a += 0.09) {
      const aa = a + (rnd() - 0.5) * 0.04;
      const y0 = Math.max(o.edge(aa) + 0.008, this.hairline(aa) + 0.025);
      const th0 = thOf(aa, y0), th1 = thOf(aa, this.hairline(aa) - 0.004 - rnd() * 0.01);
      if (th1 <= th0 + 0.02) continue;
      for (let i = 0; i <= 3; i++) {
        skullPoint(aa, th0 + ((th1 - th0) * i) / 3, this.shape, pts[i]);
        pts[i].y += 0.005; pts[i].z += 0.005;
        pts[i].multiplyScalar(1.03 + 0.012 * (i / 3) * rnd());
        pts[i].y -= 0.005; pts[i].z -= 0.005;
      }
      const seed = rnd(), u0 = rnd() * 0.5;
      let rowPrev = -1;
      for (let i = 0; i <= 3; i++) {
        const s = i / 3;
        tg.copy(pts[Math.min(3, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
        out.set(pts[i].x, pts[i].y * 0.3, pts[i].z + 0.005).normalize();
        lat.crossVectors(tg, out).normalize();
        out.crossVectors(lat, tg).normalize();
        const b = geo.count;
        for (let x = 0; x < 2; x++) {
          _b.copy(pts[i]).addScaledVector(lat, (x - 0.5) * 0.026);
          geo.vert(_b, out, lat, x, 1 - s * 0.85, s * 0.4, seed + u0, null); // ganze Strähnenlänge: Spitzen fransen aus statt harter Kante
        }
        if (rowPrev >= 0) geo.quad(rowPrev, rowPrev + 1, b, b + 1);
        rowPrev = b;
      }
    }
    this.addSkinned(geo, strandMaterial(this.color, hairTexture('strands'), o.env, o.wind, 0.6));
  }

  // Rohr entlang einer Mittellinie (Kopf-Raum) mit Knochen-Gewichten der Kette c
  tube(geo, pts, c, radius, sides, twist = 0, uRep = 1, vRep = 1, frames = null) {
    const n = pts.length - 1;
    const F = frames || this.frames(pts);
    let arc = 0;
    const nn = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      if (i > 0) arc += pts[i].distanceTo(pts[i - 1]);
      const s = i / n;
      const wr = packWeights(this.chainW(c, arc));
      const r = radius(s);
      for (let k = 0; k <= sides; k++) {
        const ang = (k / sides) * TAU + twist;
        nn.copy(F.n[i]).multiplyScalar(Math.cos(ang)).addScaledVector(F.b[i], Math.sin(ang));
        p.copy(pts[i]).addScaledVector(nn, r);
        geo.vert(p, nn, F.t[i], (k / sides) * uRep, 1 - s * vRep, s, 0.3, wr);
      }
      if (i > 0) {
        const b = geo.count - (sides + 1), a = b - (sides + 1);
        for (let k = 0; k < sides; k++) geo.quad(a + k, a + k + 1, b + k, b + k + 1);
      }
    }
  }

  // Parallel mitgeführte Rahmen entlang einer Linie (Normale zeigt zu Beginn vom Kopf weg)
  frames(pts) {
    const n = pts.length - 1;
    const T = [], N = [], B = [];
    for (let i = 0; i <= n; i++) T.push(pts[Math.min(n, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize());
    let nv = new THREE.Vector3(pts[0].x, 0, pts[0].z).normalize();
    nv.addScaledVector(T[0], -nv.dot(T[0])).normalize();
    for (let i = 0; i <= n; i++) {
      if (i > 0) { nv = nv.clone().addScaledVector(T[i], -nv.dot(T[i])).normalize(); }
      N.push(nv);
      B.push(new THREE.Vector3().crossVectors(T[i], nv).normalize());
    }
    return { t: T, n: N, b: B };
  }

  // Pferdeschwanz: Haargummi unter der Hutkante im Nacken, Büschel aus gekreuzten Karten + Kern
  buildPonytail() {
    const o = this.o;
    const N = 6, len = 0.3, S = 18;
    const tieY = o.edge(Math.PI) - 0.028;
    const tie = this.scalpAt(Math.PI, tieY, 0.016);
    const pts = this.drape(tie, new THREE.Vector3(0, -0.45, -1), len, S, 0.02, 0.22);
    const c = this.addChain(pts, N, 0.02, 500);
    const geo = new Geo();
    const F = this.frames(pts);
    const wid = (s) => 0.06 * (0.6 + 0.4 * Math.sin(Math.min(1, s * 2.4) * Math.PI * 0.5)) * (1 - 0.78 * s * s);
    // Kern (blickdicht) gegen Durchsicht
    const core = new Geo();
    this.tube(core, pts, c, (s) => wid(s) * 0.3, 6, 0, 2, 0.95, F);
    this.addSkinned(core, strandMaterial(this.color, hairTexture('braid'), o.env, o.wind, 0.5, true));
    let arc = 0;
    const cards = 5;
    const rows = [];
    for (let i = 0; i <= S; i++) {
      if (i > 0) arc += pts[i].distanceTo(pts[i - 1]);
      rows.push(arc);
    }
    for (let k = 0; k < cards; k++) {
      const ang = (k / cards) * Math.PI + 0.3;
      let rowPrev = -1;
      for (let i = 0; i <= S; i++) {
        const s = i / S;
        _c.copy(F.n[i]).multiplyScalar(Math.cos(ang)).addScaledVector(F.b[i], Math.sin(ang)); // quer
        _d.crossVectors(_c, F.t[i]).normalize(); // Kartennormale
        const wr = packWeights(this.chainW(c, rows[i]));
        const b = geo.count;
        for (let x = 0; x < 3; x++) {
          const fx = x / 2 - 0.5;
          _b.copy(pts[i]).addScaledVector(_c, fx * wid(s) * 1.9).addScaledVector(_d, x === 1 ? 0.004 : 0);
          geo.vert(_b, _d, _c, 0.15 + k * 0.12 + x * 0.25, 1 - s, s, k / cards, wr);
        }
        if (rowPrev >= 0) { geo.quad(rowPrev, rowPrev + 1, b, b + 1); geo.quad(rowPrev + 1, rowPrev + 2, b + 1, b + 2); }
        rowPrev = b;
      }
    }
    // Ansatz: kurze Karten vom Hinterkopf zum Gummi (zurückgekämmt)
    for (let a = Math.PI - 1.3; a <= Math.PI + 1.3; a += 0.2) {
      const p0 = this.scalpAt(a, o.edge(a) + 0.006, 0.004);
      const b = geo.count;
      _c.set(-Math.cos(a), 0, Math.sin(a));
      for (let i = 0; i <= 3; i++) {
        const s = i / 3;
        _b.copy(p0).lerp(tie, s);
        _d.copy(_b).sub(new THREE.Vector3(0, 0, -0.004)).normalize();
        this.collideHead(_b, 0.004 + 0.004 * s, false);
        for (let x = 0; x < 2; x++) geo.vert(_a.copy(_b).addScaledVector(_c, (x - 0.5) * 0.03 * (1 - 0.6 * s)), _d, _c, x * 0.5, 0.3 + 0.7 * (1 - s), 0, 0, [0, 1, 0, 0, 0, 0, 0, 0]);
        if (i > 0) geo.quad(b + (i - 1) * 2, b + (i - 1) * 2 + 1, b + i * 2, b + i * 2 + 1);
      }
    }
    this.addSkinned(geo, strandMaterial(this.color, hairTexture('strands'), o.env, o.wind, 0.9));
    // Haargummi in Akzentfarbe
    const tg = new Geo();
    const tieR = new THREE.TorusGeometry(0.016, 0.0065, 6, 14);
    this.rigid(tg, tieR, pts[0], F.t[0], c);
    this.addSkinned(tg, new THREE.MeshStandardMaterial({ color: o.look.goggles || '#ff9a1f', roughness: 0.7 }));
  }

  // Zöpfe: zwei Dreistrang-Zöpfe hinter den Ohren
  buildBraids() {
    const o = this.o;
    const N = 6, len = 0.32, S = 48;
    const geo = new Geo(), tuft = new Geo(), ties = new Geo();
    for (const side of [1, -1]) {
      const a = side * (Math.PI - 0.9);
      const p0 = this.scalpAt(a, Math.min(o.edge(a), -0.03) - 0.03, 0.018);
      const pts = this.drape(p0, new THREE.Vector3(Math.sin(a) * 0.4, -1, -0.5), len, S, 0.022, 0.2);
      const c = this.addChain(pts, N, 0.022, 600);
      const F = this.frames(pts);
      // drei Stränge, die sich umeinander flechten
      for (let st = 0; st < 3; st++) {
        const strand = [];
        const fr = { t: [], n: [], b: [] };
        for (let i = 0; i <= S; i++) {
          const s = i / S, ph = s * TAU * 5.5 + (st * TAU) / 3;
          const w = 0.0085 * (1 - 0.35 * s), dz = 0.005 * (1 - 0.3 * s);
          strand.push(pts[i].clone().addScaledVector(F.b[i], Math.sin(ph) * w).addScaledVector(F.n[i], Math.sin(2 * ph) * dz * 0.5));
        }
        const SF = this.frames(strand);
        for (let i = 0; i <= S; i++) { fr.t.push(SF.t[i]); fr.n.push(SF.n[i]); fr.b.push(SF.b[i]); }
        this.tube(geo, strand, c, (s) => 0.0068 * (1 - 0.35 * s) * (0.85 + 0.15 * Math.abs(Math.cos(s * TAU * 5.5 + st))), 5, 0, 1, 3, fr);
      }
      // Pinsel am Ende, Haargummi
      const end = pts[S], tE = F.t[S];
      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI;
        _c.copy(F.n[S]).multiplyScalar(Math.cos(ang)).addScaledVector(F.b[S], Math.sin(ang));
        _d.crossVectors(_c, tE).normalize();
        const wr = packWeights(this.chainW(c, len));
        const b = tuft.count;
        for (let i = 0; i <= 2; i++) {
          const s = i / 2;
          for (let x = 0; x < 2; x++) {
            _b.copy(end).addScaledVector(tE, s * 0.05 - 0.006).addScaledVector(_c, (x - 0.5) * 0.024 * (1 + 0.6 * s));
            tuft.vert(_b, _d, _c, 0.2 + x * 0.5, 0.5 - s * 0.5, 0.6 + s * 0.4, k / 3, wr);
          }
          if (i > 0) tuft.quad(b + (i - 1) * 2, b + (i - 1) * 2 + 1, b + i * 2, b + i * 2 + 1);
        }
      }
      this.rigid(ties, new THREE.TorusGeometry(0.0085, 0.004, 5, 12), end.clone().addScaledVector(tE, -0.004), tE, c, len);
      // zurückgekämmter Ansatz zum Zopf
      for (let da = -0.7; da <= 0.7; da += 0.175) {
        const aa = a + da;
        const r0 = this.scalpAt(aa, o.edge(aa) + 0.006, 0.004);
        const b = tuft.count;
        _c.set(-Math.cos(aa), 0, Math.sin(aa));
        for (let i = 0; i <= 3; i++) {
          const s = i / 3;
          _b.copy(r0).lerp(p0, s);
          this.collideHead(_b, 0.004 + 0.006 * s, false);
          _d.copy(_b).normalize();
          for (let x = 0; x < 2; x++) tuft.vert(_a.copy(_b).addScaledVector(_c, (x - 0.5) * 0.03 * (1 - 0.6 * s)), _d, _c, x * 0.5, 0.3 + 0.7 * (1 - s), 0, 0, [0, 1, 0, 0, 0, 0, 0, 0]);
          if (i > 0) tuft.quad(b + (i - 1) * 2, b + (i - 1) * 2 + 1, b + i * 2, b + i * 2 + 1);
        }
      }
    }
    const bm = strandMaterial(this.color, hairTexture('braid'), o.env, o.wind, 0.3, true);
    this.addSkinned(geo, bm);
    this.addSkinned(tuft, strandMaterial(this.color, hairTexture('strands'), o.env, o.wind, 0.9));
    this.addSkinned(ties, new THREE.MeshStandardMaterial({ color: o.look.goggles || '#ff9a1f', roughness: 0.7 }));
  }

  // starres Teil (Haargummi) an Kette c, ausgerichtet auf Richtung dir
  rigid(geo, src, at, dir, c, arc = 0) {
    _q1.setFromUnitVectors(_a.set(0, 0, 1), dir);
    const P = src.attributes.position, Nn = src.attributes.normal, I = src.index;
    const base = geo.count;
    const wr = packWeights(this.chainW(c, arc));
    for (let i = 0; i < P.count; i++) {
      _b.fromBufferAttribute(P, i).applyQuaternion(_q1).add(at);
      _d.fromBufferAttribute(Nn, i).applyQuaternion(_q1);
      geo.vert(_b, _d, _c.set(1, 0, 0), 0, 0, 0, 0, wr);
    }
    for (let i = 0; i < I.count; i += 3) geo.idx.push(base + I.getX(i), base + I.getX(i + 1), base + I.getX(i + 2));
    src.dispose();
  }

  addSkinned(geo, mat) {
    if (!geo.count) return;
    const m = new THREE.SkinnedMesh(geo.build(), mat);
    m.frustumCulled = false; // wird erst beim Zeichnen verformt
    m.castShadow = false;
    this.H.add(m);
    this.meshes.push(m);
  }

  // alle Strähnen-Meshes an das gemeinsame Skelett binden
  finish() {
    this.H.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
    for (const m of this.meshes) m.bind(this.skeleton, m.matrixWorld);
  }

  get triangles() {
    let n = this.capMesh.geometry.index.count / 3;
    for (const m of this.meshes) n += m.geometry.index.count / 3;
    return n;
  }

  // Physik-Schritt. ctx: { dt, t, wind, accF, accL, air, head, torso, root }
  update(ctx) {
    if (!this.chains.length) return;
    const { head, torso, root } = ctx;
    const dt = Math.min(0.05, ctx.dt || 1 / 60);
    head.updateMatrix();
    this.Mh.copy(head.matrix);
    this.MhI.copy(this.Mh).invert();
    // Schwerkraft, Fahrtwind und Trägheit in Rumpf-Koordinaten
    torso.getWorldQuaternion(this.qT);
    root.getWorldQuaternion(this.qR);
    _q2.copy(this.qT).invert();
    const wind = ctx.wind || 0;
    this.g.set(0, -9.81 * (ctx.air ? 0.25 : 1), 0).applyQuaternion(_q2);
    _q3.copy(_q2).multiply(this.qR); // Fahrer → Rumpf
    this.w.set(0, 0.12, -1).applyQuaternion(_q3).multiplyScalar(40 * wind ** 1.5);
    this.acc.set(-(ctx.accL || 0), 0, -(ctx.accF || 0)).applyQuaternion(_q3).multiplyScalar(0.8);
    const t = ctx.t || 0;
    const turb = 2.5 + 30 * wind * wind;
    const fq = TAU * (1.4 + 3.2 * wind);
    const damp = 2.2 + 5 * wind;
    const n = Math.max(1, Math.ceil(dt / 0.011));
    const h = dt / n;
    const Mh = this.Mh, MhI = this.MhI;
    for (const ch of this.chains) {
      const { N, rest, p, q, ks, d } = ch;
      const T = ch.t;
      for (let k = 0; k <= N; k++) {
        _a.set(rest[k * 3], rest[k * 3 + 1], rest[k * 3 + 2]).applyMatrix4(Mh);
        T[k * 3] = _a.x; T[k * 3 + 1] = _a.y; T[k * 3 + 2] = _a.z;
      }
      if (!this.started) { p.set(T); q.set(T); }
      for (let sIt = 0; sIt < n; sIt++) {
        const tt = t + sIt * h;
        const kd = Math.max(0, 1 - damp * h);
        for (let k = 1; k <= N; k++) {
          const i = k * 3, f = k / N;
          const tu = turb * f * Math.sqrt(f);
          const ph = tt * fq + k * 1.7 + ch.idx * 2.3;
          const ax = this.g.x + this.w.x * (0.4 + 0.6 * f) + this.acc.x + ks[k] * (T[i] - p[i]) + tu * Math.sin(ph);
          const ay = this.g.y + this.w.y * (0.4 + 0.6 * f) + this.acc.y + ks[k] * (T[i + 1] - p[i + 1]) + tu * Math.sin(ph * 1.31 + 0.7) * 0.7;
          const az = this.g.z + this.w.z * (0.4 + 0.6 * f) + this.acc.z + ks[k] * (T[i + 2] - p[i + 2]) + tu * Math.sin(ph * 0.83 + 2.1) * 0.5;
          for (let j = 0; j < 3; j++) {
            const v = (p[i + j] - q[i + j]) * kd;
            q[i + j] = p[i + j];
            p[i + j] += v + (j === 0 ? ax : j === 1 ? ay : az) * h * h;
          }
        }
        // Ansatz fest am Kopf; Längen von der Wurzel aus (mit Geschwindigkeits-Korrektur), dann Kollision
        p[0] = T[0]; p[1] = T[1]; p[2] = T[2];
        for (let k = 1; k <= N; k++) {
          const i = k * 3;
          _a.set(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]);
          const l = _a.length() || 1e-6;
          _a.multiplyScalar(ch.lenT / l);
          _b.set(p[i - 3] + _a.x, p[i - 2] + _a.y, p[i - 1] + _a.z);
          // Kollision: Kopf/Hut im Kopf-Raum, Jacke im Rumpf-Raum
          _b.applyMatrix4(MhI);
          let hit = this.collideHead(_b, ch.off, k >= 2);
          _b.applyMatrix4(Mh);
          hit = this.collideTorso(_b, ch.off * 1.05 + 0.03) || hit; // Polster für Stofffalten und Kartenbreite
          d[i] = _b.x - p[i]; d[i + 1] = _b.y - p[i + 1]; d[i + 2] = _b.z - p[i + 2];
          p[i] = _b.x; p[i + 1] = _b.y; p[i + 2] = _b.z;
          // Reibung: aufliegende Haare rutschen nicht seitlich weg
          if (hit) for (let j = 0; j < 3; j++) q[i + j] = p[i + j] - (p[i + j] - q[i + j]) * 0.55;
        }
        for (let k = 1; k < N; k++) {
          const i = k * 3;
          q[i] += 0.85 * d[i + 3]; q[i + 1] += 0.85 * d[i + 4]; q[i + 2] += 0.85 * d[i + 5];
        }
      }
      // Knochen auf die simulierten Punkte ausrichten (Kopf-Raum)
      _q1.identity();
      for (let k = 0; k < N; k++) {
        const i = k * 3;
        _a.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(MhI);
        _b.set(p[i + 3], p[i + 4], p[i + 5]).applyMatrix4(MhI);
        _b.sub(_a).normalize().applyQuaternion(_q3.copy(_q1).invert());
        _c.set(ch.dirs[i], ch.dirs[i + 1], ch.dirs[i + 2]);
        const bone = ch.bones[k];
        bone.quaternion.setFromUnitVectors(_c, _b);
        _q1.multiply(bone.quaternion);
      }
    }
    this.started = true;
  }
}

function pushEllipsoid(v, cx, cy, cz, rx, ry, rz) {
  const dx = (v.x - cx) / rx, dy = (v.y - cy) / ry, dz = (v.z - cz) / rz;
  const e = dx * dx + dy * dy + dz * dz;
  if (e >= 1 || e < 1e-8) return false;
  const k = 1 / Math.sqrt(e);
  v.set(cx + (v.x - cx) * k, cy + (v.y - cy) * k, cz + (v.z - cz) * k);
  return true;
}
