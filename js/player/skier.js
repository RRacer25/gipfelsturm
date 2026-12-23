// Fahrphysik des Skifahrers: Hangabtrieb, Kanten-Grip, Reibung, Luftwiderstand, Sprünge,
// Rotation in der Luft, Landungsbewertung, Kollisionen und Stürze.
// Eingaben kommen als neutrales Steuer-Objekt, damit später auch Netzwerk-Spieler dieselbe Klasse nutzen können.

import * as THREE from 'three';

import { TrickTracker } from './tricks.js';

// Wiederverwendete Hilfsobjekte für animate() (keine Speicher-Allokationen pro Bild)
const _A = { fh: new THREE.Vector3(), lh: new THREE.Vector3(), fwd: new THREE.Vector3(), left: new THREE.Vector3(), basis: new THREE.Matrix4(), q: new THREE.Quaternion(), qr: new THREE.Quaternion(), eu: new THREE.Euler(), c: new THREE.Vector3(), pose: {} };

const G = 9.81;
const STEP = 1 / 120;
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const PHYS = {
  // Reibung Ski/Schnee (gewachster Ski auf präparierter Piste ~0.035)
  muPiste: 0.022,
  muPowder: 0.07,
  // Luftwiderstand k = ½·ρ·cw·A / m  (aufrecht ~0.45 m², Hocke ~0.22 m², 80 kg)
  dragNormal: 0.0025,
  dragTuck: 0.00105,
  dragBrake: 0.0062,
  powderDrag: 0.010, // Schneewiderstand im Tiefschnee, wächst mit dem Tempo
  maxSpeed: 37, // ~133 km/h, darüber nur noch sanft
  // Kurven: Radius bei voller Aufkantung wächst mit dem Tempo, Querkraft ist begrenzt (sonst rutscht man)
  carveR0: 3,
  carveRv: 0.42,
  pivot: 1.6,
  edgeIn: 4.6, // wie schnell man aufkantet (1/s)
  edgeOut: 5.5, // wie schnell man in die neutrale Position zurückgeht
  gripPiste: 9,
  gripPowder: 4.5,
  latMax0: 5, // max. Querbeschleunigung flach (m/s²)
  latMaxEdge: 17, // zusätzlich bei voller Aufkantung
  carveEfficiency: 0.97,
  yawRate: 2.4, // Pfeiltasten: Gerät am Boden drehen (rad/s)
  jumpMin: 2.2,
  jumpMax: 3.9,
  flipRate: 5.0,
  spinRate: 6.4,
  boostAccel: 6,
  boostMaxSpeed: 42,
  grindFriction: 0.06,
};

// Untergründe: Grip, Reibung, Lenkbarkeit
export const SURFACES = {
  piste: { name: 'Piste' },
  powder: { name: 'Tiefschnee' },
  ice: { name: 'Eis' },
  rough: { name: 'Buckelpiste' },
};

