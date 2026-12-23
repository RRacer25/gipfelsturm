// Gebündelte Instanzen nach Raumzellen (für Endless): statt eines riesigen InstancedMesh pro Objektart
// (das immer komplett gezeichnet wird – auch in die Schattenkarte) ein kleines InstancedMesh pro Zelle.
// So greifen Sichtkegel- und Schatten-Culling, und die Schattenkarte enthält nur die Zellen um den Fahrer.

import * as THREE from 'three';

export class InstanceBins {
  // opts: { geometry, material, castShadow, receiveShadow, color: bool, binSize, height }
  constructor(group, opts) {
    this.group = group;
    this.o = { binSize: 192, height: 12, ...opts };
    this.pool = []; // { mesh, cap }
    this.bins = new Map(); // key -> { cx, cz, mats: number[], cols: number[] }
    this.count = 0;
  }

  begin() {
    for (const b of this.bins.values()) { b.n = 0; }
    this.count = 0;
  }

  // Matrix (Matrix4) und optional Farbe (Color) einer Instanz an Weltposition x/z eintragen
  add(m4, color) {
    const s = this.o.binSize;
    const e = m4.elements;
    const bx = Math.floor(e[12] / s), bz = Math.floor(e[14] / s);
    const key = bx * 100003 + bz;
    let b = this.bins.get(key);
    if (!b) this.bins.set(key, (b = { bx, bz, n: 0, mats: new Float32Array(16 * 64), cols: this.o.color ? new Float32Array(3 * 64) : null }));
    if ((b.n + 1) * 16 > b.mats.length) {
      const m = new Float32Array(b.mats.length * 2); m.set(b.mats); b.mats = m;
      if (b.cols) { const c = new Float32Array(b.cols.length * 2); c.set(b.cols); b.cols = c; }
    }
    b.mats.set(e, b.n * 16);
    if (b.cols && color) { b.cols[b.n * 3] = color.r; b.cols[b.n * 3 + 1] = color.g; b.cols[b.n * 3 + 2] = color.b; }
    b.n++;
    this.count++;
  }

  // Meshes aus dem Pool befüllen (vorhandene wiederverwenden, Überzählige ausblenden)
  end() {
    const o = this.o;
    let slot = 0;
    for (const [key, b] of this.bins) {
      if (!b.n) { this.bins.delete(key); continue; }
      let p = this.pool[slot];
      if (!p || p.cap < b.n) {
        if (p) { this.group.remove(p.mesh); p.mesh.dispose(); }
        const cap = Math.ceil(b.n * 1.3) + 16;
        const mesh = new THREE.InstancedMesh(o.geometry, o.material, cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (o.color) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        mesh.castShadow = !!o.castShadow;
        mesh.receiveShadow = !!o.receiveShadow;
        mesh.boundingSphere = new THREE.Sphere();
        if (o.customDepthMaterial) mesh.customDepthMaterial = o.customDepthMaterial;
        this.group.add(mesh);
        p = this.pool[slot] = { mesh, cap };
      }
      const m = p.mesh;
      m.instanceMatrix.array.set(b.mats.subarray(0, b.n * 16));
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, b.n * 16);
      m.instanceMatrix.needsUpdate = true;
      if (o.color && b.cols) {
        m.instanceColor.array.set(b.cols.subarray(0, b.n * 3));
        m.instanceColor.clearUpdateRanges();
        m.instanceColor.addUpdateRange(0, b.n * 3);
        m.instanceColor.needsUpdate = true;
      }
      m.count = b.n;
      m.visible = true;
      // Begrenzungskugel aus den tatsächlichen Positionen (Gelände kann steil sein)
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      const a = b.mats;
      for (let i = 0; i < b.n; i++) {
        const x = a[i * 16 + 12], y = a[i * 16 + 13], z = a[i * 16 + 14];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const sph = m.boundingSphere;
      sph.center.set((minX + maxX) / 2, (minY + maxY) / 2 + o.height / 2, (minZ + maxZ) / 2);
      sph.radius = Math.hypot(maxX - minX, maxY - minY + o.height, maxZ - minZ) / 2 + o.height;
      slot++;
    }
    for (let i = slot; i < this.pool.length; i++) { this.pool[i].mesh.count = 0; this.pool[i].mesh.visible = false; }
  }

  setCastShadow(v) {
    this.o.castShadow = v;
    for (const p of this.pool) p.mesh.castShadow = v;
  }
}
