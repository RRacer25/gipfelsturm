// Lawine für den Modus "Lawinen-Flucht": eine Wand aus Schneewolken, die der Hauptpiste talwärts folgt.
// Tempo mit Gummiband: Der Abstand zum Fahrer schrumpft mit der Zeit, ein Sturz kostet fast immer das Spiel.

import * as THREE from 'three';
import { mulberry32 } from '../world/noise.js';

const PUFFS = 70;

export class Avalanche {
  constructor(world, scene) {
    this.world = world;
    this.path = world.pathById.main;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const mat = new THREE.MeshLambertMaterial({ color: '#f4f7fb', flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, PUFFS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.group.add(this.mesh);
    // Staubschleier vor der Wand
    const dustMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, fog: true });
    this.dust = new THREE.Mesh(new THREE.PlaneGeometry(220, 40), dustMat);
    this.group.add(this.dust);
    const rnd = mulberry32(77);
    this.puffs = [];
    for (let i = 0; i < PUFFS; i++) {
      const row = i % 3;
      this.puffs.push({
        lat: (rnd() * 2 - 1) * 95,
        back: row * 7 + rnd() * 5,
        r: 5 + rnd() * 6 + (row === 0 ? 0 : 3),
        h: row * 5 + rnd() * 4,
        ph: rnd() * 6.28,
        sp: 0.6 + rnd() * 0.8,
      });
    }
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.sc = new THREE.Vector3();
    this.reset(0);
  }

  reset(startProgress) {
    this.s = startProgress - 85;
    this.t = 0;
    this.speed = 12;
    this.pushback = 0;
  }

  // Bonus-Tor: Lawine zurückwerfen
  push(m) {
    this.s -= m;
  }

  update(dt, playerProgress) {
    this.t += dt;
    const gap = playerProgress - this.s;
    const desired = Math.max(22, 95 - this.t * 0.55);
    const base = 13 + Math.min(10, this.t * 0.12);
    this.speed = Math.min(36, Math.max(8, base + 0.3 * (gap - desired)));
    this.s += this.speed * dt;
    this.render();
    return gap;
  }

  render() {
    const w = this.world;
    const p = this.path;
    const s = Math.max(0, Math.min(p.length - 1, this.s));
    const a = p.at(s, {});
    const nx = a.tz, nz = -a.tx;
    const t = this.t;
    for (let i = 0; i < PUFFS; i++) {
      const f = this.puffs[i];
      const x = a.x + nx * f.lat - a.tx * f.back;
      const z = a.z + nz * f.lat - a.tz * f.back;
      const g = w.surface(x, z);
      const bob = Math.sin(t * f.sp * 2 + f.ph) * 1.2;
      const r = f.r * (0.9 + 0.15 * Math.sin(t * f.sp * 3 + f.ph));
      this.v.set(x, g + f.h + r * 0.55 + bob, z);
      this.e.set(t * f.sp + f.ph, t * 0.3 * f.sp, 0);
      this.q.setFromEuler(this.e);
      this.sc.set(r, r * 0.85, r);
      this.mesh.setMatrixAt(i, this.m4.compose(this.v, this.q, this.sc));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dust.position.set(a.x + a.tx * 4, w.surface(a.x, a.z) + 14, a.z + a.tz * 4);
    this.dust.rotation.y = Math.atan2(a.tx, a.tz);
    this.front = a;
  }
}
