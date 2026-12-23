// Bergrettung (Owner-Ausrüstung): Schneemobil als dritte Ausrüstung neben Ski und Snowboard (look.equip = 'sled').
// Freigabe NUR über den Server: POST /api/owner/rescue antwortet nur dem angemeldeten Owner-Konto (sonst 404).
// Der Anzeigename allein reicht nie. Fahrten mit dem Schlitten gelten als Admin-Fahrt (race.cheated + race.vehicle)
// und kommen in keine Bestenliste, keine Sponsor-Ziele, keine Herausforderungen (der Server lehnt sie zusätzlich ab).
// Ist im Inventar „Bergrettung“ gewählt, startet jede Fahrt auf dem Schlitten. F wechselt während der Fahrt
// zwischen Schlitten und Ski/Brett, H Signal, L Licht. Tricks wie mit Ski/Brett: Pfeile = Saltos/Drehungen,
// E = Grab-Trick (E allein Superman, E + S No-Hander, E + A/D Can-Can). Touch: eigene Knöpfe links.

import * as THREE from 'three';
import { account } from '../core/account.js';
import { SledPhysics, SLED_GRABS, sledGrabStyle } from './sled-physics.js';
import { SledAudio } from './sled-audio.js';
import { gearKind } from '../player/gear.js';

const TMP = { v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion() };
const damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);
const ACTIVE_MODES = new Set(['countdown', 'play', 'finished', 'paused']);

