// Pistenausstattung: Randstangen, Pistenschilder an Abzweigen, Fangnetze, Schneekanonen mit Sprühnebel,
// Hütten und Bergrestaurant, Holzzäune, Start-/Zielbogen aus Traversen und Windfahnen.
// Alles instanziert oder zu wenigen Meshes zusammengefasst; nichts Festes steht auf der Fahrfläche.

import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { addTiled } from '../core/perf.js';

const DIFF = { blau: '#1e6ad6', rot: '#d7262e', schwarz: '#151515' };
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

// Geometrie einfarbig einfärben (Vertexfarben), nicht indiziert
function tint(geo, c) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  const rgb = typeof c === 'string' ? lin(c) : c;
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = rgb[0]; a[i * 3 + 1] = rgb[1]; a[i * 3 + 2] = rgb[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// Zusammenführen: Position, Normale, Farbe, optional UV
function merge(geos, uv = false) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  const uvs = uv ? new Float32Array(total * 2) : null;
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    else col.fill(1, o * 3, (o + n) * 3);
    if (uv && g.attributes.uv) uvs.set(g.attributes.uv.array, o * 2);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.computeBoundingSphere();
  return out;
}

const box = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const cyl = (r0, r1, h, seg, x, y, z, c) => tint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z), c);

// Sammelt Instanzen einer Geometrie und erzeugt am Ende ein InstancedMesh
class Batch {
  constructor(geo, mat, shadow = false) {
    this.geo = geo; this.mat = mat; this.shadow = shadow;
    this.mats = []; this.cols = [];
  }
  add(m4, color) {
    this.mats.push(...m4.elements);
    if (color) this.cols.push(color[0], color[1], color[2]);
  }
  build(group) {
    const n = this.mats.length / 16;
    if (!n) return null;
    const im = new THREE.InstancedMesh(this.geo, this.mat, n);
    im.instanceMatrix.array.set(this.mats);
    if (this.cols.length === n * 3) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cols), 3);
    im.castShadow = this.shadow;
    // in Kacheln teilen, damit nur sichtbare/nahe Teile gezeichnet werden (Leistung)
    return addTiled(group, im);
  }
}

