// Endless Freeride: unendliches, prozedurales Gelände. Höhe ist eine Funktion (keine Raster-Grenzen),
// Bäume, Felsen, Sprünge und Rails entstehen kachelweise und deterministisch aus dem Seed.
// Keine unsichtbaren Wände: das Gelände geht in alle Richtungen weiter.

import * as THREE from 'three';
import { Noise2D, mulberry32, clamp, smoothstep } from './noise.js';
import { makeSnowMaterial } from './terrain.js';
import { Scenery } from './scenery.js';
import { InstanceBins } from './instance-bins.js';

const C = 96; // Kachelgröße (Darstellung und Objekte)
const KX = 40, KZ = 55; // Zellen für natürliche Kicker
const hash = (a, b, s) => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(s | 0, 83492791)) >>> 0;

export class EndlessWorld {
  constructor(def) {
    this.track = def;
    this.endless = true;
    this.seed = def.seed || 9001;
    this.n = new Noise2D(this.seed);
    this.n2 = new Noise2D(this.seed + 7);
    this.n3 = new Noise2D(this.seed + 13);
    this.chunkCache = new Map();
    this.kickCache = new Map();
    this.parkCache = new Map();
    this.rails = [];
    this.ramps = [];
    this.dynamic = [];
    this.obstacles = [];
    this.coins = [];
    this.bonusGates = [];
    this.checkpoints = [];
    this.railKey = null;
    this.colliders = { query: (x, z, r, out) => this.queryColliders(x, z, r, out), map: new Map(), list: [] };
    const self = this;
    this.mainPath = {
      id: 'main', name: 'Freeride', length: 1e9, def: { difficulty: 'schwarz' }, parent: null,
      at: (s, out = {}) => self.pathAt(s, out),
      nearest: (x, z) => { const l = self.locate(x, z); return { s: z, dist: l.dist, w: l.w, x: l.x, z }; },
    };
    this.paths = [this.mainPath];
    this.pathById = { main: this.mainPath };
    this.row = { z: NaN };
  }

  async build(progress) {
    progress?.(0.5, 'Unendliches Gelände wird erfunden');
    const a = this.pathAt(0, {});
    this.start = { path: this.mainPath, s: 0, x: a.x, z: a.z, y: a.y, tx: a.tx, tz: a.tz, w: a.w, progress: 0 };
    this.finish = { path: this.mainPath, s: Infinity, progress: Infinity };
    this.updateAround(a.x, a.z);
  }

  // ---------- Grundformen pro Talmeter z ----------
  cx(z) { return 150 * this.n.get(z / 1100, 3.1) + 45 * this.n.get(z / 330, 7.7); }
  rowAt(z) {
    const r = this.row;
    if (r.z === z) return r;
    r.z = z;
    r.c = this.cx(z);
    r.w = 24 + 14 * (0.5 + 0.5 * this.n.get(z / 420, 11.3));
    r.base = -(0.22 * z + 26 * this.n.fbm(z / 900, 1.7, 2));
    const side = this.n.get(z / 2600, 31.7) >= 0 ? 1 : -1;
    // Abzweigung: zweite Piste löst sich von der Hauptpiste und kommt wieder zurück
    r.bk = smoothstep(0.2, 0.45, this.n.get(z / 650, 21.1));
    r.bx = r.c + side * 62 * r.bk;
    // Schlucht auf der anderen Seite
    r.gk = smoothstep(0.3, 0.5, this.n.get(z / 900, 41.3));
    r.gx = r.c - side * (78 + 18 * this.n.get(z / 300, 47.9));
    r.gw = 10 + 4 * this.n.get(z / 200, 53.1);
    // versteckte Schneise durch den Wald
    r.hx = r.c + 120 * this.n.get(z / 520, 61.1);
    // Park-Abschnitte
    r.park = z > 260 ? smoothstep(0.42, 0.55, this.n.get(z / 1400, 71.3)) : 0;
    return r;
  }

