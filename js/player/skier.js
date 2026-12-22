// Fahrphysik des Skifahrers: Hangabtrieb, Kanten-Grip, Reibung, Luftwiderstand, Sprünge,
// Rotation in der Luft, Landungsbewertung, Kollisionen und Stürze.
// Eingaben kommen als neutrales Steuer-Objekt, damit später auch Netzwerk-Spieler dieselbe Klasse nutzen können.

import * as THREE from 'three';
import { TrickTracker } from './tricks.js';

const G = 9.81;
const STEP = 1 / 120;
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);

export const PHYS = {
  muPiste: 0.028,
  muPowder: 0.11,
  dragNormal: 0.0040,
  dragTuck: 0.0023,
  dragBrake: 0.0075,
  maxSpeed: 43,
  turnLow: 2.6,
  turnHigh: 1.15,
  gripPiste: 10,
  gripPowder: 5,
  carveEfficiency: 0.93,
  jumpMin: 3.4,
  jumpMax: 6.2,
  flipRate: 6.3,
  spinRate: 8.2,
  boostAccel: 9.5,
  boostMaxSpeed: 53,
  grindFriction: 0.05,
};

// Snowboard fühlt sich anders an: mehr Pop, schnellere Drehungen, weicher in Kurven, minimal langsamer
export const GEAR = {
  ski: { turn: 1, grip: 1, jump: 1, spin: 1, flip: 1, carve: 1, vmax: 1, brakeYaw: 0.9 },
  board: { turn: 1.1, grip: 0.92, jump: 1.12, spin: 1.15, flip: 0.95, carve: 0.97, vmax: 0.97, brakeYaw: 1.35 },
};

export class Skier {
  constructor(world, model, hooks = {}) {
    this.world = world;
    this.model = model;
    this.hooks = hooks; // onLand, onCrash, onTakeoff, onCheckpoint, onFinish, onHit
    this.tricks = new TrickTracker();
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.normal = new THREE.Vector3(0, 1, 0);
    this.smoothNormal = new THREE.Vector3(0, 1, 0);
    this.heading = 0;
    this.state = 'ready';
    this.grounded = true;
    this.time = 0;
    this.acc = 0;
    this.debris = [];
    this.colliderBuf = [];
    this.info = {};
    this.tmp = { n: new THREE.Vector3(), f: new THREE.Vector3(), l: new THREE.Vector3(), a: new THREE.Vector3(), v: new THREE.Vector3() };
    this.vis = { crouch: 0.2, crouchVel: 0, roll: 0, yawOff: 0, pitchOff: 0, brake: 0, push: 0, tuck: 0, spinArms: 0, flipTuck: 0 };
    this.crash = { t: 0, q: new THREE.Quaternion(), w: new THREE.Vector3(), pos: new THREE.Vector3(), vel: new THREE.Vector3() };
    this.lastPathLoc = null;
    this.stats = { speed: 0, skid: 0, contact: 1, airTime: 0, maxSpeed: 0 };
  }

  placeAt(x, z, heading, speed = 0) {
    this.pos.set(x, this.world.surface(x, z), z);
    this.heading = heading;
    this.world.normal(x, z, this.normal);
    this.smoothNormal.copy(this.normal);
    const f = this.forward(this.tmp.f);
    this.vel.copy(f).multiplyScalar(speed);
    this.grounded = true;
    this.air = { pitch: 0, spin: 0, pitchVel: 0, spinVel: 0, up: new THREE.Vector3(0, 1, 0) };
    this.charge = 0;
    this.grind = null;
    this.boosting = false;
    this.vis.yawOff = 0;
    this.vis.pitchOff = 0;
    this.invulnerable = 1.2;
    this.tricks.reset();
    this.clearDebris();
    this.model.setSkisVisible(true);
    this.model.flail = 0;
    this.lastPathLoc = this.world.locate(x, z);
  }

  forward(out) {
    out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const n = this.normal;
    out.addScaledVector(n, -out.dot(n)).normalize();
    return out;
  }

  get gravK() {
    return this.cheat?.gravity || 1;
  }

  get gear() {
    return GEAR[this.model.equip] || GEAR.ski;
  }

  get speed() {
    return this.vel.length();
  }

