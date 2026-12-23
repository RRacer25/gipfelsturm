// 3D-Fahrer mit Gelenken, wahlweise auf Ski oder Snowboard. Lokale Achsen: +z vorne, +y oben, +x links.
// pose() setzt Hocke, Kurvenlage, Arme, Stockeinsatz und eine federnde Oberkörper-Dynamik prozedural.

import * as THREE from 'three';
import { skinById } from './skins.js';
import { buildGearSet, poleGeos, gearKind } from './gear.js';
import { clothNormal, addWind, jacketPattern } from './cloth.js';
import { shellGeo, crumple, iridiumTexture, mirrorLensTexture, gloveGeometry, thumbGeometry } from './outfit.js';
import { buildFace, domeGeometry, edgeFn } from './face.js';
import { Hair } from './hair.js';
import { hatCapTexture, hatSurface, shopLensMaterial } from './shop-outfits.js';
import { applyOutfit, outfitGloss, jacketTexture, sleeveTexture, legTexture, helmetTexture, cuffTexture, strapTexture } from './sponsor-outfit.js';

export const DEFAULT_LOOK = {
  jacket: '#e8352b',
  pants: '#1f2630',
  helmet: '#f4f6f8',
  skis: '#1a7cf0',
  goggles: '#ff9a1f',
  gloves: '#15181c',
  accent: '#15181c',
  fit: 'free',
  head: 'beanie',
  pattern: 'split',
  equip: 'ski',
  skiSkin: 'std',
  boardSkin: 'std',
  jacketStyle: 'shell', // 'shell' | 'anorak' | 'puffer'
  pantsStyle: 'baggy', // 'baggy' | 'slim'
  goggleStyle: 'cyl', // 'cyl' | 'sphere'
  lens: 'mirror', // 'mirror' | 'iridium' | 'smoke'
  hands: 'gloves', // 'gloves' | 'mittens'
  pack: 'none', // 'none' | 'pack'
  skin: 'light', // Hautton, siehe SKIN_TONES
  face: 'oval', // 'oval' | 'square' | 'narrow'
  beard: 'none', // 'none' | 'stubble' | 'beard'
  eyes: 'brown', // 'brown' | 'blue' | 'green' | 'grey'
  gogglePos: 'auto', // 'auto' (Vorschau Stirn, Fahren Augen) | 'eyes' | 'forehead'
  hair: 'long', // 'short' | 'ponytail' | 'long' | 'braids' | 'curls'
  hairColor: '#3a2a20',
  outfit: 'none', // 'none' = eigene Kleidung, sonst Sponsor-Outfit (z. B. 'sp_knusper', 'sp_knusper_pro')
  // Shop-Sachen (js/player/shop-outfits.js, js/game/trail-fx.js): 'none' = keine
  hat: 'none', glove: 'none', packStyle: 'none', trail: 'none',
};

// Teile, deren Wechsel das Modell neu aufbaut
const SHAPE_KEYS = ['fit', 'head', 'jacketStyle', 'pantsStyle', 'goggleStyle', 'lens', 'hands', 'pack', 'skin', 'face', 'beard', 'eyes', 'hair', 'hairColor', 'outfit', 'hat', 'glove', 'packStyle'];

// Alte Spielstände: Rennanzug hatte immer schmale Hose und Rucksack
export function upgradeLook(saved = {}) {
  const l = { ...saved };
  if (l.fit === 'race') {
    if (!l.pantsStyle) l.pantsStyle = 'slim';
    if (!l.pack) l.pack = 'pack';
  }
  return { ...DEFAULT_LOOK, ...l };
}

