// Schneespray (Bremsen, Carven, Landungen, Stürze) und leichter Schneefall um die Kamera.

import * as THREE from 'three';

const vert = `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
uniform float uScale;
void main(){
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const frag = `
varying float vAlpha;
uniform vec3 uColor;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  float a = smoothstep(0.25, 0.0, d) * vAlpha;
  gl_FragColor = vec4(uColor, a);
}`;

export class SnowSpray {
  constructor(scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 600 }, uColor: { value: new THREE.Color('#f6f9ff') } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
    this.geo = geo;
    this.density = 1;
  }

  setViewport(h) {
    this.uniforms.uScale.value = h * 0.9;
  }

  emit(p, v, count, spread = 1.5, size = 0.35, life = 0.9) {
    count = Math.round(count * this.density);
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.3;
      this.pos[i * 3 + 1] = p.y + Math.random() * 0.15;
      this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.3;
      this.vel[i * 3] = v.x + (Math.random() - 0.5) * spread;
      this.vel[i * 3 + 1] = v.y + Math.random() * spread * 0.8;
      this.vel[i * 3 + 2] = v.z + (Math.random() - 0.5) * spread;
      this.maxLife[i] = this.life[i] = life * (0.6 + Math.random() * 0.6);
      this.size[i] = size * (0.6 + Math.random() * 0.9);
    }
  }

  update(dt) {
    const drag = Math.exp(-2.4 * dt);
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k] *= drag; this.vel[k + 2] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 4.5 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.max(0, f) * 0.85;
      this.size[i] *= 1 + dt * 0.9;
    }
    // Leistung: ohne lebende Teilchen nichts hochladen (ein letztes Mal, damit alle Alphas 0 sind)
    const idle = alive === 0 && this._idle;
    this._idle = alive === 0;
    this.points.visible = !idle;
    if (idle) return;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
  }
}

// Schneeflocken in einem Würfel um die Kamera
export class Snowfall {
  constructor(scene, count = 1500) {
    this.count = count;
    this.box = 60;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const alpha = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.box;
      pos[i * 3 + 1] = Math.random() * this.box * 0.6;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.box;
      size[i] = 0.06 + Math.random() * 0.08;
      alpha[i] = 0.5 + Math.random() * 0.4;
    }
    this.offsets = pos;
    const geo = new THREE.BufferGeometry();
    this.world = new Float32Array(count * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.world, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    this.uniforms = { uScale: { value: 600 }, uColor: { value: new THREE.Color('#ffffff') } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.geo = geo;
    this.t = 0;
  }

  setViewport(h) {
    this.uniforms.uScale.value = h * 0.9;
  }

  update(dt, cam, vel) {
    this.t += dt;
    const b = this.box;
    const o = this.offsets;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      o[k + 1] -= dt * (1.1 + (i % 7) * 0.12);
      o[k] += Math.sin(this.t * 0.7 + i) * dt * 0.4 - (vel ? vel.x * dt * 0.0 : 0);
      if (o[k + 1] < -b * 0.3) o[k + 1] += b * 0.6;
      // um die Kamera wickeln
      let x = o[k] - cam.x, z = o[k + 2] - cam.z;
      x = ((((x + b / 2) % b) + b) % b) - b / 2;
      z = ((((z + b / 2) % b) + b) % b) - b / 2;
      this.world[k] = cam.x + x;
      this.world[k + 1] = cam.y + o[k + 1];
      this.world[k + 2] = cam.z + z;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