  update(dt, input) {
    this.time += dt;
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) {
      this.step(STEP, input);
      this.acc -= STEP;
      input.jumpPressed = false;
      input.jumpReleased = false;
    }
    this.updateDebris(dt);
    this.animate(dt, input);
  }

  step(dt, input) {
    if (this.state === 'crash') return this.stepCrash(dt);
    if (this.state === 'finished') {
      // ausrollen
      input = { steer: 0, throttle: 0, brake: 1, flip: 0, spin: 0 };
    }
    if (this.state === 'ready') {
      this.vel.set(0, 0, 0);
      return;
    }
    if (this.invulnerable > 0) this.invulnerable -= dt;
    if (this.cheat?.fly && this.state === 'ride') return this.stepFly(dt, input);
    if (this.flying) this.endFly();
    if (this.grind) this.stepGrind(dt, input);
    else if (this.grounded) this.stepGround(dt, input);
    else this.stepAir(dt, input);
    if (!this.grind && this.state === 'ride') this.checkRails(input);
    this.checkCollisions();
    this.checkBounds();
  }

  stepGround(dt, input) {
    const w = this.world;
    const n = w.normal(this.pos.x, this.pos.z, this.normal);
    const v = this.vel;
    v.addScaledVector(n, -v.dot(n));
    const speed = v.length();
    const piste = w.pisteAt(this.pos.x, this.pos.z);
    const f = this.forward(this.tmp.f);
    const L = this.tmp.l.crossVectors(n, f).normalize(); // links

    // Hangabtrieb
    const a = this.tmp.a.set(0, -G * this.gravK, 0);
    a.addScaledVector(n, -a.dot(n));
    // Reibung
    const mu = THREE.MathUtils.lerp(PHYS.muPowder, PHYS.muPiste, piste);
    if (speed > 0.05) a.addScaledVector(v, (-mu * G * n.y) / speed);
    // Luftwiderstand
    const tuck = input.throttle > 0 && input.brake === 0 ? input.throttle : 0;
    const k = input.brake > 0 ? PHYS.dragBrake : THREE.MathUtils.lerp(PHYS.dragNormal, PHYS.dragTuck, tuck);
    a.addScaledVector(v, -k * speed);
    // Anschieben bei niedrigem Tempo
    this.pushing = input.throttle > 0 && speed < 10;
    if (this.pushing) a.addScaledVector(f, 3.4 * input.throttle * (1 - speed / 10));
    // Boost
    if (this.boosting && input.brake === 0) a.addScaledVector(f, PHYS.boostAccel);
    // Admin-Tempo: zusätzlicher Schub
    const turbo = (this.cheat?.speed || 1) - 1;
    if (turbo > 0 && input.brake === 0) a.addScaledVector(f, 5 * turbo * (input.throttle > 0 ? 1.6 : 0.6));
    // Bremsen
    if (input.brake > 0 && speed > 0.2) {
      const decel = (3.6 + 0.12 * speed) * input.brake;
      a.addScaledVector(v, -Math.min(decel, speed / dt) / speed);
    }
    v.addScaledVector(a, dt);

    // Lenken
    const sp = v.length();
    const t = clamp(sp / 32, 0, 1);
    let turn = THREE.MathUtils.lerp(PHYS.turnLow, PHYS.turnHigh, t * t * (3 - 2 * t));
    if (piste < 0.5) turn *= 0.8;
    if (input.brake > 0) turn *= 1.25;
    if (sp < 1.5) turn = 1.6;
    turn *= this.gear.turn * (this.cheat?.turn || 1);
    this.heading -= input.steer * turn * dt;

    // Kanten-Grip: Geschwindigkeit dreht in Ski-Richtung
    this.forward(f);
    L.crossVectors(n, f).normalize();
    let vf = v.dot(f);
    const vl = v.dot(L);
    const vn = v.dot(n);
    let grip = THREE.MathUtils.lerp(PHYS.gripPowder, PHYS.gripPiste, piste) * this.gear.grip;
    if (input.brake > 0) grip *= 0.45;
    const vl2 = vl * Math.exp(-grip * dt);
    const lost = Math.abs(vl) - Math.abs(vl2);
    // Sauberes Carven erhält fast das ganze Tempo, Querrutschen vernichtet es
    const align = Math.abs(vf) / (Math.hypot(vf, vl) + 0.001);
    const eff = PHYS.carveEfficiency * this.gear.carve * Math.pow(align, 4) * (input.brake > 0 ? 0.3 : 1);
    const oldT = Math.hypot(vf, vl);
    v.copy(f).multiplyScalar(vf).addScaledVector(L, vl2);
    const newT = Math.max(0, oldT - lost * (1 - eff));
    if (v.lengthSq() > 1e-6) v.setLength(newT);
    v.addScaledVector(n, vn);
    this.skid = Math.abs(vl) + (input.brake > 0 ? sp * 0.6 * input.brake : 0);
    const vmax = (this.boosting ? PHYS.boostMaxSpeed : PHYS.maxSpeed) * this.gear.vmax * (this.cheat?.speed || 1);
    if (v.length() > vmax) v.setLength(Math.max(vmax, v.length() - 6 * dt));

    // Sprung: Taste halten lädt auf, loslassen springt
    if (input.jumpHeld) this.charge = Math.min(1, this.charge + dt / 0.45);
    if (input.jumpReleased || (input.jumpPressed && input.tapJump)) {
      const imp = (PHYS.jumpMin + (PHYS.jumpMax - PHYS.jumpMin) * this.charge) * this.gear.jump * (this.cheat?.jump || 1);
      v.addScaledVector(n, imp * 0.85).addScaledVector(UP, imp * 0.15);
      this.charge = 0;
      this.takeoff(true);
      this.pos.addScaledVector(v, dt);
      return;
    }
    if (!input.jumpHeld) this.charge = Math.max(0, this.charge - dt * 3);

    // Bewegung und Bodenhaftung
    const p = this.tmp.v.copy(this.pos).addScaledVector(v, dt);
    const h = w.surface(p.x, p.z, this.info);
    const gap = p.y - h;
    if (gap > 0.04 + sp * 0.0012) {
      this.pos.copy(p);
      this.takeoff(false);
      return;
    }
    if (h - this.pos.y > 0.85 && this.info.ramp) {
      // seitlich gegen eine Rampe gefahren
      this.hitObstacle({ type: 'ramp' }, sp);
      return;
    }
    p.y = h;
    const n2 = w.normal(p.x, p.z, this.tmp.n);
    const before = v.length();
    const into = v.dot(n2);
    if (into < 0) {
      v.addScaledVector(n2, -into);
      // weiche Übergänge verlieren kaum Tempo, harte Knicks schon
      const ratio = Math.abs(into) / (before + 0.001);
      if (ratio < 0.4) v.setLength(before * (1 - ratio * 0.15));
      this.vis.crouchVel += Math.abs(into) * 0.6;
    } else {
      v.addScaledVector(n2, -into);
    }
    this.pos.copy(p);
  }

  // ---------- Admin: Fliegen ----------
  // W/S schneller/langsamer, A/D drehen, Leertaste hoch, Shift runter, Pfeile für Flips und Drehungen
  stepFly(dt, input) {
    const w = this.world;
    if (!this.flying) {
      this.flying = true;
      this.grind = null;
      this.flySpeed = Math.max(8, Math.hypot(this.vel.x, this.vel.z));
      if (this.grounded) { this.takeoff(false); }
      this.tricks.inAir = false;
      this.air.time = 1;
    }
    this.grounded = false;
    this.flySpeed = clamp(this.flySpeed + ((input.throttle > 0 ? 1 : 0) - (input.brake > 0 ? 1.4 : 0)) * 22 * dt, 0, 90);
    this.heading -= input.steer * 1.9 * dt;
    const vy = (input.jumpHeld ? 12 : 0) - (input.boost ? 12 : 0);
    const f = this.tmp.f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.vel.copy(f).multiplyScalar(this.flySpeed);
    this.vel.y = damp(this.vel.y, vy, 6, dt);
    this.pos.addScaledVector(this.vel, dt);
    const h = w.surface(this.pos.x, this.pos.z);
    if (this.pos.y < h + 0.3) { this.pos.y = h + 0.3; if (this.vel.y < 0) this.vel.y = 0; }
    this.pos.y = Math.min(this.pos.y, h + 400);
    // Figuren in der Luft, rasten ohne Taste wieder ein
    const air = this.air;
    air.pitchVel = input.flip ? damp(air.pitchVel, input.flip * PHYS.flipRate, 9, dt) : damp(air.pitchVel, (Math.round(air.pitch / (Math.PI * 2)) * Math.PI * 2 - air.pitch) * 7, 14, dt);
    air.spinVel = input.spin ? damp(air.spinVel, input.spin * PHYS.spinRate, 10, dt) : damp(air.spinVel, (Math.round(air.spin / (Math.PI * 2)) * Math.PI * 2 - air.spin) * 7, 14, dt);
    air.pitch += air.pitchVel * dt;
    air.spin += air.spinVel * dt;
    air.up.set(0, 1, 0);
    this.skid = 0;
  }

  endFly() {
    // sanft absetzen: auf den Boden stellen, Lage gerade, kurz unverwundbar
    this.flying = false;
    const w = this.world;
    this.pos.y = w.surface(this.pos.x, this.pos.z);
    this.heading += this.air.spin;
    this.air.spin = 0; this.air.pitch = 0; this.air.spinVel = 0; this.air.pitchVel = 0;
    this.grounded = true;
    this.tricks.inAir = false;
    this.invulnerable = 1;
  }

  takeoff(jumped) {
    this.grounded = false;
    this.air.pitch = 0;
    this.air.spin = 0;
    this.air.pitchVel = 0;
    this.air.spinVel = 0;
    this.air.up.copy(this.normal);
    this.air.jumped = jumped;
    this.air.time = 0;
    this.takeoffPos = this.pos.clone();
    this.tricks.takeoffAt(this.pos.x, this.pos.y, this.pos.z);
    this.vis.crouchVel -= jumped ? 3 : 1;
    this.hooks.onTakeoff?.(jumped);
  }

  stepAir(dt, input) {
    const w = this.world;
    const v = this.vel;
    const air = this.air;
    air.time += dt;
    v.y -= G * this.gravK * dt;
    const sp = v.length();
    v.addScaledVector(v, -PHYS.dragNormal * sp * dt * (input.throttle > 0 ? 0.6 : 1));
    // leichte Luftsteuerung
    if (input.steer) {
      const ang = -input.steer * 0.35 * dt;
      const c = Math.cos(ang), s = Math.sin(ang);
      const x = v.x * c + v.z * s, z = -v.x * s + v.z * c;
      v.x = x; v.z = z;
      this.heading += ang;
    }
    // Rotation: Pfeile hoch = Frontflip, runter = Backflip, links/rechts = Drehung
    const big = air.time > 0.12;
    const pt = big ? input.flip * PHYS.flipRate * this.gear.flip : 0;
    const st = big ? input.spin * PHYS.spinRate * this.gear.spin : 0;
    // Mit Taste: auf Drehtempo beschleunigen. Ohne Taste: zur nächsten sauberen Lage einrasten.
    if (input.flip && big) air.pitchVel = damp(air.pitchVel, pt, 9, dt);
    else {
      const step = Math.PI * 2;
      const target = Math.round((air.pitch + air.pitchVel * 0.14) / step) * step;
      air.pitchVel = damp(air.pitchVel, (target - air.pitch) * 7, 14, dt);
    }
    if (input.spin && big) air.spinVel = damp(air.spinVel, st, 10, dt);
    else {
      const step = Math.PI;
      const target = Math.round((air.spin + air.spinVel * 0.12) / step) * step;
      air.spinVel = damp(air.spinVel, (target - air.spin) * 7, 14, dt);
    }
    air.pitch += air.pitchVel * dt;
    air.spin += air.spinVel * dt;
    air.up.lerp(UP, Math.min(1, dt * 3)).normalize();
    this.pos.addScaledVector(v, dt);
    const h = w.surface(this.pos.x, this.pos.z, this.info);
    this.tricks.update(dt, this.pos.y - h, air.pitch, air.spin);
    this.tricks.setDistance(Math.hypot(this.pos.x - this.takeoffPos.x, this.pos.z - this.takeoffPos.z));
    if (this.pos.y <= h) {
      this.pos.y = h;
      this.land();
    } else if (air.time > 9) {
      this.doCrash('Zu tief gefallen');
    }
  }

  land() {
    const w = this.world;
    const n = w.normal(this.pos.x, this.pos.z, this.normal);
    const air = this.air;
    const v = this.vel;
    const hs = this.heading + air.spin;
    const fwdH = new THREE.Vector3(Math.sin(hs), 0, Math.cos(hs));
    const bodyUp = new THREE.Vector3().copy(UP).multiplyScalar(Math.cos(air.pitch)).addScaledVector(fwdH, Math.sin(air.pitch));
    const tilt = Math.acos(clamp(bodyUp.dot(n), -1, 1));
    const impact = -v.dot(n);
    const vt = v.clone().addScaledVector(n, -v.dot(n));
    const tspeed = vt.length();
    let yawDiff = 0;
    if (tspeed > 1) yawDiff = wrap(Math.atan2(vt.x, vt.z) - hs);
    const sw = Math.abs(yawDiff) > Math.PI / 2;
    const eff = sw ? Math.PI - Math.abs(yawDiff) : Math.abs(yawDiff);
    const small = air.time < 0.3;
    let quality;
    if (small && tilt < 50 * DEG && eff < 50 * DEG && impact < 17) quality = 'clean';
    else if (tilt < 14 * DEG && eff < 12 * DEG && impact < 13) quality = 'perfect';
    else if (tilt < 38 * DEG && eff < 32 * DEG && impact < 15.5) quality = 'clean';
    else if (tilt < 62 * DEG && eff < 58 * DEG && impact < 21) quality = 'sketchy';
    else quality = 'crash';
    if (quality === 'crash' && this.cheat?.god) quality = 'sketchy';
    this.grounded = true;
    v.addScaledVector(n, -v.dot(n));
    if (quality === 'crash') {
      const reason = impact >= 21 ? 'Zu harte Landung' : tilt >= 62 * DEG ? 'Auf dem Kopf gelandet' : 'Quer gelandet';
      this.tricks.land('crash', this.time);
      this.doCrash(reason);
      return;
    }
    // Ski-Richtung übernehmen; bei Switch-Landung umdrehen
    const newHeading = sw ? hs + Math.PI : hs;
    this.vis.yawOff = wrap(hs - newHeading) + this.vis.yawOff;
    this.vis.pitchOff = wrap(air.pitch);
    this.heading = newHeading;
    const loss = quality === 'sketchy' ? 0.78 : 1 - clamp((impact - 7) / 50, 0, 0.18);
    v.multiplyScalar(loss);
    this.vis.crouchVel += 1.5 + impact * 0.35;
    const result = this.tricks.land(quality, this.time, { switch: sw && !small });
    this.hooks.onLand?.({ quality, impact, result, airTime: air.time, small });
  }

  // ---------- Rails ----------
  checkRails(input) {
    const w = this.world;
    if (!w.rails.length) return;
    const p = this.pos, v = this.vel;
    const hsp = Math.hypot(v.x, v.z);
    if (hsp < 3) return;
    for (const r of w.rails) {
      const ex = p.x - r.cx, ez = p.z - r.cz;
      if (ex * ex + ez * ez > (r.len / 2 + 3) ** 2) continue;
      const dx = p.x - r.x0, dz = p.z - r.z0;
      const along = dx * r.dx + dz * r.dz;
      const t = along / r.len;
      if (t < -0.02 || t > 0.97) continue;
      const lat = Math.abs(dx * r.dz - dz * r.dx);
      const cos = (v.x * r.dx + v.z * r.dz) / hsp;
      if (Math.abs(cos) < 0.8) continue;
      const ry = r.y0 + (r.y1 - r.y0) * clamp(t, 0, 1);
      const dy = p.y - ry;
      let mount = false;
      // aus der Luft auf das Rail
      if (!this.grounded && lat < 0.75 && dy > -0.35 && dy < 1.0 && v.y < 1.5) mount = true;
      // vom Boden am Einstieg (Box mit Rampe)
      if (this.grounded && t < 0.1 && cos > 0 && lat < 0.6) mount = true;
      if (!mount) continue;
      const dir = cos >= 0 ? 1 : -1;
      const len3 = Math.hypot(r.len, r.y1 - r.y0);
      this.grind = { rail: r, t: clamp(t, 0, 1), dir, speed: Math.max(4, Math.abs(cos) * hsp), time: 0, len3 };
      if (!this.grounded) this.tricks.inAir = false; // Luftphase endet ohne Landungswertung
      this.grounded = true;
      this.heading = Math.atan2(r.dx * dir, r.dz * dir);
      this.air.spin = 0; this.air.pitch = 0; this.air.pitchVel = 0; this.air.spinVel = 0;
      this.vis.crouchVel += 1.2;
      this.hooks.onGrindStart?.(r);
      return;
    }
  }

  stepGrind(dt, input) {
    const g = this.grind;
    const r = g.rail;
    const slope = ((r.y1 - r.y0) / g.len3) * g.dir; // Steigung in Fahrtrichtung
    g.speed += (-G * slope - PHYS.grindFriction * G) * dt;
    if (this.boosting) g.speed += PHYS.boostAccel * 0.5 * dt;
    g.speed = Math.max(2, g.speed);
    g.t += (g.speed * dt * g.dir) / g.len3;
    g.time += dt;
    // leichtes Balancieren: Lenken erzeugt Wackeln, kein Sturz
    this.vis.roll = damp(this.vis.roll, input.steer * 0.25 + Math.sin(this.time * 9) * 0.05, 8, dt);
    const tc = clamp(g.t, 0, 1);
    this.pos.set(r.x0 + (r.x1 - r.x0) * tc, r.y0 + (r.y1 - r.y0) * tc, r.z0 + (r.z1 - r.z0) * tc);
    const tx = r.dx * g.dir, tz = r.dz * g.dir;
    const ty = ((r.y1 - r.y0) / r.len) * g.dir;
    const k = 1 / Math.hypot(1, ty);
    this.vel.set(tx * k, ty * k, tz * k).multiplyScalar(g.speed);
    this.normal.set(0, 1, 0);
    this.heading = Math.atan2(tx, tz);
    this.skid = 0;
    const jump = input.jumpReleased || input.jumpPressed;
    if (g.t >= 1 || g.t <= 0 || jump) this.endGrind(jump);
  }

  endGrind(jumped) {
    const g = this.grind;
    this.grind = null;
    this.vel.y += jumped ? 4.2 : 1.6;
    this.pos.y += 0.05;
    const res = this.tricks.grind(g.time, g.rail.len, this.time);
    this.hooks.onGrindEnd?.(res, g);
    this.takeoff(jumped);
  }

  checkCollisions() {
    if (this.invulnerable > 0 || this.state !== 'ride') return;
    const w = this.world;
    const list = w.colliders.query(this.pos.x, this.pos.z, 4, this.colliderBuf);
    for (const d of w.dynamic) if (d.active !== false) list.push(d);
    const ground = this.grounded && !this.grind ? this.pos.y : w.gridHeight(this.pos.x, this.pos.z);
    for (const c of list) {
      if (c.type === 'rail' && (this.grind || this.pos.y - ground > c.h - 0.15)) continue;
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      if (c.dome) { if (this.hitDome(c, dx, dz, ground)) return; continue; }
      const r = c.r + 0.32;
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      if (this.pos.y - ground > c.h) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, nz = dz / d;
      const into = -(this.vel.x * nx + this.vel.z * nz);
      if (into > 5.5) {
        this.hitObstacle(c, into);
        return;
      }
      // abprallen / wegschieben
      this.pos.x = c.x + nx * r;
      this.pos.z = c.z + nz * r;
      if (into > 0) { this.vel.x += nx * into * 1.2; this.vel.z += nz * into * 1.2; }
      this.hooks.onHit?.(c, into);
    }
  }

  // Felsen sind flache Kuppen: Höhe hängt vom Abstand zur Mitte ab. Nur wer wirklich dagegen fährt, stürzt.
  // Profil passt zur sichtbaren Form (Ellipsoid, Halbachsen ~s waagrecht und 0.7 s senkrecht, im Schnee versenkt).
  hitDome(c, dx, dz, ground) {
    const { s, sink } = c.dome;
    const BODY = 0.2; // halbe Breite von Füßen/Ski
    const d = Math.hypot(dx, dz) || 0.01;
    const inner = Math.max(0, d - BODY) / (s * 0.92);
    if (inner >= 1) return false;
    const top = -sink + 0.7 * s * Math.sqrt(1 - inner * inner);
    if (top < 0.22) return false; // flache Ränder überfährt man einfach
    const feet = this.pos.y - ground;
    if (feet > top - 0.06) return false; // drüber gesprungen
    const nx = dx / d, nz = dz / d;
    const into = -(this.vel.x * nx + this.vel.z * nz);
    const hsp = Math.hypot(this.vel.x, this.vel.z) + 0.001;
    // frontal und gegen den hohen Teil: Sturz. Streifen am Rand: abgelenkt.
    if (into > 6 && into > hsp * 0.45 && 0.7 * s - sink > 0.4) {
      this.hitObstacle(c, into);
      return true;
    }
    const edgeK = (0.22 + sink) / (0.7 * s);
    const dEdge = s * 0.92 * Math.sqrt(Math.max(0, 1 - edgeK * edgeK)) + BODY;
    this.pos.x = c.x + nx * dEdge;
    this.pos.z = c.z + nz * dEdge;
    if (into > 0) { this.vel.x += nx * into * 1.1; this.vel.z += nz * into * 1.1; }
    this.hooks.onHit?.(c, Math.min(into, 3));
    return false;
  }

  hitObstacle(c, speed) {
    if (this.cheat?.god) {
      // unverwundbar: abprallen statt stürzen
      if (c.x === undefined) return;
      const dx = this.pos.x - (c.x ?? this.pos.x), dz = this.pos.z - (c.z ?? this.pos.z);
      const d = Math.hypot(dx, dz) || 1;
      this.vel.x = (dx / d) * speed * 0.6;
      this.vel.z = (dz / d) * speed * 0.6;
      this.pos.x += (dx / d) * 0.3;
      this.pos.z += (dz / d) * 0.3;
      this.hooks.onHit?.(c, speed);
      return;
    }
    const names = { tree: 'Baum erwischt', rock: 'Gegen einen Felsen', post: 'Gegen einen Mast', ramp: 'Gegen die Schanze', rail: 'Gegen das Rail', groomer: 'Pistenraupe gerammt', animal: 'Mit einem Reh zusammengestoßen' };
    this.hooks.onHit?.(c, speed);
    if (this.grounded === false) this.tricks.land('crash', this.time);
    this.doCrash(names[c.type] || 'Gestürzt', true);
  }

  checkBounds() {
    if (this.state !== 'ride') return;
    if (!this.world.inBounds(this.pos.x, this.pos.z, 25)) this.doCrash('Außerhalb der Strecke');
  }

  doCrash(reason, hard = false, force = false) {
    if (this.state === 'crash') return;
    if (this.cheat?.god && !force && reason !== 'Außerhalb der Strecke') return;
    this.grind = null;
    this.boosting = false;
    this.state = 'crash';
    this.grounded = false;
    const c = this.crash;
    c.t = 0;
    c.reason = reason;
    c.pos.copy(this.pos);
    c.vel.copy(this.vel).multiplyScalar(hard ? -0.25 : 0.75);
    c.vel.y = Math.max(c.vel.y, 2.5);
    c.q.copy(this.model.root.quaternion);
    const s = Math.min(1, this.speed / 20) + 0.3;
    c.w.set((Math.random() - 0.3) * 9 * s, (Math.random() - 0.5) * 6 * s, (Math.random() - 0.5) * 9 * s);
    this.spawnDebris();
    this.model.setSkisVisible(false);
    this.model.flail = 1;
    this.hooks.onCrash?.(reason, this.speed);
  }

  stepCrash(dt) {
    const c = this.crash;
    const w = this.world;
    c.t += dt;
    c.vel.y -= G * dt;
    c.pos.addScaledVector(c.vel, dt);
    const h = w.surface(c.pos.x, c.pos.z) + 0.25;
    if (c.pos.y < h) {
      c.pos.y = h;
      if (c.vel.y < 0) c.vel.y = -c.vel.y * 0.3;
      // Rutschen im Schnee
      const fr = Math.exp(-2.2 * dt);
      c.vel.x *= fr; c.vel.z *= fr;
      c.w.multiplyScalar(Math.exp(-2.6 * dt));
      const n = w.normal(c.pos.x, c.pos.z, this.tmp.n);
      c.vel.addScaledVector(new THREE.Vector3(0, -G, 0).addScaledVector(n, G * n.y), dt * 0.35);
    }
    const ang = c.w.length();
    if (ang > 0.001) {
      const dq = new THREE.Quaternion().setFromAxisAngle(this.tmp.a.copy(c.w).divideScalar(ang), ang * dt);
      c.q.premultiply(dq);
    }
    this.model.flail = Math.max(0, 1 - c.t / 2.2);
    this.pos.copy(c.pos);
    this.vel.copy(c.vel);
  }

  spawnDebris() {
    const scene = this.model.root.parent;
    if (!scene) return;
    this.model.root.updateMatrixWorld(true);
    const parts = [...this.model.skis, ...this.model.poles];
    for (const p of parts) {
      const clone = p.clone(true);
      p.getWorldPosition(clone.position);
      p.getWorldQuaternion(clone.quaternion);
      clone.visible = true;
      scene.add(clone);
      const vel = this.vel.clone().multiplyScalar(0.6 + Math.random() * 0.4);
      vel.y += 2 + Math.random() * 4;
      vel.x += (Math.random() - 0.5) * 4;
      vel.z += (Math.random() - 0.5) * 4;
      const w = new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      this.debris.push({ obj: clone, vel, w, rest: false });
    }
  }

  updateDebris(dt) {
    const w = this.world;
    const dq = new THREE.Quaternion(), ax = new THREE.Vector3();
    for (const d of this.debris) {
      if (d.rest) continue;
      d.vel.y -= G * dt;
      d.obj.position.addScaledVector(d.vel, dt);
      const h = w.surface(d.obj.position.x, d.obj.position.z) + 0.03;
      if (d.obj.position.y < h) {
        d.obj.position.y = h;
        d.vel.y = Math.abs(d.vel.y) * 0.35;
        d.vel.x *= 0.75; d.vel.z *= 0.75;
        d.w.multiplyScalar(0.6);
        if (d.vel.lengthSq() < 0.3) d.rest = true;
      }
      const a = d.w.length();
      if (a > 0.01) d.obj.quaternion.premultiply(dq.setFromAxisAngle(ax.copy(d.w).divideScalar(a), a * dt));
    }
  }

  clearDebris() {
    for (const d of this.debris) d.obj.parent?.remove(d.obj);
    this.debris.length = 0;
  }

  // ---------- Darstellung ----------
  animate(dt, input) {
    const m = this.model;
    const vis = this.vis;
    const root = m.root;
    const sp = this.speed;
    // Hocke als Feder (Landungen federn ab)
    let target = 0.18;
    if (this.state === 'ride' || this.state === 'finished') {
      if (this.grounded) {
        target = 0.22 + Math.min(0.25, Math.abs(input.steer) * sp * 0.012) + this.charge * 0.55;
        if (input.brake > 0) target += 0.1;
      } else {
        target = 0.3;
      }
    }
    vis.crouchVel += (target - vis.crouch) * 90 * dt;
    vis.crouchVel *= Math.exp(-11 * dt);
    vis.crouch = clamp(vis.crouch + vis.crouchVel * dt, 0, 1);
    const air = !this.grounded && this.state === 'ride';
    vis.tuck = damp(vis.tuck, this.grounded && input.throttle > 0 && sp > 8 && !input.brake ? 1 : 0, 6, dt);
    vis.brake = damp(vis.brake, this.grounded && input.brake > 0 && sp > 2 ? 1 : 0, 7, dt);
    vis.push = damp(vis.push, this.pushing && this.grounded ? 1 : 0, 6, dt);
    vis.spinArms = damp(vis.spinArms, air && Math.abs(this.air.spinVel) > 1 ? 1 : 0, 6, dt);
    vis.flipTuck = damp(vis.flipTuck, air && Math.abs(this.air.pitchVel) > 1.5 ? 1 : 0, 7, dt);
    // Beschleunigung im Fahrer-Raum (für die Oberkörper-Feder)
    const lv = this.lastVisVel || (this.lastVisVel = this.vel.clone());
    const acc = this.tmp.v.copy(this.vel).sub(lv).divideScalar(Math.max(dt, 1e-3));
    lv.copy(this.vel);
    const fh = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const lh = new THREE.Vector3(fh.z, 0, -fh.x);
    const ok = this.grounded && this.state !== 'crash' && acc.lengthSq() < 2500;
    vis.accF = damp(vis.accF || 0, ok ? acc.dot(fh) : 0, 10, dt);
    vis.accL = damp(vis.accL || 0, ok ? acc.dot(lh) : 0, 10, dt);
    vis.grab = damp(vis.grab || 0, air && this.air.time > 0.25 && (Math.abs(this.air.spinVel) > 1 || Math.abs(this.air.pitchVel) > 1.5 || input.jumpHeld) ? 1 : 0, 8, dt);
    const rollT = this.grounded ? clamp(input.steer * Math.min(sp, 25) * 0.03, -0.6, 0.6) : 0;
    vis.roll = damp(vis.roll, rollT, 8, dt);
    vis.yawOff = damp(vis.yawOff, 0, 7, dt);
    vis.pitchOff = damp(vis.pitchOff, 0, 9, dt);

    m.pose({
      crouch: vis.crouch,
      tuck: vis.tuck,
      steer: input.steer,
      brake: vis.brake,
      brakeTwist: -vis.brake * 0.6,
      plow: sp < 6 ? vis.brake : 0,
      air,
      spinArms: vis.spinArms,
      flipTuck: vis.flipTuck,
      push: vis.push,
      t: this.time,
      dt,
      accF: vis.accF,
      accL: vis.accL,
      speed: sp,
      grounded: this.grounded && this.state !== 'crash',
      grab: vis.grab,
    });

    if (this.state === 'crash') {
      root.position.copy(this.crash.pos);
      root.position.y -= 0.25;
      root.quaternion.copy(this.crash.q);
      return;
    }

    // Grundorientierung: Hangnormale und Blickrichtung
    if (this.grounded) this.smoothNormal.lerp(this.normal, Math.min(1, dt * 12)).normalize();
    else this.smoothNormal.lerp(this.air.up, Math.min(1, dt * 6)).normalize();
    const up = this.smoothNormal;
    let yaw = this.heading + (air ? this.air.spin : 0) + vis.yawOff + vis.brake * this.gear.brakeYaw * (input.steer >= 0 ? 1 : -1);
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const basis = new THREE.Matrix4().makeBasis(left, up, fwd);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    const pitch = (air ? this.air.pitch : 0) + vis.pitchOff;
    const qr = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, vis.roll, 'XZY'));
    q.multiply(qr);
    root.quaternion.copy(q);
    // um den Körperschwerpunkt drehen
    const pivot = 0.85;
    const c = new THREE.Vector3(0, pivot, 0).applyQuaternion(q);
    root.position.copy(this.pos).addScaledVector(up, pivot).sub(c);
  }

  // Positionen der Skienden für Schneespray
  skiTails(out) {
    out.length = 0;
    for (const sp of this.model.sprayPoints) {
      const v = sp.local.clone();
      sp.obj.localToWorld(v);
      out.push(v);
    }
    return out;
  }
}

function wrapHalf(a) {
  // Abstand zum nächsten Vielfachen von 180°
  return a - Math.round(a / Math.PI) * Math.PI;
}