const THIGH = 0.45, SHIN = 0.46, ANKLE = 0.13;
const SKI_FOOT_X = 0.115;
const STANCE = -1.35; // Snowboard: Körper quer zum Brett (Regular, linker Fuß vorne), leicht geöffnet
const BOARD_FEET = 0.27; // Abstand der Bindungen von der Brettmitte
const AXIS_Z = new THREE.Vector3(0, 0, 1), AXIS_Y = new THREE.Vector3(0, 1, 0);
const NO_CONTACT = [{ dy: 0, pitch: 0 }, { dy: 0, pitch: 0 }];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class SkierModel {
  static envMap = null; // wird vom Spiel gesetzt, sobald der Renderer da ist

  constructor(look = DEFAULT_LOOK) {
    this.look = { ...DEFAULT_LOOK, ...look };
    this.eff = applyOutfit(this.look); // Optik mit Sponsor-Outfit (Farben ersetzt, Gesicht/Haare/Schnitt bleiben)
    this.root = new THREE.Group();
    this.root.name = 'skier';
    this.mats = {};
    this.equip = gearKind(this.look);
    this.build();
    this.buildGear();
    this.crouch = 0.2;
    this.flail = 0;
    this.firstPerson = false;
    this.dyn = { pitch: 0, pitchV: 0, roll: 0, rollV: 0 };
    this.plant = [0, 0];
    this.lastSteer = 0;
    this.flutter = { x: 0, vx: 0 };
  }

  mat(key, opts = {}) {
    const m = new THREE.MeshStandardMaterial({
      color: this.eff[key] ?? opts.color,
      roughness: opts.rough ?? 0.7,
      metalness: opts.metal ?? 0,
      envMap: SkierModel.envMap,
      envMapIntensity: opts.env ?? 0.5,
    });
    if (key) this.mats[key] = m;
    return m;
  }

  plain(color, rough = 0.6, metal = 0, env = 0.4) {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMap: SkierModel.envMap, envMapIntensity: env });
  }

  setLook(look) {
    const before = this.look;
    this.look = { ...this.look, ...look };
    this.eff = applyOutfit(this.look);
    for (const [k, m] of Object.entries(this.mats)) {
      const key = m.userData.key || k;
      if (typeof this.eff[key] === 'string' && this.eff[key][0] === '#') m.color.set(this.eff[key]);
    }
    if (this.trimMat) this.trimMat.color.set(this.eff.trim || this.eff.goggles);
    if (SHAPE_KEYS.some((k) => before[k] !== this.look[k])) {
      this.equip = gearKind(this.look);
      return this.rebuild();
    }
    this.updateColors();
    const gearChanged = before.equip !== this.look.equip || before.equipBase !== this.look.equipBase || before.skiSkin !== this.look.skiSkin || before.boardSkin !== this.look.boardSkin
      || (before.skis !== this.look.skis && this.currentSkin() === 'std');
    if (gearChanged) {
      this.equip = gearKind(this.look);
      this.buildGear();
      this.root.traverse((o) => { if (o.isMesh) o.castShadow = this.castShadow ?? true; });
    }
  }

  currentSkin() {
    return this.equip === 'board' ? this.look.boardSkin : this.look.skiSkin;
  }

  // Farben, die von mehreren Teilen abhängen (Muster, Ärmel, Kapuze, Bündchen) neu setzen
  updateColors() {
    if (!this.shade) return;
    const L = this.eff;
    const tone = (hex, k) => {
      const c = new THREE.Color(hex);
      const hsl = {};
      c.getHSL(hsl);
      return c.setHSL(hsl.h, hsl.s * 0.9, hsl.l > 0.6 ? hsl.l * 0.55 : hsl.l < 0.15 ? hsl.l + 0.12 : hsl.l * k);
    };
    const pat = L.pattern || 'solid';
    const accent = L.accent || '#15181c';
    const style = ['anorak', 'puffer'].includes(L.jacketStyle) ? L.jacketStyle : 'shell';
    const sponsor = pat === 'sponsor' ? L.sponsorOutfit : null;
    const tex = sponsor ? jacketTexture(sponsor, style, this.hemY0 ?? -0.19) : jacketPattern(pat, L.jacket, accent, L.goggles, style);
    const jm = this.jacketMat;
    if (tex) { jm.map = tex; jm.color.set('#ffffff'); } else { jm.map = null; jm.color.set(L.jacket); }
    // Lack-Glanz (nur RRacer Pro); sonst die ursprüngliche Stoff-Rauheit
    if (jm.userData.baseRough == null) jm.userData.baseRough = jm.roughness;
    jm.roughness = (sponsor && outfitGloss(sponsor)) ?? jm.userData.baseRough;
    jm.needsUpdate = true;
    // Ärmel: bei „diagonal“ ein Ärmel in der Zweitfarbe, sonst Grundfarbe; Sponsor: Name bzw. Logo am Ärmel
    this.sleeveMats.forEach((m, i) => {
      const st = sponsor ? sleeveTexture(sponsor, i === 0 ? 1 : -1) : null;
      if ((m.map || null) !== st) { m.map = st; m.needsUpdate = true; }
      m.color.set(st ? '#ffffff' : i === 0 && pat === 'split' ? accent : L.jacket);
    });
    this.hoodMat.color.set(pat === 'block' ? accent : L.jacket);
    if (this.hemMat) this.hemMat.color.set(pat === 'split' ? accent : L.jacket);
    this.shade.jacket.color.copy(pat === 'solid' ? tone(L.jacket, 0.55) : new THREE.Color(accent));
    this.shade.pants.color.copy(tone(L.pants, 0.6));
    this.pocketMat.color.copy(tone(L.jacket, 0.82));
  }

  // alles neu bauen (Schnitt oder Kopfbedeckung gewechselt)
  rebuild() {
    const fp = this.firstPerson;
    // alte Geometrien, Materialien und eigene Normal-Maps freigeben (Muster-/Skin-Texturen sind geteilt)
    const mats = new Set();
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.isSkinnedMesh) o.skeleton.dispose();
      o.geometry.dispose();
      for (const m of [].concat(o.material)) mats.add(m);
    });
    for (const m of mats) {
      if (m.normalMap) m.normalMap.dispose();
      m.dispose();
    }
    this.root.clear();
    this.mats = {};
    this.gear = null;
    this.firstPerson = false;
    this.build();
    this.buildGear();
    this.setFirstPerson(fp);
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = this.castShadow ?? true; });
  }

  build() {
    const L = this.eff;
    const sponsor = L.sponsorOutfit || null;
    const free = L.fit !== 'race'; // Freeride: weit geschnitten; Rennanzug: eng
    const style = ['anorak', 'puffer'].includes(L.jacketStyle) ? L.jacketStyle : 'shell';
    const baggy = L.pantsStyle !== 'slim';
    const head = ['helmet', 'skate', 'hood'].includes(L.head) ? L.head : 'beanie';
    const beanie = head === 'beanie';
    const puffer = style === 'puffer';
    // Wind für den Stoff (wird in pose() gesetzt)
    this.wind = this.wind || { uWind: { value: 0 }, uTime: { value: 0 } };
    const cloth = (m, kind, rep, loose, nscale = 0.8) => {
      const n = clothNormal(kind);
      if (n) {
        m.normalMap = n.clone();
        m.normalMap.needsUpdate = true;
        m.normalMap.repeat.set(rep[0], rep[1]);
        m.normalScale.set(nscale, nscale);
      }
      return addWind(m, this.wind, loose);
    };
    const soft = (rough = 0.62, env = 0.45) => this.plain('#ffffff', rough, 0, env);
    // Jacke: Muster-Textur; Shell/Anorak glatter Stoff mit Falten, Daune glänzend gesteppt
    this.jacketMat = puffer
      ? cloth(soft(0.38, 0.8), 'jacket', [1, 1], free ? 1.1 : 0.8, 0.9)
      : cloth(soft(0.6, 0.5), 'pants', [3, 2], free ? 1.5 : 1, 0.55);
    const jacket = this.jacketMat;
    const pants = cloth(this.mat('pants', { rough: 0.85, env: 0.35 }), 'pants', [2, 3], baggy ? 1.7 : 1.1, baggy ? 0.9 : 0.7);
    pants.side = THREE.DoubleSide; // offene Hosenbeine unten
    // Sponsor-Hose: Hosenbeine mit Streifen, links mit Logo (Bund und Taschen bleiben einfarbig)
    const shinBot0 = -THIGH - SHIN + (baggy ? 0.0 : 0.06);
    const legMats = sponsor ? [true, false].map((logo) => {
      const m = cloth(this.plain('#ffffff', 0.85, 0, 0.35), 'pants', [2, 3], baggy ? 1.7 : 1.1, baggy ? 0.9 : 0.7);
      m.map = legTexture(sponsor, shinBot0, logo);
      if (!m.map) m.color.set(L.pants);
      m.side = THREE.DoubleSide;
      return m;
    }) : [pants, pants];
    const jacketSoft = cloth(this.mat(null, { color: L.jacket, rough: 0.6, env: 0.45 }), 'pants', [2, 2], 1.6, 0.6);
    this.mats.jacketSoft = jacketSoft;
    jacketSoft.userData.key = 'jacket';
    const sleeveLoose = puffer ? 1 : free ? 2 : 1.4;
    this.sleeveMats = [0, 1].map(() => (puffer ? cloth(soft(0.38, 0.8), 'jacket', [1, 1], sleeveLoose, 0.9) : cloth(soft(), 'pants', [2, 2], sleeveLoose, 0.6)));
    this.hoodMat = cloth(soft(puffer ? 0.4 : 0.62), 'pants', [2, 2], 1.4, 0.6);
    this.hoodMat.side = THREE.DoubleSide;
    this.pocketMat = cloth(soft(0.7), 'pants', [2, 2], 1.2, 0.6);
    this.shade = {
      jacket: cloth(this.plain('#000', 0.7, 0, 0.35), 'gloves', [4, 1], 1.2, 0.7), // Bündchen, gerippt
      pants: cloth(this.plain('#000', 0.75, 0, 0.3), 'pants', [2, 2], 1, 0.6),
    };
    const helmet = this.mat('helmet', beanie ? { rough: 0.95, env: 0.2 } : { rough: 0.22, metal: 0.05, env: 1.0 });
    if (beanie) cloth(helmet, 'gloves', [6, 1], 0.4, 1.1); // Strickrippen
    const gloves = cloth(this.mat('gloves', { rough: L.gloveRough ?? 0.75, metal: L.gloveMetal || 0, env: L.gloveMetal ? 1.4 : 0.5 }), 'gloves', [1, 1], 0.3, 0.7);
    this.trimMat = this.plain(L.trim || L.goggles, 0.35, 0.2, 0.8); // Akzente in Brillenfarbe (Sponsor: Firmenfarbe)
    const dark = this.plain('#14171c', 0.6, 0, 0.3);
    const strapM = this.plain('#1c2026', 0.8);
    this.dark = dark;
    const cast = (m) => { m.castShadow = true; return m; };
    const add = (parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (shadow) m.castShadow = true;
      parent.add(m);
      return m;
    };
    this.flaps = [];
    this.pack = null;
    this.pom = null;

    // Körper-Gruppe: beim Snowboard quer zum Brett gedreht
    this.body = new THREE.Group();
    this.root.add(this.body);

    // Becken (Hosenbund und Gesäß)
    this.pelvis = new THREE.Group();
    this.body.add(this.pelvis);
    const hw = baggy ? 1 : 0.88;
    const hipRings = [
      { y: -0.13, rx: 0.15 * hw, rf: 0.11 * hw, rb: 0.13 * hw },
      { y: -0.05, rx: 0.175 * hw, rf: 0.125 * hw, rb: 0.145 * hw },
      { y: 0.06, rx: 0.17 * hw, rf: 0.12 * hw, rb: 0.13 * hw },
      { y: 0.13, rx: 0.15 * hw, rf: 0.105 * hw, rb: 0.115 * hw },
    ];
    add(this.pelvis, shellGeo(hipRings, { segs: 18, pow: 2.3, capTop: true }), pants);
    if (!baggy) {
      const belt = add(this.pelvis, new THREE.CylinderGeometry(0.135, 0.135, 0.04, 16, 1, true), strapM, 0, 0.1, 0, false);
      belt.scale.z = 0.78;
    }

    // Beine (im Körperraum, per IK ausgerichtet). Baggy: weite Hose mit Stauchfalten über dem Schuh
    this.legs = [];
    const legFold = (amp, k, seed) => (a, t) => amp * (Math.sin(t * k + a * 2 + seed) * 0.6 + Math.sin(t * k * 2.3 - a * 3 + seed * 1.7) * 0.4);
    for (const side of [1, -1]) {
      const thigh = new THREE.Group();
      thigh.rotation.order = 'ZXY';
      thigh.position.set(side * 0.095, 0, 0); // Grundstellung (für das Skinning des Jackensaums)
      const tr = baggy ? [0.124, 0.116, 0.106] : [0.098, 0.086, 0.076];
      const sr = baggy ? [0.104, 0.11, 0.13] : [0.074, 0.07, 0.086];
      // Hosenbein als ein Schlauch von der Hüfte bis zum Schuh, am Knie weich gebogen (Skinning statt Kniekugel)
      const kneeR = Math.max(tr[2], sr[0]);
      const stack = (a, t) => (t < 0.12 ? t / 0.12 : 1) * (baggy ? 0.03 + 0.07 * (1 - t) * (1 - t) : 0.012) * (Math.sin((1 - t) * 26 + a * 2 + side) * 0.6 + Math.sin((1 - t) * 47 - a * 3) * 0.4);
      const thighFold = legFold(baggy ? 0.045 : 0.015, 9, side);
      const shinBot = -THIGH - SHIN + (baggy ? 0.0 : 0.06);
      const legGeo = shellGeo([
        { y: shinBot, rx: sr[2], rf: sr[2] * 1.05, rb: sr[2] },
        { y: -THIGH - SHIN * 0.45, rx: sr[1], rf: sr[1], rb: sr[1] * 1.03 },
        { y: -THIGH - 0.06, rx: kneeR * 0.98, rf: kneeR, rb: kneeR * 0.98 },
        { y: -THIGH, rx: kneeR, rf: kneeR * 1.06, rb: kneeR },
        { y: -THIGH + 0.08, rx: tr[2] * 1.04, rf: tr[2] * 1.04, rb: tr[2] * 1.04 },
        { y: -THIGH * 0.5, rx: tr[1], rf: tr[1], rb: tr[1] * 1.05 },
        { y: -0.02, rx: tr[0], rf: tr[0], rb: tr[0] },
        { y: 0.06, rx: tr[0] * 0.8, rf: tr[0] * 0.8, rb: tr[0] * 0.8 },
      ], {
        segs: 16, sub: 3, capTop: true,
        fold: (a, t, y) => {
          if (y > -0.03) return 0;
          const k = sstep(-THIGH - 0.04, -THIGH + 0.04, y); // Übergang Schienbein → Oberschenkel
          const ts = clamp((y - shinBot) / (-THIGH + 0.03 - shinBot), 0, 1);
          return stack(a, ts) * (1 - k) + thighFold(a, clamp(-y / THIGH, 0, 1)) * k;
        },
      });
      const shin = new THREE.Group();
      shin.position.y = -THIGH;
      this.skinTube(legGeo, legMats[side > 0 ? 0 : 1], thigh, [thigh, shin], (x, y) => {
        const w = sstep(-THIGH + 0.08, -THIGH - 0.08, y);
        return [1 - w, w];
      });
      if (baggy) {
        // Beintasche außen am Oberschenkel mit Patte
        const pocket = add(thigh, new THREE.BoxGeometry(0.03, 0.12, 0.1), pants, side * (tr[1] + 0.008), -THIGH * 0.55, 0.0);
        pocket.rotation.z = side * 0.06;
        add(thigh, new THREE.BoxGeometry(0.036, 0.03, 0.105), pants, side * (tr[1] + 0.012), -THIGH * 0.55 + 0.06, 0.0, false);
        if (side > 0 && !sponsor) {
          // Aufnäher in Brillenfarbe
          const patch = add(thigh, new THREE.PlaneGeometry(0.05, 0.035), this.trimMat, tr[0] * 0.75, -0.08, tr[0] * 0.68, false);
          patch.rotation.y = 0.85;
        }
      }
      thigh.add(shin);
      this.body.add(thigh);
      this.legs.push({ thigh, shin, side, foot: new THREE.Vector3() });
    }

    // Oberkörper: Jacke aus Ringen (Superellipse), Freeride lang mit abgesenktem Rücken
    this.torso = new THREE.Group();
    this.pelvis.add(this.torso);
    const W = free ? (puffer ? 1.07 : 1) : puffer ? 0.94 : 0.86;
    const hemY = free ? (puffer ? -0.1 : style === 'anorak' ? -0.15 : -0.19) : -0.03;
    this.hemY0 = hemY; // für die Sponsor-Jacke (Lage von Brust- und Rückenlogo)
    const drop = free ? (puffer ? 0.03 : 0.08) : 0.02;
    const tor = [
      { y: hemY, rx: 0.218, rf: 0.17, rb: 0.175, drop },
      { y: hemY + 0.07, rx: 0.214, rf: 0.166, rb: 0.17, drop: drop * 0.4 },
      { y: 0.06, rx: 0.205, rf: 0.155, rb: 0.16 },
      { y: 0.2, rx: 0.202, rf: 0.152, rb: 0.157 },
      { y: 0.32, rx: 0.214, rf: 0.162, rb: 0.16 },
      { y: 0.41, rx: 0.226, rf: 0.158, rb: 0.162 },
      { y: 0.465, rx: 0.218, rf: 0.142, rb: 0.152 },
      { y: 0.51, rx: 0.18, rf: 0.115, rb: 0.13 },
      { y: 0.545, rx: 0.12, rf: 0.088, rb: 0.098 },
      { y: 0.565, rx: 0.08, rf: 0.07, rb: 0.075 },
    ].map((r) => (r.y < 0.45 || !free ? { ...r, rx: r.rx * W, rf: r.rf * W, rb: r.rb * W } : r));
    // Falten: weiter Stoff wirft unten Wellen, Daune bauscht sich in Kammern
    const rows = 7.5;
    const torsoFold = puffer
      ? (a, t, y) => (y < 0.47 ? 0.055 * (Math.pow(Math.abs(Math.sin(Math.PI * rows * ((y - hemY) / (0.565 - hemY)))), 0.6) - 0.55) : 0)
      : (a, t, y) => (free ? 0.022 : 0.008) * (y < 0.42 ? 1 : 0.3) * (Math.sin(a * 5 + y * 11) * 0.55 + Math.sin(a * 9 - y * 23 + 1.3) * 0.3 + Math.sin(a * 3 + 2) * 0.15);
    const chest = add(this.torso, shellGeo(tor, { segs: 32, pow: 2.5, sub: puffer ? 6 : 3, fold: torsoFold, capTop: true }), jacket);
    this.chest = chest;
    const hemSkin = [chest]; // Teile, deren Saum vorne den Oberschenkeln folgt
    const yAt = (y, key) => {
      // Radius des Rumpfs auf Höhe y (für Anbauteile)
      for (let i = 0; i < tor.length - 1; i++) {
        if (y <= tor[i + 1].y) { const f = (y - tor[i].y) / (tor[i + 1].y - tor[i].y); return tor[i][key] + (tor[i + 1][key] - tor[i][key]) * Math.max(0, f); }
      }
      return tor[tor.length - 1][key];
    };
    // Saum: gerippter Bund (Anorak/Daune) bzw. Kordelzug (Shell)
    if (style !== 'shell' || !free) {
      const hem = add(this.torso, shellGeo([
        { y: hemY - 0.005, rx: tor[0].rx, rf: tor[0].rf, rb: tor[0].rb, drop },
        { y: hemY + 0.04, rx: tor[0].rx, rf: tor[0].rf, rb: tor[0].rb, drop: drop * 0.8 },
      ], { segs: 32, pow: 2.5, fold: (a, t, y) => torsoFold(a, t, y) * 0.5 + 0.012 }), this.shade.jacket);
      hem.scale.set(1.012, 1, 1.012);
      hemSkin.push(hem);
    }
    if (style === 'anorak') {
      // Bauchtasche (Känguru-Tasche) vorne, leicht ausgebeult
      const pk = add(this.torso, shellGeo([
        { y: 0.0, rx: 0.17 * W, rf: 0.172 * W, rb: 0.1 },
        { y: 0.08, rx: 0.172 * W, rf: 0.175 * W, rb: 0.1 },
        { y: 0.16, rx: 0.16 * W, rf: 0.165 * W, rb: 0.1 },
      ], { segs: 12, pow: 2.5, aStart: -0.85, aLen: 1.7 }), this.pocketMat);
      pk.scale.set(1, 1, 1.02);
      hemSkin.push(pk);
      // Taschenschlitze seitlich
      for (const s of [1, -1]) {
        const slot = add(this.torso, new THREE.BoxGeometry(0.008, 0.11, 0.012), dark, s * 0.125 * W, 0.08, 0.15 * W, false);
        slot.rotation.set(0, s * 0.7, s * 0.25);
        hemSkin.push(slot);
      }
    } else if (style === 'shell') {
      // aufgesetzte Seitentaschen mit Patten
      for (const s of [1, -1]) {
        const flap = add(this.torso, new THREE.BoxGeometry(0.1, 0.03, 0.014), this.pocketMat, s * 0.135 * W, 0.2, yAt(0.2, 'rf') * 0.86, false);
        flap.rotation.set(-0.1, s * 0.62, 0);
      }
      // Reißverschluss-Zipper vorne
      add(this.torso, new THREE.BoxGeometry(0.018, 0.035, 0.008), this.trimMat, 0.005, 0.42, yAt(0.42, 'rf') + 0.004, false);
    } else if (puffer) {
      add(this.torso, new THREE.BoxGeometry(0.018, 0.035, 0.008), this.trimMat, 0.005, 0.44, yAt(0.44, 'rf') + 0.012, false);
    }
    if (!free) {
      // Rennanzug: Schulterpasse und Streifen
      const yokeProf = [[0.186, 0.4], [0.192, 0.43], [0.17, 0.5], [0.105, 0.556], [0.0, 0.565]].map(([r, y]) => new THREE.Vector2(r, y));
      const yoke = add(this.torso, new THREE.LatheGeometry(yokeProf, 18), this.shade.jacket);
      yoke.scale.set(1.08 * W / 0.86, 1, 0.76 * W / 0.86);
      const stripe = add(this.torso, new THREE.CylinderGeometry(0.19, 0.19, 0.03, 20, 1, true), this.trimMat, 0, 0.36, 0, false);
      stripe.scale.set(yAt(0.36, 'rx') / 0.19 * 1.02, 1, yAt(0.36, 'rf') / 0.19 * 1.02);
    }
    // Rücken: Saum flattert im Wind
    const backFlap = new THREE.Group();
    const backY = hemY - drop;
    backFlap.position.set(0, backY + 0.02, 0);
    const bfGeo = shellGeo([
      { y: -0.045, rx: tor[0].rx * 1.01, rf: tor[0].rb, rb: tor[0].rb * 1.02 },
      { y: 0.0, rx: tor[0].rx, rf: tor[0].rb, rb: tor[0].rb },
    ], { segs: 10, aStart: Math.PI - 1.1, aLen: 2.2 });
    this.hemMat = cloth(this.plain(L.jacket, 0.6, 0, 0.45), 'pants', [2, 2], 1.6, 0.6);
    backFlap.add(cast(new THREE.Mesh(bfGeo, free && style === 'shell' ? this.hemMat : this.shade.jacket)));
    this.torso.add(backFlap);
    this.flaps.push({ obj: backFlap, kind: 'hem' });

    // Kragen: Shell hoch und vorne offen, Anorak mit Stehkragen, Daune dick
    const colH = puffer ? 0.1 : style === 'shell' ? 0.12 : 0.09;
    const collarGeo = shellGeo([
      { y: 0.5, rx: 0.115, rf: 0.098, rb: 0.112 },
      { y: 0.5 + colH * 0.5, rx: 0.104, rf: 0.093, rb: 0.104 },
      { y: 0.5 + colH, rx: 0.1, rf: 0.094, rb: 0.1 },
    ], { segs: 22, sub: 2, aStart: style === 'shell' ? 0.42 : 0.12, aLen: Math.PI * 2 - (style === 'shell' ? 0.84 : 0.24), fold: puffer ? (a, t) => 0.06 * Math.sin(t * Math.PI) : null });
    add(this.torso, collarGeo, this.hoodMat, 0, 0, -0.01);
    // Kapuze liegt im Nacken (nicht bei Rucksack oder wenn sie über dem Helm sitzt)
    const showHood = !puffer && head !== 'hood' && L.pack !== 'pack' && L.hair === 'short'; // sonst liegen die Haare darüber
    if (showHood) {
      const hood = new THREE.Group();
      // flach zusammengefallen auf dem Rücken, unterhalb des Kopfes
      hood.position.set(0, 0.54, -0.11);
      const hs = style === 'anorak' ? 1.06 : 1;
      const hg = crumple(new THREE.SphereGeometry(0.13, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), 0.05, 3);
      const hm = add(hood, hg, this.hoodMat, 0, -0.03, -0.03);
      hm.scale.set(1.12 * hs, 0.42 * hs, 0.72 * hs);
      hm.rotation.x = -0.95;
      const rim = add(hood, new THREE.TorusGeometry(0.1 * hs, 0.018, 6, 22), this.hoodMat, 0, 0.02, 0.0);
      rim.rotation.x = Math.PI / 2 - 0.55;
      rim.scale.set(1.18, 1, 1);
      this.torso.add(hood);
      this.flaps.push({ obj: hood, kind: 'hood' });
    }
    this.torsoShape = { torsoR: yAt, hemY: hemY - drop, pack: L.pack === 'pack' ? 0.17 * W + 0.05 + 0.085 : 0, hood: showHood };
    // Kordeln vorne am Kragen
    const cordM = this.plain('#e9edf2', 0.7);
    for (const s of [1, -1]) {
      const cord = new THREE.Group();
      cord.position.set(s * 0.045, 0.56, 0.095);
      add(cord, new THREE.CylinderGeometry(0.0045, 0.0045, 0.15, 4), cordM, 0, -0.075, 0, false);
      add(cord, new THREE.CylinderGeometry(0.008, 0.008, 0.022, 6), dark, 0, -0.155, 0, false);
      this.torso.add(cord);
      this.flaps.push({ obj: cord, kind: 'cord', side: s });
    }
    this.chestDepth = (y) => yAt(y, 'rf');

    if (L.pack === 'pack') this.buildPack(strapM, cast, W);
    // Halstuch unter dem Kragen
    add(this.torso, new THREE.CylinderGeometry(0.06, 0.078, 0.1, 16), gloves, 0, 0.58, 0);

    // Kopf: realistische Größe
    this.head = new THREE.Group();
    this.head.position.y = 0.705;
    this.head.scale.setScalar(1.05); // Kopfhöhe etwa 1/7,5 der Körpergröße
    this.torso.add(this.head);
    this.buildHead(head, { helmet, gloves, dark, cloth });
    // Augenpunkt für die Ego-Sicht
    this.eye = new THREE.Object3D();
    this.eye.position.set(0, 0.1, 0.1);
    this.head.add(this.eye);

    // Arme: weite Ärmel mit Falten, Bündchen über dem Handschuh, Stock mit Schlaufe
    this.arms = [];
    // Stöcke: Rohr in Skin-Farbe (wird in buildGear gesetzt)
    const PG = poleGeos();
    this.poleMat = this.plain('#c9ced6', 0.25, 0.85, 1.2);
    const A = free
      ? { sx: 0.194, sy: 0.44, sh: 0.082, u: [0.08, 0.072], f: [0.07, 0.078], e: 0.071 }
      : { sx: 0.196, sy: 0.46, sh: 0.078, u: [0.072, 0.062], f: [0.06, 0.06], e: 0.062 };
    if (puffer) { A.u = A.u.map((r) => r * 1.08); A.f = A.f.map((r) => r * 1.08); A.sh *= 1.06; A.e *= 1.08; }
    const mitts = L.hands === 'mittens';
    [1, -1].forEach((side, i) => {
      const sleeve = this.sleeveMats[i];
      const shoulder = new THREE.Group();
      shoulder.position.set(side * A.sx, A.sy, 0);
      this.torso.add(shoulder);
      const sFold = puffer
        ? (a, t) => 0.06 * (Math.pow(Math.abs(Math.sin(t * Math.PI * 3)), 0.6) - 0.5)
        : (a, t) => (free ? 0.05 : 0.02) * (Math.sin(t * 19 + a * 1.5 + side) * 0.6 + Math.sin(t * 31 - a * 2.5) * 0.4) * (0.4 + t * 0.6);
      const elbow = new THREE.Group();
      elbow.position.y = -0.29;
      shoulder.add(elbow);
      // Unterarm: unten weiter, Stoff staut sich am Handgelenk über dem Handschuh
      const cuffFold = puffer ? sFold : (a, t) => (free ? 0.03 + 0.06 * (1 - t) * (1 - t) : 0.02) * (Math.sin((1 - t) * 24 + a * 2 + side) * 0.6 + Math.sin((1 - t) * 41 - a * 3) * 0.4);
      // Ärmel als ein Schlauch von der Schulter bis zum Handgelenk: Schulter geht weich in den Rumpf über,
      // der Ellbogen biegt sich über Skinning (keine Kugelgelenke)
      const E = -0.29;
      const armGeo = shellGeo([
        { y: E - 0.255, rx: A.f[1], rf: A.f[1] * 1.04, rb: A.f[1] },
        { y: E - 0.13, rx: A.f[0], rf: A.f[0], rb: A.f[0] },
        { y: E - 0.03, rx: A.e * 0.98, rf: A.e * 0.98, rb: A.e },
        { y: E + 0.04, rx: A.e, rf: A.e, rb: A.e * 1.02 },
        { y: -0.15, rx: A.u[0], rf: A.u[0], rb: A.u[0] },
        { y: -0.04, rx: A.sh, rf: A.sh * 1.02, rb: A.sh * 1.04 },
        { y: 0.03, rx: A.sh * 0.9, rf: A.sh * 0.95, rb: A.sh * 0.98 },
        { y: 0.072, rx: A.sh * 0.48, rf: A.sh * 0.52, rb: A.sh * 0.55 },
      ], {
        segs: 16, sub: 3, capTop: true,
        fold: (a, t, y) => {
          const k = sstep(E - 0.03, E + 0.03, y);
          const lower = cuffFold(a, clamp((y - (E - 0.255)) / 0.255, 0, 1));
          const upper = sFold(a, clamp(-y / 0.3, 0, 1)) * sstep(0.04, -0.02, y);
          return lower * (1 - k) + upper * k;
        },
      });
      // Gewichte: Schulterkappe hängt teils am Rumpf (Deltamuskel dehnt sich), Unterarm am Ellbogen
      this.skinTube(armGeo, sleeve, shoulder, [this.torso, shoulder, elbow], (x, y) => {
        const we = sstep(E + 0.06, E - 0.06, y);
        const wt = 0.45 * sstep(-0.03, 0.06, y);
        return [wt, 1 - we - wt, we];
      });
      // Bündchen (innen) und Klett-Lasche
      add(elbow, new THREE.CylinderGeometry(A.f[1] * 0.92, A.f[1] * 0.95, 0.03, 14, 1, true), this.shade.jacket, 0, -0.248, 0, false);
      add(elbow, new THREE.BoxGeometry(0.03, 0.045, 0.012), this.shade.jacket, 0, -0.225, -side * 0 + A.f[1] * 1.02, false).rotation.x = 0.1;
      // Handschuh: Stulpe steckt unter dem Ärmel
      const gr = mitts ? [0.06, 0.068] : [0.053, 0.06];
      add(elbow, new THREE.CylinderGeometry(gr[0], gr[1], 0.07, 12), gloves, 0, -0.27, 0);
      const hand = new THREE.Group();
      hand.position.y = -0.31;
      elbow.add(hand);
      // Faust um den Stockgriff: modellierte Hand (Fingerrillen bzw. Fäustling), gebogener Daumen
      const fist = add(hand, gloveGeometry(mitts), gloves);
      fist.scale.x = side; // Handrücken außen
      const th = add(hand, thumbGeometry(mitts), gloves, -side * (mitts ? 0.03 : 0.027), mitts ? 0.018 : 0.022, mitts ? 0.036 : 0.032, false);
      th.rotation.set(1.75, 0, -side * 0.3);
      if (mitts) add(hand, new THREE.CylinderGeometry(0.05, 0.05, 0.01, 14, 1, true), this.trimMat, 0, 0.05, -0.004, false).scale.set(0.8, 1, 0.92); // Zugband
      else add(hand, new THREE.BoxGeometry(0.05, 0.012, 0.026), this.trimMat, side * 0.012, 0.046, 0.016, false); // Klettverschluss
      const pole = new THREE.Group();
      hand.add(pole);
      add(pole, PG.shaft, this.poleMat, 0, 0, 0);
      add(pole, PG.grip, dark, 0, 0, 0, false);
      add(pole, PG.accent, this.poleMat, 0, 0, 0, false);
      add(pole, PG.strap, strapM, 0, 0, 0, false);
      add(pole, PG.basket, dark, 0, 0, 0, false);
      this.arms.push({ shoulder, elbow, hand, pole, side });
    });
    this.skinHem(hemSkin);
    this.bindTubes();
    this.updateColors();
    this.root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  }

  // Schlauch (Ärmel, Hosenbein) über mehrere Gelenke: Gewichte je Vertex aus weights(x, y, z) → [w0, w1, …]
  skinTube(geo, mat, parent, bones, weights) {
    const P = geo.attributes.position, n = P.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const w = weights(P.getX(i), P.getY(i), P.getZ(i));
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = k < bones.length ? k : 0; sw[i * 4 + k] = w[k] || 0; }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.castShadow = true;
    sm.frustumCulled = false; // wird erst beim Zeichnen verformt
    parent.add(sm);
    (this.tubes || (this.tubes = [])).push({ sm, bones });
    return sm;
  }

  // alle Schläuche in der Grundstellung an ihre Gelenke binden
  bindTubes() {
    this.root.updateMatrixWorld(true);
    for (const { sm, bones } of this.tubes || []) sm.bind(new THREE.Skeleton(bones), sm.matrixWorld);
    this.tubes = [];
  }

  // Jacke unten vorne über Becken an die Oberschenkel binden (Skinning auf der GPU): beim Hocken legt sich
  // der Saum über die Beine, statt dass sie durch die Jacke stechen. Das Becken als Zwischenglied halbiert
  // die Knickwinkel, damit der Stoff nicht einfällt. Rücken bleibt am Oberkörper.
  skinHem(list) {
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton([this.torso, this.pelvis, this.legs[0].thigh, this.legs[1].thigh]);
    const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const v = new THREE.Vector3();
    for (const m of list) {
      const g = m.geometry, P = g.attributes.position;
      m.updateMatrix();
      const si = new Uint16Array(P.count * 4), sw = new Float32Array(P.count * 4);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m.matrix); // Rumpf-Koordinaten
        const front = sstep(-0.45, 0.55, v.z / Math.max(1e-4, Math.hypot(v.x, v.z)));
        const a = sstep(0.14, 0.0, v.y) * front; // Oberkörper → Becken
        const w = sstep(0.0, -0.14, v.y) * front; // Becken → Oberschenkel
        const l = clamp(0.5 + v.x / 0.12, 0, 1); // Anteil linkes Bein (+x)
        si.set([0, 1, 2, 3], i * 4);
        sw.set([1 - a, a - w, w * l, w * (1 - l)], i * 4);
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      const sm = new THREE.SkinnedMesh(g, m.material);
      sm.position.copy(m.position);
      sm.quaternion.copy(m.quaternion);
      sm.scale.copy(m.scale);
      sm.castShadow = m.castShadow;
      sm.frustumCulled = false; // Hülle wird erst beim Zeichnen verformt
      m.parent.add(sm);
      m.removeFromParent();
      sm.updateMatrixWorld(true);
      sm.bind(skel, sm.matrixWorld);
      if (m === this.chest) this.chest = sm;
    }
  }

  // Kopf mit Gesicht, Kopfbedeckung und Brille
  buildHead(head, { helmet, dark, cloth }) {
    const L = this.eff;
    const sponsor = L.sponsorOutfit || null;
    // Sponsor: Logo-Schale für Helm bzw. Mützen-Umschlag (eigene Materialien, weiß mit Textur)
    const logoMat = (tex, beanie) => {
      if (!tex) return helmet;
      const m = beanie ? cloth(this.plain('#ffffff', 0.95, 0, 0.2), 'gloves', [6, 1], 0.4, 1.1) : this.plain('#ffffff', 0.22, 0.05, 1.0);
      m.map = tex;
      return m;
    };
    // Shop-Helm/-Mütze hat Vorrang vor dem Sponsor-Logo; Gold/Carbon bekommen eigenen Glanz
    const hatOr = L.hatId || sponsor;
    const shellMat = (tex) => {
      const m = logoMat(tex);
      const sf = L.hatId && hatSurface(L.hatId);
      if (sf && m !== helmet) { m.roughness = sf.rough; m.metalness = sf.metal; m.envMapIntensity = sf.env; }
      return m;
    };
    const H = this.head;
    const add = (geo, mat, x = 0, y = 0, z = 0, shadow = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      H.add(m);
      return m;
    };
    // modellierter Kopf mit Gesicht, Ohren, Augen und Hals
    this.face = buildFace(H, L, SkierModel.envMap);
    // Hals biegt sich zwischen Rumpf und Kopf (z. B. in der Abfahrtshocke), statt herauszuragen
    const nk = this.face.neck;
    nk.updateMatrix();
    const ng = nk.geometry.clone().applyMatrix4(nk.matrix);
    H.remove(nk);
    this.skinTube(ng, nk.material, H, [this.torso, H], (x, y) => { const w = sstep(-0.165, -0.075, y); return [1 - w, w]; }).castShadow = false;
    // Kopfbedeckungen sitzen vorne über den Brauen (Gesicht frei), seitlich über den Ohren
    let gogR = 0.13, gogY = 0.04, strapR = 0.122, strapZ = 1.17, strapCz = -0.006, gogSX = 1;
    let hatEdge = null;
    if (head === 'beanie') {
      // Strickmütze mit Umschlag und Bommel
      const edge = edgeFn(0.036, -0.008, -0.03);
      hatEdge = edge;
      const capGeo = crumple(domeGeometry({ rx: 0.082, ry: 0.142, rz: 0.104, cz: -0.006, edge: (a) => edge(a) + 0.03, segW: 28, segH: 10 }), 0.018, 5);
      add(capGeo, L.hatId ? logoMat(hatCapTexture(L.hatId), true) : helmet, 0, 0, 0, true);
      add(domeGeometry({ rx: 0.086, ry: 0.146, rz: 0.108, cz: -0.006, edge, band: 0.046, segW: 32, segH: 3 }), hatOr ? logoMat(cuffTexture(hatOr), true) : helmet, 0, 0, 0, true);
      // Bommel: Rauschen nach Position, damit die Flächen geschlossen bleiben
      const pomGeo = new THREE.IcosahedronGeometry(0.04, 2);
      const pp = pomGeo.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
        const k = 1 + 0.14 * Math.sin(x * 160 + 1) * Math.sin(y * 150 + 2) * Math.sin(z * 170 + 3);
        pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k, pp.getZ(i) * k);
      }
      pomGeo.computeVertexNormals();
      this.pom = add(pomGeo, L.hatPom ? this.plain(L.hatPom, 0.95, 0, 0.2) : this.trimMat, 0, 0.158, -0.006, true);
      gogR = 0.111; gogY = 0.036; strapR = 0.097; strapZ = 1.2; gogSX = 0.85; // Brille so breit wie das Gesicht
    } else {
      if (head === 'helmet') {
        // klassischer Helm mit Lüftungsschlitzen und Randleiste
        const edge = edgeFn(0.05, -0.036, -0.03);
        hatEdge = edge;
        add(domeGeometry({ rx: 0.115, ry: 0.128, rz: 0.134, y0: 0.02, cz: -0.008, edge }), hatOr ? shellMat(helmetTexture(hatOr)) : helmet, 0, 0, 0, true);
        add(domeGeometry({ rx: 0.117, ry: 0.13, rz: 0.136, y0: 0.02, cz: -0.008, edge: (a) => edge(a) - 0.001, band: 0.008, segW: 32, segH: 1 }), dark);
        // Lüftungsschlitze liegen auf der Schale auf (Höhe folgt der Wölbung)
        for (const x of [-0.045, 0, 0.045]) add(new THREE.BoxGeometry(0.014, 0.008, 0.07), dark, x, 0.02 + 0.128 * Math.sqrt(1 - (x / 0.115) ** 2) - 0.003, -0.01);
      } else {
        // Freeride-Helm: flach und rund, ohne Visier, Brillenband außen
        const edge = edgeFn(0.044, -0.028, -0.024);
        hatEdge = edge;
        add(domeGeometry({ rx: 0.117, ry: 0.12, rz: 0.134, y0: 0.022, cz: -0.01, edge }), hatOr ? shellMat(helmetTexture(hatOr)) : helmet, 0, 0, 0, true);
        add(domeGeometry({ rx: 0.12, ry: 0.123, rz: 0.137, y0: 0.022, cz: -0.01, edge: (a) => edge(a) - 0.002, band: 0.01, segW: 32, segH: 1 }), dark);
        gogY = 0.045; strapR = 0.124; strapZ = 1.17; strapCz = -0.01; // Band liegt außen auf der Schale
      }
      if (head === 'hood') {
        // Kapuze über dem Helm, Gesicht frei
        // Kugel mit Pol nach vorne: runde Gesichtsöffnung, fällt hinten bis in den Kragen
        const hg = crumple(new THREE.SphereGeometry(0.165, 22, 14, 0, Math.PI * 2, 0.72, Math.PI - 0.72), 0.03, 7);
        hg.rotateX(Math.PI / 2);
        const hood = add(hg, this.hoodMat, 0, -0.005, -0.01, true);
        hood.scale.set(1.02, 1.12, 1.1);
        const rim = add(new THREE.TorusGeometry(0.165 * Math.sin(0.72), 0.017, 6, 24), this.hoodMat, 0, -0.005, 0.165 * Math.cos(0.72) * 1.1 - 0.01);
        rim.scale.set(1.02, 1.12, 1);
        gogR = 0.15; gogY = 0.045; strapR = 0.17; strapZ = 1.13; strapCz = -0.01; // Band außen über der Kapuze
      }
    }
    // Haare kommen unter der Kopfbedeckung hervor (Kinder des Kopfes: in der Ego-Sicht mit ausgeblendet)
    this.hair = new Hair(H, { look: L, head, edge: hatEdge, env: SkierModel.envMap, wind: this.wind, ...this.torsoShape });
    // Brillenband
    const strapTex = sponsor ? strapTexture(sponsor) : null;
    const strapMat = strapTex ? this.plain('#ffffff', 0.7, 0, 0.3) : this.trimMat;
    if (strapTex) strapMat.map = strapTex; // Sponsor-Name wiederholt auf dem Band
    const strap = add(new THREE.CylinderGeometry(strapR, strapR, 0.03, 24, 1, true), strapMat, 0, gogY, strapCz);
    strap.scale.z = strapZ;
    // Brille: Rahmen und Glas, zylindrisch (flach) oder sphärisch (gewölbt)
    const lensMat = this.lensMaterial();
    const sphere = L.goggleStyle === 'sphere';
    const fh = sphere ? 0.078 : 0.068;
    const frame = add(new THREE.CylinderGeometry(gogR, gogR, fh, 22, 1, true, -1.15, 2.3), dark);
    frame.position.y = gogY;
    frame.scale.set(gogSX, 1, 1.1);
    let lens;
    if (sphere) {
      lens = add(new THREE.SphereGeometry(gogR + 0.012, 24, 8, Math.PI / 2 - 1.08, 2.16, Math.PI / 2 - 0.23, 0.46), lensMat, 0, gogY, -0.004);
      lens.scale.set(gogSX, 1, 1.08);
    } else {
      lens = add(new THREE.CylinderGeometry(gogR + 0.005, gogR + 0.005, 0.056, 22, 1, true, -1.05, 2.1), lensMat, 0, gogY, 0);
      lens.scale.set(gogSX, 1, 1.1);
    }
    // Brille hochschieben: Band, Rahmen und Glas drehen um einen Punkt am Hinterkopf auf die Stirn
    const back = strapR * strapZ - strapCz;
    const gog = new THREE.Group();
    gog.position.set(0, gogY, -back);
    H.add(gog);
    for (const m of [strap, frame, lens]) { m.position.sub(gog.position); gog.add(m); }
    this.goggleRig = gog;
    // Auf den Augen: vorne abgesenkt bis Augenhöhe; Stirn-Stellung je Kopfbedeckung: Drehung, Verkleinerung
    const reach = gogR * 1.1 + back;
    this.goggleDown = Math.asin(clamp((gogY - 0.008) / reach, 0, 0.5));
    this.goggleUp = { beanie: [0.2, 1.03, 0.93], helmet: [0.26, 0.98, 0.93], skate: [0.26, 0.98, 0.93], hood: [0.13, 0.98, 0.95] }[head];
    this.goggleK = this.goggleK ?? 0;
  }

  // Brillenglas: verspiegelt in Brillenfarbe, Regenbogen oder getönt
  lensMaterial() {
    const lens = this.look.lens;
    const shopLens = shopLensMaterial(lens, SkierModel.envMap);
    if (shopLens) return shopLens;
    if (lens === 'smoke') return this.plain('#20242b', 0.05, 0.6, 1.4);
    if (lens === 'iridium') {
      const m = this.plain('#ffffff', 0.05, 0.85, 1.6);
      const t = iridiumTexture();
      if (t) m.map = t; else m.color.set(this.look.goggles);
      return m;
    }
    const m = this.mat('goggles', { rough: 0.04, metal: 0.85, env: 1.6 });
    const t = mirrorLensTexture();
    if (t) m.map = t;
    return m;
  }

  // Freeride-Rucksack mit Schaufelgriff, Schultergurten und Brustgurt
  buildPack(strapM, cast, W) {
    this.pack = new THREE.Group();
    const bagM = this.plain(this.eff.packColor || '#2a3038', 0.8, 0, 0.35);
    const bag = cast(new THREE.Mesh(shellGeo([
      { y: -0.17, rx: 0.1, rf: 0.04, rb: 0.05 },
      { y: -0.12, rx: 0.13, rf: 0.05, rb: 0.075 },
      { y: 0.1, rx: 0.13, rf: 0.05, rb: 0.08 },
      { y: 0.17, rx: 0.1, rf: 0.04, rb: 0.06 },
    ], { segs: 16, pow: 3, sub: 2, capTop: true }), bagM));
    this.pack.add(bag);
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.02), this.eff.packAccent ? this.plain(this.eff.packAccent, 0.7, 0, 0.4) : this.mats.jacketSoft);
    front.position.set(0, 0.0, -0.075);
    this.pack.add(front);
    const zipM = this.trimMat;
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.01, 0.01), zipM);
    zip.position.set(0, 0.085, -0.08);
    this.pack.add(zip);
    // Schaufelgriff oben
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), this.plain('#c9ced6', 0.3, 0.8, 1));
    handle.position.set(0.05, 0.22, -0.03);
    this.pack.add(handle);
    const tg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.07, 6), this.dark);
    tg.rotation.z = Math.PI / 2;
    tg.position.set(0.05, 0.28, -0.03);
    this.pack.add(tg);
    // Gurte in Rumpf-Koordinaten setzen (Rucksack sitzt bei P)
    const P = new THREE.Vector3(0, 0.28, -0.17 * W - 0.05);
    const put = (m, x, y, z) => { m.position.set(x - P.x, y - P.y, z - P.z); this.pack.add(m); return m; };
    const fz = (y) => this.chestDepth(y) + 0.012;
    for (const s of [1, -1]) {
      // Schultergurt: Bogen über die Schulter, vorne gerade nach unten
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.013, 4, 14, Math.PI), strapM);
      arc.rotation.set(0, Math.PI / 2, 0);
      arc.scale.set(1, 0.5, 1);
      put(arc, s * 0.1, 0.43, fz(0.43) - 0.18);
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.25, 0.012), strapM);
      put(front, s * 0.1, 0.3, fz(0.3)).rotation.x = -0.12;
      const tail = new THREE.Group();
      put(tail, s * 0.1, 0.18, fz(0.18) + 0.004);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.1, 0.005), strapM);
      strip.position.y = -0.05;
      tail.add(strip);
      this.flaps.push({ obj: tail, kind: 'strap', side: s });
    }
    put(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.018, 0.01), strapM), 0, 0.34, fz(0.34) + 0.006);
    put(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.014), this.trimMat), 0, 0.34, fz(0.34) + 0.012);
    this.pack.position.copy(P);
    this.torso.add(this.pack);
  }

  // Ski oder Snowboard samt Schuhen und Bindungen (neu bauen beim Wechsel)
  buildGear() {
    if (this.gear) {
      this.root.remove(this.gear);
      const mats = new Set();
      this.gear.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); mats.add(o.material); } });
      for (const m of mats) m.dispose(); // Skin-Texturen sind geteilt und bleiben
    }
    const skinId = this.currentSkin() || 'std';
    const set = buildGearSet({
      equip: this.equip, skinId, color: this.look.skis, env: SkierModel.envMap, trim: this.look.goggles,
      footX: SKI_FOOT_X, feetZ: BOARD_FEET, stance: [STANCE + 0.15, STANCE - 0.31],
    });
    const gear = set.group;
    this.gear = gear;
    this.root.add(gear);
    this.gearSet = set;
    this.flexU = set.flex;
    this.skinMat = set.mats.top;
    this.skis = set.planks;
    this.boots = set.boots;
    this.sprayPoints = [];
    this.board = null;
    if (this.poleMat) this.poleMat.color.set(skinById(skinId).pole || '#c9ced6');

    if (this.equip === 'board') {
      const board = this.skis[0];
      this.board = board;
      this.sprayPoints.push({ obj: board, local: new THREE.Vector3(0.1, 0.02, -0.62) }, { obj: board, local: new THREE.Vector3(-0.1, 0.02, -0.62) });
      // Fußpunkte im Körperraum (Körper ist um STANCE gedreht)
      const inv = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -STANCE);
      for (const leg of this.legs) {
        leg.foot.set(0, ANKLE + 0.06, leg.side * BOARD_FEET).applyQuaternion(inv);
        leg.footRoot = new THREE.Vector3(0, ANKLE + 0.06, leg.side * BOARD_FEET);
      }
      this.body.rotation.y = STANCE;
      for (const a of this.arms) a.pole.visible = false;
    } else {
      for (const ski of this.skis) this.sprayPoints.push({ obj: ski, local: new THREE.Vector3(0, 0.02, -0.55) });
      for (const leg of this.legs) {
        leg.foot.set(leg.side * SKI_FOOT_X, ANKLE + 0.06, 0.02);
        leg.footRoot = new THREE.Vector3(leg.side * SKI_FOOT_X, ANKLE + 0.06, 0.02);
      }
      this.body.rotation.y = 0;
      for (const a of this.arms) a.pole.visible = true;
    }
    this.flexState = { x: 0, v: 0, air: false };
  }

  setFirstPerson(on) {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.head.visible = !on;
    if (this.pack) this.pack.visible = !on;
  }

  // p: { crouch, tuck, steer, brake, air, spinArms, flipTuck, push, t, dt, accF, accL, speed, grounded, grab }
  pose(p) {
    const dt = Math.min(0.05, p.dt || 1 / 60);
    const t = p.t || 0;
    const steer = p.steer || 0;
    const board = this.equip === 'board';
    const speed = p.speed || 0;
    // Federnde Oberkörper-Dynamik: Bremsen wirft nach vorn, Beschleunigen nach hinten, Kurven nach innen
    const d = this.dyn;
    const tp = clamp(-(p.accF || 0) * 0.018, -0.25, 0.3);
    const tr = clamp((p.accL || 0) * 0.016, -0.3, 0.3);
    d.pitchV += ((tp - d.pitch) * 70 - d.pitchV * 9) * dt;
    d.rollV += ((tr - d.roll) * 55 - d.rollV * 8) * dt;
    d.pitch += d.pitchV * dt;
    d.roll += d.rollV * dt;

    // Fahrtwind: Stoff flattert, lose Teile wehen nach hinten
    const windT = clamp((speed - 2) / 26, 0, 1) * (this.flail > 0 ? 0.4 : 1);
    this.windAmt = (this.windAmt || 0) + (windT - (this.windAmt || 0)) * Math.min(1, dt * 3);
    const wind = this.windAmt;
    this.wind.uWind.value = wind;
    this.wind.uTime.value = t;
    // Pendel für lose Teile: reagiert auf Bremsen/Beschleunigen
    const fl = this.flutter;
    fl.vx += ((-(p.accF || 0) * 0.04 - fl.x) * 40 - fl.vx * 4) * dt;
    fl.x += fl.vx * dt;
    const fq = 9 + wind * 22;
    for (const f of this.flaps) {
      const n1 = Math.sin(t * fq + (f.side || 0) * 1.7), n2 = Math.sin(t * fq * 1.63 + 0.8 + (f.side || 0));
      const shake = (n1 * 0.6 + n2 * 0.4) * (0.08 + wind * 0.5);
      if (f.kind === 'hem') {
        f.obj.rotation.x = clamp(wind * 0.12 + shake * 0.12 + fl.x * 0.2, 0, 0.22); // nur leicht, sonst steht der Saum wie ein Rock ab
      } else if (f.kind === 'hood') {
        // Kapuze hebt sich im Fahrtwind leicht ab
        f.obj.rotation.x = clamp(-wind * 0.3 - shake * 0.12 + fl.x * 0.3, -0.5, 0.2);
      } else if (f.kind === 'cord') {
        // Kordeln wehen seitlich und schlagen
        f.obj.rotation.x = clamp(-0.15 + fl.x + wind * 0.25 + shake * 0.5, -0.9, 0.5);
        f.obj.rotation.z = f.side * (wind * 0.6) + shake * 0.8;
      } else {
        f.obj.rotation.x = clamp(wind * 1.1 + shake * 0.6 + fl.x, -0.4, 1.5);
        f.obj.rotation.z = shake * 0.5 * f.side;
      }
    }

    // Brille: auf den Augen beim Fahren, auf der Stirn in der Vorschau (oder fest nach Wahl)
    if (this.goggleRig) {
      const gp = this.look.gogglePos;
      // Kapuze über dem Helm: automatisch bleibt die Brille auf den Augen (auf der Kapuze säße sie zu hoch)
      const up = gp === 'forehead' ? 1 : gp === 'eyes' ? 0 : this.relaxed && this.look.head !== 'hood' ? 1 : 0;
      this.goggleK += (up - this.goggleK) * Math.min(1, dt * 6);
      const [rx, sx, sz] = this.goggleUp, k = this.goggleK;
      this.goggleRig.rotation.x = this.goggleDown * (1 - k) - rx * k;
      this.goggleRig.scale.set(1 + (sx - 1) * k, 1, 1 + (sz - 1) * k);
    }

    // Haare: Physik nach Kopfhaltung (s. u.); Bommel wippt im Wind
    if (this.pom) {
      this.pom.position.z = -0.006 - wind * 0.025 + Math.sin(t * fq * 0.7) * 0.006 * (0.3 + wind);
      this.pom.position.y = 0.158 - wind * 0.008 + Math.max(0, -fl.x) * 0.02;
    }

    const crouch = clamp(p.crouch + p.tuck * 0.35 + (p.flipTuck || 0) * 0.55 + (board ? 0.24 : 0), 0, 1);
    // Becken
    const hipY = ANKLE + (THIGH + SHIN) * (0.97 - crouch * 0.42);
    let hipZ = -0.06 - crouch * 0.16;
    let hipX = 0;
    if (board) {
      // Frontside-Kurve: in die Knie nach vorn, Backside: Po nach hinten
      hipZ = -0.02 - crouch * 0.05 + steer * 0.06;
    } else {
      // Angulation: Hüfte nach innen in die Kurve
      hipX = -steer * Math.min(1, speed / 15) * 0.06;
    }
    this.pelvis.position.set(hipX, hipY, hipZ);
    // Kurvenlage: der Körper kippt über den Füßen in die Kurve, Ski/Brett bleiben auf dem Schnee und gehen auf die Kante
    const gl = clamp(p.groundLean || 0, -0.8, 0.8);
    const stanceY = board ? STANCE : 0;
    const qb = this._qb || (this._qb = new THREE.Quaternion());
    const qs = this._qs || (this._qs = new THREE.Quaternion());
    qb.setFromAxisAngle(AXIS_Z, gl);
    qs.setFromAxisAngle(AXIS_Y, stanceY);
    this.body.quaternion.copy(qb).multiply(qs);
    const piv = this._piv || (this._piv = new THREE.Vector3());
    piv.set(0, 0.12, 0).applyQuaternion(qb);
    this.body.position.set(0, 0.12 - piv.y, -piv.z).setX(-piv.x);
    // Bodenkontakt: jeder Ski (bzw. das Brett) folgt dem Gelände an Spitze und Ende
    const ct = p.contact || NO_CONTACT;
    const tilt = board ? gl * 0.85 : gl * 0.75;
    this.skis.forEach((ski, i) => {
      const c = ct[board ? 0 : i] || NO_CONTACT[0];
      ski.position.y = c.dy;
      ski.rotation.x = -c.pitch;
      ski.rotation.z = tilt;
    });
    this.body.updateMatrix();
    const inv = this._inv || (this._inv = new THREE.Matrix4());
    inv.copy(this.body.matrix).invert();
    for (const leg of this.legs) {
      if (!leg.footRoot) continue;
      const c = ct[board ? 0 : leg.side > 0 ? 0 : 1] || NO_CONTACT[0];
      const fz = leg.footRoot.z;
      leg.foot.copy(leg.footRoot);
      leg.foot.y += c.dy + fz * c.pitch;
      leg.foot.x += Math.sin(tilt) * (leg.footRoot.y - 0.05);
      leg.foot.applyMatrix4(inv);
    }
    // Beine per IK zu den Füßen
    for (const leg of this.legs) {
      const hx = hipX + leg.side * 0.095;
      leg.thigh.position.set(hx, hipY, hipZ);
      const f = leg.foot;
      const vx = f.x - hx, vy = f.y - hipY, vz = f.z - hipZ;
      const rz = Math.atan2(vx, -vy);
      const dy = -Math.hypot(vx, vy);
      const dd = Math.min(THIGH + SHIN - 0.001, Math.hypot(dy, vz));
      const alpha = Math.acos(clamp((dd * dd + THIGH * THIGH - SHIN * SHIN) / (2 * dd * THIGH), -1, 1));
      const beta = Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - dd * dd) / (2 * THIGH * SHIN), -1, 1));
      const phi = Math.atan2(vz, -dy);
      leg.thigh.rotation.set(-(phi + alpha), 0, rz);
      leg.shin.rotation.x = Math.PI - beta;
    }
    // Oberkörper
    let lean = 0.18 + crouch * 0.35 + p.tuck * 0.55 + (p.brake || 0) * -0.1 + (p.flipTuck || 0) * 0.3 + d.pitch;
    let twist = -steer * 0.25 + (p.brakeTwist || 0);
    // Oberkörper bleibt ruhiger als die Hüfte (Angulation): gegen die Kurvenlage zurück
    let roll = steer * 0.08 + d.roll + (board ? 0 : steer * Math.min(1, speed / 15) * 0.12) - gl * 0.45;
    if (board) {
      lean = 0.12 + crouch * 0.25 + steer * 0.22 + p.tuck * 0.35 + (p.flipTuck || 0) * 0.35 + d.pitch * 0.6;
      twist = -STANCE * 0.22 - steer * 0.12;
      roll = d.roll * 0.6 - gl * 0.3;
    }
    // ruhiges Atmen im Stand
    if (speed < 0.5) lean += Math.sin(t * 1.6) * 0.015;
    this.torso.rotation.set(lean, twist, roll);
    // Kopf bleibt waagrecht und schaut in die Kurve bzw. beim Board in Fahrtrichtung
    const headYaw = board ? -STANCE * 0.62 + steer * 0.15 : steer * 0.3;
    this.head.rotation.set(-lean * 0.85, headYaw, -roll * 0.8);
    // Haare wehen: Fahrtwind, Bremsen/Beschleunigen, Luftphase (nicht in der Ego-Sicht)
    if (this.hair && !this.firstPerson) {
      const hc = this._hairCtx || (this._hairCtx = {});
      hc.dt = dt; hc.t = t; hc.wind = wind; hc.accF = p.accF; hc.accL = p.accL; hc.air = !!p.air && !p.grounded;
      hc.head = this.head; hc.torso = this.torso; hc.root = this.root;
      this.hair.update(hc);
    }

    // Stockeinsatz beim Ski: beim Einlenken tippt der innere Stock vorne in den Schnee
    if (!board && p.grounded && speed > 5 && Math.abs(steer) > 0.45 && Math.sign(steer) !== Math.sign(this.lastSteer || 0)) {
      this.plant[steer > 0 ? 1 : 0] = 0.38; // rechts lenken: rechter Arm (side -1 = Index 1)
    }
    this.lastSteer = Math.abs(steer) > 0.45 ? steer : Math.abs(steer) < 0.1 ? 0 : this.lastSteer;
    this.plant[0] = Math.max(0, this.plant[0] - dt);
    this.plant[1] = Math.max(0, this.plant[1] - dt);

    // Arme
    this.arms.forEach((arm, i) => {
      const s = arm.side;
      let fwd, abd, elbow, poleX = 1.05;
      if (board) {
        // Snowboard: Arme locker seitlich zum Ausbalancieren
        fwd = 0.25 + crouch * 0.2 + steer * 0.25 + p.tuck * 0.5;
        abd = 0.55 + Math.abs(steer) * 0.25 + (s > 0 ? 0.15 : 0);
        elbow = -0.55;
        if (p.air) {
          abd += 0.35 * (p.spinArms || 0);
          // Grab: hintere Hand greift das Brett, wenn gedreht oder geflippt wird
          const gr = p.grab || 0;
          if (gr > 0 && s < 0) {
            fwd = THREE.MathUtils.lerp(fwd, 1.1, gr);
            abd = THREE.MathUtils.lerp(abd, 0.1, gr);
            elbow = THREE.MathUtils.lerp(elbow, -0.25, gr);
          }
        }
      } else {
        fwd = 0.5 + crouch * 0.2;
        abd = 0.3;
        elbow = -0.75;
        // Abfahrtshocke: Arme vorne, Stöcke unter den Armen nach hinten
        fwd += p.tuck * 0.65;
        elbow += p.tuck * -0.6;
        abd -= p.tuck * 0.12;
        poleX = poleX * (1 - p.tuck) + 2.5 * p.tuck;
        // Kurven: Innenarm etwas tiefer
        fwd += steer * s * 0.15;
        // Stockeinsatz
        const pl = this.plant[i];
        if (pl > 0) {
          const k = Math.sin((pl / 0.38) * Math.PI);
          fwd += 0.45 * k;
          elbow -= 0.2 * k;
          poleX -= 0.55 * k;
        }
        // Anschieben
        if (p.push > 0) {
          const ph = Math.sin(t * 7.5) * p.push;
          fwd += 0.3 + ph * 0.7;
          poleX += 0.1 - ph * 0.5;
        }
        // Luft: Arme zum Ausbalancieren
        if (p.air) {
          abd += 0.6 * (p.spinArms || 0) + 0.15;
          fwd += 0.2 * (p.flipTuck || 0);
          elbow -= 0.3 * (p.flipTuck || 0);
        }
      }
      // Arme folgen der Oberkörper-Feder verzögert (Gewicht)
      fwd -= d.pitchV * 0.03;
      abd += Math.min(0.3, Math.abs(d.rollV) * 0.02);
      // Sturz: Arme rudern
      if (this.flail > 0) {
        fwd += Math.sin(t * 13 + s) * 1.6 * this.flail;
        abd += (0.8 + Math.sin(t * 9 + s * 2) * 0.6) * this.flail;
      }
      arm.shoulder.rotation.set(-fwd, 0, s * abd);
      arm.elbow.rotation.set(elbow, 0, 0);
      arm.pole.rotation.set(poleX, 0, -s * 0.12);
    });
    // Ski: Bremsen dreht beide Ski quer, Pflug leicht
    if (!board) {
      const splay = (p.plow || 0) * 0.28;
      const cross = (p.cross || 0) * 0.2; // Spitzen leicht überkreuzt
      this.skis[0].rotation.y = -splay - cross;
      this.skis[1].rotation.y = splay + cross;
      this.skis[0].position.x = SKI_FOOT_X + splay * 0.25;
      this.skis[1].position.x = -SKI_FOOT_X - splay * 0.25;
    }
    // Flex: Ski/Brett biegen sich unter Last (Carven, Hocke, Landung), entlastet in der Luft leicht zurück
    const fs = this.flexState;
    if (fs && this.flexU) {
      const carve = p.grounded ? Math.abs(steer) * Math.min(1, speed / 14) * 0.7 + crouch * 0.25 + Math.abs(gl) * 0.5 : -0.35;
      if (fs.air && p.grounded) fs.v += 2.6 + Math.min(3, fs.drop * 0.6); // Landung drückt durch
      if (!fs.air && !p.grounded && p.air) fs.v -= 1.2; // Absprung: Brett schnalzt
      fs.air = !p.grounded && !!p.air;
      fs.drop = fs.air ? (fs.drop || 0) + dt * 6 : 0;
      fs.v += ((carve - fs.x) * 160 - fs.v * 14) * dt;
      fs.x = clamp(fs.x + fs.v * dt, -0.6, 1.6);
      this.flexU.value = fs.x * (board ? 0.022 : 0.026);
    }
    // Leuchtende Skins pulsieren
    const sk = this.skinMat?.userData.skin;
    if (sk?.pulse && this.skinMat.emissiveMap) this.skinMat.emissiveIntensity = sk.glow * (0.65 + 0.35 * Math.sin(t * 4.2));
  }

  setSkisVisible(v) {
    for (const s of this.skis) s.visible = v;
    for (const a of this.arms) a.pole.visible = v && this.equip === 'ski';
  }

  get poles() {
    return this.equip === 'ski' ? this.arms.map((a) => a.pole) : [];
  }
}
