// Spaß-Werkzeuge des Owners (Y-Menü): Unsichtbar, Raketenski, Zeit anhalten, Wetter & Tageszeit,
// Lawine, Feuerwerk, Konfetti, Münzregen (nur Optik), Fotomodus mit freier Kamera und Filtern, Teleport.
// Alles wirkt nur im eigenen Spiel. Jede Nutzung markiert die laufende Fahrt als Admin-Fahrt (nie gewertet).

import * as THREE from 'three';
import { Snowfall } from './particles.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const col = (c) => new THREE.Color(c);

// Neue Schalter im gemeinsamen game.cheats-Objekt (alte bleiben, wie sie sind)
export const FX_DEFAULTS = { invisible: false, freeze: false, rocket: false, photo: false, weather: 'orig', tod: null, slowK: 0.35 };

// ---------- Funken/Konfetti/Flammen: ein Punktsystem mit Farbe, Größe, Lebensdauer ----------
const PART_MAX = 2600;
class FxParticles {
  constructor() {
    this.pos = new Float32Array(PART_MAX * 3);
    this.vel = new Float32Array(PART_MAX * 3);
    this.colr = new Float32Array(PART_MAX * 3);
    this.size = new Float32Array(PART_MAX);
    this.alpha = new Float32Array(PART_MAX);
    this.shape = new Float32Array(PART_MAX);
    this.life = new Float32Array(PART_MAX);
    this.max = new Float32Array(PART_MAX);
    this.drag = new Float32Array(PART_MAX);
    this.grav = new Float32Array(PART_MAX);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.colr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.uniforms = { uScale: { value: 700 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aShape;
        uniform float uScale; varying vec3 vC; varying float vA; varying float vS;
        void main(){ vC = aColor; vA = aAlpha; vS = aShape; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, aShape > 0.5 ? 18.0 : 96.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vS;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
          float a = vS > 0.5 ? step(max(abs(d.x), abs(d.y * 1.8)), 0.42) : smoothstep(0.5, 0.0, r) * (0.55 + 0.45 * smoothstep(0.25, 0.0, r));
          if (a < 0.02) discard; gl_FragColor = vec4(vC * (vS > 0.5 ? 0.9 : 1.6), a * vA); }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.geo = g;
  }
  attach(scene) { scene.add(this.points); }
  setViewport(h) { this.uniforms.uScale.value = h * 0.9; }
  emit(x, y, z, vx, vy, vz, c, size, life, { drag = 0.6, grav = 9.8, shape = 0 } = {}) {
    if (this.n >= PART_MAX) return;
    const i = this.n++, k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.colr[k] = c.r; this.colr[k + 1] = c.g; this.colr[k + 2] = c.b;
    this.size[i] = size; this.life[i] = life; this.max[i] = life; this.drag[i] = drag; this.grav[i] = grav; this.shape[i] = shape; this.alpha[i] = 1;
  }
  update(dt) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // letztes Teilchen nach vorne holen
        n--;
        const k = i * 3, j = n * 3;
        for (let q = 0; q < 3; q++) { this.pos[k + q] = this.pos[j + q]; this.vel[k + q] = this.vel[j + q]; this.colr[k + q] = this.colr[j + q]; }
        this.size[i] = this.size[n]; this.life[i] = this.life[n]; this.max[i] = this.max[n]; this.drag[i] = this.drag[n]; this.grav[i] = this.grav[n]; this.shape[i] = this.shape[n];
        i--;
        continue;
      }
      const k = i * 3, dr = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= dr; this.vel[k + 2] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr - this.grav[i] * dt;
      if (this.shape[i] > 0.5) { this.vel[k] += Math.sin(this.life[i] * 7 + i) * dt * 2.5; } // Konfetti flattert
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = this.life[i] / this.max[i];
      this.alpha[i] = this.shape[i] > 0.5 ? Math.min(1, f * 4) : Math.min(1, f * 2.2);
    }
    this.n = n;
    const g = this.geo;
    g.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha', 'aShape']) g.attributes[a].needsUpdate = true;
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

// ---------- Münzregen: goldene Münzen fallen, drehen sich, springen kurz auf und verblassen (nur Optik) ----------
const COINS = 140;
class CoinRain {
  constructor() {
    const geo = new THREE.CylinderGeometry(0.32, 0.32, 0.06, 18);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffcf40', metalness: 0.35, roughness: 0.32, emissive: '#b37800', emissiveIntensity: 0.6 });
    this.mesh = new THREE.InstancedMesh(geo, mat, COINS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.c = [];
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3();
  }
  attach(scene) { scene.add(this.mesh); }
  spawn(center, n = 90) {
    for (let i = 0; i < n && this.c.length < COINS; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 14;
      this.c.push({ x: center.x + Math.cos(a) * r, y: center.y + 12 + Math.random() * 16, z: center.z + Math.sin(a) * r, vy: -Math.random() * 3, spin: 4 + Math.random() * 8, ph: Math.random() * 6, life: 5 + Math.random() * 2, bounced: false });
    }
  }
  update(dt, world) {
    const list = this.c;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      c.life -= dt;
      c.vy -= 14 * dt;
      c.y += c.vy * dt;
      c.ph += c.spin * dt;
      const g = world.surface(c.x, c.z) + 0.3;
      if (c.y < g) { c.y = g; c.vy = c.bounced ? 0 : Math.abs(c.vy) * 0.35; c.bounced = true; c.spin *= 0.6; }
      if (c.life <= 0) list.splice(i, 1);
    }
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const k = Math.min(1, c.life);
      this.e.set(0.3, c.ph, 0);
      this.mesh.setMatrixAt(i, this.m4.compose(this.v.set(c.x, c.y, c.z), this.q.setFromEuler(this.e), this.s.setScalar(k)));
    }
    this.mesh.count = list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- Schimmer-Umriss für den Unsichtbar-Modus (funktioniert auch mit Skin-Meshes) ----------
function shimmerMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        vN = normalize(transformedNormal); vV = normalize(-mvPosition.xyz); vY = transformed.y;
      }`,
    fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 3.0);
        float band = 0.6 + 0.4 * sin(vY * 9.0 - uTime * 5.0);
        gl_FragColor = vec4(vec3(0.65, 0.85, 1.0) * f * band * 0.55, 1.0); }`,
  });
}

