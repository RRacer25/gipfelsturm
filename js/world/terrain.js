// Gelände-Darstellung: Kacheln mit Detailstufen (LOD), Vertex-Farben für Schnee, Piste und Fels,
// Cord-Muster auf präparierten Pisten und Glitzern im Schnee.

import * as THREE from 'three';
import { clamp, smoothstep, Noise2D } from './noise.js';
import { iceAt } from './world.js';

const CHUNK = 64; // Zellen pro Kachel
const INDEX_CACHE = new Map(); // (cols, rows) → Indexliste
const byDist = (a, b) => a.d - b.d;

export class TerrainRenderer {
  constructor(world, scene, quality) {
    this.world = world;
    this.scene = scene;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.computeColors();
    this.material = makeSnowMaterial();
    this.chunks = [];
    const cx = Math.ceil((world.nx - 1) / CHUNK);
    const cz = Math.ceil((world.nz - 1) / CHUNK);
    for (let j = 0; j < cz; j++) {
      for (let i = 0; i < cx; i++) {
        const i0 = i * CHUNK, j0 = j * CHUNK;
        const i1 = Math.min(world.nx - 1, i0 + CHUNK), j1 = Math.min(world.nz - 1, j0 + CHUNK);
        this.chunks.push({
          i0, j0, i1, j1,
          cx: world.minX + ((i0 + i1) / 2) * world.cell,
          cz: world.minZ + ((j0 + j1) / 2) * world.cell,
          radius: (CHUNK * world.cell) * 0.72,
          meshes: [null, null, null],
          lod: -1,
        });
      }
    }
  }

  setQuality(q) {
    this.quality = q;
    for (const c of this.chunks) {
      for (let l = 0; l < 3; l++) {
        if (c.meshes[l]) { this.group.remove(c.meshes[l]); c.meshes[l].geometry.dispose(); c.meshes[l] = null; }
      }
      c.lod = -1;
    }
  }

