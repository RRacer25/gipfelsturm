// Gipfelsturm – Einstieg und Spielablauf (Menü, Countdown, Fahrt, Checkpoints, Ziel).

import * as THREE from 'three';
import { World } from './world/world.js';
import { EndlessWorld, EndlessView } from './world/endless.js';
import { TerrainRenderer } from './world/terrain.js';
import { Scenery } from './world/scenery.js';
import { SkierModel, upgradeLook } from './player/skier-model.js';
import { Skier } from './player/skier.js';
import { makeGearEnv } from './player/skins.js';
import { GearShowcase } from './player/gear.js';
import { ChaseCamera, MenuCamera, ShowcaseCamera } from './game/camera.js';
import { SnowSpray, Snowfall } from './game/particles.js';
import { AudioEngine } from './core/audio.js';
import { Input, TouchControls } from './core/input.js';
import { defaultSettings, resolveQuality, isTouchDevice } from './core/settings.js';
import { store, LocalLeaderboard } from './core/storage.js';
import { account } from './core/account.js';
import { TRACKS, trackById } from './tracks/index.js';
import { UI, fmtTime, BOARD_KEY } from './ui/ui.js';
import { Pickups } from './game/pickups.js';
import { SkiTracks } from './game/skitracks.js';
import { LiveTrack } from './game/live.js';
import { Avalanche } from './game/avalanche.js';
import { GhostRecorder, GhostPlayer } from './game/ghost.js';
import { Progress, MODES, MEDAL_LABEL } from './game/progress.js';
import { Sponsors } from './game/sponsors.js';
import { updateSponsorBanner } from './game/sponsor-banner.js';
import { prepareScene, perfFrame } from './core/perf.js';
import { AdminFx } from './game/admin-fx.js';
import { ShopRuntime } from './game/shop-runtime.js';
import { sanitizeLook } from './game/shop.js';
import { RescueController } from './vehicles/rescue.js';

const QUALITY_LABEL = { perfect: 'Perfect!', clean: 'Good', sketchy: 'Bad' };

class Game {
  constructor() {
    this.tracks = TRACKS;
    this.settings = { ...defaultSettings(), ...store.get('settings', {}) };
    this.look = sanitizeLook(upgradeLook(store.get('look', {}))); // Shop-Sachen, die man nicht besitzt, fallen weg
    this.shop = new ShopRuntime(this);
    this.playerName = account.current?.nick || store.get('name', '');
    this.board = new LocalLeaderboard();
    this.trackDef = trackById(store.get('track', TRACKS[0].id));
    this.mode = 'loading';
    this.audio = new AudioEngine();
    this.audio.setVolumes({ master: this.settings.master, music: this.settings.music, sfx: this.settings.sfx });
    this.input = new Input();
    this.clock = new THREE.Clock();
    this.fps = { frames: 0, t: 0, value: 0 };
    this.race = null;
    this.progress = new Progress();
    this.sponsors = new Sponsors(this.progress);
    this.modeId = store.get('mode', 'race');
    // bereits getragene Ausrüstung gilt als gekauft
    for (const [k, c] of Object.entries(this.look)) if (typeof c === 'string' && c[0] === '#') this.progress.grant(k, c);
    this.recorder = new GhostRecorder();
    this.nearBuf = [];
    // Admin-Werkzeuge (nur Owner, Taste Y). Fahrten mit aktiven Cheats kommen nicht in die Bestenlisten.
    this.cheats = { fly: false, god: false, speed: 1, gravity: 1, jump: 1, turn: 1, slowmo: false, infBoost: false, size: 1, freezeAva: false };
    // Spaß-Werkzeuge (Unsichtbar, Wetter, Feuerwerk, Fotomodus …): js/game/admin-fx.js
    this.adminFx = new AdminFx(this);
    // Owner-Fahrzeug Bergrettung (Taste F), Freigabe nur über den Server: js/vehicles/rescue.js
    this.rescue = new RescueController(this);
  }

  cheatsActive() {
    const c = this.cheats;
    return c.fly || c.god || c.speed !== 1 || c.gravity !== 1 || c.jump !== 1 || c.slowmo || c.infBoost || c.size !== 1 || c.freezeAva || !!this.adminFx?.cheating() || !!this.rescue?.active;
  }

  canAdmin() {
    // später auch für Moderatoren freischalten: account.current?.role === 'mod'
    return !!(account.isOwner && account.current);
  }

  openAdmin() {
    if (!this.canAdmin()) return;
    import('./ui/admin.js').then((m) => m.toggleAdmin(this));
  }

  cycleCamera() {
    if (!this.chase) return;
    const v = this.chase.cycle();
    this.updateSettings({ camView: v });
    if (this.mode === 'play' || this.mode === 'countdown' || this.mode === 'finished') this.ui.toast('Kamera', ChaseCamera.VIEWS[v], 1.2);
  }

