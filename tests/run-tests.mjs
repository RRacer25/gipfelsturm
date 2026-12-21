// Automatische Tests für Welt, Fahrphysik und Tricks (ohne Browser).
// Start: npm install && npm test

import assert from 'node:assert/strict';
import { World } from '../js/world/world.js';
import track from '../js/tracks/adlerkamm.js';
import { SkierModel } from '../js/player/skier-model.js';
import { Skier } from '../js/player/skier.js';
import { trickName, trickPoints, countFlips, spinDegrees, TrickTracker } from '../js/player/tricks.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FEHLER  ${name}\n        ${e.message}`);
  }
}

const w = new World(track);
await w.build(() => {});
const events = [];
const sk = new Skier(w, new SkierModel(), {
  onLand: (e) => events.push({ type: 'land', ...e }),
  onCrash: (r) => events.push({ type: 'crash', reason: r }),
});

function place(pathId, s, lateral, speed) {
  const p = w.pathById[pathId];
  const a = p.at(s, {});
  sk.placeAt(a.x + a.tz * lateral, a.z - a.tx * lateral, Math.atan2(a.tx, a.tz), speed);
  sk.state = 'ride';
  sk.invulnerable = 0;
  events.length = 0;
}

function simulate(seconds, fn) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const input = { steer: 0, throttle: 0, brake: 0, flip: 0, spin: 0, jumpHeld: false, jumpPressed: false, jumpReleased: false, ...fn(t) };
    sk.update(dt, input);
  }
}

// Autopilot: folgt einem Pfad mit Querversatz
function pilot(pathId, lateral = 0) {
  const p = w.pathById[pathId];
  return () => {
    const r = p.nearest(sk.pos.x, sk.pos.z, 200, {});
    if (!r) return {};
    const a = p.at(r.s + 8 + sk.speed * 0.6, {});
    const want = Math.atan2(a.x + a.tz * lateral - sk.pos.x, a.z - a.tx * lateral - sk.pos.z);
    const err = Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading));
    return { steer: Math.max(-1, Math.min(1, -err * 3)) };
  };
}

console.log('\nWelt');
await test('alle Pisten führen bergab', () => {
  for (const p of w.paths) {
    for (let i = 20; i < p.count; i += 20) assert.ok(p.y[i] < p.y[i - 20], `${p.id} steigt bei s=${i}`);
  }
});
await test('Abzweige schließen an die Hauptpiste an', () => {
  for (const p of w.paths.slice(1)) {
    const main = w.pathById.main;
    assert.ok(Math.abs(p.y[0] - main.at(p.fromS, {}).y) < 1.5, `${p.id} Start`);
    assert.ok(Math.abs(p.y[p.count - 1] - main.at(p.toS, {}).y) < 1.5, `${p.id} Ende`);
  }
});
await test('Checkpoints sind nach Fortschritt sortiert und liegen vor dem Ziel', () => {
  for (let i = 1; i < w.checkpoints.length; i++) assert.ok(w.checkpoints[i].progress >= w.checkpoints[i - 1].progress);
  assert.ok(w.checkpoints.at(-1).progress < w.finish.progress);
});
await test('Rampen erhöhen die Oberfläche', () => {
  for (const r of w.ramps) {
    const x = r.ox + r.tx * r.length * 0.95, z = r.oz + r.tz * r.length * 0.95;
    assert.ok(w.surface(x, z) - w.gridHeight(x, z) > r.height * 0.7, `Rampe bei s=${r.s.toFixed(0)}`);
  }
});

console.log('\nFahrphysik');
await test('Hangabtrieb beschleunigt den Fahrer', () => {
  place('main', 300, 0, 0);
  simulate(3, pilot('main'));
  assert.ok(sk.speed > 6, `nur ${sk.speed.toFixed(1)} m/s`);
});
await test('Kurvenfahren erzeugt kein Tempo aus dem Nichts', () => {
  place('main', 900, 0, 14);
  const flat = [];
  simulate(1, () => ({ steer: 1 }));
  const withTurn = sk.speed;
  place('main', 900, 0, 14);
  simulate(1, pilot('main'));
  flat.push(sk.speed);
  assert.ok(withTurn <= flat[0] + 0.5, `Kurve ${withTurn.toFixed(1)} vs geradeaus ${flat[0].toFixed(1)}`);
});
await test('Bremsen stoppt aus 80 km/h in unter 8 s', () => {
  place('main', 300, 0, 22);
  let t = 0;
  while (sk.speed > 0.5 && t < 20) { simulate(0.1, () => ({ brake: 1 })); t += 0.1; }
  assert.ok(t < 8, `${t.toFixed(1)} s`);
});
await test('Absprung mit Leertaste hebt ab', () => {
  place('main', 300, 0, 10);
  simulate(0.3, () => ({ jumpHeld: true }));
  simulate(0.05, (t) => ({ jumpReleased: t === 0 }));
  assert.equal(sk.grounded, false);
});