// ---------- Wetter & Tageszeit ----------
const ENV = {
  day: { zenith: '#2f6fd0', horizon: '#cfe2f4', bg: '#cfe2f4', fog: '#d3e3f2', sun: '#fff1dd', sunI: 3.1, hemiS: '#cfe2ff', hemiG: '#5d6f88', hemiI: 0.95 },
  clear: { zenith: '#1f5fd6', horizon: '#bfe0ff', bg: '#bfe0ff', fog: '#cfe6ff', sun: '#fff6e6', sunI: 3.4, hemiS: '#d6e8ff', hemiG: '#62758f', hemiI: 1.0 },
  dusk: { zenith: '#34488f', horizon: '#ffb27a', bg: '#f3b48e', fog: '#e8b294', sun: '#ff9a5a', sunI: 2.6, hemiS: '#c4c4ee', hemiG: '#6a5070', hemiI: 0.8 },
  night: { zenith: '#050b1c', horizon: '#14223e', bg: '#0a1326', fog: '#0d1729', sun: '#8fa8ff', sunI: 0.55, hemiS: '#3a4c7c', hemiG: '#0c1222', hemiI: 0.42 },
  storm: { zenith: '#7f8a99', horizon: '#c5ccd6', bg: '#c3cad4', fog: '#c6cdd7', sun: '#e4e8ee', sunI: 0.9, hemiS: '#d4dae2', hemiG: '#7a8494', hemiI: 1.25 },
};
export const WEATHER = [
  ['orig', 'Original'], ['clear', 'Sonnig'], ['dusk', 'Abendrot'], ['night', 'Nacht'], ['storm', 'Schneesturm'],
];

