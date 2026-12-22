// Alles, was auf dem Gelände steht: Himmel, Licht, Bäume, Felsen, Schanzen, Tore, Zäune, Lift, Panorama.

import * as THREE from 'three';
import { Noise2D, mulberry32, clamp, smoothstep, lerp } from './noise.js';
import { rampProfile, rampTaper } from './world.js';

const TILE = 160; // Kachelgröße für instanzierte Bäume

export class Scenery {
  constructor(world, scene, quality) {
    this.world = world;
    this.scene = scene;
    this.quality = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.tiles = [];
    this.animated = [];
    this.time = 0;
  }

  build() {
    this.buildSky();
    this.buildLights();
    this.buildPanorama();
    this.buildTrees();
    this.buildRocks();
    this.buildRamps();
    this.buildRails();
    this.buildTunnels();
    this.buildMarkers();
    this.buildGates();
    this.buildFences();
    this.buildSigns();
    this.buildProps();
    this.buildLift();
  }

  // ---------- Himmel, Nebel, Licht ----------
  buildSky() {
    const evening = this.world.track.timeOfDay === 'abend';
    this.evening = evening;
    const sunDir = evening ? new THREE.Vector3(-0.75, 0.16, 0.64).normalize() : new THREE.Vector3(-0.55, 0.42, 0.72).normalize();
    this.sunDir = sunDir;
    const uniforms = {
      uZenith: { value: new THREE.Color(evening ? '#3a4f9a' : '#2f6fd0') },
      uHorizon: { value: new THREE.Color(evening ? '#ffc79a' : '#cfe2f4') },
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uTime;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=0.5;} return s; }
        void main(){
          vec3 d = normalize(vDir);
          float t = clamp(d.y, -0.2, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(max(t,0.0), 0.55));
          float sd = max(dot(d, uSunDir), 0.0);
          col += vec3(1.0,0.9,0.75) * (pow(sd, 6.0) * 0.25 + pow(sd, 90.0) * 0.6);
          col += vec3(1.0) * smoothstep(0.9993, 0.9997, sd);
          // Schleierwolken
          if (d.y > 0.02) {
            vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.004, 0.0);
            float c = smoothstep(0.52, 0.85, fbm(uv));
            col = mix(col, vec3(1.0, 0.99, 0.97), c * 0.65 * smoothstep(0.02, 0.25, d.y));
          }
          col = mix(col, uHorizon * 0.96, smoothstep(0.05, -0.15, d.y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.skyUniforms = uniforms;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 32, 16), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.sky = sky;
    this.scene.add(sky);
    this.scene.background = new THREE.Color(evening ? '#f3c4a2' : '#cfe2f4');
    const q = this.quality;
    this.scene.fog = new THREE.Fog(evening ? '#e9c3ad' : '#d3e3f2', q.viewDist * 0.25, q.viewDist * 1.02);
  }

