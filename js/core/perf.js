// Leistung: Hilfen für flüssige Bildraten.
// - tileInstanced/addTiled: große InstancedMeshes (über die ganze Karte verteilt) in räumliche Kacheln teilen,
//   damit Sichtkegel- und Schattenkamera-Culling greifen (vorher wurde z. B. jeder Fels der Karte in jedem
//   Bild – auch in die Schattenkarte – gezeichnet).
// - optimizeRenderables: Materialvarianten trennen (dasselbe Material an instanzierten/normalen/geskinnten
//   Meshes erzwingt bei jedem Wechsel eine Programmprüfung in three.js) und eigene Tiefenmaterialien je
//   Variante für die Schattenkarte.
// - QualityGovernor: automatische Qualität (erst Auflösung, dann Schatten, dann Sichtweite) und zurück.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();

// Teilt ein statisches InstancedMesh in Kacheln (size Meter). Gibt die neuen Meshes zurück
// (oder [im], wenn sich das Teilen nicht lohnt).
// size = 0: automatisch, so dass im Schnitt ~perTile Instanzen in einer Kachel liegen (wenige Draw Calls im Bild,
// trotzdem nur ein kleiner Teil in der Schattenkarte).
export function tileInstanced(im, size = 0, perTile = 60) {
  const n = im.count;
  if (n < 40) return [im];
  const src = im.instanceMatrix.array;
  const col = im.instanceColor ? im.instanceColor.array : null;
  if (!size) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = src[i * 16 + 12], z = src[i * 16 + 14];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const area = Math.max(1, (maxX - minX) * (maxZ - minZ));
    // höchstens ~6 Kacheln je Mesh: jede Kachel kostet einen Draw Call (auf dem iPad teuer),
    // die Schattenkarte braucht trotzdem nur die Kachel(n) beim Fahrer
    size = Math.min(1024, Math.max(128, Math.sqrt((area * perTile) / n), Math.sqrt(area / 6)));
  }
  const bins = new Map();
  for (let i = 0; i < n; i++) {
    const x = src[i * 16 + 12], z = src[i * 16 + 14];
    const key = Math.floor(x / size) * 65536 + Math.floor(z / size);
    let b = bins.get(key);
    if (!b) bins.set(key, (b = []));
    b.push(i);
  }
  if (bins.size < 2) return [im];
  const out = [];
  for (const list of bins.values()) {
    const t = new THREE.InstancedMesh(im.geometry, im.material, list.length);
    const dst = t.instanceMatrix.array;
    list.forEach((i, k) => dst.set(src.subarray(i * 16, i * 16 + 16), k * 16));
    if (col) {
      const c = new Float32Array(list.length * 3);
      list.forEach((i, k) => c.set(col.subarray(i * 3, i * 3 + 3), k * 3));
      t.instanceColor = new THREE.InstancedBufferAttribute(c, 3);
    }
    t.name = im.name;
    t.castShadow = im.castShadow;
    t.receiveShadow = im.receiveShadow;
    t.renderOrder = im.renderOrder;
    t.frustumCulled = im.frustumCulled;
    t.visible = im.visible;
    t.layers.mask = im.layers.mask;
    t.userData = im.userData;
    if (im.customDepthMaterial) t.customDepthMaterial = im.customDepthMaterial;
    if (im.matrixAutoUpdate === false) { t.matrixAutoUpdate = false; t.matrix.copy(im.matrix); }
    t.computeBoundingSphere();
    // größte Ausdehnung einer Instanz → Entfernung, ab der sie kaum noch ein Pixel groß ist
    if (!im.geometry.boundingSphere) im.geometry.computeBoundingSphere();
    let smax = 0;
    for (const i of list) {
      const e = src, o = i * 16;
      const sx = e[o] * e[o] + e[o + 1] * e[o + 1] + e[o + 2] * e[o + 2];
      const sy = e[o + 4] * e[o + 4] + e[o + 5] * e[o + 5] + e[o + 6] * e[o + 6];
      const sz = e[o + 8] * e[o + 8] + e[o + 9] * e[o + 9] + e[o + 10] * e[o + 10];
      smax = Math.max(smax, sx, sy, sz);
    }
    t.__cullR = im.geometry.boundingSphere.radius * Math.sqrt(smax);
    out.push(t);
  }
  return out;
}