  computeColors() {
    const w = this.world;
    const { nx, nz, height: H, piste } = w;
    const n = nx * nz;
    const col = new Uint8Array(n * 3);
    const snow = new Float32Array(n);
    const nzr = new Noise2D(w.track.seed + 99);
    const cell = w.cell;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1);
        const jd = Math.max(0, j - 1), ju = Math.min(nz - 1, j + 1);
        const dx = (H[j * nx + ir] - H[j * nx + il]) / ((ir - il) * cell);
        const dz = (H[ju * nx + i] - H[jd * nx + i]) / ((ju - jd) * cell);
        const ny = 1 / Math.sqrt(1 + dx * dx + dz * dz);
        const x = w.minX + i * cell, z = w.minZ + j * cell;
        // Krümmung für Mulden-Schattierung
        const lap = (H[j * nx + il] + H[j * nx + ir] + H[jd * nx + i] + H[ju * nx + i] - 4 * H[k]) / (cell * cell);
        const nn = nzr.fbm(x / 9, z / 9, 2);
        const steep = 1 - ny;
        const rock = smoothstep(0.24, 0.36, steep + nn * 0.07);
        const p = piste[k] / 255;
        // Pulverschnee mit leichtem Blau in Mulden
        let r = 0.95, g = 0.965, b = 1.0;
        const hollow = clamp(lap * 2.5, -0.5, 1);
        r -= hollow * 0.06; g -= hollow * 0.04; b -= hollow * 0.01;
        const var1 = nzr.get(x / 60, z / 60) * 0.025;
        r += var1; g += var1; b += var1 * 0.6;
        // Präparierte Piste: etwas matter und kühler
        r = r * (1 - p) + 0.86 * p;
        g = g * (1 - p) + 0.895 * p;
        b = b * (1 - p) + 0.94 * p;
        // Eis: glatter, bläulich-grauer Glanz auf der Piste
        const ice = iceAt(w, x, z) * p;
        r -= ice * 0.16; g -= ice * 0.1; b -= ice * 0.02;
        // Fels
        const rk = 0.21 + nn * 0.06, gk = 0.195 + nn * 0.05, bk = 0.19 + nn * 0.04;
        const rm = rock * (1 - p);
        r = r * (1 - rm) + rk * rm;
        g = g * (1 - rm) + gk * rm;
        b = b * (1 - rm) + bk * rm;
        col[k * 3] = clamp(r, 0, 1) * 255;
        col[k * 3 + 1] = clamp(g, 0, 1) * 255;
        col[k * 3 + 2] = clamp(b, 0, 1) * 255;
        snow[k] = 1 - rm;
      }
    }
    this.colors = col;
    this.snow = snow;
  }

  buildChunk(c, lod) {
    const w = this.world;
    const step = 1 << lod;
    const { nx, height: H, lat, piste, edge } = w;
    const cols = Math.floor((c.i1 - c.i0) / step) + 1;
    const rows = Math.floor((c.j1 - c.j0) / step) + 1;
    const ri = (a) => Math.min(c.i1, c.i0 + a * step);
    const rj = (b) => Math.min(c.j1, c.j0 + b * step);
    const vcount = cols * rows + (cols * 2 + rows * 2);
    const pos = new Float32Array(vcount * 3);
    const nor = new Float32Array(vcount * 3);
    const col = new Float32Array(vcount * 3);
    const trk = new Float32Array(vcount * 3);
    const cell = w.cell;
    const setV = (v, i, j, yOff) => {
      const k = j * nx + i;
      pos[v * 3] = w.minX + i * cell;
      pos[v * 3 + 1] = H[k] + yOff;
      pos[v * 3 + 2] = w.minZ + j * cell;
      const il = Math.max(0, i - step), ir = Math.min(nx - 1, i + step);
      const jd = Math.max(0, j - step), ju = Math.min(w.nz - 1, j + step);
      const dx = (H[j * nx + ir] - H[j * nx + il]) / ((ir - il) * cell);
      const dz = (H[ju * nx + i] - H[jd * nx + i]) / ((ju - jd) * cell);
      const l = Math.sqrt(dx * dx + 1 + dz * dz);
      nor[v * 3] = -dx / l; nor[v * 3 + 1] = 1 / l; nor[v * 3 + 2] = -dz / l;
      col[v * 3] = this.colors[k * 3] / 255;
      col[v * 3 + 1] = this.colors[k * 3 + 1] / 255;
      col[v * 3 + 2] = this.colors[k * 3 + 2] / 255;
      trk[v * 3] = edge[k] < 1e8 ? lat[k] : 0;
      trk[v * 3 + 1] = piste[k] / 255;
      trk[v * 3 + 2] = this.snow[k];
    };
    let v = 0;
    for (let b = 0; b < rows; b++) for (let a = 0; a < cols; a++) setV(v++, ri(a), rj(b), 0);
    // Indexliste hängt nur von cols/rows ab → einmal erzeugen und wiederverwenden (keine Ruckler beim Nachladen)
    const ikey = cols * 4096 + rows;
    const cached = INDEX_CACHE.get(ikey);
    const idx = cached ? null : [];
    if (cached) {
      // nur die Schürzen-Vertices setzen (gleiche Reihenfolge wie unten)
      const skirt = 2 + step * 2.5;
      for (let a = 0; a < cols; a++) setV(v++, ri(a), rj(0), -skirt);
      for (let b = 1; b < rows; b++) setV(v++, ri(cols - 1), rj(b), -skirt);
      for (let a = cols - 2; a >= 0; a--) setV(v++, ri(a), rj(rows - 1), -skirt);
      for (let b = rows - 2; b >= 1; b--) setV(v++, ri(0), rj(b), -skirt);
    } else for (let b = 0; b < rows - 1; b++) {
      for (let a = 0; a < cols - 1; a++) {
        const p0 = b * cols + a, p1 = p0 + 1, p2 = p0 + cols, p3 = p2 + 1;
        idx.push(p0, p2, p1, p1, p2, p3);
      }
    }
    // Schürzen gegen Risse zwischen Detailstufen
    if (!cached) {
    const skirt = 2 + step * 2.5;
    const border = [];
    for (let a = 0; a < cols; a++) border.push([a, 0]);
    for (let b = 1; b < rows; b++) border.push([cols - 1, b]);
    for (let a = cols - 2; a >= 0; a--) border.push([a, rows - 1]);
    for (let b = rows - 2; b >= 1; b--) border.push([0, b]);
    const start = v;
    for (const [a, b] of border) setV(v++, ri(a), rj(b), -skirt);
    for (let q = 0; q < border.length; q++) {
      const [a0, b0] = border[q], [a1, b1] = border[(q + 1) % border.length];
      const t0 = b0 * cols + a0, t1 = b1 * cols + a1;
      const s0 = start + q, s1 = start + ((q + 1) % border.length);
      idx.push(t0, t1, s0, s0, t1, s1, t0, s0, t1, s0, s1, t1);
    }
    INDEX_CACHE.set(ikey, v > 65535 ? new Uint32Array(idx) : new Uint16Array(idx));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, v * 3), 3));
    geo.setAttribute('aTrack', new THREE.BufferAttribute(trk.subarray(0, v * 3), 3));
    const ia = INDEX_CACHE.get(ikey);
    geo.setIndex(new THREE.BufferAttribute(ia, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  // Detailstufen nach Entfernung zur Kamera wählen; budget = max. neue Kacheln pro Aufruf
  update(camPos, budget = 3) {
    const q = this.quality;
    let built = 0;
    // Leistung: nur neu bewerten, wenn sich die Kamera merklich bewegt hat oder noch Kacheln fehlen
    // (vorher: jedes Bild neue Objekte + Sortierung für alle Kacheln)
    const lp = this._lastCam || (this._lastCam = { x: Infinity, z: Infinity, pending: true, q: null });
    if (!lp.pending && lp.q === q && lp.vd === q.viewDist && Math.abs(camPos.x - lp.x) + Math.abs(camPos.z - lp.z) < 3) return 0;
    lp.x = camPos.x; lp.z = camPos.z; lp.q = q; lp.vd = q.viewDist; lp.pending = false;
    const order = this._order || (this._order = this.chunks.map((c) => ({ c, d: 0 })));
    for (const o of order) o.d = Math.max(0, Math.hypot(o.c.cx - camPos.x, o.c.cz - camPos.z) - o.c.radius);
    order.sort(byDist);
    for (const { c, d } of order) {
      let want = d < q.lod0 ? 0 : d < q.lod1 ? 1 : 2;
      if (d > q.viewDist) want = -1;
      if (want === c.lod) continue;
      if (want >= 0 && !c.meshes[want]) {
        if (built >= budget) {
          // vorhandene gröbere Stufe weiterverwenden
          lp.pending = true;
          continue;
        }
        c.meshes[want] = this.buildChunk(c, want);
        built++;
      }
      for (let l = 0; l < 3; l++) {
        const m = c.meshes[l];
        if (!m) continue;
        if (l === want) { if (!m.parent) this.group.add(m); }
        else if (m.parent) this.group.remove(m);
      }
      // feine Stufe in großer Entfernung freigeben
      if (want !== 0 && c.meshes[0] && d > q.lod0 * 1.8) {
        c.meshes[0].geometry.dispose();
        c.meshes[0] = null;
      }
      c.lod = want;
    }
    return built;
  }
}

export function makeSnowMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aTrack;\nvarying vec3 vTrack;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrack = aTrack;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTrack;
varying vec3 vWPos;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float camD = length(vWPos - cameraPosition);
float nearF = 1.0 - smoothstep(18.0, 75.0, camD);
float cord = 0.5 + 0.5 * sin(vTrack.x * 21.0);
diffuseColor.rgb *= 1.0 - vTrack.y * nearF * 0.085 * cord;
float grain = h21(floor(vWPos.xz * 2.5));
diffuseColor.rgb *= 1.0 - nearF * 0.035 * grain;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float spk = h21(floor(vWPos.xz * 30.0) + floor(cameraPosition.xz * 0.5));
float sparkle = step(0.9975, spk) * (1.0 - smoothstep(3.0, 16.0, camD)) * vTrack.z;
outgoingLight += vec3(sparkle * 0.7);
#include <opaque_fragment>`
      );
  };
  return mat;
}