  buildLights() {
    const q = this.quality;
    const ev = this.evening;
    const hemi = new THREE.HemisphereLight(ev ? '#c9cff5' : '#cfe2ff', ev ? '#6a5a78' : '#5d6f88', ev ? 0.85 : 0.95);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(ev ? '#ffb27a' : '#fff1dd', ev ? 3.0 : 3.1);
    sun.position.copy(this.sunDir).multiplyScalar(300);
    this.scene.add(sun);
    this.scene.add(sun.target);
    if (q.shadows) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const s = q.shadowRange;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 10, far: 700 });
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.04;
    }
    this.sun = sun;
    this.hemi = hemi;
  }

  // Kamera folgt: Himmel mitführen, Schattenbereich um den Fahrer
  update(dt, camPos, focus) {
    this.time += dt;
    this.sky.position.copy(camPos);
    this.panorama.position.set(camPos.x, 0, camPos.z);
    this.skyUniforms.uTime.value = this.time;
    const f = focus || camPos;
    // Schattenkamera in Texel-Schritten verschieben, damit Schatten nicht flimmern
    const step = (this.quality.shadowRange * 2) / (this.quality.shadowSize || 1024);
    const fx = Math.round(f.x / step) * step, fz = Math.round(f.z / step) * step;
    this.sun.target.position.set(fx, f.y, fz);
    this.sun.position.set(fx, f.y, fz).addScaledVector(this.sunDir, 300);
    // Baumkacheln nach Entfernung schalten
    for (const t of this.tiles) {
      const d = Math.hypot(t.cx - camPos.x, t.cz - camPos.z) - TILE * 0.7;
      const vis = d < this.quality.viewDist;
      const near = d < this.quality.treeHiDist;
      for (const m of t.hi) m.visible = vis && near;
      for (const m of t.lo) m.visible = vis && !near;
    }
    for (const a of this.animated) a(dt, this.time);
  }

  // ---------- Panorama (ferne Berge) ----------
  buildPanorama() {
    const rnd = mulberry32(this.world.track.seed + 5);
    const noise = new Noise2D(this.world.track.seed + 17);
    const g = new THREE.Group();
    const haze = new THREE.Color('#cbdcee');
    const ringGeo = (radius, freq, hMin, hMax, hazeAmt, seedOff) => {
      const seg = 260, rows = 16;
      const pos = [], col = [], idx = [];
      const peakAt = (a) => {
        const cx = Math.cos(a) * freq + seedOff, cz = Math.sin(a) * freq;
        const big = 0.5 + 0.5 * noise.fbm(cx, cz, 3);
        const ridge = noise.ridged(cx * 2.2, cz * 2.2, 3);
        return lerp(hMin, hMax, Math.pow(big, 1.5)) + ridge * (hMax - hMin) * 0.22;
      };
      for (let r = 0; r <= rows; r++) {
        const fr = r / rows;
        for (let s = 0; s <= seg; s++) {
          const a = (s / seg) * Math.PI * 2;
          const peak = peakAt(a + (fr - 0.5) * 0.04);
          const prof = Math.pow(Math.sin(Math.PI * Math.min(1, fr * 1.15)), 0.9);
          const jag = noise.get(a * 30 + seedOff, fr * 6) * 0.06;
          const y = -120 + (peak + 120) * Math.max(0, prof + jag);
          const rr = radius * (0.78 + 0.6 * fr);
          pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
          const slope = noise.get(a * 55 + seedOff, fr * 14);
          const hf = (y + 120) / (peak + 120 + 1);
          const rock = smoothstep(0.15, 0.55, slope) * smoothstep(0.25, 0.7, hf) * 0.75;
          const c = new THREE.Color(0.95, 0.965, 1.0).lerp(new THREE.Color(0.4, 0.43, 0.5), rock);
          c.multiplyScalar(0.8 + 0.2 * hf);
          c.lerp(haze, hazeAmt * (0.7 + 0.3 * (1 - hf)));
          col.push(c.r, c.g, c.b);
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let s = 0; s < seg; s++) {
          const a = r * (seg + 1) + s, b = a + seg + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const far = new THREE.Mesh(ringGeo(3300, 2.2, 450, 1500, 0.55, 3.1), mat);
    const mid = new THREE.Mesh(ringGeo(2200, 3.4, 150, 950, 0.32, 9.7), mat);
    // Position relativ zum Weltzentrum; das Panorama wird mit der Kamera in xz verschoben
    far.frustumCulled = mid.frustumCulled = false;
    g.add(far, mid);
    void rnd;
    this.panorama = g;
    this.scene.add(g);
  }

  // ---------- Bäume ----------
  makeTreeGeometry(variant, hi) {
    const parts = [];
    const rnd = mulberry32(variant * 31 + (hi ? 1 : 2));
    const radial = hi ? 9 : 5;
    const trunkH = variant === 1 ? 1.6 : 1.2;
    const trunk = new THREE.CylinderGeometry(0.12, 0.2, trunkH, hi ? 6 : 4);
    trunk.translate(0, trunkH / 2, 0);
    paint(trunk, () => [0.28, 0.2, 0.15]);
    parts.push(trunk);
    const layers = hi ? (variant === 1 ? 5 : 4) : 2;
    const total = variant === 1 ? 9.5 : 7.5;
    const baseR = variant === 1 ? 1.9 : 2.3;
    for (let l = 0; l < layers; l++) {
      const f = l / layers;
      const r = baseR * (1 - f * 0.78);
      const h = (total / layers) * 1.75;
      const y0 = trunkH * 0.7 + f * (total - h * 0.55);
      const cone = new THREE.ConeGeometry(r, h, radial, hi ? 2 : 1, true);
      // Ränder etwas zerzausen und hängen lassen
      const p = cone.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y < h / 2 - 0.01) {
          const k = 1 + (rnd() - 0.5) * 0.28;
          p.setX(i, p.getX(i) * k);
          p.setZ(i, p.getZ(i) * k);
          if (y < -h / 2 + 0.01) p.setY(i, y - rnd() * 0.25);
        }
      }
      cone.translate(0, y0 + h / 2, 0);
      cone.computeVertexNormals();
      paint(cone, (x, y, z, nx, ny) => {
        const top = clamp((y - y0) / h, 0, 1);
        const snowy = hi ? smoothstep(0.35, 0.8, ny + top * 0.35 + (rnd() - 0.5) * 0.35) : smoothstep(0.75, 0.95, top) * 0.6;
        const dark = [0.11 + rnd() * 0.03, 0.22 + rnd() * 0.05, 0.16 + rnd() * 0.03];
        return mix3(dark, [0.9, 0.93, 0.98], snowy * 0.85);
      });
      parts.push(cone);
    }
    const geo = mergeGeometries(parts);
    return geo;
  }

  buildTrees() {
    const w = this.world;
    const q = this.quality;
    const rnd = mulberry32(w.track.seed + 101);
    const N = new Noise2D(w.track.seed + 202);
    const treeLine = w.track.forest?.treeLine ?? 700;
    const spacing = q.treeSpacing;
    const variants = [0, 1];
    const geoHi = variants.map((v) => this.makeTreeGeometry(v, true));
    const geoLo = variants.map((v) => this.makeTreeGeometry(v, false));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const buckets = new Map();
    let count = 0;
    const cands = [];
    const forestPaths = new Set(w.paths.filter((p) => p.def.forest).map((p) => p));
    for (let z = w.minZ + 4; z < w.maxZ - 4; z += spacing) {
      for (let x = w.minX + 4; x < w.maxX - 4; x += spacing) {
        const px = x + (rnd() - 0.5) * spacing * 0.9;
        const pz = z + (rnd() - 0.5) * spacing * 0.9;
        const k = this.cellIndex(px, pz);
        const e = w.edge[k];
        if (e < 1.5) continue;
        const h = w.gridHeight(px, pz);
        const slope = this.slopeAt(px, pz);
        if (slope > 0.62) continue;
        let dens = 0.5 + 0.6 * N.fbm(px / 380, pz / 380, 3) + 0.25 * N.get(px / 60, pz / 60);
        dens *= 1 - smoothstep(treeLine - 80, treeLine + 40, h);
        dens *= 1 - smoothstep(0.35, 0.62, slope);
        // Waldtrail: dichter Wald direkt am Rand
        if (e < 30) {
          const loc = w.locate(px, pz);
          if (loc && forestPaths.has(loc.path)) dens = Math.max(dens, 0.95 - e * 0.02);
          else if (e < 4) dens *= 0.55;
          else if (e < 18) dens = Math.max(dens, 0.55 * (1 - smoothstep(treeLine - 80, treeLine + 40, h)) * (1 - smoothstep(0.35, 0.62, slope)));
        }
        if (rnd() > dens) continue;
        cands.push([px, h, pz, e, rnd() < 0.55 ? 0 : 1, 0.7 + rnd() * 0.75, rnd() * Math.PI * 2, rnd()]);
      }
    }
    // Obergrenze gleichmäßig einhalten: Bäume nahe der Piste bleiben immer, der Rest wird ausgedünnt
    const near = cands.filter((c) => c[3] < 60).length;
    const keepFar = cands.length > q.maxTrees ? Math.max(0, q.maxTrees - near) / Math.max(1, cands.length - near) : 1;
    for (const [px, h, pz, e, variant, s, rot, pick] of cands) {
      if (e >= 60 && pick > keepFar) continue;
      const tx = Math.floor(px / TILE), tz = Math.floor(pz / TILE);
      const key = tx * 1000 + tz;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { tx, tz, list: [[], []] }));
      b.list[variant].push([px, h - 0.3, pz, s, rot]);
      count++;
      if (e < 60) w.colliders.add({ x: px, z: pz, r: 0.35 + 0.25 * s, h: 8 * s, type: 'tree' });
    }
    // Einzelne Bäume mitten auf der Piste (Hindernisse aus der Welt)
    for (const o of w.obstacles || []) {
      if (o.kind !== 'tree') continue;
      const tx = Math.floor(o.x / TILE), tz = Math.floor(o.z / TILE);
      const key = tx * 1000 + tz;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { tx, tz, list: [[], []] }));
      b.list[rnd() < 0.6 ? 0 : 1].push([o.x, w.gridHeight(o.x, o.z) - 0.3, o.z, o.scale, rnd() * Math.PI * 2]);
      count++;
    }
    this.treeCount = count;
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const b of buckets.values()) {
      const tile = { cx: (b.tx + 0.5) * TILE, cz: (b.tz + 0.5) * TILE, hi: [], lo: [] };
      for (let v = 0; v < 2; v++) {
        const list = b.list[v];
        if (!list.length) continue;
        const hi = new THREE.InstancedMesh(geoHi[v], mat, list.length);
        const lo = new THREE.InstancedMesh(geoLo[v], mat, list.length);
        list.forEach(([x, y, z, s, r], i) => {
          qt.setFromAxisAngle(up, r);
          sc.set(s, s * (0.9 + (i % 5) * 0.05), s);
          ps.set(x, y, z);
          m4.compose(ps, qt, sc);
          hi.setMatrixAt(i, m4);
        });
        lo.instanceMatrix = hi.instanceMatrix;
        hi.castShadow = this.quality.shadows;
        hi.computeBoundingSphere();
        lo.boundingSphere = hi.boundingSphere;
        this.group.add(hi, lo);
        tile.hi.push(hi);
        tile.lo.push(lo);
      }
      this.tiles.push(tile);
    }
  }

  cellIndex(x, z) {
    const w = this.world;
    const i = clamp(Math.round((x - w.minX) / w.cell), 0, w.nx - 1);
    const j = clamp(Math.round((z - w.minZ) / w.cell), 0, w.nz - 1);
    return j * w.nx + i;
  }

  slopeAt(x, z) {
    const w = this.world;
    const e = 2;
    const dx = (w.gridHeight(x + e, z) - w.gridHeight(x - e, z)) / (2 * e);
    const dz = (w.gridHeight(x, z + e) - w.gridHeight(x, z - e)) / (2 * e);
    return 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
  }

  // ---------- Felsen ----------
  makeRockGeometry(seed) {
    const rnd = mulberry32(seed);
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p = geo.attributes.position;
    const n = new Noise2D(seed);
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const k = 1 + n.get(v.x * 1.3 + v.y, v.z * 1.3) * 0.28 + (rnd() - 0.5) * 0.1;
      v.multiplyScalar(k);
      v.y *= 0.7;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    const ng = geo.index ? geo.toNonIndexed() : geo;
    ng.computeVertexNormals();
    paint(ng, (x, y, z, nx, ny) => {
      const snow = smoothstep(0.55, 0.85, ny + y * 0.15);
      const g = 0.33 + rnd() * 0.06;
      return mix3([g, g * 0.97, g * 1.02], [0.92, 0.94, 0.99], snow);
    });
    return ng;
  }

  // Auflagehöhe: das Gelände wird in der Ferne grob (8-m-Raster) gezeichnet. Auf Graten liegt es dort tiefer
  // als das feine Raster → Felsen auf die tiefere der beiden Höhen setzen, damit sie nie schweben.
  restY(x, z) {
    const w = this.world;
    const fine = w.gridHeight(x, z);
    const st = 4 * w.cell;
    const fx = (x - w.minX) / st, fz = (z - w.minZ) / st;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const h = (a, b) => w.gridHeight(w.minX + a * st, w.minZ + b * st);
    const coarse = (h(i, j) * (1 - tx) + h(i + 1, j) * tx) * (1 - tz) + (h(i, j + 1) * (1 - tx) + h(i + 1, j + 1) * tx) * tz;
    return Math.min(fine, coarse);
  }

  buildRocks() {
    const w = this.world;
    const rnd = mulberry32(w.track.seed + 303);
    const geos = [this.makeRockGeometry(11), this.makeRockGeometry(23), this.makeRockGeometry(37)];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const darkMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x6f6862 });
    const lists = [[], [], [], []]; // [3] = Felsen auf der Piste (dunkler, gut sichtbar)
    const want = this.quality.maxRocks;
    let tries = 0;
    while (lists[0].length + lists[1].length + lists[2].length < want && tries < want * 20) {
      tries++;
      const x = lerp(w.minX + 10, w.maxX - 10, rnd());
      const z = lerp(w.minZ + 10, w.maxZ - 10, rnd());
      const k = this.cellIndex(x, z);
      const e = w.edge[k];
      if (e < 3) continue;
      const slope = this.slopeAt(x, z);
      const p = slope > 0.18 ? 0.9 : e < 40 ? 0.08 : 0.04;
      if (rnd() > p) continue;
      const s = slope > 0.18 ? 1.2 + rnd() * 3.5 : 0.5 + rnd() * 1.4;
      const v = Math.floor(rnd() * 3);
      lists[v].push({ x, z, y: this.restY(x, z) - s * 0.25, s, r: rnd() * 6.28 });
      if (e < 50) w.colliders.add({ x, z, r: s * 0.85, h: s * 0.5, type: 'rock', dome: { s, sink: s * 0.25 } });
    }
    // große Felsen im Streckenbereich (aus der Streckendefinition)
    for (const c of w.colliders.list) {
      if (c.type === 'rock' && c.big) {
        lists[3].push({ x: c.x, z: c.z, y: this.restY(c.x, c.z) - c.scale * 0.3, s: c.scale, r: c.x });
      }
    }
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const eul = new THREE.Euler();
    lists.forEach((list, v) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geos[v % 3], v === 3 ? darkMat : mat, list.length);
      im.name = 'rocks';
      list.forEach((o, i) => {
        eul.set((o.r * 3) % 0.4, o.r, (o.r * 7) % 0.4);
        qt.setFromEuler(eul);
        sc.set(o.s * 1.2, o.s, o.s);
        ps.set(o.x, o.y, o.z);
        im.setMatrixAt(i, m4.compose(ps, qt, sc));
      });
      im.castShadow = this.quality.shadows;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    });
  }

  // ---------- Schneetunnel ----------
  buildTunnels() {
    const w = this.world;
    if (!w.tunnels?.length) return;
    const snow = new THREE.MeshLambertMaterial({ color: '#eef3f8', side: THREE.DoubleSide });
    const rim = new THREE.MeshLambertMaterial({ color: '#2b6cff' });
    for (const t of w.tunnels) {
      const segs = 14, pos = [], idx = [];
      t.pts.forEach((p, i) => {
        for (let k = 0; k <= segs; k++) {
          const a = (k / segs) * Math.PI; // Bogen von rechts über oben nach links
          const lx = Math.cos(a) * t.R, ly = Math.sin(a) * t.R * 0.85;
          pos.push(p.x + p.tz * lx, p.y + ly - 0.2, p.z - p.tx * lx);
        }
        if (i > 0) {
          const b0 = (i - 1) * (segs + 1), b1 = i * (segs + 1);
          for (let k = 0; k < segs; k++) idx.push(b0 + k, b1 + k, b0 + k + 1, b0 + k + 1, b1 + k, b1 + k + 1);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, snow);
      m.castShadow = this.quality.shadows;
      m.receiveShadow = true;
      this.group.add(m);
      // farbige Einfassung an beiden Enden
      for (const p of [t.pts[0], t.pts[t.pts.length - 1]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(t.R, 0.22, 6, 20, Math.PI), rim);
        ring.scale.y = 0.85;
        ring.position.set(p.x, p.y - 0.2, p.z);
        ring.rotation.y = Math.atan2(p.tx, p.tz);
        this.group.add(ring);
      }
    }
  }

  // ---------- Rails und Boxen ----------
  buildRails() {
    const w = this.world;
    const steel = new THREE.MeshLambertMaterial({ color: '#c9d2dc' });
    const post = new THREE.MeshLambertMaterial({ color: '#2a3340' });
    const boxTop = new THREE.MeshLambertMaterial({ color: '#ff4b2b' });
    const boxSide = new THREE.MeshLambertMaterial({ color: '#1d2733' });
    for (const r of w.rails) {
      const grp = new THREE.Group();
      const dy = r.y1 - r.y0;
      const len3 = Math.hypot(r.len, dy);
      const yaw = Math.atan2(r.dx, r.dz);
      const pitch = -Math.atan2(dy, r.len);
      const mid = new THREE.Vector3(r.cx, (r.y0 + r.y1) / 2, r.cz);
      if (r.style === 'box') {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, len3), boxTop);
        box.position.copy(mid).y -= 0.06;
        box.rotation.set(pitch, yaw, 0, 'YXZ');
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.8, r.h, len3), boxSide);
        side.position.copy(mid).y -= 0.12 + r.h / 2 - 0.06;
        side.rotation.copy(box.rotation);
        grp.add(box, side);
      } else {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, len3, 10), steel);
        bar.position.copy(mid);
        bar.rotation.set(Math.PI / 2 + pitch, yaw, 0, 'YXZ');
        grp.add(bar);
        for (let d = 0.6; d < r.len; d += 3) {
          const x = r.x0 + r.dx * d, z = r.z0 + r.dz * d;
          const top = r.y0 + (dy * d) / r.len;
          const g = w.surface(x, z);
          const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, top - g, 0.12), post);
          p.position.set(x, (top + g) / 2, z);
          grp.add(p);
        }
      }
      // Einstiegsrampe (nur am ersten Stück eines verketteten Rails)
      if (r.chained) {
        grp.traverse((o) => { if (o.isMesh) { o.castShadow = this.quality.shadows; o.receiveShadow = true; } });
        this.group.add(grp);
        continue;
      }
      const wedgeLen = 1.6;
      const sx = r.x0 - r.dx * wedgeLen, sz = r.z0 - r.dz * wedgeLen;
      const g0 = w.surface(sx, sz);
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, Math.hypot(wedgeLen, r.y0 - g0)), r.style === 'box' ? boxTop : boxSide);
      wedge.position.set((sx + r.x0) / 2, (g0 + r.y0) / 2 - 0.04, (sz + r.z0) / 2);
      wedge.rotation.set(-Math.atan2(r.y0 - g0, wedgeLen), yaw, 0, 'YXZ');
      grp.add(wedge);
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = this.quality.shadows; o.receiveShadow = true; } });
      this.group.add(grp);
    }
  }

  // ---------- Schanzen ----------
  buildRamps() {
    const w = this.world;
    const snowMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const r of w.ramps) {
      const nu = 18, nw = 4;
      const pos = [], col = [], idx = [];
      const wood = r.style === 'wood';
      const nuT = Math.max(18, Math.ceil(r.total * 1.5));
      const top = (u, v) => {
        const x = r.ox + r.tx * u + r.nx * v;
        const z = r.oz + r.tz * u + r.nz * v;
        const g = w.gridHeight(x, z);
        return [x, g + rampProfile(r, u) * rampTaper(r, v) + 0.02, z, g];
      };
      // Oberseite
      const nwT = r.taper ? 12 : nw;
      const uAt = (a) => Math.min(r.total, (a / nuT) * r.total);
      for (let a = 0; a <= nuT; a++) {
        const u = uAt(a);
        for (let b = 0; b <= nwT; b++) {
          const v = (b / nwT - 0.5) * r.width;
          const [x, y, z] = top(u, v);
          pos.push(x, y, z);
          const lip = Math.abs(u - r.length) < r.total / nuT * 0.5 ? 1 : 0;
          const shade = 0.93 + 0.05 * Math.min(1, u / r.length);
          if (lip) col.push(0.95, 0.35, 0.12);
          else col.push(shade * 0.96, shade * 0.98, shade);
        }
      }
      for (let a = 0; a < nuT; a++) {
        for (let b = 0; b < nwT; b++) {
          const p0 = a * (nwT + 1) + b, p1 = p0 + 1, p2 = p0 + nwT + 1, p3 = p2 + 1;
          idx.push(p0, p2, p1, p1, p2, p3);
        }
      }
      // Seitenwände und Absprungkante
      const side = (v) => {
        const base = pos.length / 3;
        for (let a = 0; a <= nuT; a++) {
          const u = uAt(a);
          const [x, y, z, g] = top(u, v);
          pos.push(x, y, z, x, g - 0.4, z);
          const c = wood ? [0.45, 0.31, 0.2] : [0.82, 0.86, 0.93];
          const stripe = wood && a % 2 ? 0.85 : 1;
          col.push(c[0] * stripe, c[1] * stripe, c[2] * stripe, c[0] * 0.7, c[1] * 0.7, c[2] * 0.75);
        }
        for (let a = 0; a < nuT; a++) {
          const p0 = base + a * 2;
          idx.push(p0, p0 + 1, p0 + 2, p0 + 1, p0 + 3, p0 + 2);
          idx.push(p0, p0 + 2, p0 + 1, p0 + 1, p0 + 2, p0 + 3);
        }
      };
      if (!r.taper) { side(-r.width / 2); side(r.width / 2); }
      const back = pos.length / 3;
      for (let b = 0; b <= nw; b++) {
        const v = (b / nw - 0.5) * r.width;
        const [x, y, z, g] = top(r.deck ? r.total : r.length, v);
        pos.push(x, y, z, x, g - 0.4, z);
        const c = wood ? [0.4, 0.28, 0.18] : [0.78, 0.83, 0.92];
        col.push(...c, c[0] * 0.7, c[1] * 0.7, c[2] * 0.75);
      }
      for (let b = 0; b < nw; b++) {
        const p0 = back + b * 2;
        idx.push(p0, p0 + 2, p0 + 1, p0 + 1, p0 + 2, p0 + 3, p0, p0 + 1, p0 + 2, p0 + 1, p0 + 3, p0 + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, snowMat);
      m.castShadow = this.quality.shadows;
      m.receiveShadow = true;
      this.group.add(m);
      // Fähnchen an der großen Schanze
      if (wood) {
        for (const sgn of [-1, 1]) {
          const [x, y, z] = top(r.length, sgn * (r.width / 2 + 0.6));
          this.group.add(flag(x, y - 2.5, z, '#ff4b2b'));
        }
      }
    }
  }

  // ---------- Pistenmarkierungen ----------
  buildMarkers() {
    const w = this.world;
    const colors = { blau: '#1e6ad6', rot: '#d7262e', schwarz: '#151515' };
    const geo = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 5);
    geo.translate(0, 0.8, 0);
    for (const p of w.paths) {
      if (p.def.hidden || p.def.offpiste) continue; // versteckte und freie Wege sind nicht markiert
      const list = [];
      const every = p.parent ? 30 : 45;
      for (let s = 20; s < p.length - 10; s += every) {
        const a = p.at(s, {});
        for (const sgn of [-1, 1]) {
          const l = sgn * (a.w / 2 + 1.2);
          const x = a.x + a.tz * l, z = a.z - a.tx * l;
          list.push([x, w.surface(x, z) - 0.1, z]);
        }
      }
      const mat = new THREE.MeshLambertMaterial({ color: colors[p.def.difficulty] || '#d7262e' });
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const m4 = new THREE.Matrix4();
      list.forEach(([x, y, z], i) => im.setMatrixAt(i, m4.makeTranslation(x, y, z)));
      im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  // ---------- Tore: Start, Checkpoints, Ziel ----------
  buildGates() {
    const w = this.world;
    this.gateMeshes = [];
    const arch = (g, label, color, accent) => {
      const grp = new THREE.Group();
      const half = g.w / 2 + 1.5;
      const nx = g.tz, nz = -g.tx;
      const pillarH = 6.5;
      const pmat = new THREE.MeshLambertMaterial({ color });
      for (const sgn of [-1, 1]) {
        const x = g.x + nx * half * sgn, z = g.z + nz * half * sgn;
        const y = w.surface(x, z);
        const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, pillarH, 10), pmat);
        pil.position.set(x, y + pillarH / 2, z);
        pil.castShadow = this.quality.shadows;
        grp.add(pil);
        w.colliders.add({ x, z, r: 0.9, h: pillarH, type: 'post' });
      }
      const yTop = Math.max(w.surface(g.x + nx * half, g.z + nz * half), w.surface(g.x - nx * half, g.z - nz * half)) + pillarH;
      const len = half * 2;
      const tex = textTexture(label, color, accent);
      const bannerMat = new THREE.MeshLambertMaterial({ map: tex });
      const banner = new THREE.Mesh(new THREE.BoxGeometry(len, 1.8, 0.6), [pmat, pmat, pmat, pmat, bannerMat, bannerMat]);
      banner.position.set(g.x, yTop - 0.6, g.z);
      banner.rotation.y = Math.atan2(nx, nz) + Math.PI / 2;
      grp.add(banner);
      this.group.add(grp);
      return grp;
    };
    w.checkpoints.forEach((c, i) => {
      this.gateMeshes.push(arch(c, `CHECKPOINT ${i + 1}`, '#ff4b2b', '#ffffff'));
    });
    const sg = w.pathById.main.at(w.start.s + 9, {});
    arch({ ...w.start, ...sg }, 'START', '#ff4b2b', '#ffffff');
    arch(w.finish, 'ZIEL', '#ff4b2b', '#ffffff');
    // Starthütte
    const s = w.start;
    const hut = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: '#7a5236' });
    const roof = new THREE.MeshLambertMaterial({ color: '#eef3fa' });
    const back = s.s - 14;
    const a = w.pathById.main.at(Math.max(0, back), {});
    const hx = a.x + a.tz * 9, hz = a.z - a.tx * 9;
    const hy = w.surface(hx, hz);
    const body = new THREE.Mesh(new THREE.BoxGeometry(6, 3.4, 5), wood);
    body.position.set(hx, hy + 1.6, hz);
    const rf = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.2, 4), roof);
    rf.position.set(hx, hy + 4.4, hz);
    rf.rotation.y = Math.PI / 4;
    body.castShadow = rf.castShadow = this.quality.shadows;
    hut.add(body, rf);
    hut.rotation.y = 0;
    this.group.add(hut);
    w.colliders.add({ x: hx, z: hz, r: 3.4, h: 4, type: 'post' });
    // Zielbereich: Banden
    const f = w.finish;
    const bandMat = new THREE.MeshLambertMaterial({ map: textTexture(`${w.track.name.toUpperCase()}  ·  ZIEL  ·  ${w.track.name.toUpperCase()}`, '#ffffff', '#1d2733', 1024, 64) });
    const main = w.pathById.main;
    for (const sgn of [-1, 1]) {
      for (let s2 = f.s + 6; s2 < Math.min(main.length - 4, f.s + 90); s2 += 6) {
        const p = main.at(s2, {});
        const l = sgn * (p.w / 2 + 0.5);
        const x = p.x + p.tz * l, z = p.z - p.tx * l;
        const band = new THREE.Mesh(new THREE.BoxGeometry(6, 1, 0.15), bandMat);
        band.position.set(x, w.surface(x, z) + 0.5, z);
        band.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI / 2;
        this.group.add(band);
      }
    }
  }

  // ---------- Zäune am Abgrund ----------
  buildFences() {
    const w = this.world;
    for (const fd of w.track.fences || []) {
      const p = w.pathById[fd.path];
      const s0 = w.findS(p, fd.from), s1 = w.findS(p, fd.to);
      const pts = [];
      for (let s = s0; s <= s1; s += 3) {
        const a = p.at(s, {});
        const l = fd.side * (a.w / 2 + 2.2);
        const x = a.x + a.tz * l, z = a.z - a.tx * l;
        pts.push([x, w.gridHeight(x, z), z]);
      }
      const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.5, 4);
      postGeo.translate(0, 0.75, 0);
      const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: '#333' }), pts.length);
      const m4 = new THREE.Matrix4();
      pts.forEach(([x, y, z], i) => posts.setMatrixAt(i, m4.makeTranslation(x, y, z)));
      posts.computeBoundingSphere();
      this.group.add(posts);
      const pos = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1];
        pos.push(x0, y0 + 0.2, z0, x1, y1 + 0.2, z1, x0, y0 + 1.4, z0, x1, y1 + 0.2, z1, x1, y1 + 1.4, z1, x0, y0 + 1.4, z0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const net = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#ff5a1f', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
      this.group.add(net);
    }
  }

  buildSigns() {
    const w = this.world;
    for (const sd of w.track.signs || []) {
      const p = w.pathById[sd.path];
      const a = p.at(w.findS(p, sd.near), {});
      const x = a.x + a.tz * (sd.lateral < 0 ? -(a.w / 2 + 2) : a.w / 2 + 2);
      const z = a.z - a.tx * (sd.lateral < 0 ? -(a.w / 2 + 2) : a.w / 2 + 2);
      const y = w.surface(x, z);
      const grp = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 5), new THREE.MeshLambertMaterial({ color: '#444' }));
      post.position.y = 1.2;
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.06), new THREE.MeshLambertMaterial({ map: textTexture(sd.text, '#ffd400', '#111', 512, 160) }));
      board.position.y = 2.3;
      grp.add(post, board);
      grp.position.set(x, y, z);
      grp.rotation.y = Math.atan2(-a.tx, -a.tz);
      this.group.add(grp);
    }
  }

  // ---------- Pistenausstattung: Schneekanonen (aus), Sicherheitsnetze in Kurven, Warnschilder vor Sprüngen, Hütte ----------
  // Alles steht am Pistenrand oder daneben, nie mitten auf der Fahrfläche.
  buildProps() {
    const w = this.world;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
    const edgePt = (p, s, side, off) => {
      const a = p.at(s, {});
      const l = side * (a.w / 2 + off);
      const x = a.x + a.tz * l, z = a.z - a.tx * l;
      return { x, z, y: w.gridHeight(x, z), a };
    };
    const freeAt = (p, s) => !w.ramps.some((r) => r.path === p.id && s > r.s - 15 && s < r.s + r.total + 25) && !w.rails.some((r) => r.path === p && s > r.s0 - 10 && s < r.s1 + 10);
    // Schneekanonen: gepolsterter Mast mit Kanone, ausgeschaltet
    const cannons = [];
    for (const p of w.paths) {
      if (p.def.hidden || p.def.offpiste) continue;
      let side = 1;
      for (let s = 90; s < p.length - 60; s += p.parent ? 260 : 170) {
        if (!freeAt(p, s)) continue;
        cannons.push(edgePt(p, s, side, 2.6));
        side = -side;
      }
    }
    if (cannons.length) {
      const mast = new THREE.CylinderGeometry(0.09, 0.11, 4, 6); mast.translate(0, 2, 0);
      const pad = new THREE.CylinderGeometry(0.32, 0.32, 1.6, 10); pad.translate(0, 0.8, 0);
      const barrel = new THREE.CylinderGeometry(0.32, 0.42, 1.1, 10); barrel.rotateX(Math.PI / 2 - 0.5); barrel.translate(0, 4.1, 0.35);
      const parts = [[mast, lam('#6c747e')], [pad, lam('#1d5fd0')], [barrel, lam('#e9edf1')]];
      for (const [g, m] of parts) {
        const im = new THREE.InstancedMesh(g, m, cannons.length);
        cannons.forEach((c, i) => {
          q.setFromAxisAngle(v.set(0, 1, 0), Math.atan2(-c.a.tx, -c.a.tz) + 0.6);
          im.setMatrixAt(i, m4.compose(v.set(c.x, c.y - 0.05, c.z), q, sc));
        });
        im.castShadow = this.quality.shadows;
        im.computeBoundingSphere();
        this.group.add(im);
      }
      for (const c of cannons) w.colliders.add({ x: c.x, z: c.z, r: 0.35, h: 4.5, type: 'post' });
    }
    // Sicherheitsnetze außen an engen Kurven der Hauptpisten
    const netMat = new THREE.MeshLambertMaterial({ color: '#ff5a1f', side: THREE.DoubleSide, transparent: true, opacity: 0.8 });
    const netPos = [];
    for (const p of w.paths) {
      if (p.def.hidden || p.def.offpiste) continue;
      let run = null;
      const flush = () => {
        if (run && run.pts.length >= 6) {
          for (let i = 0; i < run.pts.length - 1; i++) {
            const a = run.pts[i], b = run.pts[i + 1];
            netPos.push(a.x, a.y + 0.15, a.z, b.x, b.y + 0.15, b.z, a.x, a.y + 1.5, a.z, b.x, b.y + 0.15, b.z, b.x, b.y + 1.5, b.z, a.x, a.y + 1.5, a.z);
          }
        }
        run = null;
      };
      for (let s = 10; s < p.length - 12; s += 3) {
        const a = p.at(s, {}), b = p.at(s + 10, {});
        const turn = (b.tx - a.tx) * a.tz - (b.tz - a.tz) * a.tx; // >0: Kurve zur +lateral-Seite
        if (Math.abs(turn) > 0.075) {
          const side = -Math.sign(turn); // außen
          if (!run || run.side !== side) { flush(); run = { side, pts: [] }; }
          run.pts.push(edgePt(p, s, side, 2.2));
        } else flush();
      }
      flush();
    }
    if (netPos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(netPos, 3));
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, netMat));
    }
    // Warnschilder vor Stufen und großen Sprüngen
    const warnTex = textTexture('!', '#ffd400', '#111', 128, 128);
    const signMat = new THREE.MeshLambertMaterial({ map: warnTex });
    const poleMat = lam('#444');
    for (const p of w.paths) {
      for (const m of p.def.profile || []) {
        if (m.type !== 'step' || m.drop < 2) continue;
        const s0 = w.findS(p, m.near) + (m.offset || 0) - 28;
        if (s0 < 5) continue;
        const e = edgePt(p, s0, 1, 1.8);
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 5), poleMat);
        pole.position.y = 0.9;
        const tri = new THREE.Mesh(new THREE.CircleGeometry(0.42, 3), signMat);
        tri.position.y = 1.85;
        tri.rotation.z = Math.PI / 2;
        g.add(pole, tri);
        g.position.set(e.x, e.y, e.z);
        g.rotation.y = Math.atan2(-e.a.tx, -e.a.tz);
        this.group.add(g);
      }
    }
    // Berghütte neben der Hauptpiste (etwa auf halber Strecke)
    const main = w.pathById.main;
    if (main && !w.track.noHut) {
      let s = main.length * 0.42;
      while (!freeAt(main, s) && s < main.length * 0.6) s += 10;
      const e = edgePt(main, s, 1, 14);
      const hut = new THREE.Group();
      const wood = lam('#7a4a2c'), roofM = lam('#f2f5f8'), dark = lam('#2a1d14');
      const base = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 5.5), wood);
      base.position.y = 1.2;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 4.8, 2.4, 4, 1), roofM);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.15, 1, 0.9);
      roof.position.y = 4;
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 0.1), dark);
      door.position.set(0, 0.95, 2.8);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.1), lam('#ffd27a'));
      win.position.set(2, 1.8, 2.8);
      hut.add(base, roof, door, win);
      hut.traverse((o) => { if (o.isMesh) { o.castShadow = this.quality.shadows; o.receiveShadow = true; } });
      hut.position.set(e.x, e.y - 0.4, e.z);
      hut.rotation.y = Math.atan2(-e.a.tz, e.a.tx);
      this.group.add(hut);
      w.colliders.add({ x: e.x, z: e.z, r: 3.6, h: 5, type: 'post' });
    }
  }

  // ---------- Sessellift ----------
  buildLift() {
    const w = this.world;
    const L = w.track.lift;
    if (!L) return;
    const [x0, z0] = L.from, [x1, z1] = L.to;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(dist / 110);
    const towerMat = new THREE.MeshLambertMaterial({ color: '#8d99a6' });
    const tops = [];
    const dirx = (x1 - x0) / dist, dirz = (z1 - z0) / dist;
    const ang = Math.atan2(dirx, dirz);
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const x = lerp(x0, x1, f), z = lerp(z0, z1, f);
      const y = w.gridHeight(x, z);
      const h = 11;
      const t = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, h, 8), towerMat);
      mast.position.y = h / 2;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(5, 0.35, 0.35), towerMat);
      arm.position.y = h;
      t.add(mast, arm);
      t.position.set(x, y, z);
      t.rotation.y = ang;
      mast.castShadow = this.quality.shadows;
      this.group.add(t);
      tops.push(new THREE.Vector3(x, y + h - 0.3, z));
      w.colliders.add({ x, z, r: 0.7, h, type: 'post' });
    }
    const perp = new THREE.Vector3(dirz, 0, -dirx);
    const cablePts = [[], []];
    tops.forEach((p) => {
      cablePts[0].push(p.clone().addScaledVector(perp, 2.3));
      cablePts[1].push(p.clone().addScaledVector(perp, -2.3));
    });
    // Seil als dünne Röhre (eine 1-Pixel-Linie war kaum zu sehen; die Sessel wirkten dann wie schwebende Felsen)
    const cableMat = new THREE.MeshLambertMaterial({ color: '#2a2f36' });
    cablePts.forEach((pts) => {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(400, pts.length * 3), 0.11, 4, false), cableMat));
    });
    // Sessel
    const chairGeo = mergeGeometries([
      paint(new THREE.BoxGeometry(0.06, 2.2, 0.06).translate(0, -1.1, 0), () => [0.2, 0.2, 0.22]),
      paint(new THREE.BoxGeometry(1.6, 0.12, 0.6).translate(0, -2.2, 0.1), () => [0.12, 0.35, 0.75]),
      paint(new THREE.BoxGeometry(1.6, 0.6, 0.1).translate(0, -1.9, -0.18), () => [0.12, 0.35, 0.75]),
    ]);
    const chairsPerSide = Math.floor(dist / 42);
    const im = new THREE.InstancedMesh(chairGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), chairsPerSide * 2);
    im.frustumCulled = false;
    this.group.add(im);
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tmp = new THREE.Vector3();
    const sample = (pts, f, out) => {
      const segs = pts.length - 1;
      const x = clamp(f, 0, 0.99999) * segs;
      const i = Math.floor(x);
      const t = x - i;
      out.lerpVectors(pts[i], pts[i + 1], t);
      out.y -= Math.sin(t * Math.PI) * 1.8; // Seildurchhang
      return out;
    };
    this.animated.push((dt, time) => {
      let k = 0;
      for (let side = 0; side < 2; side++) {
        qt.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang + (side ? Math.PI : 0));
        for (let c = 0; c < chairsPerSide; c++) {
          let f = (c / chairsPerSide + time * (2.2 / dist)) % 1;
          if (side) f = 1 - f;
          sample(cablePts[side], f, tmp);
          im.setMatrixAt(k++, m4.compose(tmp, qt, one));
        }
      }
      im.instanceMatrix.needsUpdate = true;
    });
  }
}

// ---------- Hilfsfunktionen ----------
function mix3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function paint(geo, fn) {
  const p = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function mergeGeometries(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    else col.fill(1, o * 3, (o + g.attributes.position.count) * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

export function textTexture(text, bg, fg, w = 1024, h = 128) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `800 ${Math.round(h * 0.56)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function flag(x, y, z, color) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3, 5), new THREE.MeshLambertMaterial({ color: '#ddd' }));
  pole.position.y = 1.5;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
  cloth.position.set(0.45, 2.65, 0);
  g.add(pole, cloth);
  g.position.set(x, y + 2.5, z);
  return g;
}