  pisteMaskRow(r, x) {
    const m1 = 1 - smoothstep(-1, 3, Math.abs(x - r.c) - r.w / 2);
    const m2 = r.bk > 0 ? (1 - smoothstep(-1, 3, Math.abs(x - r.bx) - r.w * 0.36)) * Math.min(1, r.bk * 3) : 0;
    return Math.max(m1, m2);
  }

  // Abstand zum nächsten Pistenrand (negativ = auf der Piste)
  pisteDist(x, z) {
    const r = this.rowAt(z);
    let d = Math.abs(x - r.c) - r.w / 2;
    if (r.bk > 0.15) d = Math.min(d, Math.abs(x - r.bx) - r.w * 0.36);
    return d;
  }

  H0(x, z) {
    const r = this.rowAt(z);
    const dx = x - r.c;
    let y = r.base;
    const a = dx / 240;
    y += 95 * (1 - Math.exp(-a * a));
    const adx = Math.abs(dx);
    if (adx > 150) y += 38 * smoothstep(150, 420, adx) * this.n2.fbm(x / 400, z / 400, 2);
    const pm = this.pisteMaskRow(r, x);
    y += 6 * this.n2.fbm(x / 150, z / 150, 2) * (1 - 0.72 * pm);
    y += (0.7 * this.n3.get(x / 14, z / 14) + 0.25 * this.n3.get(x / 6, z / 6)) * (1 - pm);
    if (r.gk > 0) {
      const g = (x - r.gx) / r.gw;
      y -= 0.6 * r.gw * r.gk * Math.exp(-g * g);
    }
    return y;
  }

  // ---------- Kicker ----------
  kickCell(i, j) {
    const key = i * 100003 + j;
    let k = this.kickCache.get(key);
    if (k !== undefined) return k;
    k = null;
    const rnd = mulberry32(hash(i, j, this.seed));
    const z0 = j * KZ + 10 + rnd() * (KZ - 34);
    const x0 = i * KX + 12 + rnd() * (KX - 24);
    const r = this.rowAt(z0);
    const pm = this.pisteMaskRow(r, x0);
    let prob = pm > 0.3 ? (r.park > 0 ? 0 : 0.12) : 0.16;
    if (z0 < 150) prob = 0;
    if (r.gk > 0.1 && Math.abs(x0 - r.gx) < r.gw * 1.8) prob = 0;
    if (Math.abs(x0 - r.c) > 520) prob *= 0.3;
    if (rnd() < prob) {
      const big = rnd();
      const h = 0.9 + big * big * 1.7;
      let tx = 0, tz = 1;
      if (pm > 0.3) {
        tx = (this.cx(z0 + 1) - this.cx(z0 - 1)) / 2;
        const l = Math.hypot(tx, 1);
        tx /= l; tz = 1 / l;
      } else {
        const a = (rnd() - 0.5) * 0.4;
        tx = Math.sin(a); tz = Math.cos(a);
      }
      k = this.makeKicker(x0, z0, tx, tz, h, 5 + rnd() * 3 + h);
    }
    if (this.kickCache.size > 6000) this.kickCache.clear();
    this.kickCache.set(key, k);
    return k;
  }

  makeKicker(x0, z0, tx, tz, h, W) {
    const L = 5 + h * 2.6, D = h * 1.8 + 1.2;
    return { x0, z0, tx, tz, nx: tz, nz: -tx, h, L, D, W, total: L + D, lipRad: Math.atan((2 * h) / L), natural: true };
  }

  kickAdd(k, x, z) {
    const dx = x - k.x0, dz = z - k.z0;
    const u = dx * k.tx + dz * k.tz;
    if (u <= 0 || u >= k.total) return 0;
    const v = Math.abs(dx * k.nx + dz * k.nz);
    if (v >= k.W / 2) return 0;
    const taper = 1 - smoothstep(k.W / 2 - 1.8, k.W / 2, v);
    const q = u / k.L;
    const prof = u <= k.L ? k.h * q * q : k.h * (1 - smoothstep(0, 1, (u - k.L) / k.D));
    return prof * taper;
  }