// Snowboard fühlt sich anders an: mehr Pop, schnellere Drehungen, weicher in Kurven, rückwärts (Switch) fast gleich gut
export const GEAR = {
  ski: { turn: 1, grip: 1, jump: 1, spin: 1, flip: 1, carve: 1, vmax: 1, brakeYaw: 0.9, radius: 1, switchTurn: 0.55, yaw: 1 },
  board: { turn: 1.05, grip: 0.9, jump: 1.12, spin: 1.12, flip: 0.95, carve: 0.97, vmax: 0.97, brakeYaw: 1.35, radius: 0.9, switchTurn: 0.95, yaw: 1.25 },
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
    this.info2 = {};
    this.assist = 0.35; // Lenkhilfe 0..1 (Einstellung)
    this.tmp = { n: new THREE.Vector3(), f: new THREE.Vector3(), l: new THREE.Vector3(), a: new THREE.Vector3(), v: new THREE.Vector3() };
    this.vis = { crouch: 0.2, crouchVel: 0, roll: 0, yawOff: 0, pitchOff: 0, brake: 0, push: 0, tuck: 0, spinArms: 0, flipTuck: 0 };
    this.crash = { t: 0, q: new THREE.Quaternion(), w: new THREE.Vector3(), pos: new THREE.Vector3(), vel: new THREE.Vector3() };
    this.lastPathLoc = null;
    this.stats = { speed: 0, skid: 0, contact: 1, airTime: 0, maxSpeed: 0 };
    this.edge = 0;
    this.latAcc = 0;
    this.wobble = 0;
    this.surf = { piste: 1, ice: 0, rough: 0 };
  }

  placeAt(x, z, heading, speed = 0) {
    this.pos.set(x, this.world.surface(x, z), z);
    this.heading = heading;
    this.world.normal(x, z, this.normal);
    this.smoothNormal.copy(this.normal);
    const f = this.forward(this.tmp.f);
    this.vel.copy(f).multiplyScalar(speed);
    this.grounded = true;
    this.air = { pitch: 0, spin: 0, pitchVel: 0, spinVel: 0, up: new THREE.Vector3(0, 1, 0), time: 0, grab: 0 };
    this.takeoffPos = this.pos.clone();
    this.charge = 0;
    this.grind = null;
    this.boosting = false;
    this.vis.yawOff = 0;
    this.vis.pitchOff = 0;
    this.edge = 0;
    this.latAcc = 0;
    this.wobble = 0;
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

  // Fahrtrichtung relativ zum Gerät: +1 vorwärts, -1 rückwärts (Switch)
  get dirSign() {
    const f = this.forward(this.tmp.f);
    return this.vel.dot(f) < -0.3 ? -1 : 1;
  }

  stepGround(dt, input) {
    const w = this.world;
    const n = w.normal(this.pos.x, this.pos.z, this.normal);
    const v = this.vel;
    v.addScaledVector(n, -v.dot(n));
    const speed = v.length();
    const su = w.surfaceAt ? w.surfaceAt(this.pos.x, this.pos.z, this.surf) : (this.surf.piste = w.pisteAt(this.pos.x, this.pos.z), this.surf);
    const piste = su.piste, ice = su.ice || 0, rough = su.rough || 0, powder = 1 - piste;
    const f = this.forward(this.tmp.f);
    const L = this.tmp.l.crossVectors(n, f).normalize(); // links
    const gear = this.gear;
    if (this.wobble > 0) this.wobble = Math.max(0, this.wobble - dt * (1 + 1.5 * this.assist));

    // Hangabtrieb: Schwerkraft entlang der Hangneigung
    const a = this.tmp.a.set(0, -G * this.gravK, 0);
    a.addScaledVector(n, -a.dot(n));
    // Gleitreibung (Eis rutscht, Tiefschnee bremst)
    const mu = THREE.MathUtils.lerp(PHYS.muPowder, PHYS.muPiste, piste) * (1 - 0.45 * ice) * (1 + 0.3 * rough);
    if (speed > 0.05) a.addScaledVector(v, (-mu * G * n.y) / speed);
    // Luftwiderstand: Hocke (W) macht windschlüpfrig
    const tuck = input.throttle > 0 && input.brake === 0 ? input.throttle : 0;
    const k = input.brake > 0 ? PHYS.dragBrake : THREE.MathUtils.lerp(PHYS.dragNormal, PHYS.dragTuck, tuck);
    a.addScaledVector(v, -(k * speed + PHYS.powderDrag * powder));
    // Anschieben mit den Stöcken bzw. Skaten bei niedrigem Tempo
    // Anschieben/Skating-Schritte: kräftig aus dem Stand, bis ~40 km/h spürbar
    this.pushing = input.throttle > 0 && speed < 11;
    if (this.pushing) a.addScaledVector(f, 5.0 * input.throttle * (1 - speed / 11) * this.dirSign);
    if (this.boosting && input.brake === 0) a.addScaledVector(v.lengthSq() > 1 ? this.tmp.n.copy(v).normalize() : f, PHYS.boostAccel);
    const turbo = (this.cheat?.speed || 1) - 1;
    if (turbo > 0 && input.brake === 0) a.addScaledVector(f, 5 * turbo * (input.throttle > 0 ? 1.6 : 0.6) * this.dirSign);
    // Bremsen (Pflug bzw. Querstellen)
    if (input.brake > 0 && speed > 0.2) {
      const decel = (2.8 + 0.11 * speed) * input.brake * (1 - 0.4 * ice) * (0.7 + 0.3 * piste);
      a.addScaledVector(v, -Math.min(decel, speed / dt) / speed);
    }
    v.addScaledVector(a, dt);

    // Aufkanten: A/D kantet weich auf, loslassen kehrt flüssig in die Neutralstellung zurück
    const steer = input.steer || 0;
    // schnell = feinfühliger: volle Aufkantung braucht bei hohem Tempo mehr Bewusstsein (Lenkhilfe verstärkt das)
    let edgeT = steer * (1 - (0.12 + 0.25 * this.assist) * smooth(16, 32, speed));
    if (this.wobble > 0) edgeT += Math.sin(this.time * 17) * this.wobble * 0.5;
    this.edge = damp(this.edge, edgeT, steer ? PHYS.edgeIn : PHYS.edgeOut, dt);
    const edge = this.edge;
    const ae = Math.abs(edge);
    const sw = this.dirSign;
    const vt = Math.hypot(v.dot(f), v.dot(L));
    // Kurvenradius: tailliertes Gerät auf der Kante, bei wenig Tempo eher Drehen als Carven
    const R = (PHYS.carveR0 + PHYS.carveRv * vt) * gear.radius;
    let omega = ae * (vt / R + PHYS.pivot * Math.max(0, 1 - vt / 6));
    omega *= (1 - 0.35 * powder) * (1 - 0.2 * rough) * gear.turn * (this.cheat?.turn || 1);
    if (sw < 0) omega *= gear.switchTurn; // rückwärts sind starke Kurven schwerer (Ski)
    if (tuck) omega *= 0.85;
    if (input.brake > 0) omega *= 1.15;
    this.heading -= Math.sign(edge) * omega * dt;
    // Pfeiltasten: Ausrichtung des Geräts frei drehen (Querstellen, Switch, rückwärts)
    if (input.spin) this.heading -= input.spin * PHYS.yawRate * gear.yaw * dt;
    this.applyAssist(v, vt, steer, input, dt);

    // Kanten-Grip: Querbewegung wird in Fahrtrichtung des Geräts umgelenkt, aber nur bis zur Haftgrenze
    this.forward(f);
    L.crossVectors(n, f).normalize();
    const vf = v.dot(f);
    const vl = v.dot(L);
    const vn = v.dot(n);
    const surfGrip = THREE.MathUtils.lerp(PHYS.gripPowder, PHYS.gripPiste, piste) * (1 - 0.55 * ice) * (1 - 0.25 * rough) * gear.grip;
    const grip = surfGrip * (0.6 + 0.4 * ae) * (input.brake > 0 ? 0.5 : 1) * (this.wobble > 0 ? 0.6 : 1);
    const latMax = (PHYS.latMax0 + PHYS.latMaxEdge * ae) * (surfGrip / PHYS.gripPiste) * (this.wobble > 0 ? 0.6 : 1);
    let dvl = vl * (1 - Math.exp(-grip * dt));
    const cap = latMax * dt;
    if (Math.abs(dvl) > cap) dvl = Math.sign(dvl) * cap;
    const vl2 = vl - dvl;
    const lost = Math.abs(vl) - Math.abs(vl2);
    // Sauberes Carven erhält das Tempo, Querrutschen vernichtet es
    const align = Math.abs(vf) / (Math.hypot(vf, vl) + 0.001);
    const eff = PHYS.carveEfficiency * gear.carve * Math.pow(align, 4) * (input.brake > 0 ? 0.3 : 1);
    const oldT = Math.hypot(vf, vl);
    const dirBefore = Math.atan2(v.x, v.z);
    v.copy(f).multiplyScalar(vf).addScaledVector(L, vl2);
    const newT = Math.max(0, oldT - lost * (1 - eff));
    if (v.lengthSq() > 1e-6) v.setLength(newT);
    v.addScaledVector(n, vn);
    // tatsächliche Querbeschleunigung (für die Kurvenlage des Körpers)
    const turnRate = newT > 1 ? wrap(Math.atan2(v.x, v.z) - dirBefore) / dt : 0;
    this.latAcc = damp(this.latAcc, -turnRate * newT, 12, dt);
    this.skid = Math.abs(vl2) + (input.brake > 0 ? newT * 0.6 * input.brake : 0);
    this.skidAlign = align;
    const vmax = (this.boosting ? PHYS.boostMaxSpeed : PHYS.maxSpeed) * gear.vmax * (this.cheat?.speed || 1);
    if (v.length() > vmax) v.setLength(Math.max(vmax, v.length() - 4 * dt));
    const sp = v.length();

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
      if (ratio < 0.4) v.setLength(before * (1 - ratio * 0.06));
      this.vis.crouchVel += Math.abs(into) * 0.6;
    } else {
      v.addScaledVector(n2, -into);
    }
    this.pos.copy(p);
  }

  // Lenkhilfe: hält Ski/Brett ruhig in Fahrtrichtung (auch rückwärts), richtet vor Schanzen sanft aus.
  // Dreht nie von selbst um: große Abweichungen (Querstellen, Switch) bleiben, wie der Spieler sie will.
  applyAssist(v, vt, steer, input, dt) {
    const as = this.assist;
    if (as <= 0 || vt < 3 || input.spin || input.brake > 0) return;
    const vdir = Math.atan2(v.x, v.z);
    let d = wrap(vdir - this.heading);
    if (Math.abs(d) > Math.PI / 2) d = wrap(d - Math.PI); // rückwärts: am Heck ausrichten
    if (!steer && Math.abs(d) < 0.6) this.heading += d * as * 2.5 * dt;
    // Schanze voraus: auf ihre Achse ausrichten, wenn man ungefähr darauf zufährt
    const look = 6 + vt * 0.4;
    this.world.surface(this.pos.x + Math.sin(vdir) * look, this.pos.z + Math.cos(vdir) * look, this.info2);
    const r = this.info2.ramp;
    if (r && !r.facing && r.tx !== undefined) {
      const dr = wrap(Math.atan2(r.tx, r.tz) - this.heading);
      if (Math.abs(dr) < 0.45) this.heading += dr * as * 2 * dt;
    }
  }

  // Für jeden Ski (bzw. das Brett): Höhe und Neigung, damit Spitze und Ende auf dem Schnee liegen.
  // Die Gerade durch Spitze und Ende wird angehoben, wenn eine Kuppe in der Mitte höher ist.
  measureContact(dt) {
    const w = this.world;
    const n = this.smoothNormal;
    const yaw = this.heading + this.vis.brake * this.gear.brakeYaw * 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = fz, lz = -fx;
    const board = this.model.equip === 'board';
    const lats = board ? [0] : [0.115, -0.115];
    const L = board ? 0.72 : 0.7;
    const plane = (x, z) => this.pos.y - (n.x * (x - this.pos.x) + n.z * (z - this.pos.z)) / n.y;
    lats.forEach((lat, i) => {
      const cx = this.pos.x + lx * lat, cz = this.pos.z + lz * lat;
      const h = (k) => { const x = cx + fx * k, z = cz + fz * k; return w.surface(x, z) - plane(x, z); };
      const t = h(L), b = h(-L), mid = h(0);
      let dy = (t + b) / 2;
      dy += Math.max(0, mid - dy); // Kuppe unter der Bindung: Ski liegt darauf
      const pitch = clamp(Math.atan2(t - b, 2 * L), -0.35, 0.35);
      const c = this.contact[i];
      c.dy = damp(c.dy, clamp(dy, -0.18, 0.3), 30, dt);
      c.pitch = damp(c.pitch, pitch, 30, dt);
    });
    if (board) this.contact[1].dy = this.contact[0].dy;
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
    this.air.grab = 0;
    this.air.grabbing = false;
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
    // kaum Luftsteuerung: die Flugbahn ist nach dem Absprung fast festgelegt
    if (input.steer) {
      const ang = -input.steer * 0.18 * dt;
      const c = Math.cos(ang), s = Math.sin(ang);
      const x = v.x * c + v.z * s, z = -v.x * s + v.z * c;
      v.x = x; v.z = z;
      this.heading += ang;
    }
    // Rotation: Pfeile hoch = Frontflip, runter = Backflip, links/rechts = Drehung.
    // Drehimpuls kommt vom Absprung: ohne Taste dreht man langsam aus, nur kurz vor einer sauberen Lage hilft der Körper nach.
    // Angehockt (W) dreht man schneller, gestreckt langsamer.
    const big = air.time > 0.15;
    const body = input.throttle > 0 ? 1.2 : 1;
    if (input.flip && big) air.pitchVel = damp(air.pitchVel, input.flip * PHYS.flipRate * this.gear.flip * body, 5, dt);
    else {
      air.pitchVel = damp(air.pitchVel, 0, 3.5, dt);
      const step = Math.PI * 2, target = Math.round(air.pitch / step) * step, off = target - air.pitch;
      if (Math.abs(off) < 0.5 && Math.abs(air.pitchVel) < 2.5) air.pitchVel += off * 9 * dt;
    }
    if (input.spin && big) air.spinVel = damp(air.spinVel, input.spin * PHYS.spinRate * this.gear.spin * body, 6, dt);
    else {
      air.spinVel = damp(air.spinVel, 0, 4, dt);
      const step = Math.PI, target = Math.round(air.spin / step) * step, off = target - air.spin;
      if (Math.abs(off) < 0.45 && Math.abs(air.spinVel) < 2.5) air.spinVel += off * 9 * dt;
    }
    // Grab (E): Hand an Ski/Brett – zählt ab 0,3 s, wer bei der Landung noch greift, landet unsauber
    air.grabbing = !!input.grab && air.time > 0.12;
    if (air.grabbing) air.grab += dt;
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
    // Landung: Neigung zum Hang, Ausrichtung zur Fahrtrichtung (vorwärts oder Switch) und Aufprall quer zum Hang
    let quality;
    // Beine federn ab: höhere Geschwindigkeit verträgt etwas mehr Aufprall
    const tol = this.assist * 6 * DEG; // Lenkhilfe verzeiht kleine Fehler etwas mehr
    if (small && tilt < 45 * DEG && eff < 40 * DEG && impact < 17) quality = 'clean';
    else if (tilt < 16 * DEG && eff < 14 * DEG && impact < 13) quality = 'perfect';
    else if (tilt < 36 * DEG + tol && eff < 30 * DEG + tol && impact < 17) quality = 'clean';
    else if (tilt < 55 * DEG && eff < 50 * DEG && impact < 23) quality = 'sketchy';
    else quality = 'crash';
    if (air.grabbing && !small) quality = quality === 'perfect' ? 'clean' : quality === 'clean' ? 'sketchy' : quality;
    if (quality === 'crash' && this.cheat?.god) quality = 'sketchy';
    this.grounded = true;
    v.addScaledVector(n, -v.dot(n));
    if (quality === 'crash') {
      const reason = impact >= 23 ? 'Zu harte Landung' : tilt >= 55 * DEG ? 'Auf dem Kopf gelandet' : 'Quer gelandet';
      this.tricks.land('crash', this.time);
      this.doCrash(reason);
      return;
    }
    // Keine automatische Drehung: das Gerät bleibt, wie es gelandet ist (vorwärts, rückwärts oder leicht quer)
    this.heading = hs;
    this.vis.yawOff = 0;
    this.vis.pitchOff = wrap(air.pitch);
    // harter Aufprall kostet Tempo, schlechte Landung bringt aus dem Gleichgewicht
    const loss = quality === 'sketchy' ? 0.8 : 1 - clamp((impact - 6) / 40, 0, 0.15);
    v.multiplyScalar(loss);
    this.wobble = quality === 'sketchy' ? 1.3 : quality === 'clean' && (eff > 14 * DEG || tilt > 20 * DEG) ? 0.45 : 0;
    this.vis.crouchVel += 1.8 + impact * 0.4;
    const result = this.tricks.land(quality, this.time, { switch: sw && !small, grab: air.grab, board: this.gear === GEAR.board });
    this.hooks.onLand?.({ quality, impact, result, airTime: air.time, small });
  }

  // ---------- Rails ----------
  // Kein Festkleben: man muss das Rail treffen (Ski/Brett über der Stange) und von oben darauf landen.
  // Längs von hinten (aus der Luft oder über die Auffahrt) oder seitlich schräg aufgesprungen: der Winkel
  // bei der Landung bleibt (50-50, Boardslide ...), nur der Schwung entlang des Rails trägt weiter.
  // Auf dem Rail hält man mit A/D die Balance; die Pfeiltasten drehen das Gerät (50-50 längs, Slide quer).
  checkRails(input) {
    const w = this.world;
    if (!w.rails.length) return;
    if (this.railCool > 0) { this.railCool -= STEP; return; }
    const p = this.pos, v = this.vel;
    const hsp = Math.hypot(v.x, v.z);
    if (hsp < 3) return;
    for (const r of w.rails) {
      const ex = p.x - r.cx, ez = p.z - r.cz;
      if (ex * ex + ez * ez > (r.len / 2 + 3) ** 2) continue;
      const dx = p.x - r.x0, dz = p.z - r.z0;
      const along = dx * r.dx + dz * r.dz;
      const t = along / r.len;
      // verkettete Stücke: auch ganz am Ende aufspringen, dann geht es aufs nächste Stück
      if (t < -0.02 || t > (r.next ? 1 : 0.95)) continue;
      const latS = dx * r.dz - dz * r.dx; // seitlicher Versatz (vorzeichenbehaftet)
      const lat = Math.abs(latS);
      const cos = (v.x * r.dx + v.z * r.dz) / hsp;
      const ry = r.y0 + (r.y1 - r.y0) * clamp(t, 0, 1);
      const dy = p.y - ry;
      const R = r.style === 'box' ? 0.45 : 0.12; // halbe Breite der Auflage
      let mount = false;
      if (!this.grounded) {
        if (Math.abs(cos) >= 0.88) {
          // längs aus der Luft: nur wenn man wirklich darüber ist und von oben kommt
          if (lat < R + 0.3 && dy > -0.12 && dy < 0.3 && v.y < 0.5) mount = true;
        } else if (lat < R + 0.35 && v.y < 0 && dy < 0.12 && dy - v.y * STEP > -0.02 && t > 0.02) {
          // seitlich/schräg: Füße waren im letzten Schritt noch über der Oberkante und sinken jetzt darauf
          mount = true;
        }
      } else if (t < 0.08 && cos > 0.88 && lat < 0.32) {
        // vom Boden am Einstieg (Box mit Auffahrt)
        mount = true;
      }
      if (!mount) continue;
      // Richtung: Schwung entlang des Rails; quer ohne Längsschwung entscheidet die Brettspitze
      const hs = this.heading + (this.grounded ? 0 : this.air.spin);
      const fAlong = Math.sin(hs) * r.dx + Math.cos(hs) * r.dz;
      const dir = Math.abs(cos) > 0.05 ? Math.sign(cos) : fAlong >= 0 ? 1 : -1;
      const len3 = Math.hypot(r.len, r.y1 - r.y0);
      const railYaw = Math.atan2(r.dx * dir, r.dz * dir);
      // seitlicher Versatz und schräges Anfahren bringen von Anfang an aus dem Gleichgewicht;
      // seitlich aufgesprungen fangen die Beine den Querschwung größtenteils ab
      const side = Math.sign(latS) * dir;
      const vlat = (v.x * r.dz - v.z * r.dx) * dir;
      const sideMount = Math.abs(cos) < 0.88;
      const kv = sideMount ? 0.035 : 0.12;
      const vAlong = Math.abs(cos) * hsp;
      this.grind = {
        rail: r, t: clamp(t, 0, 1), dir,
        // Längsschwung bleibt; quer gelandet rutscht man noch ein Stück, sonst wäre man sofort stehen geblieben
        speed: sideMount ? Math.max(vAlong, Math.min(hsp * 0.3, 2.5)) : Math.max(3, vAlong), time: 0, len3,
        yaw: wrap(hs - railYaw), railYaw,
        bal: clamp((lat / (R + 0.3)) * 0.35 * side + vlat * kv, -0.7, 0.7), balV: vlat * (sideMount ? 0.12 : 0.3),
        // Versatz zur Stange baut sich weich ab (kein Teleport)
        offL: latS, offY: dy,
        seed: Math.random() * 10,
      };
      this.heading = hs;
      if (!this.grounded) this.tricks.inAir = false; // Luftphase endet ohne Landungswertung
      this.grounded = true;
      this.air.spin = 0; this.air.pitch = 0; this.air.pitchVel = 0; this.air.spinVel = 0;
      this.vis.crouchVel += sideMount ? 1.6 : 1.2;
      this.hooks.onGrindStart?.(r);
      return;
    }
  }

  // Slide-Position aus dem Winkel zwischen Gerät und Rail
  grindStyle(yaw) {
    const a = Math.abs(wrap(yaw));
    const q = Math.min(a, Math.PI - a); // 0 = längs (auch rückwärts), 90° = quer
    const board = this.model.equip === 'board';
    if (q < 25 * DEG) return { name: a > Math.PI / 2 ? 'Switch 50-50' : '50-50', mis: q / (25 * DEG) * 0.3 };
    if (q > 65 * DEG) return { name: board ? 'Boardslide' : 'Slide', mis: (90 * DEG - q) / (25 * DEG) * 0.3 };
    return { name: 'Wackel-Slide', mis: 1 };
  }

  stepGrind(dt, input) {
    const g = this.grind;
    const r = g.rail;
    const slope = ((r.y1 - r.y0) / g.len3) * g.dir; // Steigung in Fahrtrichtung
    // quer zum Rail reibt man mehr
    const style = this.grindStyle(g.yaw);
    const fr = PHYS.grindFriction * (1 + Math.sin(Math.min(Math.abs(wrap(g.yaw)), Math.PI / 2)) * 0.6);
    g.speed += (-G * slope - fr * G) * dt;
    if (this.boosting) g.speed += PHYS.boostAccel * 0.4 * dt;
    g.t += (g.speed * dt * g.dir) / g.len3;
    g.time += dt;
    // Pfeiltasten drehen das Gerät auf dem Rail
    if (input.spin) g.yaw = wrap(g.yaw - input.spin * 3.2 * this.gear.yaw * dt);
    // Balance: instabiles Gleichgewicht, A/D verlagert das Gewicht. Zwischenpositionen und Drehen machen es schwerer.
    const n = Math.sin(this.time * 2.3 + g.seed) * 0.6 + Math.sin(this.time * 5.1 + g.seed * 2) * 0.4;
    const unstable = 4.2 + style.mis * 5 + (input.spin ? 2 : 0) + Math.max(0, g.speed - 10) * 0.15;
    g.balV += (unstable * g.bal + n * (1.4 + style.mis) + (input.steer || 0) * 7.5 - g.balV * 2.4) * dt;
    g.bal += g.balV * dt;
    this.vis.roll = damp(this.vis.roll, clamp(g.bal * 0.55, -0.6, 0.6), 10, dt);
    const tc = clamp(g.t, 0, 1);
    // Versatz vom Aufspringen gleitet auf die Stange
    const ko = Math.exp(-14 * dt);
    g.offL *= ko; g.offY *= ko;
    this.pos.set(
      r.x0 + (r.x1 - r.x0) * tc + r.dz * g.offL,
      r.y0 + (r.y1 - r.y0) * tc + g.offY,
      r.z0 + (r.z1 - r.z0) * tc - r.dx * g.offL);
    const tx = r.dx * g.dir, tz = r.dz * g.dir;
    const ty = ((r.y1 - r.y0) / r.len) * g.dir;
    const k = 1 / Math.hypot(1, ty);
    this.vel.set(tx * k, ty * k, tz * k).multiplyScalar(Math.max(0, g.speed));
    this.normal.set(0, 1, 0);
    this.heading = g.railYaw + g.yaw;
    this.skid = 0;
    g.style = style.name;
    // Halt verloren: Balance zu weit, oder zu langsam geworden
    if (Math.abs(g.bal) > 1 || g.speed < 1.2) return this.endGrind(false, Math.sign(g.bal) || 1);
    // verkettete Stücke (gebogene Rails, Regenbogen): nahtlos weiter
    const nxt = g.t >= 1 && g.dir > 0 ? r.next : g.t <= 0 && g.dir < 0 ? r.prev : null;
    if (nxt) {
      const over = g.dir > 0 ? (g.t - 1) * g.len3 : -g.t * g.len3;
      g.rail = nxt;
      g.len3 = Math.hypot(nxt.len, nxt.y1 - nxt.y0);
      g.t = g.dir > 0 ? over / g.len3 : 1 - over / g.len3;
      g.railYaw = Math.atan2(nxt.dx * g.dir, nxt.dz * g.dir);
      g.total = (g.total || r.len) + nxt.len;
      return;
    }
    const jump = input.jumpReleased || input.jumpPressed;
    if (g.t >= 1 || g.t <= 0 || jump) this.endGrind(jump);
  }

  // fall: seitlich herunterfallen (+1 rechts, -1 links); sonst sauberes Ende oder Absprung
  endGrind(jumped, fall = 0) {
    const g = this.grind;
    this.grind = null;
    this.vel.y += jumped ? 3.4 : fall ? 0.4 : 1.2;
    this.pos.y += 0.05;
    if (fall) {
      // nach rechts (vom Fahrer aus) bzw. links weg
      const rx = -g.rail.dz * g.dir, rz = g.rail.dx * g.dir; // links
      this.vel.x -= rx * fall * 2.4;
      this.vel.z -= rz * fall * 2.4;
      this.pos.x -= rx * fall * 0.25;
      this.pos.z -= rz * fall * 0.25;
      this.vis.roll = fall * 0.7;
      this.wobble = 1;
      this.railCool = 0.6;
    }
    const res = fall ? null : this.tricks.grind(g.time, g.total || g.rail.len, this.time, g.style);
    this.hooks.onGrindEnd?.(res, g);
    this.takeoff(jumped);
  }

  checkCollisions() {
    if (this.invulnerable > 0 || this.state !== 'ride') return;
    const w = this.world;
    const list = w.colliders.query(this.pos.x, this.pos.z, 4, this.colliderBuf);
    for (const d of w.dynamic) if (d.active !== false) list.push(d);
    const ground = this.grounded && !this.grind ? this.pos.y : w.gridHeight(this.pos.x, this.pos.z);
    let railDone = null;
    for (const c of list) {
      if (c.type === 'rail' && (this.grind || this.pos.y - ground > c.h - 0.15)) continue;
      if (c.type === 'rail' && c.rail) {
        // Rail als Stange (nicht als Kette von Kreisen): nur die Bewegung quer zur Stange zählt
        if (railDone === c.rail) continue;
        railDone = c.rail;
        if (this.hitRailSide(c.rail)) return;
        continue;
      }
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      if (c.dome) { if (this.hitDome(c, dx, dz, ground)) return; continue; }
      const r = c.r + 0.32;
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      if (this.pos.y - ground > c.h) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, nz = dz / d;
      const into = -(this.vel.x * nx + this.vel.z * nz);
      if (into > 5.5 && !c.soft) {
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

  // seitlich gegen ein Rail: frontal quer drauf = Sturz, sonst wird man abgelenkt und rutscht daran entlang
  hitRailSide(r) {
    const dx = this.pos.x - r.x0, dz = this.pos.z - r.z0;
    const along = dx * r.dx + dz * r.dz;
    const R = (r.style === 'box' ? 0.45 : 0.12) + 0.32;
    // Anfang (Einstiegs-Keil) und Ende sind keine Wand: dort kommt man drauf bzw. fährt hinten runter
    if (along < 0.5 || along > r.len) return false;
    const ca = along;
    const px = r.x0 + r.dx * ca, pz = r.z0 + r.dz * ca;
    const ex = this.pos.x - px, ez = this.pos.z - pz;
    const d = Math.hypot(ex, ez);
    if (d > R) return false;
    const nx = d > 1e-4 ? ex / d : r.dz, nz = d > 1e-4 ? ez / d : -r.dx;
    const into = -(this.vel.x * nx + this.vel.z * nz);
    if (into > 5.5) { this.hitObstacle({ type: 'rail', rail: r }, into); return true; }
    this.pos.x = px + nx * R;
    this.pos.z = pz + nz * R;
    if (into > 0) { this.vel.x += nx * into * 1.05; this.vel.z += nz * into * 1.05; }
    return false;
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
    this.tricks.crashed(); // ungesicherte Kombo-Punkte sind weg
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
    // Knie immer leicht gebeugt; harte Kurven drücken tiefer, Aufladen zum Sprung geht in die Hocke.
    // In der Luft: Beine angezogen, vor der Landung kontrolliert ausgestreckt.
    let target = 0.18;
    const airborne = !this.grounded && this.state === 'ride' && !this.grind;
    if (this.state === 'ride' || this.state === 'finished') {
      if (this.grounded) {
        target = 0.3 + Math.min(0.3, (Math.abs(this.latAcc) / G) * 0.16) + this.charge * 0.5;
        if (input.brake > 0) target += 0.1;
      } else {
        const above = this.pos.y - this.world.surface(this.pos.x, this.pos.z);
        const landing = this.vel.y < 0 && above < 0.9 + Math.abs(this.vel.y) * 0.18;
        target = landing ? 0.14 : 0.42;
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
    vis.flipTuck = damp(vis.flipTuck, air && (Math.abs(this.air.pitchVel) > 1.5 || this.air.grabbing) ? 1 : 0, 7, dt);
    // Beschleunigung im Fahrer-Raum (für die Oberkörper-Feder)
    const lv = this.lastVisVel || (this.lastVisVel = this.vel.clone());
    const acc = this.tmp.v.copy(this.vel).sub(lv).divideScalar(Math.max(dt, 1e-3));
    lv.copy(this.vel);
    const fh = _A.fh.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const lh = _A.lh.set(fh.z, 0, -fh.x);
    const ok = this.grounded && this.state !== 'crash' && acc.lengthSq() < 2500;
    vis.accF = damp(vis.accF || 0, ok ? acc.dot(fh) : 0, 10, dt);
    vis.accL = damp(vis.accL || 0, ok ? acc.dot(lh) : 0, 10, dt);
    vis.grab = damp(vis.grab || 0, air && this.air.time > 0.25 && (Math.abs(this.air.spinVel) > 1 || Math.abs(this.air.pitchVel) > 1.5 || input.jumpHeld) ? 1 : 0, 8, dt);
    // Kurvenlage aus der echten Querbeschleunigung (tan α = a_quer / g); rückwärts spiegelverkehrt
    const dir = this.grounded ? this.dirSign : 1;
    const rollT = this.grounded && !this.grind ? clamp(Math.atan2(this.latAcc, G) * dir * 0.95, -0.85, 0.85) : this.grind ? vis.roll : 0;
    if (!this.grind) vis.roll = damp(vis.roll, rollT, 7, dt);
    // Ski leicht überkreuzt bei ruhigen, längeren Sprüngen
    vis.cross = damp(vis.cross || 0, airborne && this.air.time > 0.35 && !input.spin && !input.flip && Math.abs(this.air.spinVel) < 1 ? 1 : 0, 5, dt);
    if (this.state === 'ride') m.flail = this.wobble * 0.45;
    vis.yawOff = damp(vis.yawOff, 0, 7, dt);
    vis.pitchOff = damp(vis.pitchOff, 0, 9, dt);

    // Bodenkontakt: Gelände unter Spitze/Ende jedes Skis relativ zur Fahrebene (kein Schweben, kein Einsinken)
    const onSnow = this.grounded && !this.grind && (this.state === 'ride' || this.state === 'finished' || this.state === 'ready');
    const contact = this.contact || (this.contact = [{ dy: 0, pitch: 0 }, { dy: 0, pitch: 0 }]);
    if (onSnow) this.measureContact(dt);
    else for (const c of contact) { c.dy = damp(c.dy, 0, 10, dt); c.pitch = damp(c.pitch, 0, 10, dt); }
    m.pose(Object.assign(_A.pose, {
      contact,
      groundLean: onSnow ? vis.roll * (this.model.equip === 'board' ? 0.8 : 1) : 0,
      crouch: vis.crouch,
      tuck: vis.tuck,
      steer: clamp(this.edge * (this.grounded ? this.dirSign : 1), -1, 1),
      lean: vis.roll,
      cross: vis.cross,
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
    }));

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
    const fwd = _A.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const left = _A.left.crossVectors(up, fwd).normalize();
    const basis = _A.basis.makeBasis(left, up, fwd);
    const q = _A.q.setFromRotationMatrix(basis);
    const pitch = (air ? this.air.pitch : 0) + vis.pitchOff;
    // am Boden kippt nur der Körper (im Modell), nicht die Ski – sonst hebt die Kurvenlage die Ski vom Schnee
    const rootRoll = onSnow ? 0 : vis.roll;
    const qr = _A.qr.setFromEuler(_A.eu.set(pitch, 0, rootRoll, 'XZY'));
    q.multiply(qr);
    root.quaternion.copy(q);
    // um den Körperschwerpunkt drehen
    const pivot = 0.85;
    const c = _A.c.set(0, pivot, 0).applyQuaternion(q);
    root.position.copy(this.pos).addScaledVector(up, pivot).sub(c);
  }

  // Positionen der Skienden für Schneespray
  skiTails(out) {
    // Vektoren im Puffer wiederverwenden (keine neuen Objekte pro Bild)
    const pts = this.model.sprayPoints;
    for (let i = 0; i < pts.length; i++) {
      const v = out[i] || (out[i] = new THREE.Vector3());
      v.copy(pts[i].local);
      pts[i].obj.localToWorld(v);
    }
    out.length = pts.length;
    return out;
  }
}

function wrapHalf(a) {
  // Abstand zum nächsten Vielfachen von 180°
  return a - Math.round(a / Math.PI) * Math.PI;
}