// Fügt ein statisches InstancedMesh gekachelt in group ein. Rückgabe: erstes Teil-Mesh (für Aufrufer,
// die eine Referenz erwarten).
export function addTiled(group, im, size = 0) {
  if (!im) return null;
  const parts = tileInstanced(im, size);
  for (const p of parts) group.add(p);
  return parts[0];
}

// ---------- Materialvarianten ----------
function variantKey(o) {
  const ca = o.geometry?.attributes?.color;
  return (o.isInstancedMesh ? 'I' : '') + (o.isInstancedMesh && o.instanceColor ? 'C' : '') + (o.isSkinnedMesh ? 'S' : '') +
    (ca && ca.itemSize === 4 ? 'A' : '') + (o.geometry?.attributes?.tangent ? 'T' : '') + (o.geometry?.morphAttributes?.position ? 'M' : '');
}

const SKIP_SYNC = new Set(['uuid', 'id', 'version', 'onBeforeRender', 'onBeforeCompile', 'customProgramCacheKey', '_listeners', 'userData', 'name', 'type']);

// Kopie, die ihre Werte vor dem Zeichnen (einmal pro Bild) vom Original übernimmt. So wirken spätere
// Änderungen am Original (Farbe, Deckkraft, Texturen …) auch auf die Variante.
function syncedClone(src) {
  const c = src.clone();
  c.onBeforeCompile = src.onBeforeCompile;
  c.customProgramCacheKey = src.customProgramCacheKey;
  c.userData = src.userData;
  c.name = src.name;
  let frame = -1;
  let ver = src.version;
  const keys = Object.keys(src).filter((k) => !SKIP_SYNC.has(k) && typeof src[k] !== 'function');
  c.onBeforeRender = function (renderer) {
    const f = renderer.info.render.frame;
    if (f === frame) return;
    frame = f;
    for (const k of keys) {
      const v = src[k];
      if (v && typeof v === 'object') {
        if (typeof v.copy === 'function' && c[k] && typeof c[k].copy === 'function' && !v.isTexture) c[k].copy(v);
        else c[k] = v;
      } else c[k] = v;
    }
    if (src.version !== ver) { ver = src.version; c.needsUpdate = true; }
  };
  return c;
}

const depthMats = new Map();
function depthFor(key) {
  let d = depthMats.get(key);
  if (!d) depthMats.set(key, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })));
  return d;
}

// Für einen Teilbaum (Szene, Fahrermodell …): Materialvarianten trennen und Schatten-Tiefenmaterialien je Variante.
// Idempotent; kann nach dem Hinzufügen neuer Objekte erneut aufgerufen werden.
export function optimizeRenderables(root) {
  const uses = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
    const key = variantKey(o);
    // Schatten: eigenes Tiefenmaterial je Variante (nur ohne Alpha-/Verschiebungs-Sonderfälle)
    const m = o.material;
    if (o.castShadow && o.customDepthMaterial === undefined && key && !(m.alphaTest > 0) && !m.displacementMap && !(m.clippingPlanes?.length)) {
      o.customDepthMaterial = depthFor(key);
    }
    if (m.userData.__variantOf) return; // schon getrennt
    let e = uses.get(m);
    if (!e) uses.set(m, (e = new Map()));
    let list = e.get(key);
    if (!list) e.set(key, (list = []));
    list.push(o);
  });
  let split = 0;
  for (const [mat, byKey] of uses) {
    if (byKey.size < 2) continue;
    // häufigste Variante behält das Original
    const entries = [...byKey.entries()].sort((a, b) => b[1].length - a[1].length);
    for (const [, objs] of entries.slice(1)) {
      const c = syncedClone(mat);
      c.userData = { ...mat.userData, __variantOf: mat.uuid };
      for (const o of objs) o.material = c;
      split++;
    }
  }
  return split;
}