  async init() {
    this.ui = new UI(this);
    this.setupRenderer();
    this.touch = new TouchControls(document.getElementById('touch'), this.input);
    this.input.on('respawn', () => this.action('checkpoint'));
    this.input.on('pause', () => {
      if (document.getElementById('admin')?.classList.contains('show')) return this.openAdmin();
      this.action(this.mode === 'paused' ? 'resume' : 'pause');
    });
    this.input.on('camera', () => this.cycleCamera());
    this.input.on('admin', () => this.openAdmin());
    // Ton erst nach einer Nutzeraktion erlaubt
    const unlock = () => {
      this.audio.unlock();
      if (this.mode === 'menu' || this.mode === 'rider') this.audio.setMusic(this.settings.menuMusic);
    };
    addEventListener('pointerdown', unlock);
    addEventListener('keydown', unlock);
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'play') this.action('pause');
    });
    await this.loadTrack(this.trackDef);
    this.syncSponsorGear();
    if (account.needsAuthPrompt()) this.ui.openAuth('login');
    else this.ui.show('menu');
    this.loop();
    // Durchsagen, Wartung, Verwarnungen (Server-Status regelmäßig abfragen)
    import('./ui/notices.js').then((m) => m.startNotices(this)).catch((e) => console.warn('Status', e));
  }

  setupRenderer() {
    const q = resolveQuality(this.settings);
    const canvas = document.getElementById('c');
    const r = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.type = q.shadowSize >= 2048 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer = r;
    SkierModel.envMap = makeGearEnv(r);
    this.camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.25, 6000);
    this.resize();
  }

  resize() {
    const q = resolveQuality(this.settings);
    const pr = Math.min(devicePixelRatio || 1, q.pixelRatio) * this.settings.resolution * (this.dynScale || 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    const h = innerHeight * pr;
    this.spray?.setViewport(h);
    this.shop?.resize(h);
    this.snowfall?.setViewport(h);
  }

  touchEnabled() {
    const t = this.settings.touchControls;
    return t === 'an' || (t === 'auto' && isTouchDevice());
  }

  // ---------- Laden ----------
  async loadTrack(def) {
    this.mode = 'loading';
    this.ui.show('loading');
    this.ui.setHud(false);
    this.trackDef = def;
    this.world = def.endless ? new EndlessWorld(def) : new World(def);
    await this.world.build((p, text) => this.ui.progress(p * 0.8, text));
    await this.buildView();
    this.mode = 'menu';
  }

  async buildView() {
    this.ui.progress(0.82, 'Wald wird gepflanzt');
    await frame();
    const q = resolveQuality(this.settings);
    this.quality = q;
    const scene = new THREE.Scene();
    this.scene = scene;
    if (this.world.endless) {
      // Endless: Kacheln werden beim Fahren erzeugt und wieder abgebaut
      this.terrain = new EndlessView(this.world, scene, q);
      this.scenery = this.terrain.scenery;
    } else {
      this.terrain = new TerrainRenderer(this.world, scene, q);
      // Kollisionen neu aufbauen (Bäume hängen von der Grafikstufe ab)
      this.world.colliders.map.clear();
      this.world.colliders.list.length = 0;
      this.reAddObstacles();
      this.scenery = new Scenery(this.world, scene, q);
      this.scenery.build();
    }
    this.ui.progress(0.9, 'Fahrer macht sich bereit');
    await frame();
    this.model = new SkierModel(this.look);
    this.model.castShadow = q.shadows;
    this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = q.shadows; });
    this.model.root.scale.setScalar(this.cheats.size);
    scene.add(this.model.root);
    this.gearShow = new GearShowcase(scene);
    this.skier = new Skier(this.world, this.model, this.skierHooks());
    this.skier.cheat = this.cheats;
    this.pickups = new Pickups(this.world, scene);
    this.live = new LiveTrack(this.world, scene);
    this.avalanche = new Avalanche(this.world, scene);
    this.ghost = new GhostPlayer(scene, this.look);
    this.skiTracks = new SkiTracks(scene, this.world);
    this.spray = new SnowSpray(scene, Math.round(900 * q.particles));
    this.shop.build(scene, q);
    this.spray.density = q.particles;
    this.snowfall = q.snowfall ? new Snowfall(scene, q.snowfall) : null;
    this.chase = new ChaseCamera(this.camera, this.world);
    this.chase.shakeEnabled = this.settings.cameraShake;
    this.chase.model = this.model;
    this.applyCamDistance();
    this.chase.setView(this.settings.camView || 0);
    this.menuCam = new MenuCamera(this.camera, this.world);
    this.showcase = new ShowcaseCamera(this.camera);
    this.placeAtStart();
    this.refreshSponsor();
    this.camera.far = (this.world.endless ? this.terrain.R : q.viewDist) * 1.05 + 5000;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.renderer.shadowMap.enabled = q.shadows;
    // Gelände um den Start vorab erzeugen
    const s = this.world.start;
    const camP = new THREE.Vector3(s.x, s.y, s.z);
    let n = 0;
    while (this.terrain.update(camP, 12) > 0) {
      n++;
      if (n % 4 === 0) { this.ui.progress(0.9 + Math.min(0.08, n * 0.002), 'Gelände wird gerendert'); await frame(); }
    }
    this.ui.buildProgress(this.world.checkpoints, this.world.endless ? 1 : this.world.finish.progress);
    prepareScene(this); // Leistung: Materialvarianten, Schatten-Tiefenmaterialien, automatische Qualität
    this.renderer.compile(scene, this.camera);
    this.ui.progress(1, 'Fertig');
    await frame();
  }

  reAddObstacles() {
    this.world.addObstacleColliders();
  }

  applyCamDistance() {
    const k = this.settings.cameraDistance;
    const size = this.cheats.size;
    this.chase.distance = 6.2 * k * Math.max(1, size * 0.8);
    this.chase.height = 2.3 * (0.6 + 0.4 * k) * Math.max(1, size * 0.8);
  }

  placeAtStart() {
    const s = this.world.start;
    this.skier.placeAt(s.x, s.z, Math.atan2(s.tx, s.tz), 0);
    this.skier.state = 'ready';
    this.skier.animate(0.016, this.input.controls);
  }

  // ---------- Bildschirme ----------
  onScreen(id) {
    if (id === 'menu' || id === 'tracks' || id === 'board' || id === 'auth' || id === 'account' || id === 'owner' || id === 'sponsors' || (id === 'settings' && this.mode !== 'paused')) {
      if (this.mode !== 'loading') this.mode = 'menu';
      this.ui.setHud(false);
      this.audio.setMusic(this.settings.menuMusic);
      this.audio.silenceRide();
    }
    this.gearShow?.setVisible(id === 'inventory');
    this.shop?.screen(id);
    if (id === 'menu' || id === 'rider' || id === 'inventory' || id === 'sponsors' || id === 'shop') this.syncSponsorGear();
    if (id === 'rider' || id === 'inventory' || id === 'shop') {
      this.mode = 'rider';
      this.placeAtStart();
    }
  }

  selectTrack(id) {
    const def = trackById(id);
    store.set('track', def.id);
    if (def.id === this.trackDef.id) return;
    this.loadTrack(def).then(() => this.ui.show('menu'));
  }

  setLook(l) {
    this.look = { ...this.look, ...l };
    store.set('look', this.look);
    this.model?.setLook(this.look);
  }

  setName(n) {
    if (account.current) return; // mit Konto ist der Kontoname der Fahrername
    this.playerName = n.trim().slice(0, 16);
    store.set('name', this.playerName);
  }

  // Boost-Anzeige und Touch-Knopf nur, wenn der Arcade-Boost eingeschaltet ist
  applyBoostUi() {
    const on = !!this.settings.boost;
    const a = document.getElementById('hudBoostWrap'), b = document.getElementById('btnBoost');
    if (a) a.style.display = on ? '' : 'none';
    if (b) b.style.display = on ? '' : 'none';
  }

  updateSettings(patch, live = false) {
    const before = { ...this.settings };
    Object.assign(this.settings, patch);
    if (!live) store.set('settings', this.settings);
    this.audio.setVolumes({ master: this.settings.master, music: this.settings.music, sfx: this.settings.sfx });
    if (this.chase) {
      this.chase.shakeEnabled = this.settings.cameraShake;
      this.applyCamDistance();
    }
    if (patch.resolution !== undefined) this.resize();
    this.applyBoostUi();
    const rebuild = (patch.quality && patch.quality !== before.quality) || (patch.snowfall !== undefined && patch.snowfall !== before.snowfall);
    if (rebuild && !live) {
      const back = this.ui.current;
      const wasPaused = this.mode === 'paused';
      const saved = wasPaused ? this.snapshotRun() : null;
      this.ui.show('loading');
      this.buildView().then(() => {
        this.resize();
        if (saved) { this.restoreRun(saved); this.mode = 'paused'; }
        this.ui.show(back);
      });
    }
  }

  snapshotRun() {
    return { race: this.race, pos: this.skier.pos.clone(), vel: this.skier.vel.clone(), heading: this.skier.heading, score: this.skier.tricks.score, ava: { s: this.avalanche.s, t: this.avalanche.t } };
  }

  restoreRun(s) {
    this.race = s.race;
    this.skier.placeAt(s.pos.x, s.pos.z, s.heading, s.vel.length());
    this.skier.state = 'ride';
    this.skier.tricks.score = s.score;
    this.avalanche.group.visible = s.race?.mode === 'avalanche';
    Object.assign(this.avalanche, s.ava);
    this.ghost.load(s.race?.mode === 'race' && this.settings.ghost ? this.progress.ghost(this.trackDef.id) : null);
    this.chase.snap(this.skier);
  }

  // ---------- Fahrt ----------
  startRun(mode = this.modeId) {
    this.modeId = MODES[mode] ? mode : 'race';
    if (this.trackDef.endless) this.modeId = 'endless';
    else if (this.modeId === 'endless') this.modeId = 'race';
    store.set('mode', this.modeId);
    this.audio.unlock();
    this.audio.setMusic(false);
    this.ui.show(null);
    this.ui.setHud(true, this.touchEnabled());
    this.ui.setTouchHints(this.touchEnabled());
    this.ui.clearTrick();
    this.ui.hideToast();
    this.ui.delta(null);
    this.spray.clear();
    this.skiTracks.reset();
    this.placeAtStart();
    this.skier.tricks.resetRun();
    this.pickups.reset();
    this.live.reset();
    const m = this.modeId;
    this.race = {
      mode: m, time: 0, cp: null, done: new Set(), crashes: 0, maxSpeed: 0, bestTrick: null,
      countdown: 3.2, lastLoc: null, offTimer: 0, crashTimer: 0, finished: false,
      boost: 0.35, near: new Map(), nearCool: 0, timeLeft: m === 'tricks' ? 90 : 0, bonusTime: 0, gates: 0,
      maxProgress: 0, cheated: this.cheatsActive(),
      dist: 0, vert: 0, jumps: 0, lastY: null,
    };
    this.applyBoostUi();
    this.skier.assist = (this.settings.steerAssist ?? 35) / 100;
    const ht = document.getElementById('hudTrack');
    if (ht) ht.style.visibility = m === 'endless' ? 'hidden' : '';
    this.avalanche.group.visible = m === 'avalanche';
    this.avalanche.reset(this.world.start.progress);
    this.recorder.reset();
    this.ghost.load(m === 'race' && this.settings.ghost ? this.progress.ghost(this.trackDef.id) : null);
    this.chase.snap(this.skier);
    this.mode = 'countdown';
    this.lastCount = null;
    if (!store.get('seenHelp2', false)) {
      const boost = !!this.settings.boost;
      const tip = this.touchEnabled()
        ? (boost ? 'Boost-Knopf halten, wenn die blaue Leiste gefüllt ist' : 'Lenkhilfe und Boost findest du in den Einstellungen')
        : (boost ? 'Halte W für Tempo · Shift zündet den Boost' : 'W = Hocke für Tempo · S bremsen · A/D lenken');
      this.ui.toast(MODES[m].name, tip, 4);
      store.set('seenHelp2', true);
    } else {
      this.ui.toast(MODES[m].name, MODES[m].desc, 3);
    }
  }

  action(a) {
    if (a === 'pause' && (this.mode === 'play' || this.mode === 'countdown')) {
      this.pausedFrom = this.mode;
      this.mode = 'paused';
      this.audio.silenceRide();
      this.ui.show('pause');
      this.ui.setHud(true, false);
    } else if (a === 'resume' && this.mode === 'paused') {
      this.ui.show(null);
      this.ui.setHud(true, this.touchEnabled());
      this.mode = this.pausedFrom || 'play';
      this.clock.getDelta();
    } else if (a === 'checkpoint') {
      if (this.mode === 'paused') this.action('resume');
      if (this.mode === 'play') {
        if (this.race.mode === 'avalanche') { if (this.skier.state === 'crash') this.respawnHere(); }
        else if (this.race.mode === 'endless') this.respawnEndless();
        else this.respawn();
      }
    } else if (a === 'restart') {
      this.startRun();
    } else if (a === 'quit' && this.race?.mode === 'endless' && !this.race.finished && this.mode !== 'finished') {
      // Endless hat kein Ziel: Beenden zeigt die Auswertung der Fahrt
      this.ui.show(null);
      this.ui.setHud(true, false);
      this.mode = 'play';
      this.finishRun('end');
    } else if (a === 'quit') {
      this.race = null;
      this.avalanche.group.visible = false;
      this.ghost.load(null);
      this.placeAtStart();
      this.ui.show('menu');
    }
  }

  respawn() {
    const r = this.race;
    const w = this.world;
    const cp = r.cp;
    const ref = cp || w.start;
    const p = ref.path || w.pathById.main;
    const s = cp ? cp.s + 3 : ref.s;
    const a = p.at(s, {});
    this.skier.placeAt(a.x, a.z, Math.atan2(a.tx, a.tz), cp ? 9 : 0);
    this.skier.state = 'ride';
    this.skier.tricks.combo = 0;
    r.lastLoc = w.locate(a.x, a.z);
    r.crashTimer = 0;
    r.offTimer = 0;
    r.near.clear();
    this.chase.snap(this.skier);
    this.spray.clear();
    this.ui.hideToast();
    this.ui.clearTrick();
  }

  // Endless: an einer freien Stelle in der Nähe wieder aufstehen
  respawnEndless() {
    const r = this.race;
    const sk = this.skier;
    const p = this.world.safeSpot(sk.pos.x, sk.pos.z);
    sk.placeAt(p.x, p.z, p.heading, 5);
    sk.state = 'ride';
    sk.tricks.combo = 0;
    r.crashTimer = 0;
    r.lastY = sk.pos.y;
    this.chase.snap(sk);
    this.ui.hideToast();
    this.ui.clearTrick();
  }

  // Lawinen-Modus: an Ort und Stelle wieder aufstehen (Checkpoints lägen hinter der Lawine)
  respawnHere() {
    const r = this.race;
    const w = this.world;
    const loc = w.locate(this.skier.pos.x, this.skier.pos.z) || r.lastLoc;
    const p = loc?.path || w.pathById.main;
    const s = Math.min(p.length - 2, (loc?.s ?? 0) + 2);
    const a = p.at(s, {});
    // freie Querposition suchen
    let lat = 0;
    for (const l of [0, -3, 3, -6, 6]) {
      if (!w.obstacles.some((o) => o.path === p && Math.abs(o.s - s) < 6 && Math.abs(o.lateral - l) < 2.5)) { lat = l; break; }
    }
    const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
    this.skier.placeAt(x, z, Math.atan2(a.tx, a.tz), 6);
    this.skier.state = 'ride';
    this.skier.tricks.combo = 0;
    r.lastLoc = w.locate(x, z);
    r.crashTimer = 0;
    r.offTimer = 0;
    r.near.clear();
    this.chase.snap(this.skier);
    this.ui.hideToast();
    this.ui.clearTrick();
  }

  addBoost(v) {
    if (!this.race) return;
    this.race.boost = Math.min(1, this.race.boost + v);
  }

  skierHooks() {
    return {
      onTakeoff: (jumped) => { this.audio.jump(jumped); },
      onLand: ({ quality, impact, result, small }) => {
        this.audio.land(impact, quality, 1 - (this.skier.surf?.piste ?? 1));
        if (this.settings.cameraShake) this.chase.kick(Math.min(0.12, impact * 0.006));
        if (!small || impact > 6) this.burstAtFeet(Math.min(40, 8 + impact * 2));
        if (result && this.mode === 'play') {
          const sub = `+${result.points.toLocaleString('de-DE')} · ${QUALITY_LABEL[quality] || ''}${result.mult > 1 ? ` · x${result.mult}` : ''}`;
          const label = [result.name, ...result.labels.filter((l) => l !== result.name)].join(' · ');
          this.ui.trick(label, sub, 'good');
          if (result.points >= 300) this.audio.trick(result.points);
          if (!small && (quality === 'perfect' || quality === 'clean')) this.race.jumps++;
          if (!this.race.bestTrick || result.points > this.race.bestTrick.points) this.race.bestTrick = { name: result.name, points: result.points };
          this.addBoost(Math.min(0.5, result.points / 2500));
        }
      },
      onGrindStart: () => { this.vibe = 0; },
      onGrindEnd: (res) => {
        if (res && this.mode === 'play') {
          this.ui.trick(res.name, `+${res.points.toLocaleString('de-DE')} · ${res.time.toFixed(1).replace('.', ',')} s${res.mult > 1 ? ` · x${res.mult}` : ''}`, 'good');
          this.audio.trick(res.points);
          this.addBoost(Math.min(0.4, res.points / 2000));
          if (!this.race.bestTrick || res.points > this.race.bestTrick.points) this.race.bestTrick = { name: res.name, points: res.points };
        }
      },
      onCrash: (reason) => {
        this.audio.crash();
        if (this.settings.cameraShake) this.chase.kick(0.15);
        this.burstAtFeet(50);
        if (this.race) { this.race.crashes++; this.race.near.clear(); }
        const ava = this.race?.mode === 'avalanche';
        const tip = ava ? 'Schnell wieder aufstehen …' : this.touchEnabled() ? 'Tippe ↶ für den letzten Checkpoint' : 'R drücken für den letzten Checkpoint';
        const lost = this.skier.tricks.lastLost;
        this.ui.trick('Crash', lost > 0 ? `${reason} · Kombo verloren −${lost.toLocaleString('de-DE')}` : reason, 'bad', 2.2);
        this.skier.tricks.lastLost = 0;
        this.ui.toast('Gestürzt', tip, 3.2);
      },
      onHit: () => this.audio.hit(),
    };
  }

  burstAtFeet(n) {
    const p = this.skier.pos;
    const v = this.skier.vel.clone().multiplyScalar(0.25);
    v.y += 1.5;
    this.spray.emit(p, v, n, 4, 0.5, 1.1);
  }

  // ---------- Hauptschleife ----------
  loop() {
    const tick = () => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      try {
        this.frame(dt);
      } catch (e) {
        console.error(e);
      }
    };
    requestAnimationFrame(tick);
  }

  frame(realDt) {
    if (this.mode === 'loading') return;
    // Zeitlupe (Admin) verlangsamt die Spielwelt, nicht die Bildrate
    const dt = this.cheats.slowmo && (this.mode === 'play' || this.mode === 'finished') ? realDt * (this.adminFx?.timeScale() ?? 0.35) : realDt;
    const c = this.input.poll();
    const sk = this.skier;
    this.rescue.frame(dt);
    const sled = this.rescue.active;
    this.fps.frames++;
    this.fps.t += realDt;
    if (this.fps.t >= 0.5) {
      this.fps.value = Math.round(this.fps.frames / this.fps.t);
      this.fps.frames = 0;
      this.fps.t = 0;
      this.adaptResolution();
    }

    // Brille in Menü und Vorschau auf der Stirn, damit das Gesicht zu sehen ist
    this.model.relaxed = this.mode === 'menu' || this.mode === 'rider';
    if (this.mode === 'menu') {
      this.menuCam.update(dt);
      sk.animate(dt, NO_INPUT);
    } else if (this.mode === 'rider') {
      sk.animate(dt, NO_INPUT);
      if (this.shop.rider(dt)) { /* Shop: Vorschau-Kamera */ } else if (this.ui.current === 'inventory') this.gearShow.update(dt, this.camera, this.model.root, this.look, SkierModel.envMap);
      else this.showcase.update(dt, sk.pos);
    } else if (this.mode === 'countdown') {
      this.race.countdown -= dt;
      const n = Math.ceil(this.race.countdown - 0.2);
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) { this.ui.countdown(String(n)); this.audio.countdown(false); }
        else { this.ui.countdown('LOS!'); this.audio.countdown(true); }
      }
      if (this.rescue.active) this.rescue.update(dt, c); // Bergrettung: steht mit Bremse am Start
      else sk.update(dt, c);
      this.live.update(dt, null, null);
      if (this.race.countdown <= 0.2) {
        this.mode = 'play';
        sk.state = 'ride';
        setTimeout(() => this.ui.countdown(''), 700);
      }
      this.chase.update(dt, sk);
    } else if ((this.mode === 'play' || this.mode === 'finished') && !this.cheats.freeze) {
      if (this.mode === 'play' && !sled) this.updateBoost(dt, c);
      else sk.boosting = false;
      if (sled) this.rescue.update(dt, c);
      else sk.update(dt, c);
      if (this.mode === 'play') this.updateRace(dt);
      else if (this.race?.mode === 'avalanche') this.avalanche.update(dt, this.race.lastLoc?.progress ?? 0);
      this.live.update(dt, sk, this.race?.lastLoc);
      this.chase.boostFov += ((sk.boosting ? 5 : 0) - this.chase.boostFov) * Math.min(1, dt * 4);
      this.chase.update(dt, sk);
      if (!this.rescue.active) {
        this.emitSpray(dt, c);
        this.skiTracks.update(sk);
        this.shop.ride(dt, sk);
      }
      if (sk.boosting) this.emitBoost(dt);
    } else if (this.mode === 'paused') {
      // nichts bewegen
    }

    // Welt aktualisieren
    const cam = this.camera.position;
    this.terrainTimer = (this.terrainTimer || 0) - dt;
    if (this.terrainTimer <= 0) {
      this.terrain.update(cam, 2);
      this.terrainTimer = 0.2;
    }
    if (this.mode !== 'paused') {
      this.scenery.update(dt, cam, this.mode === 'play' || this.mode === 'finished' || this.mode === 'countdown' ? sk.pos : cam);
      this.spray.update(dt);
      this.shop.update(dt);
      this.snowfall?.update(dt, cam);
    }
    const riding = this.mode === 'play' || this.mode === 'finished';
    if (riding && !this.rescue.active) {
      this.audio.ride({ speed: sk.speed, contact: sk.grounded && sk.state !== 'crash' && !sk.grind ? 1 : 0, skid: sk.skid || 0, active: true, powder: 1 - (sk.surf?.piste ?? 1), ice: sk.surf?.ice || 0, edge: sk.edge || 0, air: !sk.grounded && sk.state === 'ride' && !sk.grind });
    }
    if (this.race && (riding || this.mode === 'countdown')) {
      const r = this.race;
      const loc = r.lastLoc;
      const total = this.world.finish.progress;
      // Geist
      this.ghost.update(r.time, this.mode !== 'countdown');
      let ghostP = null;
      if (this.ghost.active && this.ghost.model.root.visible) {
        const gp = this.ghost.model.root.position;
        const gl = this.world.locate(gp.x, gp.z);
        if (gl) ghostP = gl.progress / total;
      }
      // Modus-Anzeige
      let modeText = '', modeWarn = false, avaP = null;
      if (r.mode === 'tricks') {
        const tl = Math.max(0, r.timeLeft);
        modeText = `${Math.floor(tl / 60)}:${String(Math.floor(tl % 60)).padStart(2, '0')}<small>TRICK-ATTACKE</small>`;
        modeWarn = tl < 10;
      } else if (r.mode === 'endless') {
        modeText = `${(r.dist / 1000).toFixed(2).replace('.', ',')} km · ${Math.round(r.vert)} Hm<small>ENDLESS FREERIDE · ${r.jumps} SPRÜNGE</small>`;
      } else if (r.mode === 'avalanche') {
        const gap = r.gap ?? 85;
        modeText = `${Math.max(0, Math.round(gap))} m<small>VORSPRUNG VOR DER LAWINE</small>`;
        modeWarn = gap < 35;
        avaP = Math.max(0, this.avalanche.s) / total;
      }
      this.ui.hud({
        time: Math.max(0, r.time - r.bonusTime),
        cpText: r.mode === 'endless' ? 'Freie Fahrt' : r.cp ? `Checkpoint ${r.cp.index + 1}/${this.world.checkpoints.length}` : `Checkpoint 0/${this.world.checkpoints.length}`,
        progress: r.mode === 'endless' ? 0 : loc ? loc.progress / total : 0,
        score: sk.tricks.score,
        combo: sk.tricks.combo > 1 ? sk.tricks.multiplier() : 0,
        speed: sk.state === 'crash' ? 0 : sk.speed,
        fps: this.settings.showFps ? this.fps.value : 0,
        doneCps: r.done,
        coins: this.pickups.collectedValue,
        ghost: ghostP, ava: avaP, modeText, modeWarn,
        boost: r.boost, boosting: sk.boosting,
      });
      // Tempo-Effekte und Zusatzgeräusche
      const kmh = sk.state === 'crash' ? 0 : sk.speed * 3.6;
      const fx = this.settings.speedFx && riding ? Math.min(0.9, Math.max(0, (kmh - 55) / 55) * 0.75 + (sk.boosting ? 0.45 : 0)) : 0;
      this.ui.speedFx(fx, sk.boosting);
      const rumble = r.mode === 'avalanche' && riding ? Math.max(0, 1 - (r.gap ?? 100) / 140) : 0;
      this.ui.avaFx(r.mode === 'avalanche' && this.mode === 'play' ? Math.max(0, 1 - (r.gap ?? 100) / 55) * 0.85 : 0);
      // Staub der Lawine überholt den Fahrer, wenn sie nah ist
      if (r.mode === 'avalanche' && this.mode === 'play' && (r.gap ?? 100) < 45 && Math.random() < 0.6) {
        const k = 1 - (r.gap ?? 100) / 45;
        const p0 = this.camera.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 3 - 1, (Math.random() - 0.5) * 8));
        const v = sk.vel.clone().multiplyScalar(1.15);
        v.y += 0.5;
        this.spray.emit(p0, v, Math.ceil(4 * k), 3, 0.6, 1.2);
      }
      this.audio.extras({ grind: sk.grind ? 1 : 0, rumble, boost: sk.boosting ? 1 : 0, speed: sk.speed, box: sk.grind?.rail?.style === 'box' });
      if (r.mode === 'avalanche' && this.settings.cameraShake && riding) this.chase.kick(rumble * rumble * dt * 0.6);
      this.ui.setAir(!sk.grounded && sk.state === 'ride');
      // Trick-Anzeige während des Sprungs
      if (!sk.grounded && sk.state === 'ride') {
        const cur = sk.tricks.current();
        if (cur && cur.name) this.ui.trick(cur.name, `${cur.points.toLocaleString('de-DE')}`, '', 0.25);
      }
    }
    else { this.ui.speedFx(0, false); this.ui.avaFx(0); }
    this.ui.tick(dt);
    this.adminFx?.update(realDt);
    perfFrame(this, realDt);
    this.renderer.render(this.scene, this.camera);
  }

  // Dynamische Auflösung: bei zu wenig FPS Pixel sparen, bei Reserve wieder hochgehen
  // (ersetzt durch die automatische Qualität in core/perf.js – perfFrame)
  adaptResolution() {
    if (this.governor || this.mode !== 'play' || document.hidden) return;
    const f = this.fps.value;
    this.dynScale = this.dynScale || 1;
    this.slowCount = f < 42 ? (this.slowCount || 0) + 1 : 0;
    this.fastCount = f > 57 ? (this.fastCount || 0) + 1 : 0;
    if (this.slowCount >= 4 && this.dynScale > 0.6) {
      this.dynScale = Math.max(0.6, this.dynScale * 0.85);
      this.slowCount = 0;
      this.resize();
    } else if (this.fastCount >= 10 && this.dynScale < 1) {
      this.dynScale = Math.min(1, this.dynScale * 1.1);
      this.fastCount = 0;
      this.resize();
    }
  }

  updateBoost(dt, c) {
    const r = this.race;
    const sk = this.skier;
    sk.assist = (this.settings.steerAssist ?? 35) / 100;
    if (!this.settings.boost) { sk.boosting = false; return; }
    const can = sk.state === 'ride' && r.boost > 0.01;
    const was = sk.boosting;
    sk.boosting = !!(c.boost && can);
    if (this.cheats.infBoost) r.boost = 1;
    if (this.cheats.fly) sk.boosting = false; // im Flug ist Shift „runter“
    if (sk.boosting) r.boost = Math.max(0, r.boost - dt * 0.3);
    if (sk.boosting && !was) {
      this.audio.boostStart();
      if (this.settings.cameraShake) this.chase.kick(0.08);
    }
  }

  // Knapp vorbei: dicht an Bäumen, Felsen oder Tieren vorbeifahren, ohne sie zu treffen
  updateNearMiss(dt) {
    const r = this.race;
    const sk = this.skier;
    const w = this.world;
    r.nearCool -= dt;
    if (sk.state !== 'ride') { r.near.clear(); return; }
    const list = w.colliders.query(sk.pos.x, sk.pos.z, 3, this.nearBuf);
    for (const d of w.dynamic) if (d.active !== false) list.push(d);
    const seen = new Set();
    for (const col of list) {
      if (col.type === 'rail' || col.type === 'post') continue;
      const d = Math.hypot(sk.pos.x - col.x, sk.pos.z - col.z) - col.r - 0.32;
      if (d < 1.4 && sk.speed > 11 && sk.grounded) {
        seen.add(col);
        r.near.set(col, Math.min(r.near.get(col) ?? 9, d));
      } else if (d < 3) seen.add(col);
    }
    for (const [col, minD] of r.near) {
      const d = Math.hypot(sk.pos.x - col.x, sk.pos.z - col.z) - col.r - 0.32;
      if (!seen.has(col) || d > 2.2) {
        r.near.delete(col);
        if (r.nearCool <= 0) {
          const pts = minD < 0.6 ? 150 : 75;
          sk.tricks.score += pts;
          this.addBoost(minD < 0.6 ? 0.14 : 0.08);
          this.ui.bonus(`${minD < 0.6 ? 'Hauchdünn' : 'Knapp'}! +${pts}`, 'blue');
          this.audio.nearMiss();
          r.nearCool = 0.5;
        }
      }
    }
  }

  updateRace(dt) {
    const r = this.race;
    const sk = this.skier;
    const w = this.world;
    const banked = sk.tricks.tick(sk.time);
    if (banked > 0) this.ui.bonus(`Kombo gesichert  +${banked.toLocaleString('de-DE')}`);
    r.time += dt;
    r.maxSpeed = Math.max(r.maxSpeed, sk.state === 'crash' ? 0 : sk.speed);
    if (r.mode === 'tricks') {
      r.timeLeft -= dt;
      if (r.timeLeft <= 0) return this.finishRun('time');
    }
    if (r.mode === 'race') this.recorder.sample(r.time, this.model.root, sk.vis.crouch);
    if (this.cheatsActive()) r.cheated = true;
    if (r.mode === 'avalanche') {
      const prog = r.lastLoc ? r.lastLoc.progress : 0;
      r.gap = this.avalanche.update(this.cheats.freezeAva ? 0 : dt, prog, sk.pos);
      if (r.gap < 0.6) return this.caughtByAvalanche();
    }
    if (r.mode === 'endless') return this.updateEndless(dt);
    if (sk.state === 'crash') {
      r.crashTimer += dt;
      if (r.mode === 'avalanche') { if (r.crashTimer > 1.6) this.respawnHere(); }
      else if (r.crashTimer > 3.4) this.respawn();
      return;
    }
    const prev = r.lastLoc;
    const loc = w.locate(sk.pos.x, sk.pos.z, prev?.path);
    r.lastLoc = loc || prev;
    if (loc) r.maxProgress = Math.max(r.maxProgress, loc.progress);
    // Münzen und Bonus-Tore
    const events = [];
    this.pickups.update(dt, sk, prev, loc, events);
    for (const e of events) {
      if (e.type === 'coin') {
        this.audio.coin(e.big);
        this.addBoost(e.big ? 0.06 : 0.012);
        if (e.big) this.ui.bonus(`+${e.value} Münzen`);
      } else if (e.type === 'gate') {
        r.gates++;
        this.audio.gate();
        this.addBoost(0.25);
        if (r.mode === 'race') { r.bonusTime += 2; this.ui.bonus('Bonus-Tor  −2 s'); }
        else if (r.mode === 'tricks') { r.timeLeft += 5; this.ui.bonus('Bonus-Tor  +5 s'); }
        else { this.avalanche.push(40); this.ui.bonus('Bonus-Tor  Lawine +40 m'); }
      }
    }
    this.updateNearMiss(dt);
    if (loc && prev && loc.path === prev.path) {
      // Checkpoints
      for (const cp of w.checkpoints) {
        if (cp.path !== loc.path || r.done.has(cp.index)) continue;
        if (prev.s < cp.s && loc.s >= cp.s && loc.edge < 8) {
          r.done.add(cp.index);
          if (!r.cp || cp.progress > r.cp.progress) r.cp = cp;
          this.audio.checkpoint();
          const shown = r.time - r.bonusTime;
          this.recorder.split(cp.index, shown);
          const dlt = r.mode === 'race' ? this.ghost.splitDelta(cp.index, shown) : null;
          if (dlt != null) this.ui.delta(dlt);
          this.ui.toast(`Checkpoint ${cp.index + 1}`, fmtTime(shown), 1.4);
        }
      }
      // Ziel
      const f = w.finish;
      if (loc.path === f.path && prev.s < f.s && loc.s >= f.s && loc.edge < 10) this.finishRun('finish');
    }
    // Abseits der Strecke
    const off = !this.cheats.fly && !this.rescue.active && (!loc || loc.edge > 45);
    r.offTimer = off ? r.offTimer + dt : 0;
    if (off && r.offTimer > 1) this.ui.toast('Zurück zur Piste', r.mode === 'avalanche' ? 'Die Lawine kommt!' : 'R bringt dich zum letzten Checkpoint', 0.3);
    if (off && (!loc || loc.edge > 130)) {
      if (r.offTimer > 2) r.mode === 'avalanche' ? this.respawnHere() : this.respawn();
    }
  }

  // Endless: Strecke, Höhenmeter, Sprünge zählen; kein Ziel, keine Grenzen
  updateEndless(dt) {
    const r = this.race;
    const sk = this.skier;
    if (sk.state === 'crash') {
      r.crashTimer += dt;
      if (r.crashTimer > 2.4) this.respawnEndless();
      return;
    }
    r.dist += Math.hypot(sk.vel.x, sk.vel.z) * dt;
    // Höhenmeter nur aus echtem Abfahren am Boden (Teleport/Wiederaufstehen zählt nicht)
    if (sk.grounded) {
      const dy = r.lastY == null ? 0 : r.lastY - sk.pos.y;
      if (dy > 0 && dy < 4) r.vert += dy;
      r.lastY = sk.pos.y;
    }
    r.lastLoc = this.world.locate(sk.pos.x, sk.pos.z);
    this.updateNearMiss(dt);
  }

  caughtByAvalanche() {
    const r = this.race;
    this.skier.doCrash('Von der Lawine erwischt', true, true);
    this.audio.caught();
    if (this.settings.cameraShake) this.chase.kick(0.35);
    this.burstAtFeet(80);
    r.caught = true;
    this.finishRun('caught');
  }

  finishRun(reason = 'finish') {
    const r = this.race;
    if (r.finished) return;
    const sk = this.skier;
    const track = this.trackDef;
    this.mode = 'finished';
    if (sk.state !== 'crash') sk.state = 'finished';
    sk.boosting = false;
    r.finished = true;
    const reached = reason === 'finish';
    const shown = Math.max(0, r.time - r.bonusTime);
    if (reason === 'caught') this.ui.countdown('ERWISCHT');
    else if (reason === 'time') { this.ui.countdown('ZEIT!'); this.audio.finish(); }
    else { this.ui.countdown(r.mode === 'avalanche' ? 'ENTKOMMEN' : 'ZIEL'); this.audio.finish(); }
    const score = Math.round(sk.tricks.score);
    const coins = this.pickups.collectedValue;
    const name = this.playerName || 'Fahrer';
    if (r.mode === 'endless') {
      this.ui.countdown('FAHRT BEENDET');
      const km = (r.dist / 1000).toFixed(2).replace('.', ',');
      const stats = [['Zeit', fmtTime(r.time)], ['Strecke', `${km} km`], ['Höhenmeter', `${Math.round(r.vert).toLocaleString('de-DE')} m`],
        ['Höchsttempo', `${Math.round(r.maxSpeed * 3.6)} km/h`], ['Trickpunkte', score.toLocaleString('de-DE')], ['Gelungene Sprünge', String(r.jumps)]];
      let ev = { newStars: [], medal: null, newMedal: false, earned: 0, breakdown: [], stars: this.progress.stars(track.id) };
      let bestLine = 'Mit Admin-Werkzeugen gefahren – nicht gewertet.';
      let sponsor = null;
      if (!r.cheated) {
        ev = this.progress.evaluate(track, { mode: 'endless', finished: false, crashes: r.crashes, bestTrick: r.bestTrick?.points || 0, coins: 0, score, grindTime: sk.tricks.grindTime || 0 });
        sponsor = this.reportSponsorRun(r, ev, { finished: false, coins: 0, score });
        const pb = this.progress.setModeBest(track.id, 'endless', Math.round(r.dist), true);
        bestLine = pb.better && pb.prev != null ? `Neue Bestweite! Bisher ${(pb.prev / 1000).toFixed(2).replace('.', ',')} km` : pb.prev != null ? `Bestweite ${(Math.max(pb.prev, r.dist) / 1000).toFixed(2).replace('.', ',')} km` : 'Erste Fahrt gespeichert';
        if (ev.newStars.length) setTimeout(() => this.audio.medal(), 900);
      }
      const res = {
        track: track.name, mode: 'endless', title: r.cheated ? 'Admin-Fahrt' : 'Freeride beendet', bestLine,
        trickLine: r.bestTrick ? `Bester Trick: ${r.bestTrick.name} (${r.bestTrick.points.toLocaleString('de-DE')} Punkte)` : '', nextMedal: '',
        stats, eval: ev, sponsor,
      };
      setTimeout(() => {
        if (this.mode !== 'finished') return;
        this.ui.countdown('');
        this.ui.setHud(false);
        this.audio.silenceRide();
        this.ui.showFinish(res);
        const o = document.getElementById('finOnline');
        if (o) o.textContent = '';
      }, 1600);
      return;
    }
    if (r.cheated) {
      // Admin-Fahrt: nichts speichern, nichts in Bestenlisten
      const res = {
        track: track.name, mode: r.mode, title: 'Admin-Fahrt', bestLine: 'Mit Admin-Werkzeugen gefahren – nicht gewertet, keine Bestenliste.',
        trickLine: r.bestTrick ? `Bester Trick: ${r.bestTrick.name} (${r.bestTrick.points.toLocaleString('de-DE')} Punkte)` : '', nextMedal: '',
        stats: [['Zeit', fmtTime(shown)], ['Punkte', score.toLocaleString('de-DE')], ['Höchsttempo', `${Math.round(r.maxSpeed * 3.6)} km/h`], ['Stürze', String(r.crashes)]],
        eval: { newStars: [], medal: null, newMedal: false, earned: 0, breakdown: [], stars: this.progress.stars(track.id) },
      };
      setTimeout(() => {
        if (this.mode !== 'finished') return;
        this.ui.countdown('');
        this.ui.setHud(false);
        this.audio.silenceRide();
        this.ui.showFinish(res);
        const o = document.getElementById('finOnline');
        if (o) o.textContent = '';
      }, 2200);
      return;
    }
    const ctx = {
      mode: r.mode, finished: reached, crashes: r.crashes, bestTrick: r.bestTrick?.points || 0,
      coins, score, grindTime: sk.tricks.grindTime || 0, escaped: r.mode === 'avalanche' && reached, time: shown,
    };
    const ev = this.progress.evaluate(track, ctx);
    const sponsor = this.reportSponsorRun(r, ev, { finished: reached, coins, score, escaped: ctx.escaped, medal: ev.medal });
    if (ev.newMedal || ev.newStars.length) setTimeout(() => this.audio.medal(), 900);
    const total = this.world.finish.progress;
    const res = { track: track.name, mode: r.mode, eval: ev, sponsor, stats: [], title: '', bestLine: '', trickLine: '', nextMedal: '' };
    res.trickLine = r.bestTrick ? `Bester Trick: ${r.bestTrick.name} (${r.bestTrick.points.toLocaleString('de-DE')} Punkte)` : '';
    if (r.mode === 'race') {
      const prevBest = this.board.best(track.id);
      if (reached) {
        const rank = this.board.add(BOARD_KEY(track.id, 'race'), { name, time: shown, score, coins, medal: ev.medal }, 'time');
        res.title = rank === 1 ? 'Neue Bestzeit!' : 'Im Ziel!';
        res.bestLine = `Platz ${rank} in der Bestenliste${prevBest ? ` · Vorherige Bestzeit ${fmtTime(prevBest.time)}` : ''}`;
        // Geist speichern, wenn schneller als der bisherige
        const g = this.progress.ghost(track.id);
        if (!g || shown < g.time) {
          this.progress.saveGhost(track.id, this.recorder.result(shown));
          if (g) res.bestLine += ' · Neuer Geist gespeichert';
        }
        const m = track.medals;
        if (m) {
          const next = ev.medal === 'gold' ? null : ev.medal === 'silver' ? ['gold', m.gold] : ev.medal === 'bronze' ? ['silver', m.silver] : ['bronze', m.bronze];
          if (next) res.nextMedal = `${MEDAL_LABEL[next[0]]} ab ${fmtTime(next[1])} – dir fehlen ${(shown - next[1]).toFixed(2).replace('.', ',')} s`;
        }
      }
      res.stats = [['Zeit', fmtTime(shown)], ['Punkte', score.toLocaleString('de-DE')], ['Höchsttempo', `${Math.round(r.maxSpeed * 3.6)} km/h`], ['Stürze', String(r.crashes)]];
      if (r.bonusTime) res.bestLine = `${res.bestLine}${res.bestLine ? ' · ' : ''}Bonus-Tore: −${r.bonusTime} s`;
    } else if (r.mode === 'tricks') {
      const rank = this.board.add(BOARD_KEY(track.id, 'tricks'), { name, time: r.time, score, coins }, 'score');
      const pb = this.progress.setModeBest(track.id, 'tricks', score, true);
      res.title = pb.better ? 'Neuer Trick-Rekord!' : reason === 'time' ? 'Zeit abgelaufen!' : 'Im Ziel!';
      res.bestLine = `Platz ${rank} der Trick-Attacke${pb.prev != null ? ` · Bisher ${pb.prev.toLocaleString('de-DE')}` : ''}`;
      res.stats = [['Punkte', score.toLocaleString('de-DE')], ['Bester Trick', r.bestTrick ? r.bestTrick.points.toLocaleString('de-DE') : '–'], ['Münzen', String(coins)], ['Stürze', String(r.crashes)]];
    } else {
      const frac = reached ? 1 : Math.min(0.999, r.maxProgress / total);
      res.dist = frac;
      const rank = this.board.add(BOARD_KEY(track.id, 'avalanche'), { name, time: r.time, score, coins, dist: frac, escaped: reached }, 'dist');
      const pb = this.progress.setModeBest(track.id, 'avalanche', frac, true);
      res.title = reached ? 'Der Lawine entkommen!' : 'Von der Lawine erwischt';
      res.bestLine = `${reached ? 'Geschafft' : `Du bist ${Math.round(frac * 100)} % weit gekommen`} · Platz ${rank}${pb.better && !reached && pb.prev != null ? ' · neue Bestweite' : ''}`;
      res.stats = [['Strecke', `${Math.round(frac * 100)} %`], ['Zeit', fmtTime(r.time)], ['Punkte', score.toLocaleString('de-DE')], ['Münzen', String(coins)]];
    }
    // Online-Bestenliste (nur mit Konto)
    let online = null;
    if (r.mode === 'race' && reached) online = account.submitScore({ track: track.id, topSpeed: r.maxSpeed, mode: 'race', time: shown, score, medal: ev.medal });
    else if (r.mode === 'tricks') online = account.submitScore({ track: track.id, topSpeed: r.maxSpeed, mode: 'tricks', time: r.time, score });
    else if (r.mode === 'avalanche') online = account.submitScore({ track: track.id, topSpeed: r.maxSpeed, mode: 'avalanche', time: r.time, score, dist: res.dist, escaped: reached });
    setTimeout(() => {
      if (this.mode !== 'finished') return;
      this.ui.countdown('');
      this.ui.setHud(false);
      this.audio.silenceRide();
      this.ui.showFinish(res);
      if (online) online.then((o) => this.ui.onlineRank(o));
    }, 2200);
  }

  // Sponsor: Fahrt melden (Admin-Fahrten zählen nie), Handgeld in die Münz-Aufstellung, kurze Meldung bei neuen Zielen
  reportSponsorRun(r, ev, extra) {
    if (r.cheated) return null;
    const res = this.sponsors.recordRun({
      cheated: r.cheated, mode: r.mode, trackId: this.trackDef.id, crashes: r.crashes, bestTrick: r.bestTrick?.points || 0,
      dist: r.dist || 0, speed: r.maxSpeed * 3.6, time: r.time, equip: this.look.equip || 'ski', medal: null, escaped: false, ...extra,
    });
    if (!res) return null;
    Sponsors.addToEval(ev, res);
    if (res.completed) this.ui.toast(`Vertrag mit ${res.name} erfüllt!`, 'Pro-Outfit und Pro-Modell freigeschaltet');
    if (res.gifts?.length) this.ui.gifts(res.gifts);
    else if (res.newGoals.length) this.ui.toast('Sponsor-Ziel geschafft!', res.newGoals.join(' · '));
    return res;
  }

  // Sponsor-Ausstattung abgleichen: alte Spielstände (vor der Sponsor-Kleidung) bekommen Outfits nachträglich,
  // ein getragenes Outfit, das man (z. B. nach einem Kontowechsel) nicht besitzt, wird abgelegt.
  syncSponsorGear() {
    const gifts = this.sponsors.syncRewards();
    if (gifts.length) this.ui?.gifts(gifts);
    const o = this.look.outfit;
    if (o && o !== 'none' && !this.progress.outfitOwned(o)) this.setLook({ outfit: 'none' });
  }

  // Logo des aktiven Sponsors am Start und im HUD aktualisieren
  refreshSponsor() {
    updateSponsorBanner(this, this.sponsors.active);
  }

  emitBoost(dt) {
    const sk = this.skier;
    if (!sk.grounded || sk.state !== 'ride') return;
    this.boostAcc = (this.boostAcc || 0) + dt * 30;
    if (this.boostAcc < 1) return;
    this.boostAcc -= 1;
    const tails = sk.skiTails(this.tailsBuf || (this.tailsBuf = []));
    for (const t of tails) {
      const v = sk.vel.clone().multiplyScalar(0.1);
      v.y += 0.8;
      this.spray.emit(t, v, 1, 0.6, 0.2, 0.45);
    }
  }

  emitSpray(dt, c) {
    const sk = this.skier;
    if (!sk.grounded || sk.state === 'crash') return;
    const sp = sk.speed;
    const skid = sk.skid || 0;
    const tails = sk.skiTails(this.tailsBuf || (this.tailsBuf = []));
    const piste = this.world.pisteAt(sk.pos.x, sk.pos.z);
    let rate = 0;
    if (skid > 2) rate += (skid - 2) * 16;
    if (piste < 0.5 && sp > 4) rate += sp * 2.5;
    if (sp > 18) rate += (sp - 18) * 1.2;
    const n = rate * dt;
    if (n <= 0) return;
    const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    if (!count) return;
    const side = new THREE.Vector3(Math.cos(sk.heading), 0, -Math.sin(sk.heading)).multiplyScalar(c.steer * -2.5);
    for (const t of tails) {
      const v = sk.vel.clone().multiplyScalar(0.35).add(side);
      v.y += 1 + skid * 0.1;
      this.spray.emit(t, v, Math.ceil(count / 2), 1.6 + skid * 0.1, 0.32, 0.8);
    }
  }
}

const NO_INPUT = { steer: 0, throttle: 0, brake: 0, flip: 0, spin: 0, jumpHeld: false };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

// Erst das Konto laden (richtiger Spielstand), dann das Spiel starten
account.boot().catch((e) => console.warn('Konto', e)).then(() => {
  const game = new Game();
  window.__game = game;
  return game.init();
}).catch((e) => {
  console.error(e);
  const t = document.getElementById('loadText');
  if (t) t.textContent = 'Fehler beim Laden: ' + e.message;
});
