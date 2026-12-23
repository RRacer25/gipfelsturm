// Tests für die Leistungs-Hilfen (js/core/perf.js, js/world/instance-bins.js): automatische Qualität,
// Kachelung statischer Instanzen, Materialvarianten.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { QualityGovernor, GOV_LEVELS, tileInstanced, optimizeRenderables, applyViewScale } from '../js/core/perf.js';
import { InstanceBins } from '../js/world/instance-bins.js';

const feed = (g, ms, frames) => { let changed = 0; for (let i = 0; i < frames; i++) if (g.push(ms)) changed++; return changed; };

test('Governor: bleibt bei 60 fps auf voller Qualität', () => {
  const g = new QualityGovernor({ target: 60 });
  feed(g, 16.7, 3000);
  assert.equal(g.level, 0);
});

test('Governor: schaltet bei Dauerlast runter und bei Reserve wieder hoch', () => {
  const g = new QualityGovernor({ target: 60 });
  // Bildzeit hängt von der Stufe ab (z. B. Grafikkarte am Limit): Stufe 0 = 30 ms, jede Stufe ~15 % schneller
  let ms = () => 30 * Math.pow(0.85, g.level);
  for (let i = 0; i < 3000; i++) g.push(ms());
  assert.ok(g.level >= 2, `Stufe ${g.level}`);
  assert.ok(30 * Math.pow(0.85, g.level) < 22.1, 'erreicht ≥ 45 fps');
  // Last fällt weg → langsam wieder auf volle Qualität
  ms = () => 12;
  for (let i = 0; i < 30 * 200; i++) g.push(ms());
  assert.equal(g.level, 0);
});

test('Governor: wirkungsloses Runterschalten (30-Hz-Gerät) wird zurückgenommen', () => {
  const g = new QualityGovernor({ target: 60 });
  feed(g, 33.4, 30 * 40);
  assert.ok(g.level <= 1, `Stufe ${g.level} – 30 Hz lässt sich durch weniger Pixel nicht beschleunigen`);
  assert.ok(g.lockDown > 0 || g.level === 0);
});

test('Governor: aus = sofort volle Qualität, Ausreißer/Pausen zählen nicht', () => {
  const g = new QualityGovernor({ target: 60 });
  let ms = () => 30 * Math.pow(0.85, g.level);
  for (let i = 0; i < 1500; i++) g.push(ms());
  assert.ok(g.level > 0);
  g.enabled = false;
  assert.equal(g.push(16), true);
  assert.equal(g.level, 0);
  g.enabled = true;
  feed(g, 1000, 500); // Tab im Hintergrund
  assert.equal(g.level, 0);
  assert.equal(GOV_LEVELS[0].scale, 1);
  assert.equal(GOV_LEVELS[0].shadowEvery, 1);
  assert.equal(GOV_LEVELS[0].view, 1);
});

test('Sichtweite: Stufe skaliert vom Grundwert aus (nicht kumulativ)', () => {
  const base = { viewDist: 1000, lod0: 200, lod1: 600, treeHiDist: 220 };
  const q = { ...base };
  applyViewScale(q, base, null, 0.8);
  applyViewScale(q, base, null, 0.8);
  assert.equal(q.viewDist, 800);
  applyViewScale(q, base, null, 1);
  assert.deepEqual(q, base);
});

test('tileInstanced: alle Instanzen bleiben erhalten, Kacheln räumlich getrennt', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial();
  const N = 400;
  const im = new THREE.InstancedMesh(geo, mat, N);
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  const m = new THREE.Matrix4();
  const pts = [];
  for (let i = 0; i < N; i++) {
    const x = (i % 20) * 50, z = Math.floor(i / 20) * 50;
    pts.push(`${x},${z}`);
    im.setMatrixAt(i, m.makeTranslation(x, 0, z));
    im.setColorAt(i, new THREE.Color(i / N, 0, 0));
  }
  im.castShadow = true;
  const parts = tileInstanced(im);
  assert.ok(parts.length > 1);
  let total = 0;
  const seen = [];
  for (const p of parts) {
    total += p.count;
    assert.equal(p.castShadow, true);
    assert.ok(p.boundingSphere && p.boundingSphere.radius > 0);
    assert.ok(p.__cullR > 0);
    for (let i = 0; i < p.count; i++) { p.getMatrixAt(i, m); seen.push(`${m.elements[12]},${m.elements[14]}`); }
    assert.equal(p.instanceColor.count, p.count);
  }
  assert.equal(total, N);
  assert.deepEqual(seen.sort(), pts.sort());
});

test('optimizeRenderables: gleiches Material an Instanz und Mesh wird getrennt', () => {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#ff0000' });
  const a = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  const b = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, 4);
  root.add(a, b);
  optimizeRenderables(root);
  assert.notEqual(a.material, b.material);
  // Variante übernimmt spätere Änderungen am Original vor dem Zeichnen
  mat.color.set('#00ff00');
  const v = a.material === mat ? b.material : a.material;
  v.onBeforeRender({ info: { render: { frame: 1 } } });
  assert.equal(v.color.getHexString(), '00ff00');
  // idempotent
  const before = [a.material, b.material];
  optimizeRenderables(root);
  assert.deepEqual([a.material, b.material], before);
});

test('InstanceBins: Zellen werden gefüllt, wiederverwendet und geleert', () => {
  const group = new THREE.Group();
  const bins = new InstanceBins(group, { geometry: new THREE.BoxGeometry(), material: new THREE.MeshLambertMaterial(), color: true, binSize: 100 });
  const m = new THREE.Matrix4(), c = new THREE.Color('#ff0000');
  bins.begin();
  for (let i = 0; i < 300; i++) bins.add(m.makeTranslation((i % 30) * 20, 0, Math.floor(i / 30) * 20), c);
  bins.end();
  const count = () => group.children.filter((o) => o.visible).reduce((a, o) => a + o.count, 0);
  assert.equal(count(), 300);
  assert.ok(group.children.length > 1);
  const meshes = group.children.length;
  bins.begin();
  for (let i = 0; i < 50; i++) bins.add(m.makeTranslation(i, 0, 0), c);
  bins.end();
  assert.equal(count(), 50);
  assert.equal(group.children.length, meshes, 'Pool wird wiederverwendet');
});