// three.js zeichnet transparente, doppelseitige Materialien in zwei Durchgängen und setzt dabei jedes Mal
// material.needsUpdate → pro Bild und Objekt eine komplette Programmprüfung (getParameters, viel Speichermüll).
// Für unsere flachen Glüh-/Leucht-/Bandflächen sieht ein Durchgang gleich aus.
const _seenMats = new WeakSet();
export function singlePassTransparent(root) {
  let n = 0;
  root.traverse((o) => {
    const ms = o.material;
    if (!ms) return;
    for (const m of Array.isArray(ms) ? ms : [ms]) {
      if (!m || _seenMats.has(m)) continue;
      _seenMats.add(m);
      if (m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass && !m.userData.twoPass) { m.forceSinglePass = true; n++; }
    }
  });
  return n;
}

// Sehr kleine Teile werfen keinen sichtbaren Schatten (Augen, Schnallen, Nähte …) → aus der Schattenkarte nehmen.
export function trimTinyShadowCasters(root, minRadius = 0.035) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow || o.isInstancedMesh) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = o.getWorldScale(_p);
    const r = g.boundingSphere.radius * Math.max(s.x, s.y, s.z);
    if (r < minRadius) { o.castShadow = false; n++; }
  });
  return n;
}

// ---------- Automatische Qualität ----------
// Stufen: 0 = voll; 1 = Auflösung etwas runter; 2 = Schattenkarte nur jedes 2. Bild (spart GPU und Draw Calls);
// 3 = halbe Schattenkarte; 4 = Auflösung weiter runter, Sichtweite etwas kürzer; 5–6 = Notstufen.
// Hoch geht es nur langsam (Hysterese), damit nichts hin und her springt.
export const GOV_LEVELS = [
  { scale: 1, shadowEvery: 1, shadowScale: 1, view: 1 },
  { scale: 0.88, shadowEvery: 1, shadowScale: 1, view: 1 },
  { scale: 0.8, shadowEvery: 2, shadowScale: 1, view: 1 },
  { scale: 0.77, shadowEvery: 2, shadowScale: 0.5, view: 1 },
  { scale: 0.68, shadowEvery: 2, shadowScale: 0.5, view: 0.85 },
  { scale: 0.62, shadowEvery: 3, shadowScale: 0.5, view: 0.72 },
  { scale: 0.55, shadowEvery: 3, shadowScale: 0.5, view: 0.6 },
];

export class QualityGovernor {
  constructor({ target = 60 } = {}) {
    this.target = target;
    this.samples = new Float32Array(30);
    this.n = 0;
    this.enabled = true;
    this.reset();
  }

  get state() { return GOV_LEVELS[this.level]; }

  reset() {
    this.level = 0; this.slow = this.fast = 0; this.n = 0; this.cool = 0;
    this.lastMed = 0;
    this.downMed = []; // Median vor jedem Schritt nach unten (um wirkungslose Schritte zu erkennen)
    this.floor = 0; // tiefste sinnvolle Stufe nach oben: wird gesetzt, wenn Runterschalten nichts brachte
    this.lockUp = 0; // Fenster, in denen nicht wieder nach oben geschaltet wird
    this.lockDown = 0; // Fenster, in denen nicht weiter nach unten geschaltet wird
  }

  // ms = Bildzeit des letzten Bildes (rAF-Abstand). Gibt true zurück, wenn sich die Stufe geändert hat.
  push(ms) {
    if (!this.enabled) { if (this.level) { this.reset(); return true; } return false; }
    if (!(ms > 0) || ms > 250) return false; // Tab im Hintergrund / Ladepause
    this.samples[this.n++] = ms;
    if (this.n < this.samples.length) return false;
    this.n = 0;
    // Median der letzten 30 Bilder (≈ 0,5 s) – robust gegen einzelne Ausreißer
    const med = this.samples.slice().sort()[15];
    return this.evaluate(med);
  }