export class RescueController {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.verifiedFor = null; // Token, für das der Server die Freigabe bestätigt hat
    this.denied = false; // Server hat abgelehnt (kein Owner)
    this.verifying = null;
    this.verifyTimer = 0;
    this.model = null;
    this.phys = null;
    this.audio = null;
    this.lights = false;
    this.siren = false;
    this.beacon = true;
    this.manualOff = false; // in dieser Fahrt per F auf Ski/Brett gewechselt
    this.manualOn = false; // in dieser Fahrt per F auf den Schlitten gewechselt (obwohl Ski/Brett gewählt)
    this.raceRef = null;
    this.entering = false;
    this.lastSync = new THREE.Vector3();
    this.sprayAcc = 0;
    this.trackLast = null;
    this.takeoffPos = new THREE.Vector3();
    this.grabStyle = null;
    this.pose = { superman: 0, nohander: 0, cancan: 0, tuck: 0, air: 0, wreck: 0, side: 1 };
    this.preview = false;
    if (typeof addEventListener === 'function') addEventListener('keydown', (e) => this.onKey(e));
  }

  // ---------- Freigabe ----------
  get ownerClient() {
    return !!(account.isOwner && account.online && account.current?.token);
  }

  get verified() {
    return !!this.verifiedFor && this.verifiedFor === account.current?.token && this.ownerClient;
  }

  // Schlitten als Ausrüstung gewählt?
  get equipped() {
    return this.game.look?.equip === 'sled';
  }

  async verify(silent = false) {
    if (this.verified) return true;
    if (!this.ownerClient) return false;
    if (this.verifying) return this.verifying;
    this.verifying = (async () => {
      try {
        const r = await account.api('/api/owner/rescue', {});
        if (r && r.owner === true && r.vehicle === 'rescue') {
          this.verifiedFor = account.current.token;
          this.denied = false;
          this.plate = r.plate;
          this.syncTouch();
          if (this.game.ui?.current === 'inventory') this.game.ui.renderInventory?.();
          return true;
        }
      } catch (e) {
        if (e.status === 404 || e.status === 401 || e.status === 403) this.denied = true;
        if (!silent) this.game.ui.toast('Bergrettung nicht verfügbar', e.status === 404 ? 'Nur für den Owner' : 'Server nicht erreichbar', 2);
      }
      return false;
    })();
    try { return await this.verifying; } finally { this.verifying = null; }
  }

  // ---------- Eingaben ----------
  onKey(e) {
    if (e.repeat || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
    if (!this.ownerClient) return; // für alle anderen passiert nichts
    if (e.code === 'KeyF') this.toggle();
    else if (e.code === 'KeyH' && this.active) this.toggleSiren();
    else if (e.code === 'KeyL' && this.active) this.toggleLights();
  }

  toggleSiren() {
    this.siren = !this.siren;
    this.audio?.setSiren(this.siren);
    this.game.ui.toast(this.siren ? 'Signal an' : 'Signal aus', '', 0.9);
    this.syncTouch();
  }

  toggleLights() {
    this.lights = !this.lights;
    this.game.ui.toast(this.lights ? 'Scheinwerfer an' : 'Scheinwerfer aus', '', 0.9);
    this.syncTouch();
  }

  // Ausrüstung wählen (Inventar / Owner-Panel). Der Server muss bestätigen.
  async equip() {
    if (!(await this.verify())) return false;
    const l = this.game.look;
    if (l.equip !== 'sled') this.game.setLook({ equip: 'sled', equipBase: l.equip === 'board' ? 'board' : 'ski' });
    return true;
  }

  // Owner-Panel / Y-Menü „Bergrettung rufen“: Ausrüstung setzen und (aus dem Menü) eine Fahrt starten
  async call() {
    const g = this.game;
    if (!(await this.equip())) return;
    if (g.mode === 'menu' || g.mode === 'rider' || g.mode === 'finished') { this.manualOff = false; g.startRun(g.modeId); }
    else if (!this.active) { this.manualOff = false; this.enter(); }
  }

  // F / Touch-Knopf: während der Fahrt zwischen Schlitten und Ski/Brett wechseln; im Menü wie „rufen“
  async toggle() {
    const g = this.game;
    if (!this.ownerClient || this.entering) return;
    if (this.active) {
      this.exit();
      this.manualOff = true;
      this.manualOn = false;
      return;
    }
    if (!(await this.verify())) return;
    if (g.race && ACTIVE_MODES.has(g.mode)) {
      this.manualOff = false;
      this.manualOn = !this.equipped;
      return this.enter();
    }
    return this.call();
  }

  // ---------- Ein-/Aussteigen ----------
  ensureModel() {
    const g = this.game;
    if (this.model) return Promise.resolve(this.model);
    if (!this.modelLoad) {
      this.modelLoad = import('./rescue-sled.js').then(({ RescueSledModel }) => {
        this.model = new RescueSledModel({ envMap: g.model?.constructor?.envMap ?? null, shadows: !!g.quality?.shadows });
        this.model.group.visible = false;
        return this.model;
      });
    }
    return this.modelLoad;
  }

  async enter() {
    const g = this.game;
    if (!this.verified || !g.race || this.active || this.entering) return;
    this.entering = true;
    let model;
    try { model = await this.ensureModel(); } finally { this.entering = false; }
    if (!ACTIVE_MODES.has(g.mode) || !g.race || this.active || g.skier.state === 'crash') return;
    this.stopPreview();
    model.group.scale.setScalar(1);
    if (model.group.parent !== g.scene) g.scene.add(model.group);
    if (!this.phys || this.phys.world !== g.world) this.phys = new SledPhysics(g.world);
    if (!this.audio) this.audio = new SledAudio(g.audio);
    if (!this.tracks || this.tracks.world !== g.world) this.makeTracks();
    const sk = g.skier;
    const sp = Math.max(0, sk.vel.dot(TMP.v.set(Math.sin(sk.heading), 0, Math.cos(sk.heading))));
    this.phys.placeAt(sk.pos.x, sk.pos.z, sk.heading, sp);
    if (g.mode === 'play' && sk.state === 'ready') sk.state = 'ride';
    sk.tricks.inAir = false;
    sk.grind = null;
    sk.boosting = false;
    this.active = true;
    model.group.visible = true;
    // Admin-Fahrt: nie gewertet
    g.race.cheated = true;
    g.race.vehicle = true;
    // Kamera weiter weg und etwas höher
    g.chase.distance = 7.6 * (g.settings.cameraDistance || 1);
    g.chase.height = 2.8;
    g.audio.silenceRide();
    g.ui.setAir?.(false);
    this.attachGear(true);
    this.sync(0.016, true);
    g.chase.snap(sk);
    this.syncTouch();
    const tip = g.touchEnabled() ? 'Knöpfe links: Wechseln · Signal · Licht' : 'F wechseln · H Signal · L Licht · Pfeile Saltos · E Grab';
    g.ui.toast('Bergrettung im Einsatz', `${tip} · Fahrt wird nicht gewertet`, 2.6);
  }

  exit(silent = false) {
    const g = this.game;
    if (!this.active) return;
    this.active = false;
    const sk = g.skier;
    const p = this.phys;
    this.audio?.silence();
    g.applyCamDistance();
    this.attachGear(false);
    if (sk.state !== 'crash') {
      // Fahrer steht dort, wo der Schlitten war, und fährt mit dem Tempo weiter
      const keep = sk.state;
      sk.placeAt(p.pos.x, p.pos.z, p.heading, Math.max(0, p.vf));
      sk.state = g.mode === 'finished' ? 'finished' : g.mode === 'countdown' ? keep : 'ride';
      g.chase.snap(sk);
    }
    sk.tricks.inAir = false;
    sk.model.setSkisVisible(true);
    if (this.model) this.model.group.visible = false;
    this.siren = false;
    this.audio?.setSiren(false);
    this.syncTouch();
    if (!silent) g.ui.toast(gearKind(g.look) === 'board' ? 'Aufs Brett gewechselt' : 'Auf Ski gewechselt', g.touchEnabled() ? 'Schlitten-Knopf: zurück auf den Schlitten' : 'F: zurück auf den Schlitten', 1.4);
  }

  // Schlitten verschwindet (z. B. neue Strecke geladen)
  remove() {
    if (this.active) this.exit(true);
    if (this.model) this.model.group.removeFromParent();
    this.preview = false;
  }

  makeTracks() {
    // eigene Spuren: breite Raupenspur + zwei Kufenspuren, mit dem Ringpuffer der Skispuren
    const g = this.game;
    this.tracks = null;
    import('../game/skitracks.js').then(({ SkiTracks }) => {
      if (this.tracks) this.tracks.mesh.removeFromParent();
      this.tracks = new SkiTracks(g.scene, g.world);
    });
  }

  // Rettungsrucksack am Fahrer (nur auf dem Schlitten)
  attachGear(on) {
    const sm = this.game.skier.model;
    if (on) {
      if (!this.pack) this.pack = buildRescuePack(sm.constructor?.envMap ?? null);
      if (!sm.pack && this.pack.parent !== sm.torso) sm.torso.add(this.pack);
    } else if (this.pack) {
      this.pack.removeFromParent();
    }
  }

  // ---------- pro Frame ----------
  // immer aufgerufen (vor der Physik): Freigabe, Ausrüstung, Ton
  frame(dt) {
    const g = this.game;
    // Freigabe im Hintergrund holen (für Inventar und Auto-Start), nie öfter als alle 4 s
    this.verifyTimer -= dt;
    if (this.ownerClient && !this.verified && !this.denied && !this.verifying && this.verifyTimer <= 0) {
      this.verifyTimer = 4;
      this.verify(true);
    }
    if (!this.ownerClient && this.verifiedFor) { this.verifiedFor = null; this.syncTouch(); }
    // Ausrüstung ohne Owner-Konto (gefälschter Spielstand, anderes Konto): zurück auf Ski
    if (this.equipped && (this.denied || !account.isOwner)) g.setLook({ equip: gearKind(g.look) });
    // neue Fahrt: manuelle Wechsel zurücksetzen
    if (g.race !== this.raceRef) {
      this.raceRef = g.race;
      this.manualOff = false;
      if (this.active && !this.equipped && this.manualOn) this.exit(true);
      this.manualOn = false;
    }
    if (this.model && this.model.group.parent && this.model.group.parent !== g.scene) this.remove();
    if (this.active && (!ACTIVE_MODES.has(g.mode) || !g.race || !this.verified)) this.exit(true);
    // als Ausrüstung gewählt: jede Fahrt startet auf dem Schlitten (auch nach einem Sturz)
    if (!this.active && !this.entering && this.equipped && this.verified && !this.manualOff && g.race
      && (g.mode === 'countdown' || g.mode === 'play') && g.skier.state !== 'crash') this.enter();
    this.updatePreview(dt);
    if (this.audio) this.audio.update(dt, { rpm: this.phys?.rpm || 0, throttle: this.lastThr || 0, trackSpeed: this.phys?.trackSpeed || 0, grounded: !!this.phys?.grounded, active: this.active && (g.mode === 'play' || g.mode === 'finished' || g.mode === 'countdown') });
  }

  // Inventar: kleiner Schlitten dreht sich in der Vitrine statt der Ski
  updatePreview(dt) {
    const g = this.game;
    const want = g.mode === 'rider' && g.ui?.current === 'inventory' && this.equipped && this.verified && !!g.gearShow;
    if (!want) { this.stopPreview(); return; }
    if (!this.model) { this.ensureModel(); return; }
    const m = this.model, gs = g.gearShow;
    if (m.group.parent !== g.scene) g.scene.add(m.group);
    this.preview = true;
    gs.inner.visible = false;
    m.group.visible = true;
    m.group.scale.setScalar(0.33);
    m.group.position.copy(gs.pivot.position);
    m.group.position.y -= 0.28;
    // etwas näher zum Fahrer, damit er auch auf dem iPad ganz im Bild ist
    const rp = g.model?.root?.position;
    if (rp) { m.group.position.x += (rp.x - m.group.position.x) * 0.25; m.group.position.z += (rp.z - m.group.position.z) * 0.25; }
    m.group.rotation.set(0.12, gs.pivot.rotation.y, 0);
    this.prevT = (this.prevT || 0) + dt;
    m.update({ dt, steer: Math.sin(this.prevT * 0.8) * 0.6, trackSpeed: 2, bob: 0, pitch: 0, roll: 0, lights: true, beacon: true, brake: 0 });
  }

  stopPreview() {
    if (!this.preview) return;
    this.preview = false;
    if (this.game.gearShow) this.game.gearShow.inner.visible = true;
    if (this.model && !this.active) { this.model.group.visible = false; this.model.group.scale.setScalar(1); }
  }

  // Fahrphysik (statt skier.update); im Countdown steht der Schlitten mit gezogener Bremse
  update(dt, c) {
    const g = this.game, sk = g.skier, p = this.phys;
    if (sk.state === 'crash') { this.exit(true); return; }
    // Teleport von außen (Checkpoint, Admin-Teleport, Neustart): Schlitten mitnehmen
    if (sk.pos.distanceToSquared(this.lastSync) > 0.04) {
      p.placeAt(sk.pos.x, sk.pos.z, sk.heading, sk.speed);
      sk.tricks.inAir = false;
    }
    const hold = g.mode === 'countdown' || g.mode === 'finished';
    const input = hold
      ? { throttle: 0, brake: 1, steer: 0, flip: 0, spin: 0, grab: false, jumpPressed: false }
      : { throttle: c.throttle, brake: c.brake, steer: c.steer, flip: c.flip, spin: c.spin, grab: c.grab, jumpPressed: c.jumpPressed };
    c.jumpPressed = false;
    c.jumpReleased = false;
    this.lastThr = input.throttle;
    p.god = !!g.cheats?.god;
    p.update(dt, input);
    for (const e of p.events) {
      if (e.type === 'takeoff') this.onTakeoff(e);
      else if (e.type === 'land') this.onLand(e);
      else if (e.type === 'hit') {
        g.audio.hit?.();
        if (g.settings.cameraShake) g.chase.kick(Math.min(0.2, e.impact * 0.03));
      }
    }
    p.events.length = 0;
    // Tricks während des Sprungs (gleiche Anzeige wie bei Ski/Brett)
    if (!p.grounded && sk.tricks.inAir) {
      if (p.air.grabbing && !this.grabStyle) this.grabStyle = sledGrabStyle(input);
      const ground = g.world.surface(p.pos.x, p.pos.z);
      sk.tricks.update(dt, p.pos.y - ground, p.air.pitch, p.air.spin);
      sk.tricks.setDistance(Math.hypot(p.pos.x - this.takeoffPos.x, p.pos.z - this.takeoffPos.z));
    }
    this.sync(dt, false, input);
    this.emitSpray(dt, input);
    this.updateTracks();
  }

  onTakeoff(e) {
    const g = this.game, sk = g.skier, p = this.phys;
    sk.tricks.takeoffAt(p.pos.x, p.pos.y, p.pos.z);
    this.takeoffPos.copy(p.pos);
    this.grabStyle = null;
    if (e.jumped || e.impact > 2) g.audio.jump?.(!!e.jumped);
  }

  onLand(e) {
    const g = this.game, sk = g.skier;
    this.audio?.thump(e.impact);
    if (!sk.tricks.inAir) return;
    if (e.quality === 'crash') {
      sk.tricks.land('crash', sk.time);
      this.wreck(e.reason);
      return;
    }
    const grabName = this.grabStyle ? SLED_GRABS[this.grabStyle] : '';
    const result = sk.tricks.land(e.quality, sk.time, { switch: e.switch, grab: e.grab, grabName });
    if (result && e.switch && result.labels) result.labels = result.labels.map((l) => (l === 'Switch' ? 'Revert' : l));
    // gleiche Wertung/Anzeige wie Ski und Brett (Punkte, Kombo, Boost, bester Trick)
    sk.hooks.onLand?.({ quality: e.quality, impact: Math.min(e.impact, 20), result, airTime: e.air, small: e.small });
    this.grabStyle = null;
  }

  // Sturz mit dem Schlitten: kippt um, Kombo weg, richtet sich wieder auf (kein Aussteigen)
  wreck(reason) {
    const g = this.game, sk = g.skier;
    g.audio.crash?.();
    if (g.settings.cameraShake) g.chase.kick(0.18);
    this.burst(60);
    if (g.race) { g.race.crashes++; g.race.near?.clear(); }
    const lost = sk.tricks.lastLost || 0;
    g.ui.trick('Crash', lost > 0 ? `${reason} · Kombo verloren −${lost.toLocaleString('de-DE')}` : reason, 'bad', 2.2);
    sk.tricks.lastLost = 0;
    this.grabStyle = null;
  }

  // Skier-Zustand, Fahrer-Pose und Modell nachführen
  sync(dt, snap = false, input = { steer: 0, throttle: 0, brake: 0 }) {
    const g = this.game, sk = g.skier, p = this.phys, m = this.model;
    sk.pos.copy(p.pos);
    sk.vel.copy(p.vel);
    sk.heading = p.heading;
    sk.grounded = p.grounded || p.airTime < 0.15;
    if (sk.air) { sk.air.time = p.airTime; sk.air.pitch = p.air.pitch; sk.air.spin = p.air.spin; sk.air.grabbing = p.air.grabbing; }
    sk.boosting = false;
    sk.edge = 0; sk.skid = 0;
    this.lastSync.copy(sk.pos);
    // Fahrzeug
    const q = p.orientation(TMP.q);
    m.group.position.copy(p.pos);
    m.group.quaternion.copy(q);
    const st = p.wreck > 0 ? 0 : input.steer || 0;
    this.steerVis = snap ? st : damp(this.steerVis || 0, st, 10, dt);
    m.update({ dt, steer: this.steerVis, trackSpeed: p.trackSpeed, bob: p.susp.y, pitch: p.susp.pitch, roll: p.susp.roll, lights: this.lights, beacon: this.beacon, brake: input.brake > 0 });
    m.group.updateMatrixWorld(true);
    this.poseRider(dt, input);
  }

  // Fahrer sitzt: Skier-Modell im Sitzen, Hände am Lenker, lehnt sich in Kurven; eigene Posen für Tricks
  poseRider(dt, input) {
    const g = this.game, sk = g.skier, sm = sk.model, m = this.model, p = this.phys;
    sm.setSkisVisible(false);
    sm.flail = 0;
    const steer = this.steerVis || 0;
    sk.time += dt;
    sm.pose({ crouch: 0.2, tuck: 0, steer: 0, lean: 0, groundLean: 0, air: false, t: sk.time, dt, accF: p.accF * 0.5, accL: p.accL * 0.5, speed: p.speed, grounded: true, contact: null });
    // Trick-Posen weich überblenden
    const P = this.pose;
    const air = !p.grounded && p.airTime > 0.1;
    const gs = air && p.air.grabbing ? this.grabStyle : null;
    P.superman = damp(P.superman, gs === 'superman' ? 1 : 0, 9, dt);
    P.nohander = damp(P.nohander, gs === 'nohander' ? 1 : 0, 9, dt);
    P.cancan = damp(P.cancan, gs === 'cancan' ? 1 : 0, 9, dt);
    if (gs === 'cancan') P.side = (input.steer || 0) >= 0 ? -1 : 1;
    P.tuck = damp(P.tuck, air && (Math.abs(p.air.pitchVel) > 1.2 || Math.abs(p.air.spinVel) > 1.2) && !gs ? 1 : 0, 7, dt);
    P.air = damp(P.air, air ? 1 : 0, 6, dt);
    P.wreck = damp(P.wreck, p.wreck > 0 ? 1 : 0, 8, dt);
    const S = P.superman, N = P.nohander, C = P.cancan, T = P.tuck;
    // Becken auf den Sitz (beim Superman hebt der Fahrer ab und streckt sich nach hinten)
    const PY = 0.62;
    const lift = S * 0.5 + P.air * 0.03 + N * 0.04;
    sm.pelvis.position.set(-steer * 0.05 * (1 - S), PY + lift, -S * 0.22);
    for (const leg of sm.legs) {
      const cc = C * (leg.side === P.side ? 1 : 0);
      leg.thigh.position.set(-steer * 0.05 + leg.side * 0.11, PY + lift, -S * 0.22);
      leg.thigh.rotation.set(-1.42 * (1 - S) + S * 1.5 + cc * 0.7 + T * -0.25, 0, leg.side * (0.16 + cc * 1.25 + S * 0.05));
      leg.shin.rotation.set(1.62 * (1 - S) + S * 0.15 - cc * 1.2 + T * 0.3, 0, 0);
    }
    const throttleLean = Math.max(0, input.throttle || 0) * 0.08 - (input.brake > 0 && p.grounded ? 0.08 : 0);
    const lean = (0.32 + throttleLean) * (1 - S) + S * 1.4 + T * 0.45 - N * 0.3 - P.wreck * 0.4;
    sm.torso.rotation.set(lean, -steer * 0.18 * (1 - S), steer * 0.22 * (1 - S) + C * P.side * -0.2);
    sm.head.rotation.set(-lean * 0.8 + S * 0.2, steer * 0.3 + C * P.side * 0.3, -steer * 0.15);
    for (const arm of sm.arms) {
      const s = arm.side;
      const free = Math.max(N, C * (s === P.side ? 1 : 0)); // Hand vom Lenker
      const reach = (1.12 + s * steer * 0.18) * (1 - S) + S * 2.55;
      arm.shoulder.rotation.set(-reach * (1 - free) - free * 0.5, 0, s * (0.34 * (1 - free) + free * 2.3));
      arm.elbow.rotation.set((-0.55 - s * steer * 0.1) * (1 - S) * (1 - free) - S * 0.05 - free * 0.15, 0, 0);
    }
    // Wurzel so setzen, dass das Becken auf dem Sitz liegt
    const seat = TMP.v.set(0, 0.86, -0.42);
    m.body.localToWorld(seat);
    const q = m.body.getWorldQuaternion(TMP.q);
    sm.root.quaternion.copy(q);
    const off = TMP.w.set(0, PY, 0).applyQuaternion(q);
    sm.root.position.copy(seat).sub(off);
  }

  emitSpray(dt) {
    const g = this.game, p = this.phys;
    if (!p.grounded) return;
    const powder = 1 - (p.surf.piste ?? 1);
    const rate = p.slip * 90 + powder * p.speed * 4 + p.slide * 30 + Math.max(0, p.speed - 15) * 1.5 + (p.wreck > 0 ? p.speed * 6 : 0);
    this.sprayAcc += rate * dt * (g.spray.density ?? 1);
    if (this.sprayAcc < 1) return;
    const n = Math.min(12, Math.floor(this.sprayAcc));
    this.sprayAcc -= n;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    for (const s of [1, -1]) {
      const pos = TMP.v.set(p.pos.x - fx * 1.55 + fz * 0.16 * s, p.pos.y + 0.12, p.pos.z - fz * 1.55 - fx * 0.16 * s);
      const v = TMP.w.set(-fx * (2 + p.slip * 9) + p.vel.x * 0.4, 1.6 + p.slip * 2.5, -fz * (2 + p.slip * 9) + p.vel.z * 0.4);
      g.spray.emit(pos, v, Math.ceil(n / 2), 1.4 + p.slip, 0.42, 0.9);
    }
  }

  burst(n) {
    const g = this.game, p = this.phys;
    const v = p.vel.clone().multiplyScalar(0.3);
    v.y = 2.4;
    g.spray.emit(p.pos.clone().setY(p.pos.y + 0.2), v, Math.round(n * (g.spray.density ?? 1)), 3, 0.5, 1.1);
  }

  // Raupen- und Kufenspur in den Ringpuffer der Skispuren schreiben
  updateTracks() {
    const tr = this.tracks, p = this.phys;
    if (!tr) return;
    const on = p.grounded && p.speed > 1 && p.wreck <= 0;
    if (!on) { this.trackLast = null; return; }
    const pos = p.pos;
    if (!tr.origin || Math.abs(pos.x - tr.origin.x) > 3000 || Math.abs(pos.z - tr.origin.z) > 3000) {
      tr.reset();
      tr.origin = { x: pos.x, z: pos.z };
      tr.mesh.position.set(pos.x, 0, pos.z);
    }
    const last = this.trackLast;
    if (last && Math.hypot(pos.x - last.x, pos.z - last.z) < 0.8) return;
    const hd = p.heading;
    const cur = { x: pos.x - Math.sin(hd) * 0.6, z: pos.z - Math.cos(hd) * 0.6, nx: Math.cos(hd), nz: -Math.sin(hd) };
    if (last && Math.hypot(cur.x - last.x, cur.z - last.z) < 5) {
      const s = this.game.world.surfaceAt(pos.x, pos.z, {});
      const a = Math.max(0.12, 0.75 * (1 - s.piste) + 0.3 * s.piste - 0.25 * (s.ice || 0));
      tr.quad(last, cur, 0, 0.44, a);
      tr.quad(last, cur, 0.5, 0.1, a * 0.8);
      tr.quad(last, cur, -0.5, 0.1, a * 0.8);
      tr.geo.attributes.position.needsUpdate = true;
      tr.geo.attributes.color.needsUpdate = true;
    }
    this.trackLast = cur;
  }

  // ---------- Touch-Knöpfe ----------
  ensureTouch() {
    if (this.pad || typeof document === 'undefined') return this.pad;
    const root = document.getElementById('touch');
    if (!root) return null;
    if (!document.getElementById('sledCss')) {
      const st = document.createElement('style');
      st.id = 'sledCss';
      st.textContent = `.sled-pad{position:absolute;left:calc(18px + var(--safe-l,0px));top:calc(166px + var(--safe-t,0px));display:flex;flex-direction:column;gap:10px;pointer-events:none}
.sled-pad button{pointer-events:auto;touch-action:none;width:64px;height:52px;border-radius:14px;background:rgba(9,14,21,.42);border:2px solid rgba(255,255,255,.5);color:#fff;font:700 12px/1.1 var(--head,sans-serif);letter-spacing:.02em}
.sled-pad button.on{background:rgba(31,107,255,.8);border-color:#fff}
.sled-pad button.down{transform:scale(.93)}
.sled-pad #btnSled{border-color:#ff8a1e;height:58px}
.sled-pad [hidden]{display:none}`;
      document.head.appendChild(st);
    }
    const pad = document.createElement('div');
    pad.className = 'sled-pad';
    pad.innerHTML = '<button id="btnSled" aria-label="Bergrettung">Berg-<br>rettung</button><button id="btnSiren" aria-label="Signal">Signal</button><button id="btnLights" aria-label="Licht">Licht</button>';
    root.appendChild(pad);
    const bind = (id, fn) => {
      const b = pad.querySelector(id);
      b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); fn(); }, { passive: false });
      b.addEventListener('touchend', (e) => { e.preventDefault(); b.classList.remove('down'); }, { passive: false });
      b.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    };
    bind('#btnSled', () => this.toggle());
    bind('#btnSiren', () => this.active && this.toggleSiren());
    bind('#btnLights', () => this.active && this.toggleLights());
    this.pad = pad;
    return pad;
  }

  syncTouch() {
    if (!this.verified && !this.pad) return;
    const pad = this.ensureTouch();
    if (!pad) return;
    pad.hidden = !this.verified;
    const b = pad.querySelector('#btnSled');
    b.innerHTML = this.active ? (gearKind(this.game.look) === 'board' ? 'Aufs<br>Brett' : 'Auf<br>Ski') : 'Berg-<br>rettung';
    b.classList.toggle('on', this.active);
    pad.querySelector('#btnSiren').hidden = !this.active;
    pad.querySelector('#btnLights').hidden = !this.active;
    pad.querySelector('#btnSiren').classList.toggle('on', this.siren);
    pad.querySelector('#btnLights').classList.toggle('on', this.lights);
  }
}

