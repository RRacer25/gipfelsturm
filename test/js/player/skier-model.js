// 3D-Fahrer mit Gelenken, wahlweise auf Ski oder Snowboard. Lokale Achsen: +z vorne, +y oben, +x links.
// pose() setzt Hocke, Kurvenlage, Arme, Stockeinsatz und eine federnde Oberkörper-Dynamik prozedural.

import * as THREE from 'three';
import { skinMaterial } from './skins.js';
import { clothNormal, addWind, jacketPattern } from './cloth.js';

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
};

const THIGH = 0.45, SHIN = 0.46, ANKLE = 0.13;
const SKI_FOOT_X = 0.115;
const STANCE = -1.35; // Snowboard: Körper quer zum Brett (Regular, linker Fuß vorne), leicht geöffnet
const BOARD_FEET = 0.27; // Abstand der Bindungen von der Brettmitte
const AXIS_Z = new THREE.Vector3(0, 0, 1), AXIS_Y = new THREE.Vector3(0, 1, 0);
const NO_CONTACT = [{ dy: 0, pitch: 0 }, { dy: 0, pitch: 0 }];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class SkierModel {
  static envMap = null; // wird vom Spiel gesetzt, sobald der Renderer da ist

  constructor(look = DEFAULT_LOOK) {
    this.look = { ...DEFAULT_LOOK, ...look };
    this.root = new THREE.Group();
    this.root.name = 'skier';
    this.mats = {};
    this.equip = this.look.equip === 'board' ? 'board' : 'ski';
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
      color: this.look[key] ?? opts.color,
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
    for (const [k, m] of Object.entries(this.mats)) {
      const key = m.userData.key || k;
      if (typeof this.look[key] === 'string' && this.look[key][0] === '#') m.color.set(this.look[key]);
    }
    if (this.trimMat) this.trimMat.color.set(this.look.goggles);
    if (before.fit !== this.look.fit || before.head !== this.look.head) {
      this.equip = this.look.equip === 'board' ? 'board' : 'ski';
      return this.rebuild();
    }
    this.updateColors();
    const gearChanged = before.equip !== this.look.equip || before.skiSkin !== this.look.skiSkin || before.boardSkin !== this.look.boardSkin
      || (before.skis !== this.look.skis && this.currentSkin() === 'std');
    if (gearChanged) {
      this.equip = this.look.equip === 'board' ? 'board' : 'ski';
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
    const L = this.look;
    const tone = (hex, k) => {
      const c = new THREE.Color(hex);
      const hsl = {};
      c.getHSL(hsl);
      return c.setHSL(hsl.h, hsl.s * 0.9, hsl.l > 0.6 ? hsl.l * 0.55 : hsl.l < 0.15 ? hsl.l + 0.12 : hsl.l * k);
    };
    const pat = L.pattern || 'solid';
    const accent = L.accent || '#15181c';
    const tex = jacketPattern(pat, L.jacket, accent, L.goggles);
    const jm = this.jacketMat;
    if (tex) { jm.map = tex; jm.color.set('#ffffff'); } else { jm.map = null; jm.color.set(L.jacket); }
    jm.needsUpdate = true;
    // Ärmel: bei „diagonal“ ein Ärmel in der Zweitfarbe, sonst Grundfarbe
    this.sleeveMats[0].color.set(pat === 'split' ? accent : L.jacket);
    this.sleeveMats[1].color.set(L.jacket);
    this.hoodMat.color.set(pat === 'block' ? accent : L.jacket);
    this.shade.jacket.color.copy(pat === 'solid' ? tone(L.jacket, 0.55) : new THREE.Color(accent));
    this.shade.pants.color.copy(tone(L.pants, 0.6));
    this.pocketMat.color.copy(L.fit === 'race' && pat !== 'solid' ? new THREE.Color(accent) : tone(L.jacket, 0.78));
  }

  // alles neu bauen (Schnitt oder Kopfbedeckung gewechselt)
  rebuild() {
    const fp = this.firstPerson;
    // alte Geometrien, Materialien und eigene Normal-Maps freigeben (Muster-/Skin-Texturen sind geteilt)
    const mats = new Set();
    this.root.traverse((o) => {
      if (!o.isMesh) return;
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
    const L = this.look;
    const free = L.fit !== 'race'; // Freeride: weite Jacke mit Kapuze, Baggy-Hose
    const beanie = L.head === 'beanie';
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
    // Jacke: Muster-Textur; Freeride-Stoff ist glatter (Softshell), Rennjacke gesteppt
    this.jacketMat = free
      ? cloth(soft(0.6, 0.5), 'pants', [3, 2], 1.4, 0.55)
      : cloth(soft(0.5, 0.65), 'jacket', [3, 1], 1, 1.6);
    const jacket = this.jacketMat;
    const pants = cloth(this.mat('pants', { rough: 0.85, env: 0.35 }), 'pants', [2, 2], free ? 1.6 : 1.2, free ? 0.9 : 0.8);
    const jacketSoft = cloth(this.mat(null, { color: L.jacket, rough: 0.6, env: 0.45 }), 'pants', [2, 2], 1.6, 0.6);
    this.mats.jacketSoft = jacketSoft;
    jacketSoft.userData.key = 'jacket';
    this.sleeveMats = [cloth(soft(), 'pants', [2, 2], free ? 1.9 : 1.6, 0.6), cloth(soft(), 'pants', [2, 2], free ? 1.9 : 1.6, 0.6)];
    this.hoodMat = cloth(soft(), 'pants', [2, 2], 1.4, 0.6);
    this.pocketMat = cloth(soft(0.7), 'pants', [2, 2], 1.2, 0.6);
    this.shade = {
      jacket: cloth(this.plain('#000', 0.7, 0, 0.35), 'gloves', [4, 1], 1.2, 0.7), // Bündchen, gerippt
      pants: cloth(this.plain('#000', 0.75, 0, 0.3), 'pants', [2, 2], 1, 0.6),
    };
    const helmet = this.mat('helmet', beanie ? { rough: 0.95, env: 0.2 } : { rough: 0.22, metal: 0.05, env: 1.0 });
    if (beanie) cloth(helmet, 'gloves', [6, 1], 0.4, 1.1); // Strickrippen
    const goggles = this.mat('goggles', { rough: 0.04, metal: 0.85, env: 1.6 });
    const gloves = cloth(this.mat('gloves', { rough: 0.75 }), 'gloves', [1, 1], 0.3, 0.7);
    this.trimMat = this.plain(L.goggles, 0.35, 0.2, 0.8); // Akzente in Brillenfarbe
    const skin = this.plain('#e2b393', 0.75, 0, 0.2);
    const dark = this.plain('#14171c', 0.6, 0, 0.3);
    const strapM = this.plain('#1c2026', 0.8);
    this.dark = dark;
    const cast = (m) => { m.castShadow = true; return m; };
    this.flaps = [];
    this.pack = null;

    // Körper-Gruppe: beim Snowboard quer zum Brett gedreht
    this.body = new THREE.Group();
    this.root.add(this.body);

    // Becken
    this.pelvis = new THREE.Group();
    this.body.add(this.pelvis);
    const hips = cast(new THREE.Mesh(new THREE.CapsuleGeometry(free ? 0.15 : 0.135, 0.15, 6, 12), pants));
    hips.rotation.z = Math.PI / 2;
    hips.scale.set(1, 1, 0.85);
    this.pelvis.add(hips);
    if (!free) {
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.05, 16, 1, true), strapM);
      belt.position.y = 0.07;
      belt.scale.z = 0.8;
      this.pelvis.add(belt);
    }

    // Beine (im Körperraum, per IK ausgerichtet). Freeride: weite, gerade Baggy-Hose mit Aufnäher
    this.legs = [];
    const T = free ? [0.122, 0.11, 0.112, 0.108, 0.114] : [0.098, 0.082, 0.08, 0.075, 0.085];
    for (const side of [1, -1]) {
      const thigh = new THREE.Group();
      thigh.rotation.order = 'ZXY';
      const tm = cast(new THREE.Mesh(new THREE.CylinderGeometry(T[0], T[1], THIGH, 14, 5), pants));
      tm.position.y = -THIGH / 2;
      thigh.add(tm);
      const knee = cast(new THREE.Mesh(new THREE.SphereGeometry(T[4], 14, 10), free ? pants : this.shade.pants));
      knee.position.y = -THIGH;
      thigh.add(knee);
      if (free && side > 0) {
        // Aufnäher außen am linken Oberschenkel
        const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.1), this.trimMat);
        patch.position.set(T[0] * 0.98, -0.13, 0.01);
        patch.rotation.set(0, Math.PI / 2, -0.35);
        thigh.add(patch);
      }
      const shin = new THREE.Group();
      shin.position.y = -THIGH;
      const sm = cast(new THREE.Mesh(new THREE.CylinderGeometry(T[2], T[3], SHIN - 0.08, 14, 5), pants));
      sm.position.y = -SHIN / 2 + 0.02;
      shin.add(sm);
      // Hosenschlag: bei Baggy weit über den Schuh
      const cuff = cast(new THREE.Mesh(free ? new THREE.CylinderGeometry(0.11, 0.125, 0.15, 14, 2, true) : new THREE.CylinderGeometry(0.078, 0.092, 0.1, 12), pants));
      cuff.position.y = -SHIN + (free ? 0.06 : 0.08);
      shin.add(cuff);
      thigh.add(shin);
      this.body.add(thigh);
      this.legs.push({ thigh, shin, side, foot: new THREE.Vector3() });
    }

    // Oberkörper: Jacke als Drehkörper
    this.torso = new THREE.Group();
    this.pelvis.add(this.torso);
    const prof = free
      ? [[0.0, -0.13], [0.199, -0.13], [0.205, -0.07], [0.2, 0.03], [0.197, 0.15], [0.202, 0.3], [0.207, 0.4], [0.192, 0.48], [0.13, 0.545], [0.0, 0.56]]
      : [[0.0, -0.02], [0.14, -0.02], [0.158, 0.06], [0.168, 0.2], [0.182, 0.33], [0.188, 0.42], [0.165, 0.5], [0.1, 0.555], [0.0, 0.56]];
    const chest = cast(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24), jacket));
    chest.scale.set(1.08, 1, 0.74);
    this.torso.add(chest);
    const sx = 1.08, sz = 0.74;
    if (free) {
      // gerippter Saumbund in Zweitfarbe
      const hemBand = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.199, 0.045, 24, 1, true), this.shade.jacket));
      hemBand.position.y = -0.11;
      hemBand.scale.set(sx * 1.01, 1, sz * 1.02);
      this.torso.add(hemBand);
      // Bauchtasche (Känguru-Tasche) vorne
      const pocket = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.207, 0.13, 12, 1, true, -0.8, 1.6), this.pocketMat));
      pocket.position.y = 0.02;
      pocket.scale.set(sx * 1.01, 1, sz * 1.04);
      this.torso.add(pocket);
      // kurzer Reißverschluss am Kragen (Anorak)
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.2, 0.01), dark);
      zip.position.set(0, 0.43, 0.145);
      zip.rotation.x = -0.32;
      this.torso.add(zip);
      // Kapuze liegt locker im Nacken
      const hood = cast(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), this.hoodMat));
      hood.scale.set(1.12, 0.62, 0.95);
      hood.rotation.x = -0.5;
      hood.position.set(0, 0.5, -0.12);
      this.torso.add(hood);
      const hoodRim = cast(new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 8, 20), this.hoodMat));
      hoodRim.rotation.x = Math.PI / 2 - 0.25;
      hoodRim.position.set(0, 0.555, -0.03);
      hoodRim.scale.set(1.15, 1, 1);
      this.torso.add(hoodRim);
    } else {
      const hem = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.168, 0.09, 18, 1, true), jacket));
      hem.scale.set(sx, 1, 0.78);
      this.torso.add(hem);
      const yokeProf = [[0.186, 0.4], [0.192, 0.43], [0.17, 0.5], [0.105, 0.556], [0.0, 0.565]].map(([r, y]) => new THREE.Vector2(r, y));
      const yoke = cast(new THREE.Mesh(new THREE.LatheGeometry(yokeProf, 18), this.shade.jacket));
      yoke.scale.set(1.09, 1, 0.75);
      this.torso.add(yoke);
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.5, 0.01), dark);
      zip.position.set(0, 0.27, 0.138);
      zip.rotation.x = -0.05;
      this.torso.add(zip);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.035, 18, 1, true), this.trimMat);
      stripe.position.y = 0.36;
      stripe.scale.set(sx, 1, 0.75);
      this.torso.add(stripe);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.012), this.pocketMat);
      pocket.position.set(-0.08, 0.38, 0.13);
      pocket.rotation.y = -0.25;
      this.torso.add(pocket);
      const hood = cast(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 16), this.hoodMat));
      hood.rotation.x = Math.PI / 2;
      hood.position.set(0, 0.55, -0.02);
      hood.scale.set(1.05, 1, 1);
      this.torso.add(hood);
    }
    // verlängerter Rücken der Jacke (Schneefang), flattert im Wind
    const backFlap = new THREE.Group();
    backFlap.position.set(0, free ? -0.13 : 0, 0);
    const bfGeo = new THREE.CylinderGeometry(free ? 0.2 : 0.168, free ? 0.208 : 0.176, free ? 0.05 : 0.13, 14, 3, true, Math.PI - 1.0, 2.0);
    bfGeo.translate(0, free ? -0.025 : -0.065, 0);
    const bf = cast(new THREE.Mesh(bfGeo, free ? this.sleeveMats[1] : jacketSoft));
    bf.scale.set(sx, 1, free ? 0.78 : 0.8);
    backFlap.add(bf);
    this.torso.add(backFlap);
    this.flaps.push({ obj: backFlap, kind: 'hem' });
    // Kordeln der Kapuze vorne am Kragen
    const cordM = this.plain('#e9edf2', 0.7);
    for (const s of [1, -1]) {
      const cord = new THREE.Group();
      cord.position.set(s * 0.038, free ? 0.53 : 0.53, free ? 0.13 : 0.118);
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, free ? 0.16 : 0.12, 4), cordM);
      line.position.y = free ? -0.08 : -0.06;
      cord.add(line);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.022, 6), dark);
      tip.position.y = free ? -0.165 : -0.125;
      cord.add(tip);
      this.torso.add(cord);
      this.flaps.push({ obj: cord, kind: 'cord', side: s });
    }
    if (!free) {
      // Rucksack mit losen Gurtenden
      this.pack = new THREE.Group();
      const bag = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.16, 4, 10), this.plain('#2a3038', 0.8)));
      bag.scale.set(1.25, 1, 0.55);
      this.pack.add(bag);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.06), this.trimMat);
      flap.position.set(0, 0.1, -0.035);
      this.pack.add(flap);
      for (const s of [1, -1]) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.012), strapM);
        st.position.set(s * 0.1, 0.0, 0.17);
        this.pack.add(st);
        const tail = new THREE.Group();
        tail.position.set(s * 0.1, -0.14, 0.17);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.006), strapM);
        strip.position.y = -0.06;
        tail.add(strip);
        this.pack.add(tail);
        this.flaps.push({ obj: tail, kind: 'strap', side: s });
      }
      this.pack.position.set(0, 0.3, -0.155);
      this.torso.add(this.pack);
    }
    // Halstuch
    const gaiter = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.1, 14), free ? this.hoodMat : gloves));
    gaiter.position.y = 0.59;
    this.torso.add(gaiter);

    // Kopf
    this.head = new THREE.Group();
    this.head.position.y = 0.7;
    this.torso.add(this.head);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), skin);
    face.scale.set(0.93, 1.1, 1);
    this.head.add(face);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.042, 6), skin);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.018, 0.1);
    this.head.add(nose);
    let gogR = 0.143, gogY = 0.035;
    if (beanie) {
      // Strickmütze mit Umschlag und Bommel, darunter Haare, Brille über den Augen
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.104, 16, 10, Math.PI * 1.05, Math.PI * 0.9, Math.PI * 0.3, Math.PI * 0.32), this.plain('#3a2a20', 0.9));
      hair.scale.set(1, 1.08, 1.05);
      this.head.add(hair);
      const cap = cast(new THREE.Mesh(new THREE.SphereGeometry(0.116, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), helmet));
      cap.position.y = 0.012;
      cap.scale.set(1, 1.2, 1.06);
      this.head.add(cap);
      const fold = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.119, 0.05, 22, 1, true), helmet));
      fold.position.y = 0.018;
      fold.scale.z = 1.07;
      this.head.add(fold);
      const pomGeo = new THREE.IcosahedronGeometry(0.04, 1);
      const pp = pomGeo.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const k = 1 + Math.sin(i * 12.9898) * 0.18;
        pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k, pp.getZ(i) * k);
      }
      pomGeo.computeVertexNormals();
      const pom = cast(new THREE.Mesh(pomGeo, this.trimMat));
      pom.position.y = 0.158;
      this.head.add(pom);
      this.pom = pom;
      gogR = 0.123; gogY = 0.03;
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(gogR - 0.002, gogR - 0.002, 0.03, 22, 1, true), this.trimMat);
      strap.position.y = gogY;
      strap.scale.z = 1.08;
      this.head.add(strap);
    } else {
      this.pom = null;
      const mask = new THREE.Mesh(new THREE.SphereGeometry(0.104, 16, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.4), gloves);
      mask.scale.set(0.97, 1.08, 1.04);
      this.head.add(mask);
      const hel = cast(new THREE.Mesh(new THREE.SphereGeometry(0.132, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), helmet));
      hel.position.set(0, 0.025, -0.008);
      hel.scale.set(1, 1.02, 1.14);
      this.head.add(hel);
      for (const x of [-0.045, 0, 0.045]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.01, 0.09), dark);
        vent.position.set(x, 0.155, -0.01);
        this.head.add(vent);
      }
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.137, 0.137, 0.036, 22, 1, true), this.trimMat);
      band.position.set(0, 0.035, -0.005);
      band.scale.z = 1.12;
      this.head.add(band);
    }
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(gogR, gogR, 0.068, 20, 1, true, -1.15, 2.3), dark);
    frame.position.set(0, gogY, 0.0);
    frame.scale.z = 1.1;
    this.head.add(frame);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(gogR + 0.004, gogR + 0.004, 0.054, 20, 1, true, -1.05, 2.1), goggles);
    lens.position.set(0, gogY, 0.0);
    lens.scale.z = 1.1;
    this.head.add(lens);
    // Augenpunkt für die Ego-Sicht
    this.eye = new THREE.Object3D();
    this.eye.position.set(0, 0.1, 0.1);
    this.head.add(this.eye);

    // Arme: Oberarm, Unterarm, Bündchen, Handschuh mit Daumen, Stock mit Schlaufe
    this.arms = [];
    const A = free ? { sx: 0.225, sy: 0.45, sh: 0.088, u: [0.082, 0.075], e: 0.075, f: [0.074, 0.068] } : { sx: 0.205, sy: 0.47, sh: 0.077, u: [0.07, 0.06], e: 0.06, f: [0.058, 0.054] };
    [1, -1].forEach((side, i) => {
      const sleeve = this.sleeveMats[i];
      const shoulder = new THREE.Group();
      shoulder.position.set(side * A.sx, A.sy, 0);
      this.torso.add(shoulder);
      const sh = cast(new THREE.Mesh(new THREE.SphereGeometry(A.sh, 14, 10), free ? sleeve : this.shade.jacket));
      shoulder.add(sh);
      const um = cast(new THREE.Mesh(new THREE.CylinderGeometry(A.u[0], A.u[1], 0.27, 14, 4), sleeve));
      um.position.y = -0.15;
      shoulder.add(um);
      const elbow = new THREE.Group();
      elbow.position.y = -0.29;
      shoulder.add(elbow);
      const el = cast(new THREE.Mesh(new THREE.SphereGeometry(A.e, 12, 8), sleeve));
      elbow.add(el);
      const fm = cast(new THREE.Mesh(new THREE.CylinderGeometry(A.f[0], A.f[1], 0.23, 14, 4), sleeve));
      fm.position.y = -0.12;
      elbow.add(fm);
      const wrist = cast(new THREE.Mesh(new THREE.CylinderGeometry(A.f[1] + 0.002, A.f[1] + 0.006, 0.05, 12), this.shade.jacket));
      wrist.position.y = -0.225;
      elbow.add(wrist);
      const gauntlet = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.05, 10), gloves));
      gauntlet.position.y = -0.26;
      elbow.add(gauntlet);
      const hand = new THREE.Group();
      hand.position.y = -0.3;
      elbow.add(hand);
      const mitt = cast(new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), gloves));
      mitt.scale.set(0.85, 1.25, 1.05);
      hand.add(mitt);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.03, 3, 6), gloves);
      thumb.position.set(-side * 0.035, 0.01, 0.035);
      thumb.rotation.set(0.6, 0, side * 0.5);
      hand.add(thumb);
      const pole = new THREE.Group();
      hand.add(pole);
      const shaft = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.008, 1.2, 6), this.plain('#c9ced6', 0.25, 0.85, 1.2)));
      shaft.position.y = -0.55;
      pole.add(shaft);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.019, 0.15, 8), dark);
      grip.position.y = 0.02;
      pole.add(grip);
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 4, 10), strapM);
      loop.position.set(0, 0.07, 0);
      pole.add(loop);
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10), dark);
      basket.position.y = -1.05;
      pole.add(basket);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.05, 5), dark);
      tip.rotation.x = Math.PI;
      tip.position.y = -1.17;
      pole.add(tip);
      this.arms.push({ shoulder, elbow, hand, pole, side });
    });
    this.updateColors();
    this.root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  }

  // Ski oder Snowboard samt Schuhen und Bindungen (neu bauen beim Wechsel)
  buildGear() {
    if (this.gear) {
      this.root.remove(this.gear);
      this.gear.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
    const gear = new THREE.Group();
    this.gear = gear;
    this.root.add(gear);
    this.skis = [];
    this.boots = [];
    this.sprayPoints = [];
    this.board = null;
    const skinId = this.currentSkin() || 'std';
    const topMat = skinMaterial(skinId, this.equip, this.look.skis, SkierModel.envMap);
    this.skinMat = topMat;
    const sideM = this.plain('#1b1e24', 0.5, 0.1, 0.4);
    sideM.side = THREE.DoubleSide;
    const bootM = this.plain('#2b2f36', 0.35, 0.05, 0.8);
    const metal = this.plain('#b9c0c9', 0.3, 0.9, 1.2);
    const dark = this.dark;
    const cast = (m) => { m.castShadow = true; return m; };

    if (this.equip === 'board') {
      const board = new THREE.Group();
      const g = makePlank({ len: 1.56, width: boardWidth, lift: boardLift, th: 0.022 });
      board.add(cast(new THREE.Mesh(g.top, topMat)));
      board.add(new THREE.Mesh(g.body, sideM));
      gear.add(board);
      this.skis.push(board);
      this.board = board;
      // Bindungen und weiche Boots, quer zum Brett
      for (const side of [1, -1]) {
        const b = new THREE.Group();
        b.position.set(0, 0.024, side * BOARD_FEET);
        b.rotation.y = STANCE + side * 0.18; // Duck-Stance: Füße leicht nach außen
        board.add(b);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.02, 0.27), dark);
        plate.position.y = 0.01;
        b.add(plate);
        const high = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.02), this.trimMat);
        high.position.set(0, 0.11, -0.13);
        high.rotation.x = -0.25;
        b.add(high);
        const boot = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 4, 8), bootM));
        boot.rotation.x = Math.PI / 2;
        boot.position.set(0, 0.075, 0.01);
        boot.scale.set(1.05, 1, 0.95);
        b.add(boot);
        const shaftB = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.14, 10), bootM));
        shaftB.position.set(0, 0.15, -0.04);
        b.add(shaftB);
        for (const sz of [0.05, -0.04]) {
          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 0.045), dark);
          strap.position.set(0, sz > 0 ? 0.11 : 0.17, sz);
          b.add(strap);
        }
        this.boots.push(b);
      }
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
      for (const side of [1, -1]) {
        const ski = new THREE.Group();
        const g = makePlank({ len: 1.72, width: skiWidth, lift: skiLift, th: 0.024, off: -0.45 });
        ski.add(cast(new THREE.Mesh(g.top, topMat)));
        ski.add(new THREE.Mesh(g.body, sideM));
        const binding = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.42), dark);
        binding.position.set(0, 0.042, -0.02);
        ski.add(binding);
        const heel = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.05, 0.07), metal);
        heel.position.set(0, 0.06, -0.2);
        ski.add(heel);
        ski.position.set(side * SKI_FOOT_X, 0, 0);
        gear.add(ski);
        this.skis.push(ski);
        // Skischuh: harte Schale, Manschette, Schnallen
        const b = new THREE.Group();
        b.position.set(0, 0.06, 0);
        ski.add(b);
        const shell = cast(new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.1, 0.31), bootM));
        shell.position.set(0, 0.03, 0.0);
        b.add(shell);
        const toe = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.057, 0.1, 10, 1, false, 0, Math.PI), bootM));
        toe.rotation.z = Math.PI / 2;
        toe.position.set(0, 0.03, 0.15);
        b.add(toe);
        const cuffB = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.17, 12), bootM));
        cuffB.position.set(0, 0.15, -0.03);
        cuffB.rotation.x = 0.18;
        b.add(cuffB);
        for (const [y, z] of [[0.09, 0.07], [0.16, -0.0], [0.21, -0.02]]) {
          const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.014, 0.03), metal);
          buckle.position.set(0, y, z);
          b.add(buckle);
        }
        this.boots.push(b);
        this.sprayPoints.push({ obj: ski, local: new THREE.Vector3(0, 0.02, -0.55) });
      }
      for (const leg of this.legs) {
        leg.foot.set(leg.side * SKI_FOOT_X, ANKLE + 0.06, 0.02);
        leg.footRoot = new THREE.Vector3(leg.side * SKI_FOOT_X, ANKLE + 0.06, 0.02);
      }
      this.body.rotation.y = 0;
      for (const a of this.arms) a.pole.visible = true;
    }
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
        f.obj.rotation.x = clamp(wind * 0.55 + shake * 0.35 + fl.x * 0.5, 0, 0.9);
      } else if (f.kind === 'cord') {
        // Kordeln wehen seitlich und schlagen
        f.obj.rotation.x = clamp(-0.15 + fl.x + wind * 0.25 + shake * 0.5, -0.9, 0.5);
        f.obj.rotation.z = f.side * (wind * 0.6) + shake * 0.8;
      } else {
        f.obj.rotation.x = clamp(wind * 1.1 + shake * 0.6 + fl.x, -0.4, 1.5);
        f.obj.rotation.z = shake * 0.5 * f.side;
      }
    }

    // Bommel wippt im Wind
    if (this.pom) {
      this.pom.position.z = -wind * 0.025 + Math.sin(t * fq * 0.7) * 0.006 * (0.3 + wind);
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

// ---------- Geometrie für Ski und Snowboard ----------
function skiWidth(f) {
  // Twin-Tip: vorne und hinten breiter und rund, Mitte tailliert
  const w = 0.092 * (0.88 + 0.18 * Math.pow(Math.abs(f - 0.5) * 2, 1.6));
  if (f > 0.95) return w * Math.sqrt(Math.max(0, 1 - ((f - 0.95) / 0.05) ** 2)) * 0.9 + w * 0.1;
  if (f < 0.05) return w * Math.sqrt(Math.max(0, 1 - ((0.05 - f) / 0.05) ** 2)) * 0.9 + w * 0.1;
  return w;
}
function skiLift(f) {
  const tip = Math.max(0, (f - 0.86) / 0.14);
  const tail = Math.max(0, (0.12 - f) / 0.12);
  return 0.012 + tip * tip * 0.1 + tail * tail * 0.065;
}
function boardWidth(f) {
  const side = 0.25 + 0.05 * Math.pow(Math.abs(f - 0.5) * 2, 2); // Taillierung
  const e = Math.abs(f - 0.5) * 2; // 0 Mitte, 1 Ende
  if (e > 0.88) return side * Math.sqrt(Math.max(0, 1 - ((e - 0.88) / 0.12) ** 2)) * 0.92 + side * 0.08;
  return side;
}
function boardLift(f) {
  const e = Math.abs(f - 0.5) * 2;
  const k = Math.max(0, (e - 0.78) / 0.22);
  return 0.012 + k * k * 0.075;
}

// Brett mit texturierter Oberseite (UV: u quer, v längs) und dunklem Körper
function makePlank({ len, width, lift, th, off = -0.5, segs = 40 }) {
  const topPos = [], topUv = [], topIdx = [];
  const bodyPos = [], bodyIdx = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const z = off * len + f * len;
    const y = lift(f);
    const hw = width(f) / 2;
    topPos.push(-hw, y + th, z, hw, y + th, z);
    topUv.push(1, f, 0, f);
    for (const [sx, sy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) bodyPos.push(sx * hw, y + sy * th * 0.98, z);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 2;
    topIdx.push(a, b, a + 1, a + 1, b, b + 1);
    const c = i * 4, e = c + 4;
    // Boden und Seiten (die Oberseite ist die texturierte Fläche)
    for (const [k, k2] of [[0, 1], [1, 2], [3, 0]]) bodyIdx.push(c + k, c + k2, e + k, c + k2, e + k2, e + k);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
  top.setIndex(topIdx);
  top.computeVertexNormals();
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
  body.setIndex(bodyIdx);
  body.computeVertexNormals();
  return { top, body };
}