  // Ein Messfenster (Median-Bildzeit) auswerten
  evaluate(med) {
    if (this.lockUp > 0) this.lockUp--;
    if (this.lockDown > 0) this.lockDown--;
    if (this.cool > 0) { this.cool--; this.lastMed = med; return false; }
    const budget = 1000 / this.target;
    // Wirkungslos runtergeschaltet? (z. B. Bildrate vom Gerät auf 30 Hz begrenzt, Stromsparmodus) →
    // nach drei Schritten (Auflösung, Schattenrate, Schattengröße) ohne jeden Gewinn alles zurücknehmen
    // und eine Weile nicht weiter runter.
    const dm = this.downMed;
    if (dm.length >= 3 && med > dm[dm.length - 3] * 0.93) {
      const back = Math.max(0, this.level - 3);
      dm.length = 0;
      this.lockDown = 120; // ≈ 1 min
      this.slow = this.fast = 0;
      if (back !== this.level) { this.level = back; this.cool = 2; this.lastMed = med; return true; }
    }
    // Displays mit 60 Hz liefern nie mehr als 60 fps: „schnell“ heißt, wir treffen das Ziel sicher
    if (med > budget * 1.32) { this.slow++; this.fast = 0; } // < ~45 fps
    else if (med < budget * 1.08) { this.fast++; this.slow = 0; dm.length = 0; } // ≈ Ziel erreicht
    else { this.slow = 0; this.fast = Math.max(0, this.fast - 1); }
    this.lastMed = med;
    if (this.slow >= 3 && this.level < GOV_LEVELS.length - 1 && !this.lockDown) {
      dm.push(med);
      this.level++; this.slow = 0; this.cool = 2; this.lockUp = 20; return true;
    }
    if (this.fast >= 12 && this.level > 0 && !this.lockUp) {
      this.level--; this.fast = 0; this.cool = 4; dm.length = 0; return true;
    }
    return false;
  }
}

// Wendet eine Governor-Stufe an: Sichtweite auf das (geteilte) Qualitätsobjekt, Nebel, Schattenrate.
export function applyViewScale(q, base, scene, k) {
  q.viewDist = base.viewDist * k;
  q.lod0 = base.lod0 * Math.max(0.75, k);
  q.lod1 = base.lod1 * Math.max(0.75, k);
  q.treeHiDist = base.treeHiDist * Math.max(0.6, k);
  if (scene?.fog && scene.fog.isFog && scene.userData.fogBase) {
    scene.fog.near = scene.userData.fogBase[0] * k;
    scene.fog.far = scene.userData.fogBase[1] * k;
  }
}

// Kleiner Messhelfer (für den Benchmark und die FPS-Anzeige)
export class FrameTimer {
  constructor(n = 120) { this.buf = new Float32Array(n); this.i = 0; this.full = false; }
  push(ms) { this.buf[this.i++] = ms; if (this.i >= this.buf.length) { this.i = 0; this.full = true; } }
  avg() { const n = this.full ? this.buf.length : this.i; let s = 0; for (let k = 0; k < n; k++) s += this.buf[k]; return n ? s / n : 0; }
}

// ---------- Anbindung an das Spiel (main.js ruft nur diese beiden Funktionen) ----------

// Nach dem Aufbau der Szene: Varianten trennen, winzige Schattenwerfer entfernen, Nebel-Basis merken.
export function prepareScene(game) {
  const scene = game.scene;
  if (game.model?.root) trimTinyShadowCasters(game.model.root);
  optimizeRenderables(scene);
  singlePassTransparent(scene);
  if (scene.fog?.isFog) scene.userData.fogBase = [scene.fog.near, scene.fog.far];
  game.qualityBase = { ...game.quality };
  // gekachelte Instanzen: Entfernungs-Culling (hinter dem Nebel bzw. wenn kleiner als ~1 Pixel)
  const list = [];
  scene.traverse((o) => { if (o.__cullR !== undefined) list.push(o); });
  game._cullList = list;
  const gov = game.governor || (game.governor = new QualityGovernor({ target: 60 }));
  game.renderer.shadowMap.autoUpdate = true;
  game._perfFrame = 0;
  // Stufe nach einem Neuaufbau wieder anwenden (Sichtweite hängt am neuen Qualitätsobjekt)
  if (gov.level) applyGovLevel(game);
}

