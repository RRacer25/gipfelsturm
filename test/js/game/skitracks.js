// Sichtbare Spuren im Schnee: zwei schmale Ski-Spuren oder eine breite Board-Spur.
// Ringpuffer mit fester Größe (kein Speicherwachstum). Im Tiefschnee deutlich, auf der Piste schwach, auf Eis kaum.

import * as THREE from 'three';

const MAX = 2400; // Vierecke

export class SkiTracks {
  constructor(scene, world) {
    this.world = world;
    this.pos = new Float32Array(MAX * 4 * 3);
    this.col = new Float32Array(MAX * 4 * 4);
    const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = geo;
    const mat = new THREE.MeshLambertMaterial({
      color: '#9fb3c9', vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.surf = {};
    this.reset();
  }

  reset() {
    this.n = 0;
    this.last = null;
    this.col.fill(0);
    this.origin = null;
    this.geo.attributes.color.needsUpdate = true;
  }

  update(sk) {
    const on = sk.state === 'ride' && sk.grounded && !sk.grind && sk.speed > 1.5;
    if (!on) { this.last = null; return; }
    const p = sk.pos;
    // weit vom Ursprung: neu anfangen (Genauigkeit der Grafikkarte)
    if (!this.origin || Math.abs(p.x - this.origin.x) > 3000 || Math.abs(p.z - this.origin.z) > 3000) {
      this.reset();
      this.origin = { x: p.x, z: p.z };
      this.mesh.position.set(p.x, 0, p.z);
    }
    if (this.last && Math.hypot(p.x - this.last.x, p.z - this.last.z) < 0.7) return;
    const hd = Math.atan2(sk.vel.x, sk.vel.z);
    const cur = { x: p.x, z: p.z, nx: Math.cos(hd), nz: -Math.sin(hd) };
    if (this.last && Math.hypot(p.x - this.last.x, p.z - this.last.z) < 4) {
      this.world.surfaceAt(p.x, p.z, this.surf);
      const s = this.surf;
      const a = Math.max(0.06, 0.6 * (1 - s.piste) + 0.15 * s.piste - 0.2 * (s.ice || 0)) * (0.6 + Math.min(0.4, sk.skid || 0));
      const board = sk.model?.equip === 'board';
      const lines = board ? [[0, 0.3]] : [[-0.13, 0.1], [0.13, 0.1]];
      for (const [l, wd] of lines) this.quad(this.last, cur, l, wd + (1 - s.piste) * 0.05, a);
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }
    this.last = cur;
  }

  quad(a, b, l, wd, alpha) {
    const i = this.n % MAX;
    this.n++;
    const w = this.world, o = this.origin;
    const pts = [[a, l - wd / 2], [a, l + wd / 2], [b, l - wd / 2], [b, l + wd / 2]];
    for (let k = 0; k < 4; k++) {
      const [q, off] = pts[k];
      const x = q.x + q.nx * off, z = q.z + q.nz * off;
      const v = (i * 4 + k) * 3;
      this.pos[v] = x - o.x;
      this.pos[v + 1] = w.surface(x, z) + 0.03;
      this.pos[v + 2] = z - o.z;
      const c = (i * 4 + k) * 4;
      this.col[c] = 1; this.col[c + 1] = 1; this.col[c + 2] = 1; this.col[c + 3] = alpha;
    }
  }
}
