// 3D-Skifahrer mit Gelenken. Lokale Achsen: +z vorne, +y oben, +x links.
// pose() setzt Hocke, Abfahrtshocke, Kurvenlage, Arme und Stöcke prozedural.

import * as THREE from 'three';

export const DEFAULT_LOOK = {
  jacket: '#e8352b',
  pants: '#1f2630',
  helmet: '#f4f6f8',
  skis: '#1a7cf0',
  goggles: '#ff9a1f',
  gloves: '#15181c',
};

const THIGH = 0.44, SHIN = 0.45, ANKLE = 0.12, FOOT_X = 0.12;

export class SkierModel {
  constructor(look = DEFAULT_LOOK) {
    this.look = { ...DEFAULT_LOOK, ...look };
    this.root = new THREE.Group();
    this.root.name = 'skier';
    this.mats = {};
    this.build();
    this.crouch = 0.2;
    this.flail = 0;
  }

  mat(key, opts = {}) {
    const m = new THREE.MeshStandardMaterial({ color: this.look[key] ?? opts.color, roughness: opts.rough ?? 0.7, metalness: opts.metal ?? 0 });
    this.mats[key] = m;
    return m;
  }

  setLook(look) {
    this.look = { ...this.look, ...look };
    for (const k of Object.keys(this.mats)) if (this.look[k]) this.mats[k].color.set(this.look[k]);
  }

