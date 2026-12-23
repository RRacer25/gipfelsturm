// Ski, Snowboard, Bindungen, Schuhe und Stöcke: prozedurale Geometrie mit Oberseite, Seitenwange,
// Stahlkante und Belag. Ski und Brett biegen sich leicht durch (Flex im Vertex-Shader, ohne Kosten pro Bild).
// Lokale Achsen wie beim Fahrer: +z vorne (Spitze), +y oben, +x links.

import * as THREE from 'three';
import { shellGeo } from './outfit.js';
import { skinMaterial, baseMaterial, skinById } from './skins.js';

// Gerät unter den Füßen: Ski oder Brett. Bergrettung (equip 'sled', nur Owner) merkt sich in equipBase, worauf man ohne Schlitten fährt.
export const gearKind = (look) => ((look.equip === 'sled' ? look.equipBase : look.equip) === 'board' ? 'board' : 'ski');

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------- Formen (f = 0 Ende … 1 Spitze) ----------
// Ski: Schaufel breit, Taille unter dem Schuh, Spitze hochgebogen; Freestyle-Ski mit hochgezogenem Ende
export function skiShape(twin = false) {
  const len = 1.72, off = -0.47;
  const mid = -off; // Taille genau unter dem Schuh (z = 0)
  const tipW = 0.124, waist = 0.084, tailW = twin ? 0.116 : 0.106;
  const tipC = 0.85, tailC = twin ? 0.14 : 0.075;
  const S = {
    len, off, twin, half: len / 2,
    width(f) {
      if (f >= tipC) return Math.max(0.004, tipW * Math.pow(Math.max(0, 1 - ((f - tipC) / (1 - tipC)) ** 2.2), 0.5));
      if (f <= tailC) {
        const e = (tailC - f) / tailC;
        return Math.max(0.004, tailW * Math.pow(Math.max(0, 1 - Math.pow(e, twin ? 2.2 : 5)), 0.5));
      }
      // Taillierung: Parabel zwischen den Auflagepunkten
      return f > mid ? waist + (tipW - waist) * ((f - mid) / (tipC - mid)) ** 2 : waist + (tailW - waist) * ((mid - f) / (mid - tailC)) ** 2;
    },
    lift(f) {
      // leichte Vorspannung (Camber) zwischen den Auflagepunkten
      let y = 0.003 + 0.004 * Math.sin(PI * clamp((f - 0.1) / 0.72, 0, 1));
      if (f > 0.8) y += 0.085 * Math.pow((f - 0.8) / 0.2, 2.5);
      if (twin) { if (f < 0.18) y += 0.068 * Math.pow((0.18 - f) / 0.18, 2.4); }
      else if (f < 0.07) y += 0.022 * Math.pow((0.07 - f) / 0.07, 2);
      return y;
    },
    th(f) {
      return 0.005 + 0.012 * Math.pow(Math.max(0, 1 - ((f - mid) / 0.55) ** 2), 0.7);
    },
  };
  return S;
}

// Snowboard: Twin-Form mit Taillierung, Nose und Tail aufgebogen (Rocker), leichte Vorspannung dazwischen
export function boardShape() {
  const cW = 0.29, waist = 0.25, cE = 0.78;
  return {
    len: 1.56, off: -0.5, twin: true, half: 0.78,
    width(f) {
      const e = Math.abs(f - 0.5) * 2;
      if (e <= cE) return waist + (cW - waist) * (e / cE) ** 2;
      return Math.max(0.01, cW * Math.pow(Math.max(0, 1 - ((e - cE) / (1 - cE)) ** 2.6), 1 / 2.2));
    },
    lift(f) {
      const e = Math.abs(f - 0.5) * 2;
      let y = 0.003 + 0.005 * Math.cos(clamp(e / cE, 0, 1) * PI * 0.5);
      if (e > 0.72) y += 0.07 * Math.pow((e - 0.72) / 0.28, 2.2);
      return y;
    },
    th(f) {
      const e = Math.abs(f - 0.5) * 2;
      return 0.005 + 0.008 * Math.pow(Math.max(0, 1 - e * e), 0.6);
    },
  };
}

