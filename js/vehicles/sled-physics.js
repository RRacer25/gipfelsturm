// Fahrphysik des Bergrettungs-Schlittens: fährt auf dem Höhenfeld der Welt (inkl. Rampen).
// Gas / Bremse / Rückwärts, Kufen-Lenkung (Ackermann-ähnlich), Raupen-Grip je nach Untergrund (Eis rutscht),
// Hangabtrieb, Roll- und Luftwiderstand, Sprünge über Kuppen und Schanzen mit Landung,
// gefederter Aufbau (Nicken, Wanken, Einfedern) und Kollisionen mit Bäumen/Felsen (abprallen, kein Sturz).
// Reine Logik ohne Grafik, damit sie auch in den Node-Tests läuft.

import * as THREE from 'three';

const G = 9.81;
const STEP = 1 / 120;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const DEG = Math.PI / 180;
const XAX = new THREE.Vector3(1, 0, 0);

export const SLED = {
  vmax: 27, // ~97 km/h mit Gas in der Ebene
  vrev: 6.5, // rückwärts ~23 km/h
  engine: 7.5, // m/s² Vortrieb aus dem Stand
  revAcc: 3.2,
  brake: 9,
  roll: 0.035, // Rollwiderstand Raupe auf Piste (× g)
  powderRoll: 0.07, // zusätzlich im Tiefschnee
  drag: 0.0032, // Luftwiderstand (× v²)
  latMax: 10.5, // max. Seitenführung auf Piste (m/s²)
  iceGrip: 0.3,
  wheelbase: 2.3,
  steerMax: 0.62, // rad Kufeneinschlag
  hop: 4.2, // Hüpfer (Leertaste), reicht für einen 360 im Flachen
  flipRate: 3.9, // rad/s Salto (schwerer als Ski: ~1,6 s pro Umdrehung)
  spinRate: 4.6, // rad/s Drehung um die Hochachse
  radius: 0.58, // Kollisionsradius der Fahrzeugkapsel
  front: 1.18, rear: -1.32, halfTrack: 0.5, // Kontaktpunkte (Kufen vorne, Raupe hinten)
};

// Grab-Tricks auf dem Schlitten (eigene Namen, Punkte über das normale Trick-System)
export const SLED_GRABS = {
  superman: 'Superman',
  nohander: 'No-Hander',
  cancan: 'Can-Can',
};
// Pose aus den gehaltenen Tasten beim Start des Grabs
export function sledGrabStyle(input) {
  if ((input.brake || 0) > 0.3) return 'nohander';
  if (Math.abs(input.steer || 0) > 0.3) return 'cancan';
  return 'superman';
}

