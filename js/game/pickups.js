// Münzen und goldene Bonus-Tore: Darstellung, Drehung und Einsammeln.

import * as THREE from 'three';

const COIN_R = 1.35; // Sammelradius
const COIN_DRAW_DIST = 320; // weiter entfernte Münzen sind ohnehin nur Pixel groß

export class Pickups {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.time = 0;
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.sc = new THREE.Vector3();
    this.ps = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.buildCoins();
    this.buildGates();
    this.reset();
  }

  buildCoins() {
    const coins = this.world.coins;
    const geo = new THREE.CylinderGeometry(0.42, 0.42, 0.09, 20);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffc928', emissive: '#7a4d00', emissiveIntensity: 0.55 });
    const small = coins.filter((c) => c.kind !== 'big');
    const big = coins.filter((c) => c.kind === 'big');
    this.sets = [];
    for (const [list, scale, m] of [
      [small, 1, mat],
      [big, 2.1, new THREE.MeshLambertMaterial({ color: '#ff8f1f', emissive: '#a0360a', emissiveIntensity: 0.7 })],
    ]) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(geo, m, list.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.group.add(im);
      this.sets.push({ list, im, scale });
    }
    // Glitzern bei großen Münzen: Ring
    this.bigRings = [];
  }

  buildGates() {
    const w = this.world;
    this.gates = [];
    const gold = new THREE.MeshLambertMaterial({ color: '#ffcc33', emissive: '#a06a00', emissiveIntensity: 0.8 });
    const glow = new THREE.MeshBasicMaterial({ color: '#fff2a8', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    for (const g of w.bonusGates) {
      const grp = new THREE.Group();
      const half = g.width / 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(half, 0.16, 8, 28, Math.PI), gold);
      ring.position.y = 0.9;
      const legGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.9, 8);
      const l1 = new THREE.Mesh(legGeo, gold), l2 = new THREE.Mesh(legGeo, gold);
      l1.position.set(-half, 0.45, 0);
      l2.position.set(half, 0.45, 0);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(half, 28, 0, Math.PI), glow);
      disc.position.y = 0.9;
      const rect = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 0.9), glow);
      rect.position.y = 0.45;
      grp.add(ring, l1, l2, disc, rect);
      grp.position.set(g.x, g.y, g.z);
      grp.rotation.y = Math.atan2(g.tx, g.tz);
      this.group.add(grp);
      this.gates.push({ g, grp, ring, disc, rect, taken: false });
    }
  }

  reset() {
    for (const s of this.sets) for (const c of s.list) c.taken = false;
    for (const g of this.gates) {
      g.taken = false;
      g.grp.visible = true;
      g.pop = 0;
    }
    this.collected = 0;
    this.collectedValue = 0;
  }

  // prüft Einsammeln; gibt Ereignisse zurück
  update(dt, skier, prevLoc, loc, events) {
    this.time += dt;
    const p = skier.pos;
    const alive = skier.state === 'ride';
    for (const s of this.sets) {
      const { im, list, scale } = s;
      let n = 0; // nur sichtbare Münzen in der Nähe zeichnen (kompakt, spart Dreiecke und Upload)
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c.taken && alive) {
          const dx = c.x - p.x, dz = c.z - p.z, dy = c.y - (p.y + 0.9);
          const r = COIN_R * (scale > 1 ? 1.4 : 1);
          if (dx * dx + dz * dz < r * r && Math.abs(dy) < 1.9) {
            c.taken = true;
            c.popT = 0;
            this.collected++;
            this.collectedValue += c.value;
            events.push({ type: 'coin', value: c.value, big: c.kind === 'big' });
          }
        }
        let sz = scale;
        let y = c.y + Math.sin(this.time * 2.2 + i) * 0.12;
        if (c.taken) {
          c.popT = (c.popT ?? 1) + dt;
          sz = c.popT < 0.25 ? scale * (1 + c.popT * 2) * (1 - c.popT * 4) : 0;
          y += c.popT * 4;
        }
        if (sz <= 0) continue;
        const fx = c.x - p.x, fz = c.z - p.z;
        if (fx * fx + fz * fz > COIN_DRAW_DIST * COIN_DRAW_DIST) continue;
        this.q.setFromAxisAngle(this.up, this.time * 3 + i * 0.7);
        this.sc.setScalar(sz);
        this.ps.set(c.x, y, c.z);
        im.setMatrixAt(n++, this.m4.compose(this.ps, this.q, this.sc));
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
    }
    // Bonus-Tore: Querung der Torlinie innerhalb der Torbreite
    for (const gt of this.gates) {
      const g = gt.g;
      gt.ring.material.emissiveIntensity = 0.6 + 0.3 * Math.sin(this.time * 5);
      if (gt.taken) {
        gt.pop += dt;
        const k = Math.max(0, 1 - gt.pop * 2);
        gt.grp.scale.setScalar(1 + gt.pop * 1.5);
        gt.disc.material.opacity = 0.22 * k;
        if (k <= 0) gt.grp.visible = false;
        continue;
      }
      if (!alive || !loc || !prevLoc || loc.path !== g.path || prevLoc.path !== g.path) continue;
      if (prevLoc.s < g.s && loc.s >= g.s && Math.abs(loc.lateral - g.lateral) < g.width / 2 + 0.2) {
        gt.taken = true;
        gt.grp.scale.setScalar(1);
        gt.disc.material = gt.disc.material.clone();
        events.push({ type: 'gate', gate: g });
      }
    }
  }

  get totalCoins() {
    return this.sets.reduce((a, s) => a + s.list.length, 0);
  }
}