// Höhe der Oberseite an Position z (für Bindungen)
export function topAt(S, z) {
  const f = clamp((z - S.off * S.len) / S.len, 0, 1);
  return S.lift(f) + S.th(f);
}
export function widthAt(S, z) {
  return S.width(clamp((z - S.off * S.len) / S.len, 0, 1));
}

// ---------- Brett-Geometrie: Oberseite (gewölbt, mit Fase), Seitenwange, Stahlkante, Belag ----------
export function plankGeometry(S, segs = 48) {
  const top = { p: [], u: [], n: 5 }, side = { p: [], n: 4 }, edge = { p: [], n: 4 }, base = { p: [], u: [], n: 2 };
  const cols = [[-0.965, 0.55], [-0.84, 1], [0, 1.05], [0.84, 1], [0.965, 0.55]];
  for (let k = 0; k <= segs; k++) {
    const f = k / segs;
    const z = S.off * S.len + f * S.len, y = S.lift(f), hw = S.width(f) / 2, t = S.th(f);
    const eh = Math.min(0.0022, t * 0.3);
    for (const [cx, cy] of cols) {
      top.p.push(cx * hw, y + t * cy, z);
      top.u.push(0.5 - cx * 0.5 / 0.965, f);
    }
    // Seitenwange und Kante: rechts (−x) unten → oben, links (+x) oben → unten (Normalen nach außen)
    side.p.push(-hw, y + eh, z, -0.965 * hw, y + t * 0.55, z, 0.965 * hw, y + t * 0.55, z, hw, y + eh, z);
    edge.p.push(-hw, y, z, -hw, y + eh, z, hw, y + eh, z, hw, y, z);
    base.p.push(hw, y, z, -hw, y, z);
    base.u.push(1, f, 0, f);
  }
  const mk = (d, pairs) => {
    const idx = [];
    for (let i = 0; i < segs; i++) {
      for (const j of pairs) {
        const a = i * d.n + j, b = a + d.n;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
    if (d.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(d.u, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  return { top: mk(top, [0, 1, 2, 3]), side: mk(side, [0, 2]), edge: mk(edge, [0, 2]), base: mk(base, [0]) };
}

// Flex: Enden heben sich unter Last (uFlex > 0) bzw. senken sich entlastet (uFlex < 0), Mitte bleibt
export function bendable(mat, flex, half) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlex = flex;
    sh.uniforms.uHalf = { value: half };
    sh.vertexShader = 'uniform float uFlex;\nuniform float uHalf;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  float bz = clamp(position.z / uHalf, -1.0, 1.0);\n  transformed.y += uFlex * bz * bz;');
  };
  mat.customProgramCacheKey = () => 'bend';
  return mat;
}

// ---------- Hilfen zum Zusammenfügen kleiner Teile (weniger Draw-Calls) ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function part(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
}
const box = (w, h, d, ...t) => part(new THREE.BoxGeometry(w, h, d), ...t);
const cyl = (r0, r1, h, seg, ...t) => part(new THREE.CylinderGeometry(r0, r1, h, seg), ...t);
export function merge(list) {
  const pos = [], nor = [], uv = [], idx = [];
  let off = 0;
  for (const g of list) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off);
    else for (let i = 0; i < P.count; i++) idx.push(i + off);
    off += P.count;
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// Ring-Teilstück (Riemen, Schnallen) um eine Schuhform
const arc = (rings, aStart, aLen, segs = 10) => shellGeo(rings, { segs, aStart, aLen });
const grow = (r, d) => ({ ...r, rx: r.rx + d, rf: r.rf + d, rb: r.rb + d });

// ---------- Skibindung: Vorderbacken, Fersenautomat mit Stopper, Schiene ----------
export const SKI_BOOT = { len: 0.3, plate: 0.017 };
function skiBindingGeos(S) {
  const top0 = topAt(S, 0);
  const sole = top0 + SKI_BOOT.plate;
  const toeZ = 0.15, heelZ = -0.15;
  const tH = topAt(S, 0.19), hH = topAt(S, -0.19);
  const hwHeel = widthAt(S, -0.27) / 2;
  const dark = [
    box(0.06, 0.006, 0.44, 0, top0 + 0.003, -0.01), // Schiene
    box(0.072, sole - tH, 0.13, 0, (sole + tH) / 2, 0.19), // Sockel vorne
    box(0.056, 0.03, 0.07, 0, sole + 0.012, 0.2), // Gehäuse vorne
    part(new THREE.CylinderGeometry(0.026, 0.026, 0.056, 12, 1, false, 0, PI), 0, sole + 0.008, 0.235, 0, 0, PI / 2),
    box(0.012, 0.022, 0.045, 0.047, sole + 0.014, toeZ - 0.004, 0, -0.35), // Backen
    box(0.012, 0.022, 0.045, -0.047, sole + 0.014, toeZ - 0.004, 0, 0.35),
    box(0.074, sole - hH, 0.15, 0, (sole + hH) / 2, -0.2), // Sockel hinten
    box(0.062, 0.05, 0.08, 0, sole + 0.022, -0.205), // Fersengehäuse
    box(0.076, 0.014, 0.05, 0, sole + 0.04, heelZ - 0.012), // Fersenniederhalter
    box(0.014, 0.022, 0.035, hwHeel + 0.008, top0 + 0.006, -0.33), // Stopper-Gummis
    box(0.014, 0.022, 0.035, -hwHeel - 0.008, top0 + 0.006, -0.33),
  ];
  const accent = [
    box(0.05, 0.008, 0.06, 0, sole + 0.03, 0.2),
    box(0.05, 0.012, 0.085, 0, sole + 0.05, -0.235, -0.32), // Hebel
    box(0.064, 0.012, 0.03, 0, sole + 0.05, -0.17),
  ];
  const metal = [
    box(0.066, 0.004, 0.05, 0, sole - 0.002, toeZ - 0.035), // Gleitplatte
    part(new THREE.CylinderGeometry(0.006, 0.006, 0.014, 8), 0, sole + 0.012, 0.262, PI / 2),
    box(0.006, 0.006, 0.16, hwHeel + 0.004, top0 + 0.008, -0.25, 0, 0.07), // Stopperarme
    box(0.006, 0.006, 0.16, -hwHeel - 0.004, top0 + 0.008, -0.25, 0, -0.07),
    box(0.05, 0.004, 0.07, 0, sole - 0.002, heelZ + 0.035),
  ];
  return { dark: merge(dark), accent: merge(accent), metal: merge(metal), sole };
}

// ---------- Skischuh: harte Schale mit Vorlage, Schnallen, Klettriemen ----------
const SKI_LOWER = [
  { y: 0.016, rx: 0.05, rf: 0.15, rb: 0.142, z: 0 },
  { y: 0.05, rx: 0.054, rf: 0.144, rb: 0.132, z: 0 },
  { y: 0.082, rx: 0.056, rf: 0.098, rb: 0.106, z: -0.014 },
  { y: 0.118, rx: 0.057, rf: 0.066, rb: 0.082, z: -0.032 },
];
const SKI_CUFF = [
  { y: 0.1, rx: 0.063, rf: 0.07, rb: 0.088, z: -0.034 },
  { y: 0.18, rx: 0.065, rf: 0.068, rb: 0.08, z: -0.02 },
  { y: 0.275, rx: 0.065, rf: 0.065, rb: 0.075, z: 0.0 },
];
function skiBootGeos() {
  const shell = merge([
    shellGeo(SKI_LOWER, { segs: 18, sub: 2, pow: 2.3 }),
    shellGeo(SKI_CUFF, { segs: 18, sub: 2, pow: 2.2 }),
  ]);
  const sole = merge([
    box(0.096, 0.018, 0.29, 0, 0.009, 0),
    box(0.068, 0.014, 0.024, 0, 0.012, 0.152), // Zehen- und Fersenstück (Normsohle)
    box(0.068, 0.014, 0.024, 0, 0.012, -0.15),
    cyl(0.057, 0.057, 0.016, 14, 0, 0.283, 0.0, 0, 0, 0, 1, 1, 1.1), // Innenschuh-Rand
  ]);
  const mid = (a, b, k) => ({ y: a.y + (b.y - a.y) * k, rx: a.rx + (b.rx - a.rx) * k, rf: a.rf + (b.rf - a.rf) * k, rb: a.rb + (b.rb - a.rb) * k, z: a.z + (b.z - a.z) * k });
  const buckles = [];
  for (const k of [0.6, 0.9]) {
    const r = mid(SKI_CUFF[1], SKI_CUFF[2], k - 0.5);
    buckles.push(arc([grow(r, 0.003), grow({ ...r, y: r.y + 0.012 }, 0.003)], -1.1, 2.2, 8));
  }
  const r1 = mid(SKI_CUFF[0], SKI_CUFF[1], 0.55);
  buckles.push(arc([grow(r1, 0.003), grow({ ...r1, y: r1.y + 0.012 }, 0.003)], -1.1, 2.2, 8));
  const r0 = mid(SKI_LOWER[1], SKI_LOWER[2], 0.55);
  buckles.push(arc([grow(r0, 0.003), grow({ ...r0, y: r0.y + 0.01 }, 0.003)], -0.9, 1.8, 8));
  const strap = arc([grow({ ...SKI_CUFF[2], y: 0.238 }, 0.004), grow({ ...SKI_CUFF[2], y: 0.268 }, 0.004)], 0, PI * 2, 16);
  return { shell, sole, metal: merge(buckles), strap };
}

// ---------- Snowboard-Softboot und Bindung (Grundplatte, Highback, zwei Riemen) ----------
const SOFT = [
  { y: 0.026, rx: 0.058, rf: 0.158, rb: 0.143, z: 0 },
  { y: 0.062, rx: 0.061, rf: 0.15, rb: 0.132, z: 0 },
  { y: 0.098, rx: 0.06, rf: 0.106, rb: 0.106, z: -0.01 },
  { y: 0.135, rx: 0.062, rf: 0.076, rb: 0.086, z: -0.028 },
  { y: 0.2, rx: 0.065, rf: 0.07, rb: 0.08, z: -0.026 },
  { y: 0.255, rx: 0.066, rf: 0.07, rb: 0.08, z: -0.018 },
];
function softBootGeos() {
  const upper = shellGeo(SOFT, { segs: 18, sub: 2, pow: 2.15 });
  const sole = merge([
    shellGeo([{ y: 0, rx: 0.056, rf: 0.162, rb: 0.146 }, { y: 0.03, rx: 0.06, rf: 0.165, rb: 0.149 }], { segs: 18, pow: 2.4 }),
    cyl(0.062, 0.066, 0.024, 14, 0, 0.262, -0.018, 0, 0, 0, 1, 1, 1.15), // Polsterkragen
  ]);
  // Schnürung: helle Zunge mit Querbändern
  const lace = [];
  const tongue = SOFT.slice(1).map((r) => grow(r, 0.002));
  lace.push(arc(tongue, -0.42, 0.84, 6));
  for (let i = 0; i < 5; i++) {
    const r = SOFT[1 + Math.min(4, Math.floor(i * 0.9))];
    const y = 0.075 + i * 0.036;
    const k = clamp((y - 0.062) / (0.255 - 0.062), 0, 1);
    const rr = { y, rx: r.rx, rf: 0.15 + (0.07 - 0.15) * Math.min(1, k * 1.9), rb: r.rb, z: -0.026 * Math.min(1, k * 2.2) };
    lace.push(arc([grow(rr, 0.005), grow({ ...rr, y: y + 0.007 }, 0.005)], -0.5, 1.0, 6));
  }
  return { upper, sole, lace: merge(lace) };
}
function boardBindingGeos() {
  const plate = shellGeo([{ y: 0, rx: 0.07, rf: 0.13, rb: 0.125 }, { y: 0.012, rx: 0.07, rf: 0.13, rb: 0.125 }], { segs: 18, pow: 3, capTop: true });
  const disc = cyl(0.06, 0.062, 0.006, 16, 0, 0.015, 0);
  const walls = arc([{ y: 0.012, rx: 0.072, rf: 0.12, rb: 0.13 }, { y: 0.07, rx: 0.073, rf: 0.11, rb: 0.112, z: -0.008 }], PI * 0.32, PI * 1.36, 16);
  const dark = merge([plate, walls,
    // Knöchelriemen (gepolstert) über dem Rist, Zehenriemen über der Kappe
    arc([{ y: 0.098, rx: 0.07, rf: 0.114, rb: 0.1, z: -0.012 }, { y: 0.12, rx: 0.075, rf: 0.104, rb: 0.1, z: -0.02 }, { y: 0.144, rx: 0.07, rf: 0.09, rb: 0.1, z: -0.03 }], -PI * 0.52, PI * 1.04, 12),
    arc([{ y: 0.034, rx: 0.066, rf: 0.17, rb: 0.15 }, { y: 0.064, rx: 0.068, rf: 0.163, rb: 0.15 }], -0.95, 1.9, 10),
  ]);
  const high = arc([
    { y: 0.05, rx: 0.079, rf: 0.11, rb: 0.128, z: -0.006 },
    { y: 0.14, rx: 0.079, rf: 0.09, rb: 0.114, z: -0.024 },
    { y: 0.215, rx: 0.077, rf: 0.085, rb: 0.106, z: -0.012 },
  ], PI * 0.6, PI * 0.8, 12);
  const metal = merge([disc,
    box(0.012, 0.022, 0.03, 0.078, 0.118, 0.03), box(0.012, 0.022, 0.03, -0.078, 0.118, 0.03), // Ratschen
    box(0.012, 0.018, 0.028, 0.07, 0.05, 0.11, 0, -0.5), box(0.012, 0.018, 0.028, -0.07, 0.05, 0.11, 0, 0.5),
  ]);
  return { dark, high, metal };
}

// ---------- Skistock: Griff mit Fingermulden, Schlaufe, Rohr, Teller, Spitze ----------
export function poleGeos() {
  const prof = [[0.006, -0.105], [0.017, -0.098], [0.02, -0.075], [0.018, -0.06], [0.021, -0.045], [0.019, -0.03], [0.022, -0.012], [0.021, 0.01], [0.024, 0.04], [0.027, 0.07], [0.026, 0.088], [0.016, 0.096], [0, 0.098]];
  const grip = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const shaft = cyl(0.0095, 0.0065, 1.08, 8, 0, -0.62, 0);
  const basketProf = [[0.006, -1.07], [0.02, -1.064], [0.042, -1.058], [0.05, -1.052], [0.046, -1.046], [0.012, -1.05], [0.007, -1.04]];
  const basket = merge([
    new THREE.LatheGeometry(basketProf.map(([r, y]) => new THREE.Vector2(r, y)), 12),
    cyl(0.006, 0.0015, 0.07, 6, 0, -1.135, 0), // Spitze
  ]);
  // Schlaufe: flaches Band ums Handgelenk
  const strap = part(new THREE.TorusGeometry(0.045, 0.006, 4, 14), 0, 0.075, -0.01, 0.25, 0, 0, 1, 1.25, 0.45);
  const accent = cyl(0.0235, 0.0235, 0.012, 10, 0, 0.074, 0);
  return { grip, shaft, basket, strap, accent };
}

// ---------- Komplettes Gerät ----------
// Liefert { group, planks, boots, flex, mats }. boots: Schuhe mitbauen (am Fahrer), sonst nur Bindungen (Vitrine).
export function buildGearSet({ equip, skinId, color, env, trim, bootColor = '#2b2f36', boots = true, footX = 0.115, feetZ = 0.27, stance = [-1.2, -1.66] }) {
  const sk = skinById(skinId);
  const kind = equip === 'board' ? 'board' : 'ski';
  const S = kind === 'board' ? boardShape() : skiShape(!!sk.twin);
  const flex = { value: 0 };
  const plain = (c, rough, metal, envI = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, envMap: env, envMapIntensity: envI });
  const sideCol = sk.side || (skinId === 'std' ? new THREE.Color(color).multiplyScalar(0.55).getStyle() : '#2b2f36');
  const mats = {
    top: bendable(skinMaterial(skinId, kind, color, env), flex, S.half),
    base: bendable(baseMaterial(skinId, kind, color, env), flex, S.half),
    side: bendable(plain(sideCol, 0.45, 0.05, 0.6), flex, S.half),
    edge: bendable(plain('#cfd5dc', 0.22, 1, 1.3), flex, S.half),
    dark: plain('#1b1e24', 0.5, 0.1, 0.5),
    metal: plain('#b9c0c9', 0.28, 0.9, 1.2),
    accent: plain(sk.bind || (skinId === 'std' ? color : trim || '#ff9a1f'), 0.35, 0.15, 0.8),
    boot: plain(bootColor, 0.32, 0.05, 0.9),
    rubber: plain('#121418', 0.85, 0, 0.2),
  };
  mats.top.side = THREE.FrontSide;
  const geo = plankGeometry(S, kind === 'board' ? 44 : 48);
  const group = new THREE.Group();
  const planks = [], bootList = [];
  const plank = () => {
    const g = new THREE.Group();
    const top = new THREE.Mesh(geo.top, mats.top);
    const base = new THREE.Mesh(geo.base, mats.base);
    top.castShadow = base.castShadow = true;
    g.add(top, base, new THREE.Mesh(geo.side, mats.side), new THREE.Mesh(geo.edge, mats.edge));
    return g;
  };
  const mesh = (g, m, parent, shadow = false) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; parent.add(o); return o; };
  if (kind === 'ski') {
    const bind = skiBindingGeos(S);
    const bootG = boots ? skiBootGeos() : null;
    for (const side of [1, -1]) {
      const ski = plank();
      ski.position.x = side * footX;
      mesh(bind.dark, mats.dark, ski);
      mesh(bind.accent, mats.accent, ski);
      mesh(bind.metal, mats.metal, ski);
      if (bootG) {
        const b = new THREE.Group();
        b.position.set(0, bind.sole, 0);
        ski.add(b);
        mesh(bootG.shell, mats.boot, b, true);
        mesh(bootG.sole, mats.rubber, b);
        mesh(bootG.metal, mats.metal, b);
        mesh(bootG.strap, mats.accent, b);
        bootList.push(b);
      }
      group.add(ski);
      planks.push(ski);
    }
  } else {
    const board = plank();
    const bind = boardBindingGeos();
    const bootG = boots ? softBootGeos() : null;
    mats.high = plain(mats.accent.color, 0.4, 0.1, 0.7);
    mats.high.side = THREE.DoubleSide;
    mats.dark.side = THREE.DoubleSide;
    for (const side of [1, -1]) {
      const z = side * feetZ;
      const b = new THREE.Group();
      b.position.set(0, topAt(S, z), z);
      b.rotation.y = side > 0 ? stance[0] : stance[1];
      board.add(b);
      mesh(bind.dark, mats.dark, b);
      mesh(bind.high, mats.high, b, true);
      mesh(bind.metal, mats.metal, b);
      if (bootG) {
        const bt = new THREE.Group();
        bt.position.y = 0.014;
        b.add(bt);
        mesh(bootG.upper, mats.boot, bt, true);
        mesh(bootG.sole, mats.rubber, bt);
        mesh(bootG.lace, mats.accent, bt);
        bootList.push(b);
      }
    }
    group.add(board);
    planks.push(board);
  }
  return { group, planks, boots: bootList, flex, mats, shape: S };
}

