// Lawine für den Modus "Lawinen-Flucht": eine Wand aus Schneewolken, die der Hauptpiste talwärts folgt.
// Tempo mit Gummiband: Der Abstand zum Fahrer schrumpft mit der Zeit, ein Sturz kostet fast immer das Spiel.

import * as THREE from 'three';
import { mulberry32 } from '../world/noise.js';

const PUFFS = 96;
const SPRAY = 40; // kleine, schnelle Pulverwolken direkt an der Front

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
    // Jede Wolke liegt vollständig HINTER der Front (Vorderkante = Front), damit Optik und Kollision übereinstimmen
    for (let i = 0; i < PUFFS; i++) {
      const spray = i < SPRAY;
      const row = spray ? 0 : 1 + (i % 3);
      const r = spray ? 1.6 + rnd() * 2.2 : 5 + rnd() * 6 + row * 1.5;
      this.puffs.push({
        lat: (rnd() * 2 - 1) * 95,
        back: spray ? rnd() * 1.5 : (row - 1) * 8 + rnd() * 6,
        r,
        h: spray ? rnd() * 1.5 : (row - 1) * 5 + rnd() * 4,
        ph: rnd() * 6.28,
        sp: spray ? 2 + rnd() * 2 : 0.6 + rnd() * 0.8,
        spray,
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

  // Gibt den Abstand Fahrer → sichtbare Front zurück (Meter, negativ = eingeholt).
  // Mit Position: Abstand zur Frontebene (exakt wie gezeichnet), sonst über den Pistenfortschritt.
  update(dt, playerProgress, pos = null) {
    this.t += dt;
    const gapP = playerProgress - this.s;
    const desired = Math.max(26, 95 - this.t * 0.5);
    const base = 11 + Math.min(7, this.t * 0.1);
    this.speed = Math.min(30, Math.max(7, base + 0.25 * (gapP - desired)));
    this.s += this.speed * dt;
    this.render();
    if (pos && this.front) {
      const a = this.front;
      const ahead = (pos.x - a.x) * a.tx + (pos.z - a.z) * a.tz;
      const side = Math.abs((pos.x - a.x) * a.tz - (pos.z - a.z) * a.tx);
      if (side < 100) return ahead;
    }
    return gapP;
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
      const r = f.r * (0.9 + 0.1 * Math.sin(t * f.sp * 3 + f.ph));
      const back = f.back + r * 1.02; // Mittelpunkt so weit zurück, dass die Kugel die Front nicht überragt
      const x = a.x + nx * f.lat - a.tx * back;
      const z = a.z + nz * f.lat - a.tz * back;
      const g = w.surface(x, z);
      const bob = Math.sin(t * f.sp * 2 + f.ph) * (f.spray ? 0.5 : 1.2);
      this.v.set(x, g + f.h + r * 0.55 + bob, z);
      this.e.set(t * f.sp + f.ph, t * 0.3 * f.sp, 0);
      this.q.setFromEuler(this.e);
      this.sc.set(r, r * 0.85, r);
      this.mesh.setMatrixAt(i, this.m4.compose(this.v, this.q, this.sc));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dust.position.set(a.x - a.tx * 1.5, w.surface(a.x, a.z) + 14, a.z - a.tz * 1.5);
    this.dust.rotation.y = Math.atan2(a.tx, a.tz);
    this.front = a;
  }
}