// Rettungsrucksack: rot mit Reflexstreifen, Deckeltasche, Schaufelstiel (eigenes Design)
function buildRescuePack(envMap) {
  const g = new THREE.Group();
  g.name = 'rescue-pack';
  const red = new THREE.MeshStandardMaterial({ color: '#c8231b', roughness: 0.75, envMap, envMapIntensity: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.8, envMap, envMapIntensity: 0.4 });
  const refl = new THREE.MeshStandardMaterial({ color: '#dfe4ea', roughness: 0.3, metalness: 0.4, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.08 });
  const alu = new THREE.MeshStandardMaterial({ color: '#c3c9cf', roughness: 0.3, metalness: 0.9, envMap });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.2, 4, 12), red);
  body.scale.set(1.15, 1, 0.62);
  body.position.set(0, 0.3, -0.2);
  g.add(body);
  box(0.24, 0.09, 0.12, red, 0, 0.5, -0.2); // Deckel
  box(0.2, 0.012, 0.005, refl, 0, 0.38, -0.278); // Reflexstreifen
  box(0.2, 0.012, 0.005, refl, 0, 0.22, -0.278);
  box(0.16, 0.12, 0.05, dark, 0, 0.29, -0.28); // Fronttasche
  for (const s of [1, -1]) box(0.03, 0.34, 0.025, dark, s * 0.1, 0.32, -0.08); // Träger
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), alu); // Schaufelstiel
  handle.position.set(0.09, 0.4, -0.26);
  handle.rotation.z = -0.12;
  g.add(handle);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
