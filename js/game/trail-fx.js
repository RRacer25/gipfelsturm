// Spuren-Effekte (Shop): Glitzer, Glut, Polarlicht-Band und Eiskristalle hinter dem Fahrer.
// Günstig: ein einziges Points-Objekt mit festem Puffer, additiv gemischt. Auf „Niedrig“ aus (außer in der Vorschau).

import * as THREE from 'three';

export const TRAILS = [
  { id: 'tr_sparkle', name: 'Schneeglitzer', desc: 'Funkelnde Schneekristalle hinter dir', rarity: 'rare', price: 350 },
  { id: 'tr_ice', name: 'Eiskristalle', desc: 'Sternförmige Eiskristalle, die langsam zu Boden schweben', rarity: 'epic', price: 600 },
  { id: 'tr_ember', name: 'Glutspur', desc: 'Glühende Funken steigen hinter dir auf', rarity: 'epic', price: 650 },
  { id: 'tr_aurora', name: 'Polarlicht-Band', desc: 'Ein schimmerndes Band in Grün, Türkis und Violett. Nur im Tagesangebot.', rarity: 'legendary', price: 1300, rotation: true },
];
export const trailById = (id) => TRAILS.find((t) => t.id === id) || null;

const vert = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
attribute float aShape;
varying float vAlpha;
varying vec3 vColor;
varying float vShape;
uniform float uScale;
void main(){
  vAlpha = aAlpha; vColor = aColor; vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const frag = `
varying float vAlpha;
varying vec3 vColor;
varying float vShape;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float a;
  if (vShape > 0.5) {
    // Stern: zwei schmale Balken plus Kern
    float bar = min(abs(c.x), abs(c.y));
    float diag = min(abs(c.x + c.y), abs(c.x - c.y)) * 0.7071;
    a = max(smoothstep(0.06, 0.0, bar), smoothstep(0.05, 0.0, diag) * 0.7) * smoothstep(0.5, 0.15, length(c));
    a = max(a, smoothstep(0.12, 0.0, length(c)));
  } else {
    float d = dot(c, c);
    if (d > 0.25) discard;
    a = smoothstep(0.25, 0.0, d);
  }
  // vormultipliert: halb deckend, halb additiv – leuchtet im Dunkeln und bleibt auf weißem Schnee sichtbar
  gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha * 0.75);
}`;

const tmpC = new THREE.Color();

export class TrailFx {
  constructor(scene, max = 420) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.shape = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.next = 0;
    this.acc = 0;
    this.t = 0;
    this.live = 0;
    const geo = new THREE.BufferGeometry();
    const dyn = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', dyn(this.pos, 3));
    geo.setAttribute('aSize', dyn(this.size, 1));
    geo.setAttribute('aAlpha', dyn(this.alpha, 1));
    geo.setAttribute('aColor', dyn(this.col, 3));
    geo.setAttribute('aShape', dyn(this.shape, 1));
    this.uniforms = { uScale: { value: 600 } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
    scene.add(this.points);
    this.geo = geo;
    this._f = new THREE.Vector3();
  }

  setViewport(h) {
    this.uniforms.uScale.value = h * 0.9;
  }

  dispose() {
    this.points.removeFromParent();
    this.geo.dispose();
    this.points.material.dispose();
  }

  spawn(kind, x, y, z, vx, vy, vz, life, size, r, g, b, shape = 0) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b;
    this.maxLife[i] = this.life[i] = life;
    this.size0[i] = this.size[i] = size;
    this.shape[i] = shape;
    this.kind[i] = kind;
  }

  // id: Effekt (look.trail); p: Fußpunkt; fwd: Blickrichtung; speed in m/s; rate: Faktor (Vorschau: langsamer Fahrer)
  emit(dt, id, p, fwd, speed, rate = 1) {
    if (!trailById(id)) return;
    const R = Math.random;
    const per = id === 'tr_aurora' ? 70 : id === 'tr_ember' ? 45 : id === 'tr_ice' ? 26 : 40; // Teilchen pro Sekunde
    this.acc += dt * per * rate * Math.min(1.6, 0.35 + speed / 18);
    const bx = p.x - fwd.x * 0.35, bz = p.z - fwd.z * 0.35;
    while (this.acc >= 1) {
      this.acc -= 1;
      const ox = (R() - 0.5) * 0.5, oz = (R() - 0.5) * 0.5;
      switch (id) {
        case 'tr_sparkle': {
          const w = 0.75 + R() * 0.25;
          this.spawn(0, bx + ox, p.y + 0.05 + R() * 0.4, bz + oz, (R() - 0.5) * 0.6, 0.3 + R() * 0.6, (R() - 0.5) * 0.6, 0.6 + R() * 0.6, 0.09 + R() * 0.08, w * 0.72, w * 0.9, 1, R() < 0.35 ? 1 : 0);
          break;
        }
        case 'tr_ember': {
          tmpC.setHSL(0.02 + R() * 0.08, 1, 0.5 + R() * 0.15);
          this.spawn(1, bx + ox, p.y + 0.1 + R() * 0.2, bz + oz, (R() - 0.5) * 0.8, 1.2 + R() * 1.4, (R() - 0.5) * 0.8, 0.7 + R() * 0.7, 0.06 + R() * 0.07, tmpC.r * 1.4, tmpC.g * 1.2, tmpC.b, 0);
          break;
        }
        case 'tr_aurora': {
          // Band: Teilchen bleiben fast stehen, Farbe wandert über die Zeit; Höhe schwingt sanft
          const hue = 0.55 + 0.22 * Math.sin(this.t * 0.9 + R() * 0.4); // Grün – Türkis – Violett
          tmpC.setHSL(hue, 1, 0.5);
          const hgt = 0.3 + 0.35 * (0.5 + 0.5 * Math.sin(this.t * 2.1)) + R() * 0.5;
          this.spawn(2, bx + ox * 0.4, p.y + hgt, bz + oz * 0.4, 0, 0.15 + R() * 0.1, 0, 1.4 + R() * 0.6, 0.22 + R() * 0.12, tmpC.r, tmpC.g, tmpC.b, 0);
          break;
        }
        case 'tr_ice': {
          const w = 0.7 + R() * 0.3;
          this.spawn(3, bx + ox, p.y + 0.3 + R() * 0.6, bz + oz, (R() - 0.5) * 0.4, 0.2 + R() * 0.3, (R() - 0.5) * 0.4, 1.4 + R() * 0.8, 0.16 + R() * 0.1, 0.55 * w, 0.9 * w, 1, 1);
          break;
        }
        default: break;
      }
    }
  }

  update(dt) {
    this.t += dt;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      live++;
      this.life[i] -= dt;
      const k = i * 3, f = Math.max(0, this.life[i] / this.maxLife[i]);
      const kind = this.kind[i];
      if (kind === 1) { this.vel[k + 1] -= 0.6 * dt; this.col[k + 1] *= 1 - dt * 0.8; } // Glut kühlt ab (wird röter)
      else if (kind === 3) { this.vel[k + 1] -= 0.5 * dt; this.vel[k + 1] = Math.max(this.vel[k + 1], -0.4); }
      else if (kind === 0) this.vel[k + 1] -= 0.3 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (kind === 0) this.alpha[i] = f * (0.55 + 0.45 * Math.sin(this.t * 22 + i * 1.7)); // Funkeln
      else if (kind === 2) this.alpha[i] = Math.sin(f * Math.PI) * 0.55;
      else this.alpha[i] = Math.min(1, f * 1.6);
      this.size[i] = this.size0[i] * (kind === 2 ? 0.7 + (1 - f) * 0.8 : 0.4 + f * 0.6);
    }
    this.live = live;
    this.points.visible = live > 0;
    if (live || this.wasLive) {
      for (const n of ['position', 'aSize', 'aAlpha', 'aColor', 'aShape']) this.geo.attributes[n].needsUpdate = true;
    }
    this.wasLive = live > 0;
  }
}
