// Verfolgerkamera: folgt weich, schaut voraus, weitet das Sichtfeld bei Tempo, wackelt bei Landungen.

import * as THREE from 'three';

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
    const sp = skier.speed;
    // Blickrichtung: Fahrtrichtung, bei wenig Tempo die Skirichtung
    if (skier.state !== 'crash') {
      const want = new THREE.Vector3();
      const hv = new THREE.Vector3(skier.vel.x, 0, skier.vel.z);
      const hdir = new THREE.Vector3(Math.sin(skier.heading), 0, Math.cos(skier.heading));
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
    const tp = new THREE.Vector3(), tl = new THREE.Vector3();
    const far = Math.min(1, sp / 30);
    const dist = this.distance + far * 1.6;
    const p = skier.state === 'crash' ? skier.crash.pos : skier.pos;
    tp.copy(p).addScaledVector(this.dir, -dist);
    tp.y += this.height + far * 0.4 + (skier.state === 'crash' ? 1.5 : 0);
    tl.copy(p).addScaledVector(this.dir, 3 + far * 4);
    tl.y += 0.9;
    // nicht unter das Gelände
    const g = this.world.surface(tp.x, tp.z) + 1.1;
    if (tp.y < g) tp.y = g;
    const kp = 1 - Math.exp(-(skier.state === 'crash' ? 2 : 7) * dt);
    this.pos.lerp(tp, kp);
    if (this.pos.y < g) this.pos.y = g;
    const kl = 1 - Math.exp(-12 * dt);
    this.look.lerp(tl, kl);
    // Wackeln
    this.shake *= Math.exp(-5 * dt);
    const speedShake = this.shakeEnabled ? Math.max(0, sp - 19) * 0.0016 : 0;
    const s = (this.shakeEnabled ? this.shake : 0) + (skier.grounded ? speedShake : 0);
    const cam = this.camera;
    cam.position.copy(this.pos);
    cam.position.x += Math.sin(this.t * 37) * s;
    cam.position.y += Math.sin(this.t * 43 + 1) * s;
    cam.lookAt(this.look);
    const fov = this.baseFov + far * far * 16 + this.boostFov;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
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