export class AdminFx {
  constructor(game) {
    this.g = game;
    for (const [k, v] of Object.entries(FX_DEFAULTS)) if (!(k in game.cheats)) game.cheats[k] = v;
    this.parts = new FxParticles();
    this.coins = new CoinRain();
    this.shimmer = shimmerMaterial();
    this.swapped = new Map();
    this.rockets = [];
    this.scene = null;
    this.time = 0;
    this.tmpV = new THREE.Vector3();
    this.tails = [];
    this.photo = { yaw: 0, pitch: 0.25, dist: 7, center: new THREE.Vector3(), keys: new Set() };
    this.ava = null;
  }

  // Werkzeuge, die dauerhaft aktiv sind (dann ist auch die nächste Fahrt eine Admin-Fahrt)
  cheating() {
    const c = this.g.cheats;
    return !!(c.invisible || c.freeze || c.rocket || c.photo || (c.weather && c.weather !== 'orig') || c.tod != null);
  }

  markCheat() {
    const r = this.g.race;
    if (r && !r.finished) r.cheated = true;
  }

  // Neue Strecke geladen? Dann alles neu einhängen (Wetter bleibt eingestellt)
  ensureScene() {
    const sc = this.g.scene;
    if (!sc || sc === this.scene) return;
    this.scene = sc;
    this.parts.clear();
    this.parts.attach(sc);
    this.coins.c.length = 0;
    this.coins.attach(sc);
    this.swapped.clear();
    this.orig = null;
    this.storm = null;
    this.stars = null;
    this.lamp = null;
    this.rockets.length = 0;
    this.ava = null;
    this.parts.setViewport(innerHeight * Math.min(devicePixelRatio || 1, 2));
    if (this.g.cheats.weather !== 'orig' || this.g.cheats.tod != null) this.applyWeather();
  }

  // Zeitfaktor der Spielwelt (Zeitlupe mit eigener Stärke)
  timeScale() {
    const c = this.g.cheats;
    return c.slowmo ? c.slowK || 0.35 : 1;
  }

  // ---------- pro Bild ----------
  update(dt) {
    this.ensureScene();
    if (!this.scene) return;
    this.time += dt;
    const g = this.g, c = g.cheats, sk = g.skier;
    const riding = g.mode === 'play' || g.mode === 'finished';
    if (this.cheating() && riding) this.markCheat();
    this.updateInvisible();
    // Raketenski: Schub nach vorne + Flammen
    if (c.rocket && riding && !c.freeze && sk.state === 'ride') {
      const f = this.tmpV.set(Math.sin(sk.heading), 0, Math.cos(sk.heading));
      if (sk.vel.length() < 80) sk.vel.addScaledVector(f, 26 * dt);
      if (g.chase) g.chase.boostFov = Math.min(14, (g.chase.boostFov || 0) + dt * 30);
      const tails = sk.skiTails(this.tails);
      for (const t of tails) {
        for (let i = 0; i < 3; i++) {
          const hot = Math.random();
          this.parts.emit(t.x, t.y + 0.15, t.z, -f.x * 10 + (Math.random() - 0.5) * 2, 0.6 + Math.random(), -f.z * 10 + (Math.random() - 0.5) * 2,
            col(hot < 0.3 ? '#fff3b0' : hot < 0.7 ? '#ff9a2a' : '#ff4b2b'), 0.5 + Math.random() * 0.5, 0.25 + Math.random() * 0.2, { drag: 3, grav: -1.5 });
        }
      }
    }
    // gespawnte Lawine (nur Optik; im Lawinenmodus läuft die echte)
    if (this.ava) {
      const av = g.avalanche;
      if (g.race?.mode === 'avalanche' || !av) this.ava = null;
      else {
        const loc = g.world.locate(sk.pos.x, sk.pos.z);
        av.update(c.freeze ? 0 : dt, loc?.progress ?? av.s + 60, sk.pos);
        this.ava.t -= dt;
        if (this.ava.t <= 0) { av.group.visible = false; this.ava = null; }
      }
    }
    this.updateFireworks(c.freeze ? 0 : dt);
    if (!c.freeze) {
      this.parts.update(dt);
      this.coins.update(dt, g.world);
    }
    this.shimmer.uniforms.uTime.value = this.time;
    if (this.storm) this.storm.update(dt, g.camera.position);
    if (this.stars) this.stars.position.copy(g.camera.position);
    if (this.lamp) {
      const on = this.lampOn && g.mode !== 'menu';
      this.lamp.intensity = on ? 60 : 0;
      if (on) {
        const f = this.tmpV.set(Math.sin(sk.heading), 0, Math.cos(sk.heading));
        this.lamp.position.set(sk.pos.x, sk.pos.y + 1.7 * (c.size || 1), sk.pos.z);
        this.lamp.target.position.set(sk.pos.x + f.x * 20, sk.pos.y - 2, sk.pos.z + f.z * 20);
      }
    }
    if (c.photo) this.updatePhotoCam(dt);
  }