// Textatlas für alle Schilder und Banner (eine Textur, ein Mesh)
class Atlas {
  constructor(w = 1024, h = 1024) {
    this.c = document.createElement('canvas');
    this.c.width = w; this.c.height = h;
    this.g = this.c.getContext('2d');
    this.x = 0; this.y = 0; this.row = 0;
    this.g.fillStyle = '#5b6068';
    this.g.fillRect(0, 0, w, h);
    this.grey = this.alloc(8, 8); // Rückseiten
  }
  alloc(w, h) {
    if (this.x + w > this.c.width) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > this.c.height) return null;
    const r = { x: this.x, y: this.y, w, h };
    this.x += w + 2;
    this.row = Math.max(this.row, h + 2);
    return r;
  }
  uv(r) {
    const W = this.c.width, H = this.c.height;
    return [(r.x + 1) / W, 1 - (r.y + r.h - 1) / H, (r.x + r.w - 1) / W, 1 - (r.y + 1) / H];
  }
  fit(text, maxW, px, weight = 800) {
    const g = this.g;
    let s = px;
    do { g.font = `${weight} ${s}px "Barlow Condensed", "Arial Narrow", sans-serif`; s -= 2; } while (g.measureText(text).width > maxW && s > 10);
  }
  texture() {
    const t = new THREE.CanvasTexture(this.c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
}

export class PisteProps {
  constructor(sc) {
    this.sc = sc;
    this.w = sc.world;
    this.q = sc.quality;
    this.group = new THREE.Group();
    this.group.name = 'pisteProps';
    sc.group.add(this.group);
    this.rnd = mulberry32((this.w.track.seed || 1) * 13 + 977);
    this.low = !this.q.shadows; // Stufe „Niedrig“
    this.vc = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.stat = []; // statische Teile (Vertexfarben) → ein Mesh
    this.statShadow = []; // dito, mit Schattenwurf
    this.signs = []; // Schilder mit Atlas-UV
    this.atlas = new Atlas();
    this.m4 = new THREE.Matrix4();
    this.qt = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.sv = new THREE.Vector3();
    this.eu = new THREE.Euler();
    this.marked = this.w.paths.filter((p) => !p.def.hidden && !p.def.offpiste);
    this.number = new Map(this.marked.map((p, i) => [p, i + 1]));
    this.wind = { value: 0 };
    this.keepOut = []; // freizuhaltende Kreise (Bäume/Felsen meiden sie)
    this.debug = {}; // Beispielpositionen für Screenshot-Prüfungen
  }

  build(checkpointTexture) {
    this.checkpointTexture = checkpointTexture;
    this.buildPoles();
    this.buildJunctionSigns();
    this.buildNets();
    this.buildCannons();
    this.buildBuildings();
    this.buildStartFinish();
    this.buildFlags();
    this.finish();
  }

  // ---------- Hilfen ----------
  blocked(x, z, pad = 0) {
    for (const k of this.keepOut) {
      const dx = x - k.x, dz = z - k.z, r = k.r + pad;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }
  edgeAt(x, z) { return this.w.edge[this.sc.cellIndex(x, z)]; }
  ground(x, z) { return this.w.gridHeight(x, z); }
  side(p, s, lat) {
    const a = p.at(s, {});
    const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
    return { x, z, y: this.ground(x, z), a };
  }
  mat(x, y, z, yaw, sx = 1, sy = 1, sz = 1, tx = 0, tz = 0) {
    this.eu.set(tx, yaw, tz, 'YXZ');
    this.qt.setFromEuler(this.eu);
    return this.m4.compose(this.v.set(x, y, z), this.qt, this.sv.set(sx, sy, sz));
  }
  // lokale Teile (Vorderseite +z) an Weltposition setzen
  place(list, geos, x, y, z, yaw) {
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    for (const g of geos) list.push(g.applyMatrix4(m));
  }
  // Rampen-, Rail- und Tunnelbereiche meiden
  freeAt(p, s, pad = 0) {
    const w = this.w;
    return !w.ramps.some((r) => r.path === p.id && s > r.s - 15 - pad && s < r.s + r.total + 25 + pad) &&
      !w.rails.some((r) => r.path === p && s > r.s0 - 10 - pad && s < r.s1 + 10 + pad);
  }

  // ---------- Randstangen ----------
  // Rechts (in Fahrtrichtung) mit orangem Kopf, links mit weißem; Farbe nach Schwierigkeit
  buildPoles() {
    const rnd = this.rnd;
    const body = tint(new THREE.CylinderGeometry(0.032, 0.036, 1.75, 6).translate(0, 0.875, 0), [1, 1, 1]);
    const capG = merge([
      tint(new THREE.CylinderGeometry(0.042, 0.042, 0.34, 6).translate(0, 1.62, 0), [1, 1, 1]),
      tint(new THREE.CylinderGeometry(0.04, 0.04, 0.07, 6).translate(0, 1.2, 0), [1, 1, 1]),
    ]);
    const poles = new Batch(body, this.vc);
    const caps = new Batch(capG, this.vc);
    const orange = lin('#ff6a00'), white = lin('#f4f6f8');
    this.plates = [];
    for (const p of this.marked) {
      const col = lin(DIFF[p.def.difficulty] || DIFF.rot);
      const every = p.parent ? 22 : 27;
      let plateNext = 60;
      for (let s = 14; s < p.length - 6; s += every * (0.85 + rnd() * 0.3)) {
        for (const sgn of [-1, 1]) {
          const a = p.at(s, {});
          const e = this.side(p, s, sgn * (a.w / 2 + 0.9 + rnd() * 0.5));
          if (this.edgeAt(e.x, e.z) < 0.5) continue; // Einfahrt einer anderen Piste freihalten
          const sy = 0.9 + rnd() * 0.18, yaw = rnd() * 6.28;
          const tx = (rnd() - 0.5) * 0.1, tz = (rnd() - 0.5) * 0.1;
          this.mat(e.x, e.y - 0.12, e.z, yaw, 1, sy, 1, tx, tz);
          poles.add(this.m4, col);
          caps.add(this.m4, sgn < 0 ? orange : white);
          // Pistennummer-Tafel auf der rechten Stange
          if (sgn < 0 && s > plateNext) {
            plateNext = s + 320;
            this.plates.push({ p, x: e.x, y: e.y - 0.12 + 1.45 * sy, z: e.z, yaw: Math.atan2(-a.tx, -a.tz) - 0.35 });
          }
        }
      }
    }
    poles.build(this.group);
    caps.build(this.group);
    // Nummerntafeln: Quadrat in Pistenfarbe mit weißer Zahl
    const cache = new Map();
    for (const pl of this.plates) {
      let r = cache.get(pl.p);
      if (!r) {
        r = this.atlas.alloc(96, 96);
        if (!r) continue;
        const g = this.atlas.g;
        g.fillStyle = '#ffffff'; g.fillRect(r.x, r.y, r.w, r.h);
        g.fillStyle = DIFF[pl.p.def.difficulty] || DIFF.rot; g.fillRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12);
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        this.atlas.fit(String(this.number.get(pl.p)), 70, 70);
        g.fillText(String(this.number.get(pl.p)), r.x + r.w / 2, r.y + r.h / 2 + 3);
        cache.set(pl.p, r);
      }
      this.board(r, 0.3, 0.3, pl.x, pl.y, pl.z, pl.yaw, 0.045);
    }
  }

  // Schildfläche mit Atlas-Ausschnitt (Vorderseite) und grauer Rückseite
  board(r, bw, bh, x, y, z, yaw, off = 0.04) {
    const [u0, v0, u1, v1] = this.atlas.uv(r);
    const [g0, h0, g1, h1] = this.atlas.uv(this.atlas.grey);
    const f = new THREE.PlaneGeometry(bw, bh);
    f.translate(0, 0, off + 0.012);
    const uv = f.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    const b = new THREE.PlaneGeometry(bw, bh).rotateY(Math.PI).translate(0, 0, off - 0.012);
    const ub = b.attributes.uv;
    for (let i = 0; i < ub.count; i++) ub.setXY(i, ub.getX(i) ? g1 : g0, ub.getY(i) ? h1 : h0);
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    this.signs.push(tint(f, [1, 1, 1]).applyMatrix4(m), tint(b, [1, 1, 1]).applyMatrix4(m));
  }

  // ---------- Pistenschilder an Abzweigen ----------
  buildJunctionSigns() {
    const atl = this.atlas, g = atl.g;
    const drawBoard = (p, dir) => {
      const r = atl.alloc(500, 112);
      if (!r) return null;
      g.fillStyle = '#f7f4ea'; g.fillRect(r.x, r.y, r.w, r.h);
      g.fillStyle = '#20262e'; g.fillRect(r.x, r.y, r.w, 5); g.fillRect(r.x, r.y + r.h - 5, r.w, 5);
      const c = DIFF[p.def.difficulty] || DIFF.rot;
      const nx = dir > 0 ? r.x + r.w - 104 : r.x + 12;
      g.fillStyle = c; g.fillRect(nx, r.y + 14, 92, 84);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      atl.fit(String(this.number.get(p) || ''), 80, 66);
      g.fillText(String(this.number.get(p) || ''), nx + 46, r.y + 58);
      // Pfeil
      const ax = dir > 0 ? r.x + r.w - 150 : r.x + 150, ay = r.y + 56;
      g.fillStyle = '#20262e';
      g.beginPath();
      if (dir === 0) { g.moveTo(ax, ay - 34); g.lineTo(ax + 22, ay - 6); g.lineTo(ax + 9, ay - 6); g.lineTo(ax + 9, ay + 32); g.lineTo(ax - 9, ay + 32); g.lineTo(ax - 9, ay - 6); g.lineTo(ax - 22, ay - 6); }
      else { const d = dir > 0 ? 1 : -1; g.moveTo(ax + 34 * d, ay); g.lineTo(ax + 6 * d, ay - 24); g.lineTo(ax + 6 * d, ay - 10); g.lineTo(ax - 30 * d, ay - 10); g.lineTo(ax - 30 * d, ay + 10); g.lineTo(ax + 6 * d, ay + 10); g.lineTo(ax + 6 * d, ay + 24); }
      g.closePath(); g.fill();
      // Name
      const name = (p.name || p.id).toUpperCase();
      g.textAlign = dir > 0 ? 'right' : 'left';
      atl.fit(name, 270, 58);
      g.fillText(name, dir > 0 ? r.x + r.w - 190 : r.x + 190, r.y + 60);
      return r;
    };
    const postGeo = [];
    const straight = new Map();
    for (const p of this.marked) {
      if (!p.parent) continue;
      const par = p.parent;
      if (!this.number.has(par)) continue;
      const a = par.at(p.fromS, {}), b = p.at(Math.min(p.length, 35), {});
      const lat = (b.x - a.x) * a.tz - (b.z - a.z) * a.tx;
      const sd = lat >= 0 ? 1 : -1; // +lateral = links in Fahrtrichtung
      let spot = null;
      for (let back = 24; back < 80 && !spot; back += 8) {
        const s = p.fromS - back;
        if (s < 10) break;
        const pa = par.at(s, {});
        const e = this.side(par, s, sd * (pa.w / 2 + 2.6));
        if (this.edgeAt(e.x, e.z) > 1.6) spot = e;
      }
      if (!spot) continue;
      // Pfeilrichtung von Fahrer aus: links = -1
      const dirBranch = sd > 0 ? -1 : 1;
      const r1 = drawBoard(p, dirBranch);
      if (!straight.has(par)) straight.set(par, drawBoard(par, 0));
      const r2 = straight.get(par);
      if (!r1 || !r2) continue;
      const yaw = Math.atan2(-spot.a.tx, -spot.a.tz) + sd * 0.25;
      const y = spot.y - 0.2;
      postGeo.push(cyl(0.06, 0.06, 3.1, 6, 0, 0, 0, '#5a5f66').applyMatrix4(new THREE.Matrix4().makeTranslation(spot.x - 0.7 * Math.cos(yaw), y, spot.z + 0.7 * Math.sin(yaw))));
      postGeo.push(cyl(0.06, 0.06, 3.1, 6, 0, 0, 0, '#5a5f66').applyMatrix4(new THREE.Matrix4().makeTranslation(spot.x + 0.7 * Math.cos(yaw), y, spot.z - 0.7 * Math.sin(yaw))));
      this.debug.sign ??= { x: spot.x, z: spot.z, yaw };
      this.board(r1, 2.1, 0.46, spot.x, y + 2.75, spot.z, yaw);
      this.board(r2, 2.1, 0.46, spot.x, y + 2.22, spot.z, yaw);
      this.w.colliders.add({ x: spot.x, z: spot.z, r: 0.8, h: 3, type: 'post', soft: true });
      this.keepOut.push({ x: spot.x, z: spot.z, r: 2 });
    }
    this.stat.push(...postGeo);
  }

  // ---------- Fangnetze (B-Netze) ----------
  netTexture() {
    if (this.netTex) return this.netTex;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 128);
    g.strokeStyle = '#ff5a14'; g.lineWidth = 5;
    for (let k = -2; k < 6; k++) {
      g.beginPath(); g.moveTo(k * 32, 14); g.lineTo(k * 32 + 112, 126); g.stroke();
      g.beginPath(); g.moveTo(k * 32 + 112, 14); g.lineTo(k * 32, 126); g.stroke();
    }
    g.fillStyle = '#e8401a'; g.fillRect(0, 0, 64, 16); g.fillRect(0, 118, 64, 10);
    g.fillStyle = '#ffffff'; g.fillRect(0, 5, 64, 3);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 4;
    this.netTex = t;
    return t;
  }

  // Netz entlang einer Punktreihe [{x,y,z}], Pfosten alle paar Meter
  netRun(pts, height = 1.8) {
    if (pts.length < 2) return;
    const pos = [], uv = [];
    let u = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const u1 = u + len / 2.2;
      const sagA = i % 2 ? 0.12 : 0, sagB = i % 2 ? 0 : 0.12; // leichter Durchhang zwischen Pfosten
      pos.push(a.x, a.y + 0.05, a.z, b.x, b.y + 0.05, b.z, b.x, b.y + height - sagB, b.z,
        a.x, a.y + 0.05, a.z, b.x, b.y + height - sagB, b.z, a.x, a.y + height - sagA, a.z);
      uv.push(u, 0, u1, 0, u1, 1, u, 0, u1, 1, u, 1);
      u = u1;
    }
    if (!this.netPos) { this.netPos = []; this.netUv = []; }
    this.netPos.push(...pos);
    this.netUv.push(...uv);
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      this.netPosts.add(this.mat(p.x, p.y - 0.2, p.z, 0, 1, (height + 0.35) / 2, 1, (this.rnd() - 0.5) * 0.05, 0));
      this.w.colliders.add({ x: p.x, z: p.z, r: 0.18, h: height, type: 'post', soft: true });
    }
  }

  buildNets() {
    const w = this.w;
    this.netPosts = new Batch(tint(new THREE.CylinderGeometry(0.045, 0.05, 2, 5).translate(0, 1, 0), '#2b2f35'), this.vc);
    for (const p of this.marked) {
      let run = null;
      const flush = () => {
        if (run && run.pts.length >= 5) this.netRun(run.pts, run.h);
        run = null;
      };
      for (let s = 10; s < p.length - 12; s += 3) {
        const a = p.at(s, {}), b = p.at(s + 10, {});
        const turn = (b.tx - a.tx) * a.tz - (b.tz - a.tz) * a.tx; // >0: Kurve zur +lateral-Seite
        const sd = -Math.sign(turn) || 1; // außen
        // Gefälle und Abbruch außen: schnelle Kurven über Abhängen brauchen Netze
        const grade = (a.y - b.y) / 10;
        const e = this.side(p, s, sd * (a.w / 2 + 2.2));
        const out = this.ground(a.x + a.tz * sd * (a.w / 2 + 12), a.z - a.tx * sd * (a.w / 2 + 12));
        const drop = e.y - out;
        const need = Math.abs(turn) > 0.075 || (Math.abs(turn) > 0.035 && (drop > 2.5 || grade > 0.3)) || drop > 6;
        const nearGate = p === w.pathById.main && (s < w.start.s + 25 || Math.abs(s - w.finish.s) < 30);
        if (need && !nearGate && this.edgeAt(e.x, e.z) > 1.2 && this.freeAt(p, s, -8)) {
          if (!run || run.side !== sd) { flush(); run = { side: sd, pts: [], h: drop > 4 || grade > 0.3 ? 2.1 : 1.7 }; }
          run.pts.push(e);
          if (run.pts.length === 4) this.debug['net' + Object.keys(this.debug).filter((k) => k.startsWith('net')).length] = { x: e.x, z: e.z, yaw: Math.atan2(-a.tz * sd, a.tx * sd) };
        } else flush();
      }
      flush();
    }
    // Zäune am Abgrund aus der Streckendefinition
    for (const fd of w.track.fences || []) {
      const p = w.pathById[fd.path];
      if (!p) continue;
      const s0 = w.findS(p, fd.from), s1 = w.findS(p, fd.to);
      const pts = [];
      for (let s = s0; s <= s1; s += 3) {
        const a = p.at(s, {});
        pts.push(this.side(p, s, fd.side * (a.w / 2 + 2.2)));
      }
      this.netRun(pts, 2.1);
    }
    if (this.netPos?.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.netPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.netUv, 2));
      geo.computeVertexNormals();
      const mat = new THREE.MeshLambertMaterial({ map: this.netTexture(), side: THREE.DoubleSide, alphaTest: 0.35 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'nets';
      this.group.add(mesh);
      this.netPos = this.netUv = null;
    }
    this.netPosts.build(this.group);
  }

  // ---------- Schneekanonen: Turm-, Propeller- und Lanzenkanonen, manche mit Sprühnebel ----------
  buildCannons() {
    const rnd = this.rnd, w = this.w;
    const sh = this.q.shadows;
    const tower = new Batch(merge([
      cyl(0.09, 0.11, 4, 6, 0, 0, 0, '#6c747e'),
      cyl(0.34, 0.34, 1.7, 10, 0, 0, 0, '#1d5fd0'), // Polster
      cyl(0.345, 0.345, 0.12, 10, 0, 1.2, 0, '#f2f4f6'),
      tint(new THREE.CylinderGeometry(0.32, 0.44, 1.15, 10).rotateX(Math.PI / 2 - 0.5).translate(0, 4.1, 0.35), '#e9edf1'),
      tint(new THREE.TorusGeometry(0.42, 0.05, 4, 12).rotateX(-0.5).translate(0, 4.32, 0.82), '#2b3038'),
    ]), this.vc, sh);
    const fan = new Batch(merge([
      box(1.3, 0.35, 1.9, 0, 0.3, 0, '#3a3f46'), // Schlitten
      box(0.14, 0.8, 0.14, 0, 0.85, -0.1, '#5a616a'),
      tint(new THREE.CylinderGeometry(0.55, 0.6, 1.3, 14, 1, true).rotateX(Math.PI / 2 - 0.4).translate(0, 1.45, 0.2), '#f0f2f4'),
      tint(new THREE.CircleGeometry(0.55, 14).rotateX(Math.PI - 0.4).translate(0, 1.2, -0.38), '#30353c'),
      tint(new THREE.TorusGeometry(0.6, 0.07, 4, 14).rotateX(-0.4).translate(0, 1.72, 0.8), '#ffb000'),
      box(1.0, 0.5, 0.6, 0, 0.7, -0.7, '#ffb000'),
    ]), this.vc, sh);
    const lance = new Batch(merge([
      cyl(0.05, 0.06, 7.2, 5, 0, 0, 0, '#a9b1ba'),
      cyl(0.11, 0.08, 0.5, 6, 0, 7.1, 0, '#2b3038'),
      cyl(0.3, 0.3, 1.3, 8, 0, 0, 0, '#e2262f'), // Polster
    ]), this.vc, sh);
    const sprays = [];
    for (const p of this.marked) {
      let side = rnd() < 0.5 ? 1 : -1;
      for (let s = 70 + rnd() * 40; s < p.length - 50; s += (p.parent ? 210 : 140) * (0.8 + rnd() * 0.4)) {
        if (!this.freeAt(p, s)) continue;
        const a = p.at(s, {});
        const kind = rnd();
        const off = kind < 0.3 ? 3.2 : 2.6;
        const e = this.side(p, s, side * (a.w / 2 + off));
        if (this.edgeAt(e.x, e.z) < 1.8) { side = -side; continue; }
        // zur Piste hin ausgerichtet, leicht talwärts
        const toPiste = Math.atan2(-a.tz * side, a.tx * side);
        const yaw = toPiste + (rnd() - 0.5) * 0.5 + 0.35 * side;
        const on = rnd() < 0.6;
        this.keepOut.push({ x: e.x, z: e.z, r: 2 });
        if (on) this.debug['spray' + (kind < 0.3 ? 'Fan' : kind < 0.7 ? 'Tower' : 'Lance')] ??= { x: e.x, z: e.z, yaw: toPiste };
        if (kind < 0.3) {
          fan.add(this.mat(e.x, e.y - 0.15, e.z, yaw, 1, 1, 1, 0, (rnd() - 0.5) * 0.06));
          w.colliders.add({ x: e.x, z: e.z, r: 0.9, h: 2, type: 'post' });
          if (on) sprays.push([e.x + Math.sin(yaw) * 0.9, e.y + 1.75, e.z + Math.cos(yaw) * 0.9, yaw, 0.4, 9]);
        } else if (kind < 0.7) {
          tower.add(this.mat(e.x, e.y - 0.05, e.z, yaw));
          w.colliders.add({ x: e.x, z: e.z, r: 0.38, h: 4.5, type: 'post' });
          if (on) sprays.push([e.x + Math.sin(yaw) * 0.85, e.y + 4.35, e.z + Math.cos(yaw) * 0.85, yaw, 0.5, 8]);
        } else {
          const tilt = 0.22 + rnd() * 0.12;
          lance.add(this.mat(e.x, e.y - 0.1, e.z, yaw, 1, 1, 1, tilt, 0));
          w.colliders.add({ x: e.x, z: e.z, r: 0.32, h: 2, type: 'post' });
          const top = 7.3;
          if (on) sprays.push([e.x + Math.sin(yaw) * Math.sin(tilt) * top, e.y + Math.cos(tilt) * top, e.z + Math.cos(yaw) * Math.sin(tilt) * top, yaw, 0.1, 4]);
        }
        side = -side;
      }
    }
    tower.build(this.group); fan.build(this.group); lance.build(this.group);
    if (!this.low && sprays.length) this.buildSpray(sprays);
  }

  // Sprühnebel als Punktwolke, komplett im Shader animiert (keine CPU-Arbeit pro Bild außer der Zeit)
  buildSpray(list) {
    const per = Math.round(40 * this.q.particles);
    const n = list.length * per;
    const pos = new Float32Array(n * 3), dir = new Float32Array(n * 3), seed = new Float32Array(n);
    const rnd = this.rnd;
    let k = 0;
    for (const [x, y, z, yaw, up, speed] of list) {
      for (let i = 0; i < per; i++, k++) {
        pos.set([x, y, z], k * 3);
        const a = yaw + (rnd() - 0.5) * 0.35, el = up + (rnd() - 0.5) * 0.25;
        const v = speed * (0.7 + rnd() * 0.5);
        dir.set([Math.sin(a) * Math.cos(el) * v, Math.sin(el) * v, Math.cos(a) * Math.cos(el) * v], k * 3);
        seed[k] = rnd();
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.sprayU = { uTime: { value: 0 }, uPx: { value: 520 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.sprayU,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 aDir; attribute float aSeed;
        uniform float uTime; uniform float uPx;
        varying float vA;
        void main(){
          float life = 2.6;
          float t = fract(uTime / life + aSeed) * life;
          float k = t / life;
          vec3 p = position + aDir * t * (1.0 - 0.18 * t) + vec3(0.6, -0.55, 0.3) * t * t;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = min(160.0, (0.35 + 3.4 * k) * uPx / max(d, 1.0));
          vA = (1.0 - k) * smoothstep(0.0, 0.1, k) * 0.6 * (1.0 - smoothstep(110.0, 190.0, d));
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          float r = length(gl_PointCoord - 0.5);
          float a = vA * (1.0 - smoothstep(0.0, 0.5, r));
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.94, 0.96, 1.0, a);
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 2;
    pts.name = 'spray';
    this.group.add(pts);
    this.sc.animated.push((dt, time) => { this.sprayU.uTime.value = time; });
  }

  // ---------- Gebäude ----------
  // Chalet im lokalen Raum: Vorderseite +z, Boden y=0, Sockel reicht bis -plinth
  chalet(o) {
    const { w, d } = o;
    const h1 = o.h1 ?? 2.8, h2 = o.h2 ?? 2.4, pitch = o.pitch ?? 0.5, plinth = o.plinth ?? 1;
    const plaster = o.plaster || '#ece6da', wood = o.wood || '#7a4a2c', snow = '#f4f7fb', stone = o.stone || '#a39d94';
    const glass = this.sc.evening ? '#ffc070' : '#28323c', shutter = o.shutter || '#2f6b3a';
    const parts = [];
    parts.push(box(w + 0.5, plinth + 0.4, d + 0.5, 0, (0.4 - plinth) / 2, 0, stone));
    parts.push(box(w, h1, d, 0, 0.4 + h1 / 2, 0, o.allWood ? wood : plaster));
    parts.push(box(w, h2, d, 0, 0.4 + h1 + h2 / 2, 0, wood));
    // Giebeldreiecke vorne und hinten
    const top = 0.4 + h1 + h2, rh = (w / 2) * Math.tan(pitch);
    const tri = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rh)]);
    for (const sgn of [1, -1]) {
      const g = new THREE.ShapeGeometry(tri);
      if (sgn < 0) g.rotateY(Math.PI);
      parts.push(tint(g.translate(0, top, (d / 2) * sgn), wood));
    }
    // Dach: zwei Platten mit Schneeauflage, Überstand
    const slab = (w / 2 + 0.8) / Math.cos(pitch);
    for (const sgn of [1, -1]) {
      const m = new THREE.Matrix4().makeRotationZ(-sgn * pitch).setPosition(sgn * (w / 4 + 0.15), top + rh / 2 + 0.05, 0);
      parts.push(box(slab, 0.18, d + 1.6, 0, 0, 0, wood).applyMatrix4(m));
      const ms = new THREE.Matrix4().makeRotationZ(-sgn * pitch).setPosition(sgn * (w / 4 + 0.15) - sgn * Math.sin(pitch) * 0.0, top + rh / 2 + 0.2, 0);
      parts.push(box(slab, 0.16, d + 1.5, 0, 0, 0, snow).applyMatrix4(ms));
    }
    // Kamin
    parts.push(box(0.6, 1.6, 0.6, w * 0.22, top + rh * 0.55 + 0.5, -d * 0.2, stone));
    parts.push(box(0.75, 0.15, 0.75, w * 0.22, top + rh * 0.55 + 1.35, -d * 0.2, snow));
    // Fenster mit Läden vorn/hinten und an den Seiten
    const win = (x, y, z, ry) => {
      const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
      parts.push(box(0.9, 0.95, 0.08, 0, 0, 0, glass).applyMatrix4(m));
      parts.push(box(1.04, 0.1, 0.12, 0, -0.53, 0, '#f2efe8').applyMatrix4(m));
      parts.push(box(0.32, 1.0, 0.06, -0.68, 0, 0.02, shutter).applyMatrix4(m));
      parts.push(box(0.32, 1.0, 0.06, 0.68, 0, 0.02, shutter).applyMatrix4(m));
    };
    const nx = Math.max(1, Math.floor((w - 1.5) / 2.6));
    for (let i = 0; i < nx; i++) {
      const x = -w / 2 + (w / nx) * (i + 0.5);
      if (Math.abs(x) > 0.9 || nx === 1) win(x + (nx === 1 ? 1.6 : 0), 0.4 + h1 * 0.55, d / 2 + 0.03, 0);
      win(x, 0.4 + h1 + h2 * 0.5, d / 2 + 0.03, 0);
      win(x, 0.4 + h1 * 0.55, -d / 2 - 0.03, Math.PI);
    }
    const nz = Math.max(1, Math.floor((d - 1.5) / 2.8));
    for (let i = 0; i < nz; i++) {
      const z = -d / 2 + (d / nz) * (i + 0.5);
      win(w / 2 + 0.03, 0.4 + h1 * 0.55, z, Math.PI / 2);
      win(-w / 2 - 0.03, 0.4 + h1 * 0.55, z, -Math.PI / 2);
      win(w / 2 + 0.03, 0.4 + h1 + h2 * 0.5, z, Math.PI / 2);
    }
    // Tür
    parts.push(box(1.2, 2.1, 0.1, nx === 1 ? -0.9 : 0, 0.4 + 1.05, d / 2 + 0.04, '#3a2618'));
    // Balkon vorn im Obergeschoss
    if (o.balcony) {
      const by = 0.4 + h1;
      parts.push(box(w - 0.4, 0.15, 1.3, 0, by, d / 2 + 0.65, wood));
      parts.push(box(w - 0.4, 0.9, 0.08, 0, by + 0.5, d / 2 + 1.28, '#8b5a36'));
      parts.push(box(w - 0.4, 0.1, 0.12, 0, by + 0.98, d / 2 + 1.28, '#5a3820'));
    }
    // Terrasse mit Tischen und Schirmen (Restaurant)
    if (o.terrace) {
      const td = o.terrace;
      parts.push(box(w + 3, plinth + 0.5, td, 0, (0.4 - plinth) / 2 - 0.05, d / 2 + td / 2, stone));
      parts.push(box(w + 3, 0.12, td, 0, 0.42, d / 2 + td / 2, '#9a6a42'));
      const cols = ['#c8322a', '#f2efe6', '#2a6d9c', '#e7a21a'];
      const n = Math.max(2, Math.floor((w + 2) / 3.4));
      for (let i = 0; i < n; i++) {
        const x = -w / 2 - 0.5 + (w + 1) * ((i + 0.5) / n), z = d / 2 + td * (0.45 + 0.15 * (i % 2));
        parts.push(cyl(0.45, 0.45, 0.06, 8, x, 1.15, z, '#6b4a30'));
        parts.push(cyl(0.05, 0.05, 0.75, 4, x, 0.45, z, '#333'));
        parts.push(box(1.6, 0.08, 0.35, x, 0.85, z - 0.9, '#6b4a30'));
        parts.push(box(1.6, 0.08, 0.35, x, 0.85, z + 0.9, '#6b4a30'));
        parts.push(cyl(0.035, 0.035, 2.4, 4, x, 0.5, z, '#ddd'));
        parts.push(tint(new THREE.ConeGeometry(1.5, 0.6, 8, 1, true).translate(x, 3.0, z), cols[(i + o.seed) % cols.length]));
      }
      // Geländer
      parts.push(box(w + 3, 0.08, 0.08, 0, 1.4, d / 2 + td - 0.05, '#5a3820'));
      parts.push(box(w + 3, 0.9, 0.04, 0, 0.95, d / 2 + td - 0.05, '#8b5a36'));
    }
    return parts;
  }

  // freien, möglichst ebenen Bauplatz neben einer Piste suchen
  findLot(p, s0, s1, w, d, offMin = 6) {
    let best = null;
    for (let s = s0; s <= s1; s += 6) {
      if (s < 2 || s > p.length - 2) continue;
      const a = p.at(s, {});
      for (const sd of [1, -1]) {
        for (let off = offMin; off < offMin + 26; off += 4) {
          const c = this.side(p, s, sd * (a.w / 2 + off + d / 2));
          const yaw = Math.atan2(a.x - c.x, a.z - c.z); // Front zur Piste
          const cs = Math.cos(yaw), sn = Math.sin(yaw);
          let ok = true, lo = Infinity, hi = -Infinity;
          for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, 1.6], [-1, 1.6], [1, 1.6]]) {
            const px = c.x + (lx * w / 2 + 1.5 * Math.sign(lx)) * cs + (lz * d / 2) * sn;
            const pz = c.z - (lx * w / 2 + 1.5 * Math.sign(lx)) * sn + (lz * d / 2) * cs;
            if (this.edgeAt(px, pz) < 2.5) { ok = false; break; }
            const y = this.ground(px, pz);
            lo = Math.min(lo, y); hi = Math.max(hi, y);
          }
          if (!ok) continue;
          const score = hi - lo + off * 0.06 + Math.abs(s - (s0 + s1) / 2) * 0.01;
          if (hi - lo < 5 && (!best || score < best.score)) best = { x: c.x, z: c.z, yaw, lo, hi, score, a };
        }
      }
    }
    return best;
  }

  addBuilding(lot, o) {
    const parts = this.chalet({ ...o, plinth: lot.hi - lot.lo + 0.8 });
    const fz = (o.terrace || 0) / 2;
    this.keepOut.push({ x: lot.x + Math.sin(lot.yaw) * fz, z: lot.z + Math.cos(lot.yaw) * fz, r: Math.hypot(o.w + 3, o.d + (o.terrace || 0)) / 2 + 2 });
    this.place(this.statShadow, parts, lot.x, lot.hi + 0.05, lot.z, lot.yaw);
    // Kollision: Kreise entlang der Breite
    const n = Math.max(1, Math.round(o.w / o.d));
    const cs = Math.cos(lot.yaw), sn = Math.sin(lot.yaw);
    for (let i = 0; i < n; i++) {
      const lx = n === 1 ? 0 : -o.w / 2 + o.d / 2 + (o.w - o.d) * (i / (n - 1));
      this.w.colliders.add({ x: lot.x + lx * cs, z: lot.z - lx * sn, r: o.d * 0.62, h: 6, type: 'post' });
    }
  }

  buildBuildings() {
    const w = this.w, main = w.pathById.main;
    if (!main) return;
    const rnd = this.rnd;
    const woods = ['#7a4a2c', '#6a3f26', '#8a5a34', '#5e3b24'];
    const shutters = ['#2f6b3a', '#9c2a22', '#2b4f7a', '#3a3a3a'];
    const opt = (extra) => ({ wood: woods[Math.floor(rnd() * 4)], shutter: shutters[Math.floor(rnd() * 4)], seed: Math.floor(rnd() * 4), ...extra });
    // Starthütte (Zeitnehmung) direkt neben dem Start
    const st = w.start;
    const hutLot = this.findLot(main, Math.max(4, st.s - 26), st.s + 4, 5, 4.5, 3);
    if (hutLot) this.addBuilding(hutLot, opt({ w: 5, d: 4.5, h1: 2.6, h2: 0.6, pitch: 0.55, allWood: true }));
    // kleine Hütten am Start (Skischule, Pistenrettung)
    const hut2 = this.findLot(main, st.s + 10, st.s + 70, 6, 5, 8);
    if (hut2) this.addBuilding(hut2, opt({ w: 6, d: 5, h1: 2.6, h2: 1.2, pitch: 0.6 }));
    // Bergrestaurant mit Sonnenterrasse nahe dem Ziel
    const f = w.finish;
    if (!w.track.noHut) {
      const rest = this.findLot(main, f.s - 110, f.s + 20, 15, 10, 9);
      if (rest) {
        this.addBuilding(rest, opt({ w: 15, d: 10, h1: 3.2, h2: 2.8, pitch: 0.48, balcony: true, terrace: 6 }));
        this.restaurant = rest;
        // Holzzaun neben der Terrasse
        this.fenceLine(rest, 9.5, 18);
      }
      // Hütte auf halber Strecke
      let s = main.length * 0.42;
      while (!this.freeAt(main, s) && s < main.length * 0.6) s += 10;
      const mid = this.findLot(main, s - 40, s + 40, 8, 6, 8);
      if (mid) this.addBuilding(mid, opt({ w: 8, d: 6, h1: 2.7, h2: 1.6, pitch: 0.55, balcony: rnd() < 0.5 }));
    }
    // Liftstationen
    const L = w.track.lift;
    if (L) {
      for (const [P, Q] of [[L.from, L.to], [L.to, L.from]]) {
        const dx = Q[0] - P[0], dz = Q[1] - P[1], l = Math.hypot(dx, dz);
        for (let back = 6; back < 40; back += 6) {
          const x = P[0] - (dx / l) * back, z = P[1] - (dz / l) * back;
          const yaw = Math.atan2(dx, dz) + Math.PI / 2;
          let ok = true, lo = Infinity, hi = -Infinity;
          for (const [ox, oz] of [[-5, -4], [5, -4], [5, 4], [-5, 4], [0, 0]]) {
            const px = x + ox * Math.cos(yaw) + oz * Math.sin(yaw), pz = z - ox * Math.sin(yaw) + oz * Math.cos(yaw);
            if (this.edgeAt(px, pz) < 2.5) { ok = false; break; }
            const y = this.ground(px, pz);
            lo = Math.min(lo, y); hi = Math.max(hi, y);
          }
          if (!ok || hi - lo > 6) continue;
          const parts = this.chalet({ w: 9, d: 7, h1: 3.4, h2: 0.4, pitch: 0.28, allWood: false, plaster: '#d9dde2', wood: '#59606a', shutter: '#59606a', plinth: hi - lo + 0.8 });
          this.place(this.statShadow, parts, x, hi + 0.05, z, yaw);
          w.colliders.add({ x, z, r: 4.6, h: 6, type: 'post' });
          this.keepOut.push({ x, z, r: 8 });
          break;
        }
      }
    }
  }

  // ---------- Holzzäune ----------
  fenceBatches() {
    if (!this.fPost) {
      this.fPost = new Batch(tint(new THREE.BoxGeometry(0.12, 1.25, 0.12).translate(0, 0.62, 0), '#6b4a30'), this.vc);
      this.fRail = new Batch(tint(new THREE.BoxGeometry(1, 0.1, 0.05).translate(0.5, 0, 0), '#8a6040'), this.vc);
    }
  }
  fenceSeg(pts) {
    this.fenceBatches();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      this.fPost.add(this.mat(p.x, p.y - 0.25, p.z, this.rnd() * 0.3, 1, 0.9 + this.rnd() * 0.2, 1, (this.rnd() - 0.5) * 0.06, 0));
      if (i === pts.length - 1) break;
      const q = pts[i + 1];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const yaw = Math.atan2(-(q.z - p.z), q.x - p.x);
      const pitch = Math.atan2(q.y - p.y, len);
      for (const hy of [0.45, 0.9]) {
        this.eu.set(0, yaw, pitch, 'YXZ');
        this.qt.setFromEuler(this.eu);
        this.fRail.add(this.m4.compose(this.v.set(p.x, p.y + hy - 0.2, p.z), this.qt, this.sv.set(Math.hypot(len, q.y - p.y), 1, 1)));
      }
    }
  }
  // Zaun seitlich vom Gebäude (Weidezaun)
  fenceLine(lot, off, len) {
    const cs = Math.cos(lot.yaw), sn = Math.sin(lot.yaw);
    for (const sd of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= len; k += 2.5) {
        const lx = sd * off, lz = 4 - k;
        const x = lot.x + lx * cs + lz * sn, z = lot.z - lx * sn + lz * cs;
        if (this.edgeAt(x, z) < 2) break;
        pts.push({ x, z, y: this.ground(x, z) });
      }
      if (pts.length > 2) this.fenceSeg(pts);
    }
  }
  // Zaun parallel zur Piste
  fenceAlong(p, s0, s1, lat) {
    let pts = [];
    for (let s = s0; s <= s1; s += 2.5) {
      const a = p.at(s, {});
      const e = this.side(p, s, Math.sign(lat) * (a.w / 2 + Math.abs(lat)));
      if (this.edgeAt(e.x, e.z) < 1) { if (pts.length > 2) this.fenceSeg(pts); pts = []; continue; }
      pts.push(e);
    }
    if (pts.length > 2) this.fenceSeg(pts);
  }

  // ---------- Start- und Zielbereich ----------
  // Traversenbogen: Türme und Querträger aus einem instanzierten 1-m-Fachwerkstück
  trussGeo() {
    const g = [];
    const c = '#c9ced4', r = 0.028, h = 0.24;
    for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) g.push(tint(new THREE.CylinderGeometry(r, r, 1, 4).translate(x, 0.5, z), c));
    const diag = Math.hypot(1, 2 * h);
    for (const [x0, z0, x1, z1] of [[-h, -h, h, -h], [h, -h, h, h], [h, h, -h, h], [-h, h, -h, -h]]) {
      const d = new THREE.CylinderGeometry(r * 0.7, r * 0.7, diag, 3);
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const ang = Math.atan2(2 * h, 1);
      const m = new THREE.Matrix4();
      if (z0 === z1) m.makeRotationZ(x1 > x0 ? -ang : ang); else m.makeRotationX(z1 > z0 ? ang : -ang);
      m.setPosition(mx, 0.5, mz);
      g.push(tint(d, c).applyMatrix4(m));
    }
    return merge(g);
  }

  arch(gate, label, opts = {}) {
    const w = this.w;
    if (!this.truss) this.truss = new Batch(this.trussGeo(), this.vc, this.q.shadows);
    const half = gate.w / 2 + 1.5;
    const nx = gate.tz, nz = -gate.tx;
    const H = opts.height || 6.5;
    const yaw = Math.atan2(gate.tx, gate.tz);
    const feet = [-1, 1].map((sgn) => {
      const x = gate.x + nx * half * sgn, z = gate.z + nz * half * sgn;
      return { x, z, y: w.surface(x, z) };
    });
    const yTop = Math.max(feet[0].y, feet[1].y) + H;
    for (const f of feet) {
      const n = Math.ceil(yTop - f.y + 0.3);
      const sy = (yTop - f.y + 0.3) / n;
      for (let i = 0; i < n; i++) this.truss.add(this.mat(f.x, f.y - 0.3 + i * sy, f.z, yaw, 1, sy, 1));
      // Ballastblock mit Polster
      this.statShadow.push(box(1.1, 0.9, 1.1, 0, 0.35, 0, opts.pad || '#e2262f').applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(f.x, f.y, f.z)));
      w.colliders.add({ x: f.x, z: f.z, r: 0.9, h: H, type: 'post' });
      this.keepOut.push({ x: f.x, z: f.z, r: 2 });
    }
    // Querträger (liegend)
    const len = half * 2 + 0.5;
    const n = Math.ceil(len);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2, 'YXZ'));
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (i + 1) * (len / n);
      this.v.set(gate.x + nx * t, yTop + 0.25, gate.z + nz * t);
      this.truss.add(this.m4.compose(this.v, q, this.sv.set(1, len / n, 1)));
    }
    // Banner unter dem Träger
    const bw = half * 2 - 1.4, bh = 1.5;
    const by = yTop - 0.65;
    if (opts.atlas) {
      const r = this.bannerCell(label, opts.bg, opts.fg);
      if (r) {
        const rot = Math.atan2(-gate.tx, -gate.tz);
        this.board(r, bw, bh, gate.x, by, gate.z, rot, 0.0);
        this.board(r, bw, bh, gate.x, by, gate.z, rot + Math.PI, 0.03);
      }
    } else if (opts.texture) {
      const grp = new THREE.Group();
      const geo = new THREE.PlaneGeometry(bw, bh);
      const mt = new THREE.MeshLambertMaterial({ map: opts.texture });
      for (const k of [0, 1]) {
        const m = new THREE.Mesh(geo, mt);
        m.position.set(gate.x - gate.tx * (k ? 0.02 : -0.02), by, gate.z - gate.tz * (k ? 0.02 : -0.02));
        m.rotation.y = yaw + (k ? 0 : Math.PI);
        grp.add(m);
      }
      return grp;
    }
    return null;
  }

  bannerCell(label, bg, fg) {
    const atl = this.atlas, g = atl.g;
    const r = atl.alloc(500, 112);
    if (!r) return null;
    g.fillStyle = bg; g.fillRect(r.x, r.y, r.w, r.h);
    // eigenes Muster: Schrägstreifen links/rechts und Schachbrettkante unten
    g.fillStyle = fg;
    for (let i = 0; i < 4; i++) {
      g.beginPath(); g.moveTo(r.x + 14 + i * 22, r.y + r.h); g.lineTo(r.x + 34 + i * 22, r.y); g.lineTo(r.x + 44 + i * 22, r.y); g.lineTo(r.x + 24 + i * 22, r.y + r.h); g.fill();
      g.beginPath(); g.moveTo(r.x + r.w - 14 - i * 22, r.y + r.h); g.lineTo(r.x + r.w - 34 - i * 22, r.y); g.lineTo(r.x + r.w - 44 - i * 22, r.y); g.lineTo(r.x + r.w - 24 - i * 22, r.y + r.h); g.fill();
    }
    for (let i = 0; i < 32 && i * 16 < r.w; i++) { g.fillStyle = i % 2 ? fg : '#1b1f24'; g.fillRect(r.x + i * 16, r.y + r.h - 10, 16, 5); g.fillStyle = i % 2 ? '#1b1f24' : fg; g.fillRect(r.x + i * 16, r.y + r.h - 5, 16, 5); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    atl.fit(label, 300, 84, 900);
    g.fillText(label, r.x + r.w / 2, r.y + 50);
    return r;
  }

  buildStartFinish() {
    const w = this.w, main = w.pathById.main;
    const sg = main.at(w.start.s + 9, {});
    this.arch({ ...w.start, ...sg }, 'START', { atlas: true, bg: '#ff4b2b', fg: '#ffffff' });
    this.gateMeshes = w.checkpoints.map((c, i) => this.checkpointArch(c, this.checkpointTexture?.(`CHECKPOINT ${i + 1}`)));
    this.arch(w.finish, 'ZIEL', { atlas: true, bg: '#13314f', fg: '#ffd21f', pad: '#13314f', height: 7 });
    // Holzzäune seitlich am Start
    const st = w.start.s;
    for (const sd of [-1, 1]) this.fenceAlong(main, Math.max(2, st - 24), st + 4, sd * 2.2);
  }

  // Checkpoint-Bögen im selben Traversen-Stil (eigene Textur je Tor, wie bisher)
  checkpointArch(c, texture) {
    const m = this.arch(c, '', texture ? { texture, height: 6.2 } : { height: 6.2 });
    if (m) this.group.add(m);
    return m;
  }

  // ---------- Windfahnen ----------
  buildFlags() {
    const w = this.w, main = w.pathById.main;
    const rnd = this.rnd;
    // Segelfahne: oben gerundet, unten schmal, am Mast bei x=0
    const fg = new THREE.PlaneGeometry(1, 1, 4, 10);
    const p = fg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
      const wid = 0.78 * (0.35 + 0.65 * Math.sqrt(Math.min(1, v * 1.15))) * (v > 0.85 ? Math.sqrt(Math.max(0, 1 - ((v - 0.85) / 0.15) ** 2) * 0.8 + 0.2) : 1);
      p.setXYZ(i, u * wid, 0.9 + v * 3.1, 0);
    }
    fg.computeVertexNormals();
    const flagGeo = tint(fg, [1, 1, 1]);
    const fmat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const wind = this.wind;
    fmat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = wind;
      sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
        #else
        float ph = 0.0;
        #endif
        float k = clamp(position.x / 0.78, 0.0, 1.0);
        transformed.z += sin(uWind * 3.2 + ph - k * 2.6 + position.y * 0.8) * 0.2 * k;
        transformed.x -= (0.04 + 0.03 * sin(uWind * 1.7 + ph)) * k;`);
    };
    const flags = new Batch(flagGeo, fmat);
    const poles = new Batch(merge([
      cyl(0.025, 0.03, 4.1, 5, 0, -0.1, 0, '#d8dde2'),
      tint(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 6).translate(0, -0.05, 0), '#444'),
    ]), this.vc);
    const palette = ['#ff6a1a', '#18a7b5', '#ffffff', '#ffd21f', '#e2262f', '#13314f', '#7ac143'].map(lin);
    const windYaw = rnd() * 6.28; // Fahnen zeigen alle grob in Windrichtung
    const add = (x, z) => {
      if (this.edgeAt(x, z) < 1.4) return;
      const y = this.ground(x, z) - 0.2;
      const yaw = windYaw + (rnd() - 0.5) * 0.5;
      const s = 0.85 + rnd() * 0.3;
      flags.add(this.mat(x, y, z, yaw, s, s, s), palette[Math.floor(rnd() * palette.length)]);
      poles.add(this.mat(x, y, z, 0, 1, s, 1));
    };
    const dens = this.low ? 2 : 1;
    if (main) {
      const st = w.start.s, f = w.finish.s;
      for (let s = st - 6; s < st + 40; s += 9 * dens) for (const sd of [-1, 1]) { const a = main.at(s, {}); add(...this.lat(a, sd * (a.w / 2 + 3 + rnd()))); }
      for (let s = f - 50; s < Math.min(main.length - 4, f + 30); s += 11 * dens) for (const sd of [-1, 1]) { const a = main.at(s, {}); add(...this.lat(a, sd * (a.w / 2 + 3.2 + rnd()))); }
      // an Abzweigen
      for (const p of this.marked) {
        if (!p.parent) continue;
        const a = p.at(8, {});
        add(...this.lat(a, a.w / 2 + 3));
        add(...this.lat(a, -(a.w / 2 + 3)));
      }
      if (this.restaurant) {
        const r = this.restaurant;
        for (let i = -2; i <= 2; i += 2 * dens) add(r.x + Math.cos(r.yaw) * i * 3 + Math.sin(r.yaw) * 13, r.z - Math.sin(r.yaw) * i * 3 + Math.cos(r.yaw) * 13);
      }
    }
    flags.build(this.group);
    poles.build(this.group);
    this.sc.animated.push((dt) => { wind.value += dt; });
  }
  lat(a, l) { return [a.x + a.tz * l, a.z - a.tx * l]; }

  // ---------- Abschluss: statische Teile zusammenfassen ----------
  finish() {
    if (this.fPost) { this.fPost.build(this.group); this.fRail.build(this.group); }
    if (this.truss) this.truss.build(this.group);
    if (this.stat.length) {
      const m = new THREE.Mesh(merge(this.stat), this.vc);
      m.name = 'propsStatic';
      this.group.add(m);
    }
    if (this.statShadow.length) {
      const m = new THREE.Mesh(merge(this.statShadow), this.vc);
      m.castShadow = this.q.shadows;
      m.receiveShadow = true;
      m.name = 'buildings';
      this.group.add(m);
    }
    if (this.signs.length) {
      const tex = this.atlas.texture();
      const m = new THREE.Mesh(merge(this.signs, true), new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.3 }));
      m.name = 'signs';
      this.group.add(m);
    }
    this.stat = this.statShadow = this.signs = null;
  }
}