  // Park-Zelle j: Kicker auf der Linie, Rail daneben, kleiner Kicker dahinter
  parkCell(j) {
    let p = this.parkCache.get(j);
    if (p !== undefined) return p;
    p = null;
    const zc = j * KZ + KZ / 2;
    const rc = this.rowAt(zc);
    if (rc.park > 0.5) {
      const rnd = mulberry32(hash(j, 777, this.seed));
      p = { kickers: [], rails: [] };
      const tan = (z) => { let tx = (this.cx(z + 1) - this.cx(z - 1)) / 2; const l = Math.hypot(tx, 1); return [tx / l, 1 / l]; };
      const z1 = j * KZ + 6;
      const r1 = this.rowAt(z1);
      const [t1x, t1z] = tan(z1);
      const lat1 = (rnd() - 0.5) * 0.2 * r1.w;
      p.kickers.push(this.makeKicker(r1.c + t1z * lat1, z1 - t1x * lat1, t1x, t1z, 1.3 + rnd() * 1.6, 7 + rnd() * 2));
      const z2 = j * KZ + 33;
      const r2 = this.rowAt(z2);
      const [t2x, t2z] = tan(z2);
      p.kickers.push(this.makeKicker(r2.c + t2z * lat1, z2 - t2x * lat1, t2x, t2z, 0.9 + rnd() * 0.6, 6));
      if (rnd() < 0.85) {
        const z3 = j * KZ + 10;
        const r3 = this.rowAt(z3);
        const [t3x, t3z] = tan(z3);
        const side = rnd() < 0.5 ? -1 : 1;
        const lat = side * (r3.w * 0.3 + 2);
        const len = 10 + rnd() * 5, hgt = 0.45 + rnd() * 0.15;
        const x0 = r3.c + t3z * lat, z0 = z3 - t3x * lat;
        const x1 = x0 + t3x * len, z1b = z0 + t3z * len;
        const rail = {
          x0, z0, x1, z1: z1b, y0: this.H0(x0, z0) + hgt, y1: this.H0(x1, z1b) + hgt, h: hgt, len,
          dx: t3x, dz: t3z, cx: (x0 + x1) / 2, cz: (z0 + z1b) / 2, style: rnd() < 0.4 ? 'box' : 'rail', key: `r${j}`,
          next: null, prev: null, chained: false,
        };
        rail.cols = [];
        for (let d = 0.5; d < len; d += 0.8) rail.cols.push({ x: x0 + t3x * d, z: z0 + t3z * d, r: 0.12, h: hgt + 0.05, type: 'rail', rail });
        p.rails.push(rail);
      }
    }
    if (this.parkCache.size > 3000) this.parkCache.clear();
    this.parkCache.set(j, p);
    return p;
  }

  kickerAt(x, z) {
    let best = 0, kick = null;
    const k = this.kickCell(Math.floor(x / KX), Math.floor(z / KZ));
    if (k) { const a = this.kickAdd(k, x, z); if (a > best) { best = a; kick = k; } }
    const p = this.parkCell(Math.floor(z / KZ));
    if (p) for (const pk of p.kickers) { const a = this.kickAdd(pk, x, z); if (a > best) { best = a; kick = pk; } }
    this._kickAdd = best;
    return kick;
  }

  // ---------- Welt-Schnittstelle (wie World) ----------
  gridHeight(x, z) { return this.H0(x, z); }

  surface(x, z, info = null) {
    const g = this.H0(x, z);
    const k = this.kickerAt(x, z);
    const add = this._kickAdd;
    if (info) { info.ramp = k; info.ground = g; }
    return g + add;
  }

  normal(x, z, out) {
    const e = 0.5;
    const gx = (this.surface(x + e, z) - this.surface(x - e, z)) / (2 * e);
    const gz = (this.surface(x, z + e) - this.surface(x, z - e)) / (2 * e);
    return out.set(-gx, 1, -gz).normalize();
  }

  pisteAt(x, z) { return this.pisteMaskRow(this.rowAt(z), x); }

  surfaceAt(x, z, out = {}) {
    const p = this.pisteAt(x, z);
    out.piste = p;
    out.ice = p * smoothstep(0.55, 0.66, this.n3.get(x * 0.012 + 40, z * 0.012));
    out.rough = (1 - p) * smoothstep(0.15, 0.45, this.n2.get(x * 0.035, z * 0.035));
    return out;
  }