for (const [route, label] of [[[], 'Hauptpiste'], [['wald'], 'Waldtrail'], [['umfahrung'], 'Umfahrung']]) {
  await test(`komplette Abfahrt über ${label} ohne Sturz`, () => {
    place('main', w.start.s, 0, 0);
    let t = 0, progress = 0;
    while (t < 400 && progress < w.finish.progress) {
      let pathId = 'main';
      const loc = w.locate(sk.pos.x, sk.pos.z);
      for (const b of route) {
        const p = w.pathById[b];
        if (loc && loc.progress > p.fromS - 25 && loc.progress < p.toS - 2) pathId = b;
      }
      const ap = pilot(pathId);
      simulate(0.25, () => ({ ...ap(), throttle: 1 }));
      t += 0.25;
      assert.notEqual(sk.state, 'crash', `Sturz bei Fortschritt ${progress.toFixed(0)}: ${events.find((e) => e.type === 'crash')?.reason}`);
      const l = w.locate(sk.pos.x, sk.pos.z);
      if (l) progress = l.progress;
    }
    assert.ok(progress >= w.finish.progress, `nur bis ${progress.toFixed(0)} m gekommen`);
  });
}

console.log('\nTricks und Landungen');
const rampTrick = (i, flip, spin, stopFlip = 2 * Math.PI - 1.2, stopSpin = 2 * Math.PI - 1.0) => {
  const r = w.ramps[i];
  place(r.path, r.s - 60, r.lateral, 15);
  const ap = pilot(r.path, r.lateral);
  simulate(10, () => {
    const loc = w.pathById[r.path].nearest(sk.pos.x, sk.pos.z, 200, {});
    const o = loc && loc.s < r.s + r.length + 0.5 ? { ...ap(), throttle: 1 } : {};
    if (!sk.grounded && sk.state === 'ride') {
      if (flip && Math.abs(sk.air.pitch) < stopFlip) o.flip = flip;
      if (spin && Math.abs(sk.air.spin) < stopSpin) o.spin = spin;
    }
    return o;
  });
  return events.filter((e) => e.type === 'crash' || (e.type === 'land' && e.airTime > 0.5));
};
await test('Backflip über Kicker wird sauber gelandet und gewertet', () => {
  const ev = rampTrick(2, -1, 0);
  const land = ev.find((e) => e.type === 'land');
  assert.ok(land, JSON.stringify(ev.map((e) => e.reason || e.quality)));
  assert.equal(land.result.name, 'Backflip');
  assert.ok(land.result.points > 600);
});
await test('360 über Kicker', () => {
  const land = rampTrick(2, 0, 1).find((e) => e.type === 'land');
  assert.equal(land?.result.name, '360');
});
await test('Backflip 360 über die große Schanze (Kombination)', () => {
  const land = rampTrick(3, -1, 1).find((e) => e.type === 'land');
  assert.equal(land?.result.name, 'Backflip 360');
  assert.ok(land.result.points > 1500);
});
await test('Überdrehen führt zum Sturz', () => {
  const ev = rampTrick(2, -1, 0, 99);
  assert.ok(ev.some((e) => e.type === 'crash'));
});
await test('Baum im Weg führt zum Sturz', () => {
  const main = w.pathById.main;
  const a = main.at(400, {});
  const c = w.colliders.add({ x: a.x + a.tx * 12, z: a.z + a.tz * 12, r: 0.6, h: 8, type: 'tree' });
  place('main', 400, 0, 15);
  simulate(2, () => ({}));
  assert.equal(sk.state, 'crash');
  w.colliders.map.clear();
  for (const x of w.colliders.list.filter((x) => x !== c)) w.colliders.add(x);
});
await test('Abgrund neben der Kurve endet mit Sturz', () => {
  const s = w.findS(w.pathById.main, [262, 1060]);
  place('main', s - 25, 0, 20);
  simulate(8, () => ({ steer: -0.6 }));
  assert.equal(sk.state, 'crash');
});

console.log('\nTrick-Namen und Punkte');
await test('Rotationen werden erkannt', () => {
  assert.equal(countFlips(-2 * Math.PI), 1);
  assert.equal(countFlips(-4 * Math.PI + 0.3), 2);
  assert.equal(spinDegrees(Math.PI * 4), 720);
  assert.equal(trickName(-2 * Math.PI, 2 * Math.PI).name, 'Backflip 360');
  assert.equal(trickName(4 * Math.PI, 0).name, 'Doppel-Frontflip');
});
await test('Kombination bringt mehr als die Summe', () => {
  const a = trickPoints({ flips: 1, deg: 0 }), b = trickPoints({ flips: 0, deg: 360 });
  assert.ok(trickPoints({ flips: 1, deg: 360 }) > a + b);
});
await test('Punkte nur bei Landung, Sturz gibt nichts', () => {
  const t = new TrickTracker();
  t.takeoffAt(0, 0, 0);
  t.update(1.5, 4, -2 * Math.PI, 0);
  assert.equal(t.score, 0);
  t.land('crash', 1);
  assert.equal(t.score, 0);
  t.takeoffAt(0, 0, 0);
  t.update(1.5, 4, -2 * Math.PI, 0);
  t.land('clean', 3);
  assert.ok(t.score > 0);
});

console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen\n`);
process.exit(failed ? 1 : 0);