// ---------- Vitrine im Inventar: gewähltes Gerät steht aufrecht neben dem Fahrer und dreht sich ----------
// Beim Drehen sieht man abwechselnd Oberseite und Belag; der Flex wippt leicht zur Ansicht.
export class GearShowcase {
  constructor(scene) {
    this.pivot = new THREE.Group();
    this.pivot.visible = false;
    this.inner = new THREE.Group();
    this.inner.rotation.x = -PI / 2; // Spitze nach oben, Oberseite zur Kamera
    this.pivot.add(this.inner);
    scene.add(this.pivot);
    this.set = null;
    this.key = { equip: '', skin: '', color: '' };
    this.t = 0;
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._q = new THREE.Quaternion();
  }

  setVisible(v) {
    this.pivot.visible = v;
    this.t = 0;
  }

  sync(look, env) {
    const equip = gearKind(look);
    const skin = (equip === 'board' ? look.boardSkin : look.skiSkin) || 'std';
    const k = this.key;
    if (k.equip === equip && k.skin === skin && k.color === look.skis) return;
    k.equip = equip; k.skin = skin; k.color = look.skis;
    if (this.set) {
      this.inner.remove(this.set.group);
      const mats = new Set();
      this.set.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); mats.add(o.material); } });
      for (const m of mats) m.dispose();
    }
    this.set = buildGearSet({ equip, skinId: skin, color: look.skis, env, trim: look.goggles, boots: false, footX: 0.07 });
    const g = this.set.group;
    // Ski: Paar leicht gefächert; Brett mittig um die Längsachse
    if (equip === 'ski') { this.set.planks[0].rotation.z = 0.06; this.set.planks[1].rotation.z = -0.06; }
    g.position.set(0, 0, equip === 'ski' ? -0.05 : 0);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.inner.add(g);
  }

  // root: Fahrer (Position und Blickrichtung), camera wird gesetzt
  update(dt, camera, root, look, env) {
    this.sync(look, env);
    this.t += dt;
    const [pos, fwd, right, cam, tgt] = this._v;
    root.getWorldPosition(pos);
    root.getWorldQuaternion(this._q);
    fwd.set(0, 0, 1).applyQuaternion(this._q); fwd.y = 0; fwd.normalize();
    right.set(fwd.z, 0, -fwd.x); // aus Sicht der Kamera (vor dem Fahrer) rechts
    const board = this.key.equip === 'board';
    // Vitrine rechts vor dem Fahrer
    this.pivot.position.copy(pos).addScaledVector(fwd, 1.5).addScaledVector(right, 1.0);
    this.pivot.position.y += board ? 1.0 : 1.08;
    this.pivot.rotation.y = Math.atan2(fwd.x, fwd.z) + this.t * 0.85;
    this.inner.rotation.z = Math.sin(this.t * 0.6) * 0.12;
    if (this.set) this.set.flex.value = Math.sin(this.t * 1.7) * 0.012;
    // Kamera vor Fahrer und Vitrine; Bildmitte nach links versetzt, damit beides rechts neben dem Menü steht
    cam.copy(pos).addScaledVector(fwd, 3.7).addScaledVector(right, 0.15);
    cam.y += 1.15 + Math.sin(this.t * 0.3) * 0.05;
    camera.position.copy(cam);
    const wide = camera.aspect > 1.1;
    tgt.copy(pos).addScaledVector(right, wide ? -0.55 : 0.35);
    tgt.y += 0.95;
    camera.lookAt(tgt);
  }
}