  inBounds() { return true; }
  findS(path, near) { return near[1]; }
  mainProgress(path, s) { return s; }

  pathAt(s, out) {
    const r = this.rowAt(s);
    const c = r.c, w = r.w;
    let tx = (this.cx(s + 1) - this.cx(s - 1)) / 2;
    const l = Math.hypot(tx, 1);
    out.x = c; out.z = s; out.y = this.H0(c, s); out.tx = tx / l; out.tz = 1 / l; out.w = w; out.bank = 0;
    return out;
  }

  locate(x, z) {
    const r = this.rowAt(z);
    let dist = Math.abs(x - r.c), w = r.w, cxx = r.c;
    if (r.bk > 0.15 && Math.abs(x - r.bx) - r.w * 0.36 < dist - r.w / 2) { dist = Math.abs(x - r.bx); w = r.w * 0.72; cxx = r.bx; }
    return { path: this.mainPath, s: z, progress: z, dist, w, x: cxx, edge: dist - w / 2, lateral: x - r.c };
  }

  // freie Stelle zum Wiederaufstehen: kein Hindernis, nicht auf einem Kicker, Blick talwärts
  safeSpot(x, z) {
    for (let k = 0; k < 40; k++) {
      const a = k * 2.4, d = k * 0.9;
      const px = x + Math.cos(a) * d, pz = z + 3 + Math.sin(a) * d;
      const near = this.queryColliders(px, pz, 3, []);
      if (near.some((c) => Math.hypot(c.x - px, c.z - pz) < c.r + 2.2)) continue;
      if (this.kickerAt(px, pz) || this.kickerAt(px, pz + 8)) continue;
      const e = 1.5;
      const gx = this.H0(px + e, pz) - this.H0(px - e, pz), gz = this.H0(px, pz + e) - this.H0(px, pz - e);
      return { x: px, z: pz, heading: Math.atan2(-gx, -gz) };
    }
    return { x, z: z + 3, heading: 0 };
  }

  // ---------- Kacheln mit Bäumen, Felsen, Markierungen ----------
  chunk(ci, cj) {
    const key = ci * 100003 + cj;
    let ch = this.chunkCache.get(key);
    if (ch) return ch;
    ch = { ci, cj, key, trees: [], rocks: [], markers: [], cols: [] };
    const rnd = mulberry32(hash(ci, cj, this.seed + 5));
    const SP = 6.5;
    const ox = ci * C, oz = cj * C;
    for (let gz = 0; gz < C; gz += SP) {
      for (let gx = 0; gx < C; gx += SP) {
        const x = ox + gx + rnd() * SP, z = oz + gz + rnd() * SP;
        const roll = rnd(), sc = rnd();
        const pd = this.pisteDist(x, z);
        if (pd < 3) continue;
        const r = this.rowAt(z);
        if (Math.abs(x - r.hx) < 4.5) continue; // versteckte Schneise
        if (r.gk > 0.1 && Math.abs(x - r.gx) < r.gw * 0.9) continue;
        const forest = this.n3.get(x / 170 + 9, z / 170);
        const dens = forest > 0.3 ? 0.55 : forest > 0.15 ? 0.13 : 0.022;
        if (roll < dens) {
          if (this.nearKicker(x, z)) continue;
          const s = 0.75 + sc * 0.75;
          const y = this.H0(x, z);
          ch.trees.push({ x, y, z, s });
          ch.cols.push({ x, z, r: 0.35 + 0.25 * s, h: 8 * s, type: 'tree', scale: s });
        } else if (roll > 0.985 - (pd > 40 ? 0.01 : 0)) {
          if (this.nearKicker(x, z)) continue;
          const s = 0.8 + sc * 1.5;
          const y = this.H0(x, z);
          ch.rocks.push({ x, y, z, s, rot: sc * 6.28 });
          ch.cols.push({ x, z, r: s * 0.85, h: s * 0.45, type: 'rock', big: true, scale: s, dome: { s, sink: s * 0.3 } });
        }
      }
    }
    // Pistenmarkierungen am Rand
    for (let z = Math.ceil(oz / 36) * 36; z < oz + C; z += 36) {
      const r = this.rowAt(z);
      const sides = [r.c - r.w / 2 - 1.5, r.c + r.w / 2 + 1.5];
      if (r.bk > 0.6) sides.push(r.bx - r.w * 0.36 - 1.5, r.bx + r.w * 0.36 + 1.5);
      for (const x of sides) {
        if (x < ox || x >= ox + C) continue;
        if (this.pisteDist(x, z) < 0.5) continue; // Markierung läge auf der anderen Piste
        ch.markers.push({ x, y: this.H0(x, z), z, red: sides.indexOf(x) % 2 === 1 });
        ch.cols.push({ x, z, r: 0.06, h: 1.6, type: 'post', soft: true });
      }
    }
    this.chunkCache.set(key, ch);
    return ch;
  }

