// Fahrkamera mit drei Perspektiven (Taste C):
//  0 = Verfolger hinter dem Fahrer, 1 = Ego-Sicht aus dem Helm, 2 = schräg von oben.
// Folgt weich, schaut voraus, weitet das Sichtfeld bei Tempo, wackelt bei Landungen.

import * as THREE from 'three';

// Hilfsvektoren (keine Allokationen pro Bild)
const _C = { want: new THREE.Vector3(), hv: new THREE.Vector3(), hdir: new THREE.Vector3(), tp: new THREE.Vector3(), tl: new THREE.Vector3() };

export class ChaseCamera {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, 1);
    this.shake = 0;
    this.distance = 6.2;
    this.height = 2.3;
    this.baseFov = 64;
    this.shakeEnabled = true;
    this.boostFov = 0;
    this.t = 0;
    this.view = 0;
    this.model = null; // für die Ego-Sicht (Kopf ausblenden, Augenhöhe)
    this.egoPos = new THREE.Vector3();
    this.egoLook = new THREE.Vector3();
  }

  static VIEWS = ['Hinter dem Fahrer', 'Ego-Sicht', 'Schräg von oben'];

  setView(v) {
    this.view = ((v % 3) + 3) % 3;
    if (this.model) this.model.setFirstPerson(this.view === 1);
    this.camera.near = this.view === 1 ? 0.06 : 0.25;
    this.camera.updateProjectionMatrix();
    this.fresh = true;
    return this.view;
  }

  cycle() {
    return this.setView(this.view + 1);
  }

  snap(skier) {
    this.dir.set(Math.sin(skier.heading), 0, Math.cos(skier.heading));
    this.target(skier, this.pos, this.look);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  target(skier, outPos, outLook) {
    const p = skier.state === 'crash' ? skier.crash.pos : skier.pos;
    outPos.copy(p).addScaledVector(this.dir, -this.distance);
    outPos.y += this.height;
    outLook.copy(p).addScaledVector(this.dir, 3.2);
    outLook.y += 1.0;
  }

  update(dt, skier) {
    this.t += dt;
    // Ego-Sicht nur während der Fahrt; beim Sturz sieht man sich von außen
    const ego = this.view === 1 && skier.state !== 'crash';
    if (this.model) this.model.setFirstPerson(ego);
    if (ego) return this.updateEgo(dt, skier);
    if (this.wasEgo) { this.wasEgo = false; this.fresh = true; }
    const sp = skier.speed;
    // Blickrichtung: Fahrtrichtung, bei wenig Tempo die Skirichtung
    if (skier.state !== 'crash') {
      const want = _C.want;
      const hv = _C.hv.set(skier.vel.x, 0, skier.vel.z);
      const hdir = _C.hdir.set(Math.sin(skier.heading), 0, Math.cos(skier.heading));
      const w = Math.min(1, hv.length() / 6);
      if (hv.lengthSq() > 0.01) hv.normalize();
      want.copy(hdir).multiplyScalar(1 - w).addScaledVector(hv, w);
      if (!skier.grounded) want.copy(hv.lengthSq() > 0 ? hv : hdir);
      if (want.lengthSq() > 0.0001) {
        want.normalize();
        const k = 1 - Math.exp(-(skier.grounded ? 3.2 : 1.6) * dt);
        this.dir.lerp(want, k).normalize();
      }
    }
    const tp = _C.tp.set(0, 0, 0), tl = _C.tl.set(0, 0, 0);
    const far = Math.min(1, sp / 36);
    // Abstand weich mit dem Tempo, in der Luft etwas weiter weg und höher (Landung sichtbar)
    const airT = skier.state === 'ride' && !skier.grounded && !skier.grind && skier.air.time > 0.25 ? 1 : 0;
    this.airK = (this.airK || 0) + (airT - (this.airK || 0)) * Math.min(1, dt * (airT ? 1.5 : 2.5));
    this.farK = (this.farK ?? far) + (far - (this.farK ?? far)) * Math.min(1, dt * 1.2);
    const fk = this.farK;
    // Gefälle der Fahrtrichtung: bergab schaut die Kamera mit nach unten
    const hs = Math.max(2, Math.hypot(skier.vel.x, skier.vel.z));
    const slopeT = skier.grounded ? Math.max(-0.8, Math.min(0.5, skier.vel.y / hs)) : 0;
    this.slopeK = (this.slopeK || 0) + (slopeT - (this.slopeK || 0)) * Math.min(1, dt * 2);
    const p = skier.state === 'crash' ? skier.crash.pos : skier.pos;
    if (this.view === 2) {
      // schräg von oben: hoch und etwas dahinter, Blick auf den Fahrer und die Strecke davor
      const k = this.distance / 6.2;
      tp.copy(p).addScaledVector(this.dir, -(7 + far * 2.5) * k);
      tp.y += (8 + far * 2.5) * k;
      tl.copy(p).addScaledVector(this.dir, 5 + far * 6);
      tl.y += 0.2;
    } else {
      const dist = this.distance * (0.92 + fk * 0.16) + this.airK * 1.4;
      tp.copy(p).addScaledVector(this.dir, -dist);
      // Höhe relativ zum Fahrer; bergab hinter dem Fahrer liegt der Hang höher → ausgleichen
      tp.y += this.height + fk * 0.25 + this.airK * 0.9 - this.slopeK * dist * 0.55 + (skier.state === 'crash' ? 1.5 : 0);
      const ahead = 3 + fk * 6;
      tl.copy(p).addScaledVector(this.dir, ahead);
      tl.y += 0.9 + this.slopeK * ahead * 0.7 - this.airK * 0.6;
    }
    // nicht unter das Gelände
    const g = this.world.surface(tp.x, tp.z) + 1.1;
    if (tp.y < g) tp.y = g;
    const kp = this.fresh ? 1 : 1 - Math.exp(-(skier.state === 'crash' ? 2 : 6 + fk * 3) * dt);
    this.pos.lerp(tp, kp);
    if (this.fresh) { this.look.copy(tl); this.fresh = false; }
    if (this.pos.y < g) this.pos.y = g;
    const kl = 1 - Math.exp(-9 * dt);
    this.look.lerp(tl, kl);
    // Wackeln: ruhig und weich (niedrige Frequenzen), bei Tempo nur ein leichtes Vibrieren
    this.shake *= Math.exp(-4 * dt);
    const speedShake = this.shakeEnabled ? Math.max(0, sp - 20) * 0.0012 : 0;
    const s = (this.shakeEnabled ? this.shake : 0) + (skier.grounded ? speedShake : 0);
    const cam = this.camera;
    cam.position.copy(this.pos);
    cam.position.x += (Math.sin(this.t * 11.3) * 0.6 + Math.sin(this.t * 17.9 + 2) * 0.4) * s;
    cam.position.y += (Math.sin(this.t * 13.7 + 1) * 0.6 + Math.sin(this.t * 7.1) * 0.4) * s;
    cam.lookAt(this.look);
    const fov = this.baseFov + (fk * 0.45 + fk * fk * 0.55) * (this.view === 2 ? 8 : 22) + this.boostFov;
    this.setFov(fov, dt);
  }

  setFov(fov, dt) {
    const cam = this.camera;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
  }

  // Ego-Sicht: Kamera sitzt zwischen den Augen, Blick in Fahrtrichtung, Neigung folgt dem Hang
  updateEgo(dt, skier) {
    this.wasEgo = true;
    const sp = skier.speed;
    const m = this.model;
    m.root.updateMatrixWorld(true);
    m.eye.getWorldPosition(this.egoPos);
    const hv = _C.hv.set(skier.vel.x, 0, skier.vel.z);
    const hdir = _C.hdir.set(Math.sin(skier.heading), 0, Math.cos(skier.heading));
    const w = Math.min(1, hv.length() / 5);
    if (hv.lengthSq() > 0.01) hv.normalize();
    const want = _C.want.copy(hdir).multiplyScalar(1 - w).addScaledVector(hv, w);
    // in der Luft dreht der Blick mit dem Körper (Spins sieht man), am Boden mit der Fahrtrichtung
    if (!skier.grounded && !skier.grind) want.set(Math.sin(skier.heading + skier.air.spin), 0, Math.cos(skier.heading + skier.air.spin));
    if (want.lengthSq() > 1e-4) {
      want.normalize();
      this.dir.lerp(want, this.fresh ? 1 : 1 - Math.exp(-(skier.grounded ? 9 : 14) * dt)).normalize();
    }
    // Blick leicht nach unten, entlang des Hangs
    const slope = skier.grounded ? skier.vel.y / Math.max(1, Math.hypot(skier.vel.x, skier.vel.z)) : 0;
    const pitch = skier.grounded ? 0 : skier.air.pitch;
    const tl = this.egoLook.copy(this.egoPos).addScaledVector(this.dir, 10 * Math.cos(pitch));
    tl.y += 10 * (slope * 0.8 - 0.04) - 10 * Math.sin(pitch);
    this.fresh = false;
    this.shake *= Math.exp(-5 * dt);
    const s = (this.shakeEnabled ? this.shake * 0.6 + (skier.grounded ? Math.max(0, sp - 15) * 0.0012 : 0) : 0);
    const cam = this.camera;
    cam.position.copy(this.egoPos);
    cam.position.x += Math.sin(this.t * 11.3) * s;
    cam.position.y += Math.sin(this.t * 13.7 + 1) * s;
    cam.up.set(0, 1, 0);
    cam.lookAt(tl);
    // Kurvenlage spürbar machen: Kamera kippt mit
    cam.rotateZ(-(skier.vis.roll || 0) * 0.5);
    this.pos.copy(cam.position);
    this.look.copy(tl);
    const far = Math.min(1, sp / 36);
    this.setFov(this.baseFov + 8 + far * far * 22 + this.boostFov, dt);
  }

  kick(amount) {
    this.shake = Math.min(0.35, this.shake + amount);
  }
}

// Langsamer Kameraflug für das Hauptmenü
export class MenuCamera {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.t = 0;
  }
  update(dt) {
    this.t += dt;
    const main = this.world.pathById.main;
    const s = (40 + this.t * 9) % (main.length - 200);
    const a = main.at(s, {});
    const b = main.at(s + 60, {});
    const side = Math.sin(this.t * 0.07) * 22;
    const x = a.x + a.tz * side, z = a.z - a.tx * side;
    const y = Math.max(this.world.surface(x, z), a.y) + 20 + Math.sin(this.t * 0.11) * 6;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(b.x, b.y + 2, b.z);
  }
}

// Kamera für die Fahrer-Anpassung
export class ShowcaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.t = 0;
  }
  update(dt, center) {
    this.t += dt;
    const a = this.t * 0.4 + 0.6;
    this.camera.position.set(center.x + Math.sin(a) * 3.2, center.y + 1.4, center.z + Math.cos(a) * 3.2);
    this.camera.lookAt(center.x, center.y + 0.9, center.z);
  }
}