  build() {
    const jacket = this.mat('jacket', { rough: 0.6 });
    const pants = this.mat('pants', { rough: 0.8 });
    const helmet = this.mat('helmet', { rough: 0.25, metal: 0.1 });
    const skisM = this.mat('skis', { rough: 0.35, metal: 0.2 });
    const goggles = this.mat('goggles', { rough: 0.05, metal: 0.9 });
    const gloves = this.mat('gloves', { rough: 0.8 });
    const boot = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.4 });
    const skin = new THREE.MeshStandardMaterial({ color: '#e7b99a', roughness: 0.8 });
    const poleM = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.3, metalness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: '#111418', roughness: 0.6 });
    const cast = (m) => { m.castShadow = true; return m; };

    // Skier und Schuhe (fest am Boden)
    this.skis = [];
    this.boots = [];
    for (const side of [1, -1]) {
      const ski = new THREE.Group();
      const body = cast(new THREE.Mesh(makeSkiGeometry(), skisM));
      ski.add(body);
      const binding = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.32), dark);
      binding.position.set(0, 0.04, -0.02);
      ski.add(binding);
      ski.position.set(side * FOOT_X, 0, 0);
      this.root.add(ski);
      this.skis.push(ski);
      const b = cast(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.3), boot));
      b.position.set(0, 0.13, 0.0);
      ski.add(b);
      this.boots.push(b);
    }

    // Becken
    this.pelvis = new THREE.Group();
    this.root.add(this.pelvis);
    const hips = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.12, 4, 8), pants));
    hips.rotation.z = Math.PI / 2;
    this.pelvis.add(hips);

    // Beine (im Wurzelraum, per IK ausgerichtet)
    this.legs = [];
    for (const side of [1, -1]) {
      const thigh = new THREE.Group();
      const tm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.085, THIGH - 0.1, 4, 8), pants));
      tm.position.y = -THIGH / 2;
      thigh.add(tm);
      const shin = new THREE.Group();
      shin.position.y = -THIGH;
      const sm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.075, SHIN - 0.1, 4, 8), pants));
      sm.position.y = -SHIN / 2;
      shin.add(sm);
      thigh.add(shin);
      this.root.add(thigh);
      this.legs.push({ thigh, shin, side });
    }

    // Oberkörper
    this.torso = new THREE.Group();
    this.pelvis.add(this.torso);
    const chest = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 4, 10), jacket));
    chest.position.y = 0.27;
    chest.scale.set(1.08, 1, 0.82);
    this.torso.add(chest);
    // Startnummer auf der Brust
    const bib = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.16), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 }));
    bib.position.set(0, 0.3, 0.15);
    this.torso.add(bib);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.08, 10), dark);
    collar.position.y = 0.55;
    this.torso.add(collar);

    this.head = new THREE.Group();
    this.head.position.y = 0.66;
    this.torso.add(this.head);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), skin);
    face.position.set(0, 0.0, 0.01);
    this.head.add(face);
    const hel = cast(new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), helmet));
    hel.position.y = 0.02;
    hel.scale.set(1, 1, 1.12);
    this.head.add(hel);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 6, 24, Math.PI * 1.25), dark);
    strap.rotation.set(0, Math.PI, Math.PI * 0.62);
    strap.position.set(0, 0.03, 0.0);
    strap.rotation.order = 'YXZ';
    strap.rotation.set(-0.15, 0, 0);
    strap.scale.set(1.02, 0.8, 1.1);
    this.head.add(strap);
    const gog = new THREE.Mesh(new THREE.SphereGeometry(0.128, 18, 6, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.38, Math.PI * 0.18), goggles);
    gog.rotation.y = 0;
    gog.position.set(0, 0.03, 0.025);
    gog.scale.set(1.05, 1.15, 1.1);
    this.head.add(gog);

    // Arme und Stöcke
    this.arms = [];
    for (const side of [1, -1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.22, 0.47, 0);
      this.torso.add(shoulder);
      const um = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 4, 8), jacket));
      um.position.y = -0.15;
      shoulder.add(um);
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);
      const fm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.18, 4, 8), jacket));
      fm.position.y = -0.13;
      elbow.add(fm);
      const hand = new THREE.Group();
      hand.position.y = -0.28;
      elbow.add(hand);
      const glove = cast(new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), gloves));
      glove.scale.set(0.9, 1.1, 1.1);
      hand.add(glove);
      const pole = new THREE.Group();
      hand.add(pole);
      const shaft = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 1.2, 6), poleM));
      shaft.position.y = -0.55;
      pole.add(shaft);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.14, 8), dark);
      grip.position.y = 0.02;
      pole.add(grip);
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10), dark);
      basket.position.y = -1.05;
      pole.add(basket);
      this.arms.push({ shoulder, elbow, hand, pole, side });
    }
    this.root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  }

  // p: { crouch, tuck, steer, brake, air, spinArms, flipTuck, push, t, lean }
  pose(p) {
    const crouch = Math.min(1, Math.max(0, p.crouch + p.tuck * 0.35 + (p.flipTuck || 0) * 0.55));
    // Becken
    const hipY = ANKLE + (THIGH + SHIN) * (0.97 - crouch * 0.42);
    const hipZ = -0.06 - crouch * 0.16;
    this.pelvis.position.set(0, hipY, hipZ);
    // Beine per IK
    for (const leg of this.legs) {
      const ax = leg.side * FOOT_X;
      leg.thigh.position.set(leg.side * 0.1, hipY, hipZ);
      const dy = ANKLE + 0.04 - hipY, dz = 0.02 - hipZ;
      const d = Math.min(THIGH + SHIN - 0.001, Math.hypot(dy, dz));
      const alpha = Math.acos(Math.min(1, (d * d + THIGH * THIGH - SHIN * SHIN) / (2 * d * THIGH)));
      const beta = Math.acos(Math.min(1, (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN)));
      const phi = Math.atan2(dz, -dy);
      leg.thigh.rotation.set(-(phi + alpha), 0, (ax - leg.side * 0.1) * 0.5);
      leg.shin.rotation.x = Math.PI - beta;
    }
    // Oberkörper
    const lean = 0.18 + crouch * 0.35 + p.tuck * 0.55 + (p.brake || 0) * -0.1 + (p.flipTuck || 0) * 0.3;
    this.torso.rotation.set(lean, -(p.steer || 0) * 0.25 + (p.brakeTwist || 0), (p.steer || 0) * 0.08);
    this.head.rotation.set(-lean * 0.8, (p.steer || 0) * 0.2, 0);
    // Arme
    const t = p.t || 0;
    for (const arm of this.arms) {
      const s = arm.side;
      let fwd = 0.5 + crouch * 0.2, abd = 0.3, elbow = -0.75, poleX = 1.05;
      // Abfahrtshocke: Arme vorne, Stöcke unter den Armen nach hinten
      fwd += p.tuck * 0.65;
      elbow += p.tuck * -0.6;
      abd -= p.tuck * 0.12;
      poleX = poleX * (1 - p.tuck) + 2.5 * p.tuck;
      // Kurven: Innenarm etwas tiefer
      fwd += (p.steer || 0) * s * 0.15;
      // Anschieben
      if (p.push > 0) {
        const ph = Math.sin(t * 7.5) * p.push;
        fwd += 0.3 + ph * 0.7;
        poleX += 0.1 - ph * 0.5;
      }
      // Luft: Arme zum Ausbalancieren
      if (p.air) {
        abd += 0.6 * (p.spinArms || 0) + 0.15;
        fwd += 0.2 * (p.flipTuck || 0);
        elbow -= 0.3 * (p.flipTuck || 0);
      }
      // Sturz: Arme rudern
      if (this.flail > 0) {
        fwd += Math.sin(t * 13 + s) * 1.6 * this.flail;
        abd += (0.8 + Math.sin(t * 9 + s * 2) * 0.6) * this.flail;
      }
      arm.shoulder.rotation.set(-fwd, 0, s * abd);
      arm.elbow.rotation.set(elbow, 0, 0);
      arm.pole.rotation.set(poleX, 0, -s * 0.12);
    }
    // Ski: Bremsen dreht beide Ski quer, Pflug leicht
    const splay = (p.plow || 0) * 0.28;
    this.skis[0].rotation.y = -splay;
    this.skis[1].rotation.y = splay;
    this.skis[0].position.x = FOOT_X + splay * 0.25;
    this.skis[1].position.x = -FOOT_X - splay * 0.25;
  }

  setSkisVisible(v) {
    for (const s of this.skis) s.visible = v;
    for (const a of this.arms) a.pole.visible = v;
  }
}

function makeSkiGeometry() {
  // Ski mit aufgebogener Schaufel, Länge 1.7 m
  const len = 1.72, w = 0.085, th = 0.025;
  const segs = 14;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const z = -len * 0.45 + f * len;
    let y = 0.012;
    const tip = Math.max(0, (f - 0.86) / 0.14);
    y += tip * tip * 0.09;
    const tail = Math.max(0, (0.06 - f) / 0.06);
    y += tail * tail * 0.025;
    const ww = w * (0.92 + 0.12 * Math.abs(f - 0.5) * 2) * (f > 0.97 ? 0.7 : 1);
    for (const [sx, sy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) pos.push((sx * ww) / 2, y + sy * th, z);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 4, b = a + 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(a + k, a + k2, b + k, a + k2, b + k2, b + k);
    }
  }
  idx.push(0, 2, 1, 0, 3, 2);
  const e = segs * 4;
  idx.push(e, e + 1, e + 2, e, e + 2, e + 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