  nearKicker(x, z) {
    for (const [ex, ez] of [[0, 0], [0, -12], [4, 0], [-4, 0], [0, 6]]) if (this.kickerAt(x + ex, z + ez)) return true;
    return false;
  }

  queryColliders(x, z, radius, out = []) {
    out.length = 0;
    const R = radius + 2;
    const i0 = Math.floor((x - R) / C), i1 = Math.floor((x + R) / C);
    const j0 = Math.floor((z - R) / C), j1 = Math.floor((z + R) / C);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const c of this.chunk(i, j).cols) if (Math.abs(c.x - x) < R + c.r && Math.abs(c.z - z) < R + c.r) out.push(c);
      }
    }
    for (const r of this.rails) {
      if (Math.abs(r.cx - x) > r.len / 2 + R || Math.abs(r.cz - z) > r.len / 2 + R) continue;
      for (const c of r.cols) if (Math.abs(c.x - x) < R && Math.abs(c.z - z) < R) out.push(c);
    }
    return out;
  }

  // Rails um den Fahrer bereitstellen, alte Kacheln vergessen (Speicher bleibt konstant)
  updateAround(x, z) {
    const j0 = Math.floor(z / KZ);
    if (j0 !== this.railKey) {
      this.railKey = j0;
      const list = [];
      for (let j = j0 - 3; j <= j0 + 5; j++) { const p = this.parkCell(j); if (p) list.push(...p.rails); }
      this.rails = list;
    }
    if (this.chunkCache.size > 700) {
      for (const [k, ch] of this.chunkCache) {
        if (Math.hypot((ch.ci + 0.5) * C - x, (ch.cj + 0.5) * C - z) > 1100) this.chunkCache.delete(k);
      }
    }
  }
}

