// Leben auf der Strecke: Pistenraupe, die hin und her fährt, und Rehe, die über die Piste springen.
// Beide sind bewegliche Hindernisse in world.dynamic.

import * as THREE from 'three';

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function makeGroomer() {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: '#d8321f' });
  const dark = new THREE.MeshLambertMaterial({ color: '#1c2026' });
  const glass = new THREE.MeshLambertMaterial({ color: '#3d5266', emissive: '#0b1622' });
  const steel = new THREE.MeshLambertMaterial({ color: '#9aa3ad' });
  g.add(box(2.4, 1.1, 4.2, red, 0, 1.25, 0));
  g.add(box(1.9, 1.1, 1.8, red, 0, 2.3, -0.3));
  g.add(box(1.95, 0.8, 1.5, glass, 0, 2.35, 0.25));
  g.add(box(0.8, 0.8, 4.6, dark, -1.25, 0.5, 0));
  g.add(box(0.8, 0.8, 4.6, dark, 1.25, 0.5, 0));
  g.add(box(3.8, 0.9, 0.25, steel, 0, 0.55, 2.75)); // Schild vorne
  g.add(box(3.4, 0.5, 1.1, steel, 0, 0.45, -2.75)); // Fräse hinten
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffa31a' }));
  beacon.position.set(0, 2.95, -0.3);
  g.add(beacon);
  const lamp = new THREE.MeshBasicMaterial({ color: '#fffbe0' });
  for (const x of [-0.7, 0.7]) { const l = box(0.3, 0.2, 0.05, lamp, x, 1.55, 2.13); g.add(l); }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root: g, beacon };
}

function makeDeer() {
  const g = new THREE.Group();
  const fur = new THREE.MeshLambertMaterial({ color: '#8a5a35' });
  const light = new THREE.MeshLambertMaterial({ color: '#d9c2a3' });
  const dark = new THREE.MeshLambertMaterial({ color: '#2a1c14' });
  g.add(box(0.42, 0.45, 1.1, fur, 0, 0.95, 0));
  const neck = box(0.2, 0.55, 0.22, fur, 0, 1.32, 0.48);
  neck.rotation.x = -0.45;
  g.add(neck);
  g.add(box(0.22, 0.24, 0.42, fur, 0, 1.6, 0.7));
  g.add(box(0.12, 0.1, 0.12, dark, 0, 1.58, 0.93));
  g.add(box(0.06, 0.18, 0.06, fur, -0.1, 1.8, 0.62));
  g.add(box(0.06, 0.18, 0.06, fur, 0.1, 1.8, 0.62));
  g.add(box(0.18, 0.18, 0.08, light, 0, 1.02, -0.56));
  const legs = [];
  for (const [x, z] of [[-0.14, 0.4], [0.14, 0.4], [-0.14, -0.4], [0.14, -0.4]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.78, z);
    const leg = box(0.08, 0.78, 0.08, fur, 0, -0.39, 0);
    pivot.add(leg);
    g.add(pivot);
    legs.push(pivot);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root: g, legs };
}

export class LiveTrack {
  constructor(world, scene) {
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
    this.time = 0;
    world.dynamic.length = 0;
    for (const def of world.track.live || []) {
      const p = world.pathById[def.path];
      if (!p) continue;
      const s0 = world.findS(p, def.near);
      if (def.type === 'groomer') {
        const m = makeGroomer();
        this.group.add(m.root);
        const cols = [0, 1].map(() => ({ x: 0, z: 0, r: 1.6, h: 3, type: 'groomer' }));
        world.dynamic.push(...cols);
        this.items.push({ def, type: 'groomer', path: p, s0, m, cols, s: s0, dir: 1 });
      } else if (def.type === 'deer') {
        const m = makeDeer();
        m.root.visible = false;
        this.group.add(m.root);
        const col = { x: 0, z: 0, r: 0.7, h: 1.6, type: 'animal', active: false };
        world.dynamic.push(col);
        this.items.push({ def, type: 'deer', path: p, s0, m, col, state: 'wait' });
      }
    }
    this.reset();
  }

  reset() {
    for (const it of this.items) {
      if (it.type === 'groomer') { it.s = it.s0 - (it.def.length || 60) / 2; it.dir = 1; }
      if (it.type === 'deer') { it.state = 'wait'; it.m.root.visible = false; it.col.active = false; }
    }
    this.update(0, null);
  }

  update(dt, skier, loc) {
    this.time += dt;
    const w = this.world;
    for (const it of this.items) {
      if (it.type === 'groomer') {
        const L = it.def.length || 60;
        it.s += it.dir * 2.4 * dt;
        if (it.s > it.s0 + L / 2) it.dir = -1;
        if (it.s < it.s0 - L / 2) it.dir = 1;
        const a = it.path.at(it.s, {});
        const lat = it.def.lateral || 0;
        const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
        const y = w.surface(x, z);
        const r = it.m.root;
        r.position.set(x, y, z);
        const yaw = Math.atan2(a.tx, a.tz) + (it.dir < 0 ? Math.PI : 0);
        r.rotation.y += (wrap(yaw - r.rotation.y)) * Math.min(1, dt * 2 + (dt === 0 ? 1 : 0));
        const fx = Math.sin(r.rotation.y), fz = Math.cos(r.rotation.y);
        it.cols[0].x = x + fx * 1.2; it.cols[0].z = z + fz * 1.2;
        it.cols[1].x = x - fx * 1.2; it.cols[1].z = z - fz * 1.2;
        it.m.beacon.visible = Math.sin(this.time * 10) > 0;
      } else if (it.type === 'deer') {
        if (it.state === 'wait' && skier && loc && loc.path === it.path && loc.s > it.s0 - 75 && loc.s < it.s0 - 30 && skier.state === 'ride') {
          it.state = 'run';
          it.t = 0;
          it.side = Math.random() < 0.5 ? -1 : 1;
          it.m.root.visible = true;
          it.col.active = true;
        }
        if (it.state !== 'run') continue;
        it.t += dt;
        const a = it.path.at(it.s0, {});
        const half = a.w / 2 + 10;
        const lat = it.side * (-half + it.t * 6.8);
        if (Math.abs(lat) > half + 0.1 && it.t > 1) { it.state = 'gone'; it.m.root.visible = false; it.col.active = false; continue; }
        const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
        // Sprünge: kleine Bögen
        const hop = Math.abs(Math.sin(it.t * 7)) * 0.35;
        it.m.root.position.set(x, w.surface(x, z) + hop, z);
        it.m.root.rotation.y = Math.atan2(a.tz * it.side, -a.tx * it.side);
        it.m.legs.forEach((l, i) => (l.rotation.x = Math.sin(it.t * 14 + (i < 2 ? 0 : Math.PI)) * 0.7));
        it.col.x = x; it.col.z = z;
      }
    }
  }
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