export class SledPhysics {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0); // Ausrichtung des Fahrzeugs (geglättet)
    this.n = new THREE.Vector3(0, 1, 0); // Bodennormale der Kontaktfläche
    this.heading = 0;
    this.yawRate = 0;
    this.grounded = true;
    this.airTime = 0;
    this.acc = 0;
    this.rpm = 0.15;
    this.slip = 0;
    this.slide = 0;
    this.trackSpeed = 0;
    this.accF = 0; this.accL = 0;
    this.susp = { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 };
    this.air = { pitch: 0, spin: 0, pitchVel: 0, spinVel: 0, grab: 0, grabbing: false };
    this.wreck = 0; // > 0: Sturz (Schlitten liegt auf der Seite und richtet sich wieder auf)
    this.wreckRoll = 0;
    this.revert = 0; // restliche Drehung nach einer Rückwärts-Landung (dreht weich in Fahrtrichtung)
    this.lastLanding = null;
    this.events = []; // { type: 'land'|'hit'|'takeoff', impact }
    this.surf = { piste: 1, ice: 0, rough: 0 };
    this.contact = { fl: 0, fr: 0, rl: 0, rr: 0 };
    this._v = { f: new THREE.Vector3(), l: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };
    this.colBuf = [];
    this.lastSafe = new THREE.Vector3();
  }

  placeAt(x, z, heading, speed = 0) {
    this.heading = heading;
    this.pos.set(x, 0, z);
    this.pos.y = this.groundY(x, z);
    this.computeNormal(this.n);
    this.up.copy(this.n);
    const f = this.forward(this._v.f);
    this.vel.copy(f).multiplyScalar(speed);
    this.grounded = true;
    this.airTime = 0;
    this.yawRate = 0;
    this.resetAir();
    this.wreck = 0; this.wreckRoll = 0; this.revert = 0;
    this.susp.y = this.susp.vy = this.susp.pitch = this.susp.vp = this.susp.roll = this.susp.vr = 0;
    this.lastSafe.copy(this.pos);
    this.events.length = 0;
  }

  resetAir() {
    const a = this.air;
    a.pitch = a.spin = a.pitchVel = a.spinVel = a.grab = 0;
    a.grabbing = false;
  }

  get speed() { return this.vel.length(); }
  // Tempo in Fahrtrichtung (negativ = rückwärts)
  get vf() { return this.vel.dot(this.forward(this._v.f)); }

  // Höhe der Fahrzeugmitte aus vier Kontaktpunkten (Kufen vorne, Raupe hinten)
  groundY(x, z) {
    const w = this.world, h = this.heading;
    const fx = Math.sin(h), fz = Math.cos(h), lx = fz, lz = -fx;
    const F = SLED.front, R = SLED.rear, T = SLED.halfTrack;
    const c = this.contact;
    c.fl = w.surface(x + fx * F + lx * T, z + fz * F + lz * T);
    c.fr = w.surface(x + fx * F - lx * T, z + fz * F - lz * T);
    c.rl = w.surface(x + fx * R + lx * T * 0.45, z + fz * R + lz * T * 0.45);
    c.rr = w.surface(x + fx * R - lx * T * 0.45, z + fz * R - lz * T * 0.45);
    const mid = w.surface(x, z);
    const hf = (c.fl + c.fr) / 2, hr = (c.rl + c.rr) / 2;
    const plane = hr + (hf - hr) * (-R / (F - R));
    // Raupe liegt auch in der Mitte auf (Kuppe unter dem Fahrzeug)
    return Math.max(plane, mid - 0.05);
  }

  // Normale der Kontaktebene (nach dem letzten groundY)
  computeNormal(out) {
    const c = this.contact, h = this.heading;
    const fx = Math.sin(h), fz = Math.cos(h);
    const L = SLED.front - SLED.rear, W = SLED.halfTrack * 1.45;
    const fwd = this._v.a.set(fx * L, (c.fl + c.fr) / 2 - (c.rl + c.rr) / 2, fz * L);
    const left = this._v.b.set(fz * W, (c.fl + c.rl) / 2 - (c.fr + c.rr) / 2, -fx * W);
    out.crossVectors(fwd, left).normalize();
    if (out.y < 0.2) out.set(0, 1, 0);
    return out;
  }

  forward(out) {
    out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const n = this.grounded ? this.n : this.up;
    out.addScaledVector(n, -out.dot(n)).normalize();
    return out;
  }

  update(dt, input, opts = {}) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) {
      this.step(STEP, input, opts);
      this.acc -= STEP;
      input.jumpPressed = false;
    }
    this.animateSuspension(dt, input);
  }

  step(dt, input, opts) {
    const w = this.world;
    const out = this.wreck > 0;
    const thr = out ? 0 : clamp(input.throttle || 0, 0, 1);
    const brk = out ? 0 : clamp(input.brake || 0, 0, 1);
    const steer = out ? 0 : clamp(input.steer || 0, -1, 1);
    if (out) {
      this.wreck = Math.max(0, this.wreck - dt);
      // umkippen, liegen bleiben, wieder aufrichten
      const t = this.wreck;
      this.wreckRoll = t > 1.1 ? damp(this.wreckRoll, 1.45 * this.wreckSide, 9, dt) : t > 0.45 ? this.wreckRoll : damp(this.wreckRoll, 0, 7, dt);
      if (t === 0) this.wreckRoll = 0;
    }
    const v = this.vel;
    const { f: f0 } = this._v;
    const prevVel = this._v.c.copy(v);
    const onGround = this.grounded || this.airTime < 0.08; // kurze Luftmomente (Bodenwellen) zählen noch als Bodenkontakt
    if (!this.grounded) this.airTime += dt;
    if (onGround) {
      // ---------- am Boden ----------
      w.surfaceAt(this.pos.x, this.pos.z, this.surf);
      const s = this.surf;
      const powder = 1 - s.piste;
      const grip = (1 - (s.ice || 0) * (1 - SLED.iceGrip)) * (1 - powder * 0.12);
      const n = this.n;
      const f = this.forward(f0);
      const l = this._v.l.crossVectors(n, f).normalize();
      let vf = v.dot(f), vl = v.dot(l);
      const vn = this.grounded ? 0 : v.dot(n);
      // Hangabtrieb in der Ebene
      const gf = -G * f.y, gl = -G * l.y;
      // Antrieb: Raupe greift, bei wenig Tempo und viel Gas dreht sie durch (Schnee spritzt)
      const speedK = clamp(1 - vf / SLED.vmax, 0, 1);
      let drive = thr * SLED.engine * speedK * (0.55 + 0.45 * grip) * (1 - powder * 0.18);
      this.slip = damp(this.slip, thr * clamp(1 - Math.abs(vf) / 9, 0, 1) * (1.2 - grip * 0.5) + thr * powder * 0.3, 6, dt);
      let oppose = (SLED.roll + powder * SLED.powderRoll) * G * n.y + SLED.drag * vf * vf * (1 + powder * 0.6);
      if (brk > 0) {
        if (vf > 0.6) oppose += SLED.brake * brk * (0.5 + 0.5 * grip);
        else drive -= brk * SLED.revAcc * clamp(1 + vf / SLED.vrev, 0, 1); // rückwärts
      }
      if (out) oppose += 7; // liegt auf der Seite: bremst stark
      vf += (gf + drive) * dt;
      const dec = oppose * dt;
      vf = Math.abs(vf) <= dec ? 0 : vf - Math.sign(vf) * dec;
      vl += gl * dt;
      // Lenkung: Einschlag nimmt mit dem Tempo ab; Gierrate aus Radstand, begrenzt durch die Seitenführung
      // Lenkung rechts (+1) = Gierrate negativ (heading = atan2(x, z), +x ist links)
      const delta = -steer * SLED.steerMax * (1 - 0.6 * clamp(Math.abs(vf) / 24, 0, 1));
      let target = (vf * Math.tan(delta)) / SLED.wheelbase;
      target *= 0.45 + 0.55 * grip;
      const yawCap = (SLED.latMax * (0.55 + 0.45 * grip) * 1.08) / Math.max(1, Math.abs(vf));
      target = clamp(target, -yawCap, yawCap);
      this.yawRate = damp(this.yawRate, target, 9, dt);
      this.heading += this.yawRate * dt;
      // nach einer Rückwärts-Landung dreht der Schlitten weich in Fahrtrichtung (Revert, rutscht dabei)
      if (this.revert) {
        const st = Math.sign(this.revert) * Math.min(Math.abs(this.revert), 6 * dt);
        this.heading += st;
        this.revert -= st;
        if (Math.abs(this.revert) < 1e-4) this.revert = 0;
      }
      // Trägheit: die Geschwindigkeit bleibt in der Welt, der Fahrzeugrahmen dreht sich darunter weg
      const wx = f.x * vf + l.x * vl, wy = f.y * vf + l.y * vl, wz = f.z * vf + l.z * vl;
      const f2 = this.forward(f0);
      const l2 = this._v.l.crossVectors(n, f2).normalize();
      vf = wx * f2.x + wy * f2.y + wz * f2.z;
      vl = wx * l2.x + wy * l2.y + wz * l2.z;
      // Seitenführung: Kufen und Raupe halten die Spur, auf Eis (und beim Revert) wird gerutscht
      const latCap = SLED.latMax * (this.revert ? 0.15 : grip) * n.y * dt;
      const before = vl;
      vl -= Math.sign(vl) * Math.min(Math.abs(vl), latCap);
      this.slide = damp(this.slide, Math.abs(before) > latCap * 1.05 ? Math.abs(vl) : 0, 8, dt);
      v.copy(f2).multiplyScalar(vf).addScaledVector(l2, vl).addScaledVector(n, vn);
      this.accF = damp(this.accF, (vf - prevVel.dot(f2)) / dt, 12, dt);
      this.accL = damp(this.accL, vf * this.yawRate, 10, dt);
      // Hüpfer
      if (input.jumpPressed && this.grounded) {
        v.addScaledVector(n, SLED.hop);
        this.grounded = false;
        this.airTime = 0.08;
        this.resetAir();
        this.events.push({ type: 'takeoff', impact: SLED.hop, jumped: true });
      }
      this.trackSpeed = vf + this.slip * 7 * Math.sign(thr - brk * (vf <= 0.6 ? 1 : 0) || 1);
      if (!this.grounded) v.addScaledVector(n, -G * n.y * dt);
    } else {
      // ---------- in der Luft ----------
      v.y -= G * dt;
      v.multiplyScalar(1 - 0.0008 * v.length() * dt);
      this.yawRate = damp(this.yawRate, -steer * 0.5, 2, dt);
      this.heading += this.yawRate * dt;
      this.stepTricks(dt, input, thr, brk);
      this.trackSpeed = damp(this.trackSpeed, thr * 30 - brk * this.trackSpeed, thr ? 2 : 3, dt);
      this.slip = damp(this.slip, 0, 4, dt);
      this.accF = damp(this.accF, 0, 6, dt);
      this.accL = damp(this.accL, 0, 6, dt);
      // ohne Trick folgt die Nase langsam der Flugbahn (Schwerpunkt vor der Raupe)
      const sp = v.length();
      if (sp > 2) {
        const tn = this._v.b.set(0, 1, 0).addScaledVector(this._v.a.copy(v).divideScalar(sp), -v.y / sp);
        if (tn.lengthSq() > 1e-4) this.up.lerp(tn.normalize(), 1 - Math.exp(-1.6 * dt)).normalize();
      }
    }
    // Drehzahl: Leerlauf + Tempo + Gas (frei drehend in der Luft)
    const rpmT = this.grounded
      ? 0.16 + 0.62 * clamp(Math.abs(this.trackSpeed) / SLED.vmax, 0, 1) + thr * 0.22
      : 0.16 + thr * 0.84;
    this.rpm = damp(this.rpm, clamp(rpmT, 0, 1), thr ? 5 : 3, dt);

    // ---------- bewegen und Boden finden ----------
    this.pos.addScaledVector(v, dt);
    const h = this.groundY(this.pos.x, this.pos.z);
    if (this.grounded) {
      // Ballistisch wäre man noch 0,5·g·dt² tiefer; liegt der Boden tiefer, hebt man ab (Kuppe, Schanzenkante)
      const drop = 0.5 * G * this.n.y * dt * dt + 0.004;
      if (this.pos.y - h > drop) {
        this.grounded = false;
        this.airTime = 0;
        this.resetAir();
        this.up.copy(this.n);
        this.events.push({ type: 'takeoff', impact: v.y, jumped: false });
      } else {
        this.pos.y = h;
        this.computeNormal(this.n);
      }
    } else if (this.pos.y <= h) {
      this.pos.y = h;
      this.land();
    }
    // Ausrichtung: am Boden der Kontaktebene folgen, in der Luft langsam der Flugbahn
    if (this.grounded) this.up.lerp(this.n, 1 - Math.exp(-14 * dt)).normalize();
    this.collide(opts);
    this.bounds();
  }

  // Tricks in der Luft: Pfeil hoch/runter = Front-/Backflip (Salto, Looping), links/rechts = Drehung,
  // E = Grab-Trick (Pose wählt der Controller). Gas hebt die Nase leicht (Kreiselwirkung der Raupe), Bremse senkt sie.
  // Wie bei Ski/Brett: ohne Taste dreht man langsam aus, kurz vor einer sauberen Lage hilft der Körper nach.
  stepTricks(dt, input, thr, brk) {
    const a = this.air;
    const big = this.airTime > 0.12;
    const flip = this.wreck > 0 ? 0 : clamp(input.flip || 0, -1, 1);
    const spin = this.wreck > 0 ? 0 : clamp(input.spin || 0, -1, 1);
    if (flip && big) a.pitchVel = damp(a.pitchVel, flip * SLED.flipRate, 4, dt);
    else {
      a.pitchVel = damp(a.pitchVel, 0, 3, dt);
      const step = Math.PI * 2, off = Math.round(a.pitch / step) * step - a.pitch;
      if (Math.abs(off) < 0.5 && Math.abs(a.pitchVel) < 2.2) a.pitchVel += off * 8 * dt;
      a.pitchVel += (brk - thr) * 1.3 * dt;
    }
    if (spin && big) a.spinVel = damp(a.spinVel, spin * SLED.spinRate, 5, dt);
    else {
      a.spinVel = damp(a.spinVel, 0, 3.5, dt);
      const step = Math.PI, off = Math.round(a.spin / step) * step - a.spin;
      if (Math.abs(off) < 0.45 && Math.abs(a.spinVel) < 2.2) a.spinVel += off * 8 * dt;
    }
    a.grabbing = !!input.grab && big && this.wreck <= 0;
    if (a.grabbing) a.grab += dt;
    a.pitch += a.pitchVel * dt;
    a.spin += a.spinVel * dt;
  }

  // Landung bewerten: Neigung zum Hang, Ausrichtung zur Fahrtrichtung, Aufprall. Die lange Federung verträgt mehr als Beine.
  land() {
    const v = this.vel, a = this.air;
    const q = this.orientation(this._q || (this._q = new THREE.Quaternion()));
    const n = this.computeNormal(this.n);
    const bodyUp = this._v.a.set(0, 1, 0).applyQuaternion(q);
    const bodyF = this._v.b.set(0, 0, 1).applyQuaternion(q);
    const tilt = Math.acos(clamp(bodyUp.dot(n), -1, 1));
    const into = -v.dot(n);
    const vt = this._v.c.copy(v).addScaledVector(n, -v.dot(n));
    bodyF.addScaledVector(n, -bodyF.dot(n));
    let yawDiff = 0;
    if (vt.lengthSq() > 1 && bodyF.lengthSq() > 1e-4) yawDiff = vt.angleTo(bodyF);
    const sw = yawDiff > Math.PI / 2;
    const eff = sw ? Math.PI - yawDiff : yawDiff;
    const wasAir = this.airTime;
    const small = wasAir < 0.35;
    let quality;
    // kleine Hüpfer (Bodenwellen) verzeihen viel, nur auf dem Dach gelandet ist ein Sturz
    if (small) quality = tilt < 50 * DEG && eff < 60 * DEG && into < 24 ? 'clean' : tilt < 75 * DEG && into < 30 ? 'sketchy' : 'crash';
    else if (tilt < 18 * DEG && eff < 15 * DEG && into < 16) quality = 'perfect';
    else if (tilt < 38 * DEG && eff < 32 * DEG && into < 22) quality = 'clean';
    else if (tilt < 58 * DEG && eff < 52 * DEG && into < 30) quality = 'sketchy';
    else quality = 'crash';
    if (a.grabbing && !small) quality = quality === 'perfect' ? 'clean' : quality === 'clean' ? 'sketchy' : quality;
    if (quality === 'crash' && this.god) quality = 'sketchy';
    if (this.wreck > 0) quality = small ? 'clean' : quality; // liegt schon: kein zweiter Sturz
    if (into > 0) v.addScaledVector(n, into);
    // Ausrichtung übernehmen: Drehung um die Hochachse wird zur neuen Fahrtrichtung, Salto-Rest federt aus
    this.heading += a.spin;
    const pitchRest = wrap(a.pitch);
    const reason = into >= 30 ? 'Zu harte Landung' : tilt >= 58 * DEG ? 'Auf dem Dach gelandet' : 'Quer gelandet';
    this.grounded = true;
    this.up.copy(n);
    if (quality === 'crash') {
      this.wreck = 1.9;
      this.wreckSide = Math.sign(wrap(a.spin) || Math.random() - 0.5) || 1;
      v.multiplyScalar(0.45);
      this.revert = 0;
    } else {
      if (sw && vt.lengthSq() > 1) this.revert = wrap(Math.PI) * (wrap(a.spin) >= 0 ? 1 : -1);
      const loss = quality === 'sketchy' ? 0.82 : 1 - clamp((into - 8) / 50, 0, 0.12);
      v.multiplyScalar(loss);
      this.susp.vp += clamp(pitchRest, -0.6, 0.6) * 3;
    }
    if (wasAir > 0.12 || into > 2) {
      this.susp.vy -= Math.min(into, 30) * 0.09;
      this.lastLanding = { quality, impact: into, air: wasAir, small, switch: sw && !small, grab: a.grab, reason, flips: a.pitch, spins: a.spin };
      this.events.push({ type: 'land', impact: into, air: wasAir, quality, small, switch: sw && !small, grab: a.grab, reason });
    }
    this.resetAir();
    this.airTime = 0;
  }

  // Kollision: Fahrzeug als Kapsel (Kufen bis Heck) gegen Bäume, Felsen, Hütten
  collide() {
    const w = this.world, p = this.pos, v = this.vel;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const list = w.colliders.query(p.x, p.z, 3, this.colBuf);
    if (w.dynamic) for (const d of w.dynamic) if (d.active !== false) list.push(d);
    const ground = w.gridHeight ? w.gridHeight(p.x, p.z) : p.y;
    for (const c of list) {
      if (c.type === 'rail' || c.type === 'post' || c.soft || c.dome) continue;
      if (p.y - ground > (c.h ?? 3)) continue;
      // nächster Punkt auf der Fahrzeug-Längsachse
      const dx = c.x - p.x, dz = c.z - p.z;
      const t = clamp(dx * fx + dz * fz, SLED.rear - 0.2, SLED.front + 0.5);
      const qx = p.x + fx * t, qz = p.z + fz * t;
      const ex = qx - c.x, ez = qz - c.z;
      const r = (c.r || 0.5) + SLED.radius;
      const d2 = ex * ex + ez * ez;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = ex / d, nz = ez / d;
      p.x += nx * (r - d);
      p.z += nz * (r - d);
      const into = -(v.x * nx + v.z * nz);
      if (into > 0) {
        v.x += nx * into * 1.3;
        v.z += nz * into * 1.3;
        v.multiplyScalar(0.85);
        if (into > 1.5) this.events.push({ type: 'hit', impact: into });
        this.susp.vr += (Math.random() - 0.5) * into * 0.1;
      }
    }
  }

  bounds() {
    const w = this.world, p = this.pos;
    if (!w.inBounds || w.inBounds(p.x, p.z, 25)) { this.lastSafe.copy(p); return; }
    p.x = this.lastSafe.x; p.z = this.lastSafe.z;
    this.vel.x *= -0.3; this.vel.z *= -0.3;
    this.events.push({ type: 'hit', impact: 3 });
  }

  // Federung des Aufbaus (nur Optik): Einfedern bei Landungen, Nicken beim Gasgeben/Bremsen, Wanken in Kurven
  animateSuspension(dt, input) {
    const s = this.susp;
    const rough = this.grounded ? (this.surf.rough || 0) * Math.min(1, this.speed / 10) : 0;
    const bump = rough * (Math.random() - 0.5) * 0.9;
    s.vy += ((0 - s.y) * 190 - s.vy * 15 + bump * 12) * dt;
    s.y = clamp(s.y + s.vy * dt, -0.13, 0.07);
    const pT = this.grounded ? clamp(-this.accF * 0.012, -0.1, 0.12) : 0;
    s.vp += ((pT - s.pitch) * 120 - s.vp * 13) * dt;
    s.pitch = clamp(s.pitch + s.vp * dt, -0.18, 0.18);
    const rT = this.grounded ? clamp(this.accL * 0.011, -0.12, 0.12) : 0;
    s.vr += ((rT - s.roll) * 110 - s.vr * 12 + rough * (Math.random() - 0.5) * 6) * dt;
    s.roll = clamp(s.roll + s.vr * dt, -0.16, 0.16);
  }

  // Ausrichtung des Fahrzeugs als Quaternion (Fahrzeug-Rahmen: links = +x, oben = +y, vorne = +z)
  orientation(out) {
    const up = this.up;
    const fwd = this._v.a.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const left = this._v.b.crossVectors(up, fwd).normalize();
    const m = this._m || (this._m = new THREE.Matrix4());
    out.setFromRotationMatrix(m.makeBasis(left, up, fwd));
    const a = this.air;
    const tq = this._tq || (this._tq = new THREE.Quaternion());
    // Drehung um die Hochachse (Welt) und Salto um die eigene Querachse
    if (a.spin) out.premultiply(tq.setFromAxisAngle(up, a.spin));
    if (a.pitch) out.multiply(tq.setFromAxisAngle(XAX, a.pitch));
    if (this.wreckRoll) out.multiply(tq.setFromAxisAngle(this._v.c.set(0, 0, 1), this.wreckRoll));
    return out;
  }
}