function applyGovLevel(game) {
  const st = game.governor.state;
  game.dynScale = st.scale;
  game.resize();
  if (game.quality && game.qualityBase && !game.world?.endless) applyViewScale(game.quality, game.qualityBase, game.scene, st.view);
  applyShadowScale(game, st.shadowScale ?? 1);
}

// Schattenkarte verkleinern/vergrößern (Karte wird beim nächsten Bild neu angelegt)
function applyShadowScale(game, k) {
  const sun = game.scenery?.sun;
  const q = game.quality, base = game.qualityBase;
  if (!sun || !sun.castShadow || !q || !base) return;
  const size = Math.max(512, Math.round(base.shadowSize * k));
  if (sun.shadow.mapSize.x === size) return;
  q.shadowSize = size; // Texel-Raster der Schattenkamera (scenery.update) passt dazu
  sun.shadow.mapSize.set(size, size);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
}

// Einmal pro Bild vor dem Rendern: Bildzeit messen, Stufe anpassen, Schattenrate steuern.
export function perfFrame(game, realDt) {
  const gov = game.governor;
  if (!gov) return;
  const riding = game.mode === 'play' || game.mode === 'countdown' || game.mode === 'finished';
  const now = performance.now();
  const ms = game._perfLast ? now - game._perfLast : 16.7;
  game._perfLast = now;
  gov.enabled = game.settings.autoQuality !== false;
  if ((riding || !gov.enabled) && !document.hidden && gov.push(ms)) applyGovLevel(game);
  cullTiles(game);
  watchModels(game);
  // Schatten seltener neu zeichnen (nur auf den unteren Stufen)
  const every = gov.enabled ? gov.state.shadowEvery : 1;
  const sm = game.renderer.shadowMap;
  if (every <= 1) { sm.autoUpdate = true; return; }
  sm.autoUpdate = false;
  game._perfFrame = (game._perfFrame || 0) + 1;
  if (game._perfFrame % every === 0) sm.needsUpdate = true;
  void realDt;
}

const CULL_PX = 650; // Entfernung je Meter Objektradius, ab der ein Teil unter ~1,5 Pixel fällt
function cullTiles(game) {
  const list = game._cullList;
  if (!list || !list.length) return;
  game._cullTick = ((game._cullTick || 0) + 1) % 4;
  if (game._cullTick) return;
  const cam = game.camera.position;
  const far = (game.quality?.viewDist || 1000) * 1.04;
  for (const t of list) {
    const sp = t.boundingSphere;
    if (!sp) continue;
    const d = Math.hypot(sp.center.x - cam.x, sp.center.y - cam.y, sp.center.z - cam.z) - sp.radius;
    t.visible = d < Math.min(far, Math.max(160, t.__cullR * CULL_PX));
  }
}

// Fahrer/Geist werden beim Umziehen (Inventar, Shop) neu aufgebaut → neue Teile ebenfalls optimieren
function watchModels(game) {
  game._watchTick = ((game._watchTick || 0) + 1) % 45;
  if (game._watchTick) return;
  // später hinzugefügte Objekte (Shop-Effekte, Admin-Werkzeuge, Fahrzeuge …) ebenfalls prüfen
  game._scanTick = ((game._scanTick || 0) + 1) % 3;
  if (!game._scanTick) singlePassTransparent(game.scene);
  for (const root of [game.model?.root, game.ghost?.model?.root]) {
    if (!root) continue;
    let n = 0;
    root.traverse(() => { n++; });
    if (root.userData.__perfN !== n) {
      root.userData.__perfN = n;
      if (root === game.model?.root && game.quality?.shadows) trimTinyShadowCasters(root);
      optimizeRenderables(root);
    }
  }
}
