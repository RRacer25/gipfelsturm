// Geisterfahrer: zeichnet die Fahrt auf und spielt die Bestzeit als durchsichtigen Fahrer ab.

import * as THREE from 'three';
import { SkierModel } from '../player/skier-model.js';

const RATE = 10; // Aufnahmen pro Sekunde
const STRIDE = 8; // x y z qx qy qz qw crouch

export class GhostRecorder {
  constructor() {
    this.reset();
  }
  reset() {
    this.data = [];
    this.splits = [];
    this.t = 0;
    this.next = 0;
  }
  sample(time, root, crouch) {
    if (time < this.next) return;
    this.next = time + 1 / RATE;
    const p = root.position, q = root.quaternion;
    const r2 = (v) => Math.round(v * 100) / 100;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    this.data.push(r2(p.x), r2(p.y), r2(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w), r2(crouch));
  }
  split(index, time) {
    this.splits[index] = Math.round(time * 100) / 100;
  }
  result(time) {
    return { v: 1, time, rate: RATE, data: this.data, splits: this.splits };
  }
}

export class GhostPlayer {
  constructor(scene, look) {
    this.model = new SkierModel(look);
    const mat = new THREE.MeshBasicMaterial({ color: '#8fd3ff', transparent: true, opacity: 0.38, depthWrite: false });
    this.model.root.traverse((o) => {
      if (o.isMesh) { o.material = mat; o.castShadow = false; o.renderOrder = 2; }
    });
    this.model.root.visible = false;
    scene.add(this.model.root);
    this.ghost = null;
    this.qa = new THREE.Quaternion();
    this.qb = new THREE.Quaternion();
  }

  load(ghost) {
    this.ghost = ghost && ghost.data && ghost.data.length >= STRIDE * 2 ? ghost : null;
    this.model.root.visible = false;
  }

  get active() {
    return !!this.ghost;
  }

  update(time, visible = true) {
    const g = this.ghost;
    const root = this.model.root;
    if (!g || !visible) { root.visible = false; return; }
    const n = g.data.length / STRIDE;
    const f = time * g.rate;
    const i = Math.floor(f);
    if (i >= n - 1) { root.visible = false; return; }
    const k = f - i;
    const d = g.data, a = i * STRIDE, b = a + STRIDE;
    root.visible = true;
    root.position.set(d[a] + (d[b] - d[a]) * k, d[a + 1] + (d[b + 1] - d[a + 1]) * k, d[a + 2] + (d[b + 2] - d[a + 2]) * k);
    this.qa.set(d[a + 3], d[a + 4], d[a + 5], d[a + 6]);
    this.qb.set(d[b + 3], d[b + 4], d[b + 5], d[b + 6]);
    root.quaternion.slerpQuaternions(this.qa, this.qb, k);
    const crouch = d[a + 7] + (d[b + 7] - d[a + 7]) * k;
    this.model.pose({ crouch, tuck: 0, steer: 0, brake: 0, brakeTwist: 0, plow: 0, air: false, spinArms: 0, flipTuck: 0, push: 0, t: time });
  }

  // Zeitabstand zum Geist an einem Checkpoint (negativ = schneller)
  splitDelta(index, time) {
    const s = this.ghost?.splits?.[index];
    return s == null ? null : time - s;
  }
}