  // ---------- Unsichtbar: Fahrer weg, nur ein feiner Schimmer-Umriss ----------
  updateInvisible() {
    const root = this.g.model?.root;
    if (!root) return;
    if (this.g.cheats.invisible) {
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material !== this.shimmer) {
          this.swapped.set(o, { mat: o.material, shadow: o.castShadow });
          o.material = this.shimmer;
          o.castShadow = false;
        }
      });
    } else if (this.swapped.size) {
      for (const [o, s] of this.swapped) { if (o.material === this.shimmer) { o.material = s.mat; o.castShadow = s.shadow; } }
      this.swapped.clear();
    }
  }

  // ---------- Effekte auf Knopfdruck ----------
  center() {
    const sk = this.g.skier;
    return sk ? sk.pos : this.g.camera.position;
  }

  fireworks(n = 7) {
    this.markCheat();
    const p = this.center(), sk = this.g.skier;
    const f = sk ? { x: Math.sin(sk.heading), z: Math.cos(sk.heading) } : { x: 0, z: 1 };
    for (let i = 0; i < n; i++) {
      const side = (Math.random() - 0.5) * 60, ahead = 25 + Math.random() * 45;
      const x = p.x + f.x * ahead + f.z * side, z = p.z + f.z * ahead - f.x * side;
      const y = this.g.world.surface(x, z);
      this.rockets.push({ x, y, z, vy: 24 + Math.random() * 8, fuse: 1.0 + Math.random() * 0.6, delay: i * 0.28, hue: Math.random() });
    }
  }

  updateFireworks(dt) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      if (r.delay > 0) { r.delay -= dt; continue; }
      r.fuse -= dt;
      r.y += r.vy * dt;
      r.vy -= 6 * dt;
      if (dt > 0) this.parts.emit(r.x, r.y, r.z, (Math.random() - 0.5), -2, (Math.random() - 0.5), col('#ffd9a0'), 0.35, 0.45, { drag: 2, grav: 2 });
      if (r.fuse <= 0) {
        const base = new THREE.Color().setHSL(r.hue, 0.95, 0.6);
        const alt = new THREE.Color().setHSL((r.hue + 0.12) % 1, 0.9, 0.7);
        const ring = Math.random() < 0.35;
        for (let k = 0; k < 150; k++) {
          const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
          const s = Math.sqrt(1 - u * u), sp = ring ? 18 : 10 + Math.random() * 10;
          const vy = ring ? (Math.random() - 0.5) * 2 : u * sp;
          this.parts.emit(r.x, r.y, r.z, Math.cos(a) * s * sp, vy, Math.sin(a) * s * sp, k % 3 ? base : alt, 0.7 + Math.random() * 0.5, 1.4 + Math.random() * 0.9, { drag: 1.2, grav: 4 });
        }
        this.boom(r);
        this.rockets.splice(i, 1);
      }
    }
  }

  boom(r) {
    const au = this.g.audio;
    const c = au?.ctx;
    if (!c || !au.noise || !au.sfx) return;
    const d = Math.hypot(r.x - this.g.camera.position.x, r.z - this.g.camera.position.z);
    const vol = clamp(1.4 - d / 140, 0.15, 1);
    const src = c.createBufferSource();
    src.buffer = au.noise;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const gn = c.createGain();
    const t = c.currentTime + d / 340;
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(0.7 * vol, t + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(lp).connect(gn).connect(au.sfx);
    src.start(t, Math.random());
    src.stop(t + 1);
  }

  confetti() {
    this.markCheat();
    const cam = this.g.camera.position, p = this.center();
    const cols = ['#ff4b2b', '#ffd04d', '#36d27a', '#2fa8ff', '#c26bff', '#ffffff', '#ff7ad1'].map(col);
    for (let i = 0; i < 700; i++) {
      const t = Math.random();
      const x = p.x + (cam.x - p.x) * t * 0.5 + (Math.random() - 0.5) * 16;
      const z = p.z + (cam.z - p.z) * t * 0.5 + (Math.random() - 0.5) * 16;
      this.parts.emit(x, p.y + 6 + Math.random() * 8, z, (Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6, cols[i % cols.length], 0.22 + Math.random() * 0.12, 3.5 + Math.random() * 2.5, { drag: 2.2, grav: 2.2, shape: 1 });
    }
  }

  coinRain() {
    this.markCheat();
    this.coins.spawn(this.center(), 110);
  }

  avalanche() {
    const g = this.g;
    if (!g.avalanche || g.world.endless) return 'Auf dieser Strecke gibt es keine Lawine.';
    if (g.race?.mode === 'avalanche') return 'Im Lawinen-Modus läuft schon eine.';
    this.markCheat();
    const loc = g.world.locate(g.skier.pos.x, g.skier.pos.z);
    g.avalanche.reset((loc?.progress ?? g.world.start.progress) + 85 - 70);
    g.avalanche.group.visible = true;
    this.ava = { t: 40 };
    return 'Lawine kommt! (nur Optik)';
  }

  // ---------- Wetter & Tageszeit ----------
  captureOrig() {
    if (this.orig) return;
    const sc = this.g.scenery, s = this.scene;
    if (!sc?.skyUniforms) return;
    this.orig = {
      zenith: sc.skyUniforms.uZenith.value.clone(), horizon: sc.skyUniforms.uHorizon.value.clone(), sunDir: sc.sunDir.clone(),
      bg: s.background?.clone?.() || null, fog: s.fog?.color.clone(), near: s.fog?.near, far: s.fog?.far,
      sun: sc.sun.color.clone(), sunI: sc.sun.intensity, hemiS: sc.hemi.color.clone(), hemiG: sc.hemi.groundColor.clone(), hemiI: sc.hemi.intensity,
    };
  }

  setWeather(w) {
    const c = this.g.cheats;
    c.weather = w;
    c.tod = null;
    if (w !== 'orig') this.markCheat();
    this.applyWeather();
  }

  setTimeOfDay(h) {
    const c = this.g.cheats;
    c.tod = h == null ? null : ((Number(h) % 24) + 24) % 24;
    if (c.tod != null) { this.markCheat(); if (c.weather === 'orig' || c.weather === 'night' || c.weather === 'dusk' || c.weather === 'clear') c.weather = 'tod'; }
    this.applyWeather();
  }

  applyWeather() {
    this.ensureScene();
    const sc = this.g.scenery, s = this.scene;
    if (!sc?.skyUniforms || !s) return;
    this.captureOrig();
    const o = this.orig;
    const c = this.g.cheats;
    const w = c.weather;
    const q = this.g.quality || { viewDist: 1500 };
    let env = null, sunDir = null, night = 0, fogNear = o.near, fogFar = o.far, storm = false;
    if (c.tod != null) {
      // Sonnenstand aus der Uhrzeit: Aufgang 6 Uhr, Höchststand 13 Uhr, Untergang 20 Uhr
      const h = c.tod;
      const el = Math.sin(((h - 6) / 14) * Math.PI) * 58; // Grad
      const az = ((h - 13) / 12) * Math.PI;
      const d = smooth(-8, 14, el), dusk = (1 - smooth(4, 26, el)) * smooth(-9, 1, el);
      env = mixEnv(mixEnv(ENV.night, ENV.day, d), ENV.dusk, dusk * 0.85);
      night = 1 - d;
      const e = Math.max(el, 4) * Math.PI / 180;
      sunDir = el > -2 ? new THREE.Vector3(-Math.sin(az) * Math.cos(e), Math.sin(e), Math.cos(az) * Math.cos(e)) : new THREE.Vector3(0.45, 0.62, -0.64);
      fogNear = q.viewDist * (0.25 - night * 0.15);
      fogFar = q.viewDist * (1.02 - night * 0.45);
      if (w === 'storm') storm = true;
    } else if (w === 'orig') {
      env = null;
    } else {
      env = ENV[w] || ENV.day;
      if (w === 'night') { night = 1; sunDir = new THREE.Vector3(0.45, 0.62, -0.64); fogNear = 40; fogFar = q.viewDist * 0.55; }
      if (w === 'dusk') { sunDir = new THREE.Vector3(-0.75, 0.12, 0.64); }
      if (w === 'clear') { sunDir = new THREE.Vector3(-0.5, 0.55, 0.67); fogNear = q.viewDist * 0.4; fogFar = q.viewDist * 1.1; }
      if (w === 'storm') { storm = true; sunDir = o.sunDir.clone(); }
    }
    if (storm) { env = mixEnv(env || ENV.day, ENV.storm, 0.85); fogNear = 8; fogFar = 170; }
    const U = sc.skyUniforms;
    if (!env) {
      U.uZenith.value.copy(o.zenith); U.uHorizon.value.copy(o.horizon); sc.sunDir.copy(o.sunDir);
      if (o.bg) s.background = o.bg.clone();
      if (s.fog) { s.fog.color.copy(o.fog); s.fog.near = o.near; s.fog.far = o.far; }
      sc.sun.color.copy(o.sun); sc.sun.intensity = o.sunI; sc.hemi.color.copy(o.hemiS); sc.hemi.groundColor.copy(o.hemiG); sc.hemi.intensity = o.hemiI;
    } else {
      U.uZenith.value.set(env.zenith); U.uHorizon.value.set(env.horizon);
      if (sunDir) sc.sunDir.copy(sunDir.normalize());
      s.background = col(env.bg);
      if (s.fog) { s.fog.color.set(env.fog); s.fog.near = fogNear; s.fog.far = fogFar; }
      sc.sun.color.set(env.sun); sc.sun.intensity = env.sunI;
      sc.hemi.color.set(env.hemiS); sc.hemi.groundColor.set(env.hemiG); sc.hemi.intensity = env.hemiI;
    }
    // Nachthimmel: Wolkenhimmel aus, Sterne an, Stirnlampe am Fahrer
    if (sc.sky) sc.sky.visible = night < 0.75;
    this.setStars(night > 0.55 && !storm);
    this.lampOn = night > 0.5;
    if (this.lampOn && !this.lamp) {
      this.lamp = new THREE.SpotLight('#fff4dc', 0, 70, 0.55, 0.6, 1.2);
      s.add(this.lamp, this.lamp.target);
    }
    // Schneesturm: dichter Flockenwirbel
    if (storm && !this.storm) this.storm = new Snowfall(s, 5200);
    if (this.storm) {
      this.storm.points.visible = storm;
      this.storm.setViewport(innerHeight * Math.min(devicePixelRatio || 1, 2));
      if (!storm) { s.remove(this.storm.points); this.storm.geo.dispose(); this.storm = null; }
    }
  }

  setStars(on) {
    if (on && !this.stars) {
      const n = 1400, p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 0.95 + 0.05, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
        p[i * 3] = Math.cos(a) * r * 3000; p[i * 3 + 1] = u * 3000; p[i * 3 + 2] = Math.sin(a) * r * 3000;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#dfe8ff', size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9, depthWrite: false }));
      this.stars.frustumCulled = false;
      this.scene.add(this.stars);
    }
    if (this.stars) this.stars.visible = on;
  }

  // ---------- Teleport zu einem Punkt einer Piste ----------
  teleport(path, s, lat = 0, speed = 10) {
    const g = this.g, w = g.world, sk = g.skier, r = g.race;
    if (!r || r.finished) return false;
    r.cheated = true;
    const a = path.at(clamp(s, 0, path.length - 2), {});
    const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
    sk.placeAt(x, z, Math.atan2(a.tx, a.tz), speed);
    sk.state = 'ride';
    r.lastLoc = w.locate(x, z);
    r.offTimer = 0;
    r.crashTimer = 0;
    g.chase?.snap(sk);
    return true;
  }

  // Kartendaten: Pisten als Linien, Marker (Start, Checkpoints, Schanzen, Ziel)
  mapData() {
    const w = this.g.world;
    if (!w || w.endless || !w.paths?.length) return null;
    const lines = w.paths.map((p) => {
      const pts = [];
      const step = Math.max(6, p.length / 160);
      for (let s = 0; s < p.length - 1; s += step) { const a = p.at(s, {}); pts.push({ x: a.x, z: a.z, s }); }
      return { path: p, main: p === w.pathById.main, pts };
    });
    const marks = [];
    marks.push({ kind: 'start', label: 'Start', path: w.start.path, s: w.start.s + 2, x: w.start.x, z: w.start.z });
    w.checkpoints.forEach((c, i) => marks.push({ kind: 'cp', label: `CP ${i + 1}`, path: c.path, s: c.s - 4, x: c.x, z: c.z }));
    for (const rp of w.ramps || []) {
      const p = w.pathById[rp.path];
      if (p) marks.push({ kind: 'ramp', label: 'Schanze', path: p, s: rp.s - 45, lat: rp.facing ? 0 : rp.lateral || 0, x: rp.ox, z: rp.oz });
    }
    marks.push({ kind: 'finish', label: 'Ziel', path: w.finish.path, s: w.finish.s - 60, x: w.finish.x, z: w.finish.z });
    return { lines, marks };
  }

  // ---------- Fotomodus: Zeit steht, freie Kamera, Filter ----------
  setPhoto(on) {
    const g = this.g, c = g.cheats;
    if (on === !!c.photo) return;
    c.photo = on;
    if (on) {
      this.markCheat();
      this.photoFreeze = c.freeze;
      c.freeze = true;
      const sk = g.skier, cam = g.camera;
      const p = this.photo;
      p.center.copy(sk.pos).y += 1.1 * (c.size || 1);
      const d = cam.position.clone().sub(p.center);
      p.dist = clamp(d.length(), 2, 60);
      p.yaw = Math.atan2(d.x, d.z);
      p.pitch = clamp(Math.asin(d.y / (p.dist || 1)), -0.2, 1.4);
      this.bindPhotoInput(true);
    } else {
      c.freeze = !!this.photoFreeze;
      this.bindPhotoInput(false);
      g.chase?.snap?.(g.skier);
    }
  }

  bindPhotoInput(on) {
    const canvas = this.g.renderer.domElement, p = this.photo;
    if (on && !this.photoH) {
      const ptrs = new Map();
      let pinch = 0;
      const h = {
        down: (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture?.(e.pointerId); },
        move: (e) => {
          const last = ptrs.get(e.pointerId);
          if (!last) return;
          if (ptrs.size === 2) {
            const [a, b] = [...ptrs.values()];
            const d0 = Math.hypot(a.x - b.x, a.y - b.y);
            last.x = e.clientX; last.y = e.clientY;
            const [a2, b2] = [...ptrs.values()];
            const d1 = Math.hypot(a2.x - b2.x, a2.y - b2.y);
            if (pinch && d0) p.dist = clamp(p.dist * (d0 / d1), 1.5, 80);
            pinch = 1;
            return;
          }
          p.yaw -= (e.clientX - last.x) * 0.006;
          p.pitch = clamp(p.pitch + (e.clientY - last.y) * 0.005, -0.35, 1.45);
          last.x = e.clientX; last.y = e.clientY;
        },
        up: (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; },
        wheel: (e) => { e.preventDefault(); p.dist = clamp(p.dist * Math.exp(e.deltaY * 0.0012), 1.5, 80); },
        key: (e) => {
          if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
          if (e.type === 'keydown' && (e.code === 'Escape' || e.code === 'KeyP')) { e.stopImmediatePropagation(); e.preventDefault(); this.onPhotoExit?.(); return; }
          if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft'].includes(e.code)) {
            e.stopImmediatePropagation();
            if (e.type === 'keydown') p.keys.add(e.code); else p.keys.delete(e.code);
          }
        },
      };
      canvas.addEventListener('pointerdown', h.down);
      addEventListener('pointermove', h.move);
      addEventListener('pointerup', h.up);
      addEventListener('pointercancel', h.up);
      canvas.addEventListener('wheel', h.wheel, { passive: false });
      addEventListener('keydown', h.key, true);
      addEventListener('keyup', h.key, true);
      this.photoH = h;
    } else if (!on && this.photoH) {
      const h = this.photoH;
      canvas.removeEventListener('pointerdown', h.down);
      removeEventListener('pointermove', h.move);
      removeEventListener('pointerup', h.up);
      removeEventListener('pointercancel', h.up);
      canvas.removeEventListener('wheel', h.wheel);
      removeEventListener('keydown', h.key, true);
      removeEventListener('keyup', h.key, true);
      this.photoH = null;
      p.keys.clear();
    }
  }

  updatePhotoCam(dt) {
    const p = this.photo, cam = this.g.camera, k = p.keys;
    // freie Kamera (Noclip): WASD/Pfeile verschieben, Q/E bzw. Leertaste/Shift hoch/runter
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const up = (k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') || k.has('ShiftLeft') ? 1 : 0);
    const sp = 14 * dt * Math.max(1, p.dist / 8);
    p.center.x += (-Math.sin(p.yaw) * fwd + Math.cos(p.yaw) * side) * sp;
    p.center.z += (-Math.cos(p.yaw) * fwd - Math.sin(p.yaw) * side) * sp;
    p.center.y += up * sp;
    const cp = Math.cos(p.pitch);
    cam.position.set(p.center.x + Math.sin(p.yaw) * cp * p.dist, p.center.y + Math.sin(p.pitch) * p.dist, p.center.z + Math.cos(p.yaw) * cp * p.dist);
    const ground = this.g.world.surface(cam.position.x, cam.position.z) + 0.4;
    if (cam.position.y < ground) cam.position.y = ground;
    cam.lookAt(p.center);
  }
}

function mixEnv(a, b, t) {
  const out = {};
  for (const k of Object.keys(a)) {
    if (typeof a[k] === 'number') out[k] = a[k] + (b[k] - a[k]) * t;
    else out[k] = `#${col(a[k]).lerp(col(b[k]), t).getHexString()}`;
  }
  return out;
}