// ---------- Darstellung ----------
function mergeGeos(list) {
  const pos = [], nor = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export class EndlessView {
  constructor(world, scene, quality) {
    this.world = world;
    this.scene = scene;
    this.q = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.material = makeSnowMaterial();
    this.tiles = new Map();
    this.R = Math.min(quality.viewDist, 760);
    this.treeR = Math.min(this.R * 0.62, 440);
    this.lastCell = null;
    this.railMeshes = new Map();
    // Himmel, Licht, ferne Berge aus der normalen Szenerie
    const sc = new Scenery(world, scene, quality);
    sc.buildSky();
    sc.buildLights();
    sc.buildPanorama();
    this.sc = sc;
    if (scene.fog) { scene.fog.near = this.R * 0.3; scene.fog.far = this.R * 0.98; }
    this.scenery = { update: (dt, cam, focus) => this.updateScene(dt, cam, focus) };
    this.buildInstances();
  }

  buildInstances() {
    const q = this.q;
    const shadows = q.shadows;
    this.maxTrees = Math.min(q.maxTrees || 6000, 7000);
    const foliage = mergeGeos([
      new THREE.ConeGeometry(1.7, 2.7, 7).translate(0, 2.3, 0),
      new THREE.ConeGeometry(1.3, 2.3, 7).translate(0, 3.7, 0),
      new THREE.ConeGeometry(0.85, 1.9, 7).translate(0, 4.9, 0),
    ]);
    const trunk = new THREE.CylinderGeometry(0.14, 0.2, 1.5, 5).translate(0, 0.75, 0);
    // Instanzen in Raumzellen gebündelt (instance-bins.js): Culling für Bild und Schattenkarte
    const BIN = 320; // groß genug für wenige Draw Calls, klein genug fürs Schatten-Culling
    this.treeF = new InstanceBins(this.group, { geometry: foliage, material: new THREE.MeshLambertMaterial({ color: '#ffffff' }), color: true, castShadow: shadows, receiveShadow: true, binSize: BIN, height: 12 });
    this.treeT = new InstanceBins(this.group, { geometry: trunk, material: new THREE.MeshLambertMaterial({ color: '#4a3424' }), castShadow: shadows, receiveShadow: true, binSize: BIN, height: 3 });
    this.maxRocks = 900;
    this.rockM = new InstanceBins(this.group, { geometry: new THREE.IcosahedronGeometry(1, 1), material: new THREE.MeshLambertMaterial({ color: '#7b8088', flatShading: true }), castShadow: shadows, receiveShadow: true, binSize: BIN, height: 6 });
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 5).translate(0, 0.8, 0);
    this.maxMarkers = 1500;
    this.markM = new InstanceBins(this.group, { geometry: pole, material: new THREE.MeshLambertMaterial({ color: '#ffffff' }), color: true, castShadow: false, receiveShadow: true, binSize: BIN, height: 2 });
    this.railMat = new THREE.MeshLambertMaterial({ color: '#c9d2dc' });
    this.postMat = new THREE.MeshLambertMaterial({ color: '#2a3340' });
    this.boxMat = new THREE.MeshLambertMaterial({ color: '#ff4b2b' });
    this.barGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 10);
    this.boxGeo = new THREE.BoxGeometry(0.9, 0.12, 1);
    this.postGeo = new THREE.BoxGeometry(0.12, 1, 0.12);
  }

  // Bäume/Felsen/Stangen im Umkreis neu verteilen (nur wenn der Fahrer eine neue Kachel erreicht)
  refillInstances(cx, cz) {
    const w = this.world;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    let nt = 0, nr = 0, nm = 0;
    for (const b of [this.treeF, this.treeT, this.rockM, this.markM]) b.begin();
    const n = Math.ceil(this.treeR / C);
    const ci0 = Math.floor(cx / C), cj0 = Math.floor(cz / C);
    const list = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const d = Math.hypot(i, j) * C;
      if (d <= this.treeR + C) list.push([d, ci0 + i, cj0 + j]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of list) {
      const ch = w.chunk(i, j);
      for (const t of ch.trees) {
        if (nt >= this.maxTrees) break;
        q.setFromAxisAngle(up, (t.x * 13.1 + t.z * 7.7) % 6.28);
        m4.compose(p.set(t.x, t.y - 0.25, t.z), q, s.set(t.s, t.s * (0.95 + ((t.x * 3.3) % 0.2)), t.s));
        const v = ((t.x * 7.31 + t.z * 3.17) % 1 + 1) % 1;
        col.setRGB(0.15 + v * 0.06, 0.3 + v * 0.08, 0.22 + v * 0.04);
        this.treeF.add(m4, col);
        this.treeT.add(m4);
        nt++;
      }
      for (const r of ch.rocks) {
        if (nr >= this.maxRocks) break;
        q.setFromAxisAngle(up, r.rot);
        m4.compose(p.set(r.x, r.y - r.s * 0.3, r.z), q, s.set(r.s, r.s * 0.7, r.s));
        this.rockM.add(m4);
        nr++;
      }
      for (const mk of ch.markers) {
        if (nm >= this.maxMarkers) break;
        m4.makeTranslation(mk.x, mk.y - 0.1, mk.z);
        this.markM.add(m4, col.set(mk.red ? '#e8352b' : '#1a1d22'));
        nm++;
      }
    }
    for (const b of [this.treeF, this.treeT, this.rockM, this.markM]) b.end();
  }

  syncRails() {
    const keep = new Set();
    for (const r of this.world.rails) {
      keep.add(r.key);
      if (this.railMeshes.has(r.key)) continue;
      const grp = new THREE.Group();
      const dy = r.y1 - r.y0;
      const len3 = Math.hypot(r.len, dy);
      const yaw = Math.atan2(r.dx, r.dz), pitch = -Math.atan2(dy, r.len);
      const mx = r.cx, my = (r.y0 + r.y1) / 2, mz = r.cz;
      if (r.style === 'box') {
        const top = new THREE.Mesh(this.boxGeo, this.boxMat);
        top.scale.z = len3;
        top.position.set(mx, my - 0.06, mz);
        top.rotation.set(pitch, yaw, 0, 'YXZ');
        const side = new THREE.Mesh(this.boxGeo, this.postMat);
        side.scale.set(0.9, r.h / 0.12, len3);
        side.position.set(mx, my - 0.12 - r.h / 2, mz);
        side.rotation.copy(top.rotation);
        grp.add(top, side);
      } else {
        const bar = new THREE.Mesh(this.barGeo, this.railMat);
        bar.scale.y = len3;
        bar.position.set(mx, my, mz);
        bar.rotation.set(Math.PI / 2 + pitch, yaw, 0, 'YXZ');
        grp.add(bar);
        for (let d = 0.6; d < r.len; d += 3) {
          const x = r.x0 + r.dx * d, z = r.z0 + r.dz * d;
          const topY = r.y0 + (dy * d) / r.len, g = this.world.surface(x, z);
          const pst = new THREE.Mesh(this.postGeo, this.postMat);
          pst.scale.y = Math.max(0.05, topY - g + 0.3);
          pst.position.set(x, (topY + g - 0.3) / 2, z);
          grp.add(pst);
        }
      }
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = this.q.shadows; o.receiveShadow = true; } });
      this.group.add(grp);
      this.railMeshes.set(r.key, grp);
    }
    for (const [k, g] of this.railMeshes) if (!keep.has(k)) { this.group.remove(g); this.railMeshes.delete(k); }
  }

  buildTile(ci, cj, step) {
    const w = this.world;
    const n = Math.round(C / step);
    const N = n + 3; // mit Rand für Normalen
    const ox = ci * C, oz = cj * C;
    const hs = new Float64Array(N * N);
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) hs[b * N + a] = w.surface(ox + (a - 1) * step, oz + (b - 1) * step);
    const y0 = hs[N + 1];
    const verts = (n + 1) * (n + 1);
    const ring = 4 * n;
    const pos = new Float32Array((verts + ring) * 3), nor = new Float32Array((verts + ring) * 3);
    const col = new Float32Array((verts + ring) * 3), trk = new Float32Array((verts + ring) * 3);
    const surf = {};
    const setV = (v, a, b, drop) => {
      const x = ox + a * step, z = oz + b * step;
      const k = (b + 1) * N + (a + 1);
      const h = hs[k];
      pos[v * 3] = a * step; pos[v * 3 + 1] = h - y0 - drop; pos[v * 3 + 2] = b * step;
      const dx = (hs[k + 1] - hs[k - 1]) / (2 * step), dz = (hs[k + N] - hs[k - N]) / (2 * step);
      const l = Math.sqrt(dx * dx + 1 + dz * dz);
      const ny = 1 / l;
      nor[v * 3] = -dx / l; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = -dz / l;
      w.surfaceAt(x, z, surf);
      const p = surf.piste;
      const nn = w.n3.get(x / 9, z / 9);
      const lap = (hs[k + 1] + hs[k - 1] + hs[k + N] + hs[k - N] - 4 * h) / (step * step);
      let r = 0.95, g = 0.965, bl = 1.0;
      const hollow = clamp(lap * 2.5, -0.5, 1);
      r -= hollow * 0.06; g -= hollow * 0.04; bl -= hollow * 0.01;
      const v1 = w.n2.get(x / 60, z / 60) * 0.025;
      r += v1; g += v1; bl += v1 * 0.6;
      // unebener Schnee: etwas grauer und körniger
      const ro = surf.rough;
      r -= ro * 0.035; g -= ro * 0.03; bl -= ro * 0.015;
      r = r * (1 - p) + 0.86 * p; g = g * (1 - p) + 0.895 * p; bl = bl * (1 - p) + 0.94 * p;
      r -= surf.ice * 0.16; g -= surf.ice * 0.1; bl -= surf.ice * 0.02;
      const rock = smoothstep(0.24, 0.36, 1 - ny + nn * 0.07) * (1 - p);
      r = r * (1 - rock) + (0.21 + nn * 0.06) * rock; g = g * (1 - rock) + (0.195 + nn * 0.05) * rock; bl = bl * (1 - rock) + (0.19 + nn * 0.04) * rock;
      col[v * 3] = clamp(r, 0, 1); col[v * 3 + 1] = clamp(g, 0, 1); col[v * 3 + 2] = clamp(bl, 0, 1);
      trk[v * 3] = x - w.rowAt(z).c; trk[v * 3 + 1] = p; trk[v * 3 + 2] = 1 - rock;
    };
    let v = 0;
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) setV(v++, a, b, 0);
    const idx = [];
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const p0 = b * (n + 1) + a, p1 = p0 + 1, p2 = p0 + n + 1, p3 = p2 + 1;
      idx.push(p0, p2, p1, p1, p2, p3);
    }
    // Schürze gegen Risse zwischen Detailstufen
    const border = [];
    for (let a = 0; a < n; a++) border.push([a, 0]);
    for (let b = 0; b < n; b++) border.push([n, b]);
    for (let a = n; a > 0; a--) border.push([a, n]);
    for (let b = n; b > 0; b--) border.push([0, b]);
    const start = v;
    const drop = 1.5 + step * 1.5;
    for (const [a, b] of border) setV(v++, a, b, drop);
    for (let q = 0; q < border.length; q++) {
      const [a0, b0] = border[q], [a1, b1] = border[(q + 1) % border.length];
      const t0 = b0 * (n + 1) + a0, t1 = b1 * (n + 1) + a1;
      const s0 = start + q, s1 = start + ((q + 1) % border.length);
      idx.push(t0, t1, s0, s0, t1, s1, t0, s0, t1, s0, s1, t1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aTrack', new THREE.BufferAttribute(trk, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(ox, y0, oz); // lokale Koordinaten: keine Genauigkeitsprobleme weit weg vom Start
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  // Kacheln nachladen/abbauen; Rückgabe: Anzahl gebauter Kacheln
  update(cam, budget = 3) {
    const w = this.world;
    w.updateAround(cam.x, cam.z);
    this.syncRails();
    const ci0 = Math.floor(cam.x / C), cj0 = Math.floor(cam.z / C);
    const cellKey = ci0 * 100003 + cj0;
    if (cellKey !== this.lastCell) { this.lastCell = cellKey; this.refillInstances(cam.x, cam.z); }
    const n = Math.ceil(this.R / C);
    const want = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const ci = ci0 + i, cj = cj0 + j;
      const d = Math.max(0, Math.hypot((ci + 0.5) * C - cam.x, (cj + 0.5) * C - cam.z) - C * 0.7);
      if (d > this.R) continue;
      const step = d < 150 ? 2 : d < 380 ? 4 : 8;
      want.push({ key: ci * 100003 + cj, ci, cj, d, step });
    }
    want.sort((a, b) => a.d - b.d);
    const keep = new Set();
    let built = 0;
    const t0 = performance.now();
    for (const t of want) {
      keep.add(t.key);
      const cur = this.tiles.get(t.key);
      if (cur && cur.step === t.step) continue;
      if (built >= budget || (budget <= 4 && built > 0 && performance.now() - t0 > 7)) continue;
      const mesh = this.buildTile(t.ci, t.cj, t.step);
      if (cur) { this.group.remove(cur.mesh); cur.mesh.geometry.dispose(); }
      this.group.add(mesh);
      this.tiles.set(t.key, { mesh, step: t.step });
      built++;
    }
    for (const [k, t] of this.tiles) {
      if (!keep.has(k)) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); this.tiles.delete(k); }
    }
    return built;
  }

  updateScene(dt, cam, focus) {
    this.sc.update(dt, cam, focus);
    this.sc.panorama.position.y = cam.y - 260;
  }
}
