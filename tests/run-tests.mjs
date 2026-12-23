// Automatische Tests für Welt, Fahrphysik und Tricks (ohne Browser).
// Start: npm install && npm test

import assert from 'node:assert/strict';
import { World } from '../js/world/world.js';
import track from '../js/tracks/adlerkamm.js';
import snowpark from '../js/tracks/snowpark.js';
import freestyle from '../js/tracks/freestyle.js';
import endlessDef from '../js/tracks/endless.js';
import { EndlessWorld } from '../js/world/endless.js';
import * as THREE from 'three';
import { Pickups } from '../js/game/pickups.js';
import { LiveTrack } from '../js/game/live.js';
import { Avalanche } from '../js/game/avalanche.js';
import { checkChallenge, Progress } from '../js/game/progress.js';
import { SkierModel, DEFAULT_LOOK, upgradeLook } from '../js/player/skier-model.js';
import * as OUT from '../js/player/sponsor-outfit.js';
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

let w = new World(track);
await w.build(() => {});
const events = [];
const hooks = {
  onLand: (e) => events.push({ type: 'land', ...e }),
  onCrash: (r) => events.push({ type: 'crash', reason: r }),
  onTakeoff: (j) => events.push({ type: 'takeoff', jumped: j, x: sk.pos.x, z: sk.pos.z, v: sk.speed }),
  onGrindEnd: (res, g) => events.push({ type: 'grind', res, time: g.time }),
};
let sk = new Skier(w, new SkierModel(), hooks);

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

// Linienplanung: kürzester hindernisfreier Weg über ein Querraster (dynamische Programmierung)
function planLine(p, r, line, pref, look) {
  const step = 3, N = 24, dl = 0.5;
  const hw = Math.floor((r.w / 2 - 1.6) / dl);
  const M = 2 * hw + 1;
  const obs = w.obstacles.filter((o) => o.path === p && o.s > r.s - 3 && o.s < r.s + step * N + 3);
  const maxShift = Math.max(1, Math.round((step * 0.32) / dl)); // höchstens ~0.32 m quer pro Meter
  let cost = new Float64Array(M), prev = [];
  for (let j = 0; j < M; j++) cost[j] = Math.abs((j - hw) * dl - r.lateral) * 2;
  for (let i = 1; i <= N; i++) {
    const si = r.s + i * step;
    const wi = p.at(si, {}).w / 2 - 1.6;
    const next = new Float64Array(M).fill(Infinity), from = new Int16Array(M);
    for (let j = 0; j < M; j++) {
      const l = (j - hw) * dl;
      let c = Math.abs(l - pref) * 0.02 + (Math.abs(l) > wi ? 50 : 0);
      for (const o of obs) {
        if (Math.abs(o.s - si) > 2.6) continue;
        const need = (o.kind === 'tree' ? 0.6 : o.scale * 0.85) + 1.6;
        const d = Math.abs(o.lateral - l);
        if (d < need) c += 1000;
      }
      for (let k = Math.max(0, j - maxShift); k <= Math.min(M - 1, j + maxShift); k++) {
        const v = cost[k] + c + Math.abs(k - j) * 0.05;
        if (v < next[j]) { next[j] = v; from[j] = k; }
      }
    }
    prev.push(from);
    cost = next;
  }
  let j = 0;
  for (let k = 1; k < M; k++) if (cost[k] < cost[j]) j = k;
  const path = [j];
  for (let i = N - 1; i >= 1; i--) { j = prev[i][j]; path.push(j); }
  path.reverse(); // path[i] = Raster bei Station i+1
  // Ziel: Linie am nächsten Hindernis voraus (sonst am Vorausschaupunkt)
  const nextObs = obs.filter((o) => o.s > r.s + 1).reduce((m, o) => Math.min(m, o.s - r.s), Infinity);
  const idx = Math.min(N - 1, Math.max(0, Math.round(Math.min(look, nextObs) / step) - 1));
  return (path[idx] - hw) * dl;
}

// Autopilot: folgt einem Pfad mit Querversatz und weicht Hindernissen aus
function pilot(pathId, lateral = 0, dodge = true) {
  const p = w.pathById[pathId];
  let line = lateral;
  return () => {
    const r = p.nearest(sk.pos.x, sk.pos.z, 200, {});
    if (!r) return {};
    const look = 8 + sk.speed * 0.6;
    if (dodge) line = planLine(p, r, line, lateral, look);
    // Zielpunkt näher wählen, wenn ausgewichen werden muss
    const aim = Math.abs(line - r.lateral) > 0.6 ? 6 + sk.speed * 0.35 : look;
    const a = p.at(r.s + aim, {});
    const want = Math.atan2(a.x + a.tz * line - sk.pos.x, a.z - a.tx * line - sk.pos.z);
    // Fahrtrichtung (nicht Ski-Richtung) zählt; Ski-Richtung als Dämpfung
    const vdir = sk.speed > 2 ? Math.atan2(sk.vel.x, sk.vel.z) : sk.heading;
    const err = Math.atan2(Math.sin(want - vdir), Math.cos(want - vdir)) * 0.7 + Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading)) * 0.3;
    // wie ein Mensch: auf engen Stücken mit Hindernissen etwas Tempo rausnehmen
    const busy = dodge && r.w < 19 && w.obstacles.some((o) => o.path === p && o.s > r.s && o.s < r.s + 35);
    return { steer: Math.max(-1, Math.min(1, -err * 4.5)), brake: busy && sk.speed > 17 ? 1 : 0 };
  };
}

// freie Stelle auf der Hauptpiste (keine Hindernisse in den nächsten 60 m)
const freeS = (s0) => {
  while (w.obstacles.some((o) => o.path === w.pathById.main && o.s > s0 - 3 && o.s < s0 + 60)) s0 += 5;
  return s0;
};
const pisteOnly = (fn) => { w.surfaceAt = (x, z, out) => Object.assign(out, { piste: 1, ice: 0, rough: 0 }); try { return fn(); } finally { delete w.surfaceAt; } };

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
await test('Hindernisse auf der Strecke verteilt, Sprünge und Tore frei', () => {
  const onMain = w.obstacles.filter((o) => o.path === w.pathById.main);
  assert.ok(onMain.length > 40, `nur ${onMain.length} Hindernisse`);
  for (const o of w.obstacles) {
    for (const r of w.ramps) if (r.path === o.path.id) assert.ok(o.s < r.s - 40 || o.s > r.s + r.length + 30, `Hindernis an Rampe bei s=${o.s.toFixed(0)}`);
    for (const c of w.checkpoints) if (c.path === o.path) assert.ok(Math.abs(o.s - c.s) > 10, 'Hindernis im Tor');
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
  // freie Stelle ohne Hindernisse direkt voraus suchen
  let s0 = 300;
  while (w.obstacles.some((o) => o.path === w.pathById.main && o.s > s0 - 3 && o.s < s0 + 35 && Math.abs(o.lateral) < 4)) s0 += 5;
  place('main', s0, 0, 0);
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
  place('main', freeS(300), 0, 22);
  let t = 0;
  pisteOnly(() => { while (sk.speed > 0.5 && t < 20) { simulate(0.1, () => ({ brake: 1 })); t += 0.1; } });
  assert.ok(t < 8, `${t.toFixed(1)} s`);
});
await test('Absprung mit Leertaste hebt ab', () => {
  place('main', 300, 0, 10);
  simulate(0.3, () => ({ jumpHeld: true }));
  simulate(0.05, (t) => ({ jumpReleased: t === 0 }));
  assert.equal(sk.grounded, false);
});

// komplette Abfahrt mit Autopilot; gibt Zeit und eingesammelte Münzen zurück
// Wie ein Spieler: kurz vor einem Rail auf der eigenen Linie abspringen (Ollie), statt dagegen zu fahren
function railOllie() {
  if (!sk.grounded || sk.grind) return {};
  for (const r of w.rails) {
    if (r.chained) continue;
    const dx = sk.pos.x - r.x0, dz = sk.pos.z - r.z0;
    const proj = dx * r.dx + dz * r.dz, lat = Math.abs(dx * r.dz - dz * r.dx);
    const lead = 0.25 * sk.speed;
    if (lat < 1.4 && proj > -lead - 0.6 && proj < -lead + 0.6) return { jumpPressed: true, jumpReleased: true, tapJump: true };
  }
  return {};
}

function fullRun(route, pickups = null, boost = false) {
  place('main', w.start.s, 0, 0);
  pickups?.reset();
  let t = 0, progress = 0;
  const pilots = {};
  let prev = w.locate(sk.pos.x, sk.pos.z);
  while (t < 400 && progress < w.finish.progress) {
    let pathId = 'main';
    const loc = w.locate(sk.pos.x, sk.pos.z);
    for (const b of route) {
      const p = w.pathById[b];
      if (loc && loc.progress > p.fromS - 25 && loc.progress < p.toS - 2) pathId = b;
    }
    pilots[pathId] ||= pilot(pathId);
    const ap = pilots[pathId];
    sk.boosting = boost;
    simulate(0.25, () => ({ ...ap(), throttle: 1, ...railOllie() }));
    t += 0.25;
    assert.notEqual(sk.state, "crash", `Sturz bei Fortschritt ${progress.toFixed(0)}: ${events.find((e) => e.type === "crash")?.reason} v=${sk.speed.toFixed(1)} lat=${w.locate(sk.pos.x, sk.pos.z)?.lateral?.toFixed(1)} w=${w.locate(sk.pos.x, sk.pos.z)?.w?.toFixed(0)} absprung ${JSON.stringify(events.filter((e) => e.type === 'takeoff').slice(-1).map((e) => [e.x.toFixed(0), e.z.toFixed(0), e.v.toFixed(1)]))}`);
    const l = w.locate(sk.pos.x, sk.pos.z, prev?.path);
    if (pickups) pickups.update(0.25, sk, prev, l, []);
    if (l) { progress = l.progress; prev = l; }
  }
  sk.boosting = false;
  assert.ok(progress >= w.finish.progress, `nur bis ${progress.toFixed(0)} m gekommen`);
  return { time: t, coins: pickups?.collectedValue ?? 0 };
}

const runTimes = {};
for (const [route, label] of [[[], 'Hauptpiste'], [['wald'], 'Waldtrail'], [['umfahrung'], 'Umfahrung'], [['tiefschnee'], 'Tiefschnee'], [['rinne'], 'Rinne']]) {
  await test(`komplette Abfahrt über ${label} ohne Sturz`, () => {
    runTimes[label] = fullRun(route).time;
  });
}

await test('komplette Abfahrt mit Snowboard ohne Sturz', () => {
  const ski = sk.model;
  sk.model = new SkierModel({ equip: 'board' });
  try {
    assert.equal(sk.model.equip, 'board');
    assert.equal(sk.model.poles.length, 0);
    runTimes.Snowboard = fullRun([]).time;
  } finally { sk.model = ski; }
});
await test('Skin- und Ausrüstungswechsel baut das Gerät neu', () => {
  const m = new SkierModel();
  assert.equal(m.skis.length, 2);
  m.setLook({ equip: 'board', boardSkin: 'galaxy' });
  assert.equal(m.skis.length, 1);
  assert.equal(m.sprayPoints.length, 2);
  m.setLook({ equip: 'ski' });
  assert.equal(m.skis.length, 2);
  assert.equal(m.poles.length, 2);
});

console.log('\nTricks und Landungen');
const rampTrick = (i, flip, spin, stopFlip = 2 * Math.PI - 1.4, stopSpin = 2 * Math.PI - 1.5) => {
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
  const ev = rampTrick(3, -1, 1);
  const land = ev.find((e) => e.type === 'land');
  assert.equal(land?.result?.name, 'Backflip 360', JSON.stringify(ev.map((e) => [e.type, e.reason || e.quality, e.result?.name, e.airTime?.toFixed(2)])));
  assert.ok(land.result.points > 1000, `${land.result.points} ${land.quality}`);
});
await test('Überdrehen führt zum Sturz', () => {
  const ev = rampTrick(2, -1, 0, 3 * Math.PI); // anderthalb Rotationen: kopfüber
  assert.ok(ev.some((e) => e.type === 'crash'), JSON.stringify(ev.map((e) => [e.type, e.reason || e.quality, e.result?.name, e.airTime?.toFixed(2)])));
});
await test('Baum im Weg führt zum Sturz', () => {
  const main = w.pathById.main;
  const a = main.at(400, {});
  const c = w.colliders.add({ x: a.x + a.tx * 12, z: a.z + a.tz * 12, r: 0.6, h: 8, type: 'tree' });
  place('main', 400, 0, 15);
  simulate(2, () => ({}));
  assert.equal(sk.state, 'crash');
  w.colliders.map.clear();
  const rest = w.colliders.list.filter((x) => x !== c);
  w.colliders.list.length = 0;
  for (const x of rest) w.colliders.add(x);
});
function withRock(lateral, scale, fn) {
  const main = w.pathById.main;
  const a = main.at(400, {});
  const x = a.x + a.tx * 10 + a.tz * lateral, z = a.z + a.tz * 10 - a.tx * lateral;
  const c = w.colliders.add({ x, z, r: scale * 0.85, h: scale * 0.45, type: 'rock', big: true, scale, dome: { s: scale, sink: scale * 0.3 } });
  try { fn(); } finally {
    w.colliders.map.clear();
    const rest = w.colliders.list.filter((x) => x !== c);
    w.colliders.list.length = 0;
    for (const x of rest) w.colliders.add(x);
  }
}
await test('Felsen frontal führt zum Sturz', () => {
  withRock(0, 1.4, () => {
    place('main', 400, 0, 16);
    simulate(1.5, () => ({}));
    assert.equal(sk.state, 'crash');
  });
});
await test('Knapp am Felsen vorbei ist kein Sturz', () => {
  withRock(1.25, 1.4, () => {
    place('main', 400, 0, 16);
    simulate(1.5, () => ({}));
    assert.equal(sk.state, 'ride', JSON.stringify(events));
  });
});
await test('Über einen Felsen springen ist kein Sturz', () => {
  withRock(0, 1.4, () => {
    place('main', 400, 0, 16);
    simulate(1.5, (t) => ({ jumpHeld: t < 0.33, jumpReleased: t >= 0.33 && t < 0.35 }));
    assert.notEqual(sk.state, 'crash', JSON.stringify(events));
  });
});
await test('Tiefschnee bremst stärker als die Piste, Eis rutscht weiter', () => {
  const s0 = freeS(400);
  const run = (surf) => {
    place('main', s0, 0, 18);
    w.surfaceAt = (x, z, out) => Object.assign(out, surf);
    simulate(3, () => ({ brake: surf.brake || 0 }));
    delete w.surfaceAt;
    return sk.speed;
  };
  const piste = run({ piste: 1, ice: 0, rough: 0 });
  const powder = run({ piste: 0, ice: 0, rough: 0 });
  assert.ok(powder < piste - 1, `Tiefschnee ${powder.toFixed(1)} vs Piste ${piste.toFixed(1)}`);
  const brakeP = run({ piste: 1, ice: 0, rough: 0, brake: 1 });
  const brakeI = run({ piste: 1, ice: 1, rough: 0, brake: 1 });
  assert.ok(brakeI > brakeP + 1, `Eis ${brakeI.toFixed(1)} vs Piste ${brakeP.toFixed(1)} beim Bremsen`);
});
await test('Carven hält Tempo, Querstellen bremst', () => {
  const s0 = freeS(400);
  place('main', s0, 0, 15);
  simulate(1.2, () => ({ spin: 1 }));
  const skid = sk.speed;
  place('main', s0, 0, 15);
  simulate(1.2, (t) => ({ steer: t < 0.6 ? 0.5 : -0.5 }));
  const carve = sk.speed;
  assert.ok(skid < carve - 3, `quer ${skid.toFixed(1)} vs carven ${carve.toFixed(1)}`);
});
await test('Rückwärts fahren ohne automatische Drehung', () => {
  place('main', 400, 0, 10);
  sk.heading += Math.PI;
  simulate(1, () => ({}));
  assert.equal(sk.dirSign, -1);
  assert.equal(sk.state, 'ride');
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

console.log('\nBoost, Münzen, Bonus-Tore, Leben auf der Strecke (Adlerkamm)');
await test('Münzen werden beim Fahren eingesammelt', () => {
  const pk = new Pickups(w, new THREE.Scene());
  assert.ok(pk.totalCoins > 100, `nur ${pk.totalCoins} Münzen`);
  const r = fullRun([], pk);
  assert.ok(r.coins >= 15, `nur ${r.coins} Münzen eingesammelt`);
});
await test('Boost macht schneller', () => {
  // freies Stück ohne Hindernisse und Rampen suchen
  let s0 = 900;
  const clear = (s) => !w.obstacles.some((o) => o.path === w.pathById.main && o.s > s - 5 && o.s < s + 90 && Math.abs(o.lateral) < 4) &&
    !w.ramps.some((r) => r.path === 'main' && r.s > s - 5 && r.s < s + 120);
  while (!clear(s0)) s0 += 10;
  const run = (boost) => {
    place('main', s0, 0, 18);
    sk.boosting = boost;
    simulate(3, pilot('main', 0, false));
    sk.boosting = false;
    return sk.speed;
  };
  const a = run(false), b = run(true);
  assert.ok(b > a + 3, `ohne ${a.toFixed(1)}, mit ${b.toFixed(1)} m/s`);
});
await test('Bonus-Tore liegen auf der Piste und sind durchfahrbar', () => {
  assert.ok(w.bonusGates.length >= 4);
  for (const g of w.bonusGates) {
    const a = g.path.at(g.s, {});
    assert.ok(Math.abs(g.lateral) + g.width / 2 < a.w / 2 + 0.5, `Tor bei s=${g.s.toFixed(0)} ragt über den Rand`);
    assert.ok(!w.obstacles.some((o) => o.path === g.path && Math.abs(o.s - g.s) < 8), 'Hindernis direkt am Tor');
  }
});
await test('Reh springt über die Piste, Pistenraupe fährt', () => {
  const live = new LiveTrack(w, new THREE.Scene());
  const deer = live.items.find((i) => i.type === 'deer');
  const groomer = live.items.find((i) => i.type === 'groomer');
  const g0 = { x: groomer.cols[0].x, z: groomer.cols[0].z };
  place(deer.path.id, deer.s0 - 50, 0, 15);
  const loc = w.locate(sk.pos.x, sk.pos.z);
  live.update(0.1, sk, loc);
  assert.equal(deer.state, 'run');
  const x0 = deer.col.x;
  for (let i = 0; i < 20; i++) live.update(0.1, sk, loc);
  assert.ok(Math.abs(deer.col.x - x0) > 3, 'Reh bewegt sich nicht');
  assert.ok(Math.hypot(groomer.cols[0].x - g0.x, groomer.cols[0].z - g0.z) > 2, 'Pistenraupe steht');
  w.dynamic.length = 0;
});
await test('Lawine holt einen stehenden Fahrer ein', () => {
  const av = new Avalanche(w, new THREE.Scene());
  av.reset(w.start.progress);
  let gap = 99, t = 0;
  while (gap > 2.5 && t < 30) { gap = av.update(0.1, w.start.progress + 20); t += 0.1; }
  assert.ok(gap <= 2.5 && t < 15, `nach ${t.toFixed(1)} s noch ${gap.toFixed(0)} m`);
  // schneller Fahrer bleibt vorn
  av.reset(w.start.progress);
  let p = w.start.progress;
  for (t = 0; t < 30; t += 0.1) { p += 25 * 0.1; gap = av.update(0.1, p); }
  assert.ok(gap > 20, `nur ${gap.toFixed(0)} m Vorsprung bei 90 km/h`);
});
await test('Lawine: sichtbare Front und Kollision stimmen überein', () => {
  const av = new Avalanche(w, new THREE.Scene());
  av.reset(w.start.progress);
  for (let i = 0; i < 50; i++) av.update(0.1, w.start.progress + 60);
  const a = av.front, m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let maxAhead = -99;
  for (let i = 0; i < av.mesh.count; i++) {
    av.mesh.getMatrixAt(i, m4);
    m4.decompose(pos, q, sc);
    maxAhead = Math.max(maxAhead, (pos.x - a.x) * a.tx + (pos.z - a.z) * a.tz + sc.x);
  }
  assert.ok(maxAhead < 0.3, `Wolke ragt ${maxAhead.toFixed(1)} m vor die Front`);
  // Fahrer 0,3 m vor bzw. 0,5 m hinter der Front
  const p = new THREE.Vector3(a.x + a.tx * 0.3, 0, a.z + a.tz * 0.3);
  const g1 = av.update(0, 0, p);
  assert.ok(Math.abs(g1 - 0.3) < 0.05, `Abstand ${g1}`);
  p.set(a.x - a.tx * 0.5, 0, a.z - a.tz * 0.5);
  assert.ok(av.update(0, 0, p) < 0, 'hinter der Front nicht erkannt');
});
await test('Herausforderungen werden richtig gewertet', () => {
  assert.ok(checkChallenge({ type: 'clean' }, { finished: true, crashes: 0 }));
  assert.ok(!checkChallenge({ type: 'clean' }, { finished: true, crashes: 1 }));
  assert.ok(checkChallenge({ type: 'trick', value: 1500 }, { bestTrick: 1600 }));
  assert.ok(checkChallenge({ type: 'coins', value: 40 }, { coins: 41 }));
  assert.ok(checkChallenge({ type: 'avalanche' }, { mode: 'avalanche', escaped: true }));
  assert.ok(!checkChallenge({ type: 'avalanche' }, { mode: 'race', escaped: true }));
  const pr = new Progress();
  const ev = pr.evaluate(track, { mode: 'race', finished: true, crashes: 0, coins: 12, score: 4200, time: track.medals.gold - 1 });
  assert.equal(ev.medal, 'gold');
  assert.ok(ev.newStars.includes(0));
  assert.ok(ev.earned >= 12 + 4 + 30 + 80);
  assert.ok(pr.buy('jacket', '#1a7cf0', 4));
});

console.log('\nSnowpark');
w = new World(snowpark);
await w.build(() => {});
sk = new Skier(w, new SkierModel(), hooks);
for (const [route, label] of [[[], 'Parkpiste'], [['profi'], 'Profi-Linie']]) {
  await test(`komplette Abfahrt über ${label} ohne Sturz`, () => {
    runTimes[label] = fullRun(route).time;
  });
}
await test('jeder Kicker im Park wird ohne Trick sauber gelandet', () => {
  w.ramps.forEach((r, i) => {
    const ev = rampTrick(i, 0, 0);
    assert.ok(!ev.some((e) => e.type === 'crash'), `Rampe ${i}: ${ev.map((e) => e.reason || e.quality).join(',')}`);
    assert.ok(ev.some((e) => e.type === 'land'), `Rampe ${i}: kein Sprung`);
  });
});
await test('Backflip über den großen Park-Kicker', () => {
  const land = rampTrick(2, -1, 0).find((e) => e.type === 'land');
  assert.equal(land?.result?.name, 'Backflip');
});
await test('Rail-Grind: aufspringen, rutschen, Punkte', () => {
  for (const r of w.rails) {
    const back = 10;
    const x = r.x0 - r.dx * back, z = r.z0 - r.dz * back;
    sk.placeAt(x, z, Math.atan2(r.dx, r.dz), 9);
    sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
    let grinded = false;
    simulate(5, () => {
      if (sk.grind) grinded = true;
      // auf die Rail-Linie zielen
      const ax = r.x0 + r.dx * (back + 4) - sk.pos.x, az = r.z0 + r.dz * (back + 4) - sk.pos.z;
      const proj = (sk.pos.x - r.x0) * r.dx + (sk.pos.z - r.z0) * r.dz;
      const tx = r.x0 + r.dx * (proj + 6), tz = r.z0 + r.dz * (proj + 6);
      const want = Math.atan2(tx - sk.pos.x, tz - sk.pos.z);
      const err = Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading));
      // auf dem Rail: Balance halten (gegen die Neigung lenken)
      if (sk.grind) return { steer: Math.max(-1, Math.min(1, -(sk.grind.bal * 2.2 + sk.grind.balV * 0.7))) };
      return { steer: Math.max(-1, Math.min(1, -err * 3)) };
    });
    const g = events.find((e) => e.type === 'grind');
    assert.ok(grinded && g, `kein Grind auf Rail ${r.path.id}@${r.s0.toFixed(0)}`);
    assert.ok(g.res && g.res.points > 200, 'zu wenig Punkte');
    assert.ok(!events.some((e) => e.type === 'crash'), `Sturz nach Rail: ${events.find((e) => e.type === 'crash')?.reason}`);
  }
});
await test('Rail: ohne Balance fällt man seitlich herunter', () => {
  const r = w.rails.find((x) => x.len > 25);
  sk.placeAt(r.x0 - r.dx * 10, r.z0 - r.dz * 10, Math.atan2(r.dx, r.dz), 9);
  sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
  let grinded = false, fell = false;
  simulate(4, () => {
    if (sk.grind) { grinded = true; sk.grind.bal += 0.004; return { steer: 0 }; }
    const proj = (sk.pos.x - r.x0) * r.dx + (sk.pos.z - r.z0) * r.dz;
    const want = Math.atan2(r.x0 + r.dx * (proj + 6) - sk.pos.x, r.z0 + r.dz * (proj + 6) - sk.pos.z);
    const err = Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading));
    return { steer: Math.max(-1, Math.min(1, -err * 3)) };
  });
  const g = events.find((e) => e.type === 'grind');
  fell = g && g.res === null;
  assert.ok(grinded, 'nicht aufs Rail gekommen');
  assert.ok(fell, 'ohne Gegensteuern nicht heruntergefallen');
});
await test('Rail verfehlen ist möglich (seitlich daneben)', () => {
  const r = w.rails[0];
  sk.placeAt(r.x0 - r.dx * 10 + r.dz * 1.2, r.z0 - r.dz * 10 - r.dx * 1.2, Math.atan2(r.dx, r.dz), 9);
  sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
  let grinded = false;
  simulate(3, () => { if (sk.grind) grinded = true; return {}; });
  assert.ok(!grinded, 'trotz 1,2 m Abstand aufs Rail gezogen');
});
// Seitlich schräg auf ein Rail springen: ballistisch so starten, dass man bei t=0.4 (plus Versatz quer) ankommt
function railSideJump(r, { approach = 55, yawOff = null, miss = 0, side = 1, speed = 9 } = {}) {
  const T = 0.45, g = 9.81, D = Math.PI / 180;
  const railYaw = Math.atan2(r.dx, r.dz);
  const vdir = railYaw + side * approach * D; // Flugrichtung, von der Seite her aufs Rail zu
  const vx = Math.sin(vdir) * speed, vz = Math.cos(vdir) * speed;
  const ux = r.dz, uz = -r.dx; // seitliche Einheit (latS > 0)
  const tx = r.x0 + r.dx * r.len * 0.4 - ux * side * miss, tz = r.z0 + r.dz * r.len * 0.4 - uz * side * miss;
  const ty = r.y0 + (r.y1 - r.y0) * 0.4 + 0.05;
  const heading = yawOff === null ? vdir : railYaw + yawOff * D;
  sk.placeAt(tx - vx * T, tz - vz * T, heading, 0);
  sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
  sk.pos.y = ty + 0.5 * g * T * T;
  sk.vel.set(vx, 0, vz);
  sk.takeoff(true);
  assert.ok(sk.pos.y > w.surface(sk.pos.x, sk.pos.z), 'Start unter dem Schnee');
  const out = { grinded: false, maxJump: 0, heading0: heading, railYaw, yaw: null, style: null, grindTime: 0 };
  const prev = new THREE.Vector3(), pv = new THREE.Vector3();
  const dt = 1 / 60;
  for (let t = 0; t < 2.5; t += dt) {
    prev.copy(sk.pos); pv.copy(sk.vel);
    const wasGrind = !!sk.grind;
    const steer = sk.grind ? Math.max(-1, Math.min(1, -(sk.grind.bal * 2.2 + sk.grind.balV * 0.7))) : 0;
    sk.update(dt, { steer, throttle: 0, brake: 0, flip: 0, spin: 0, jumpHeld: false, jumpPressed: false, jumpReleased: false });
    if (sk.grind) {
      out.grindTime += dt;
      if (!out.grinded) { out.grinded = true; out.yaw = sk.grind.yaw; out.railYawG = sk.grind.railYaw; out.style = sk.grindStyle(sk.grind.yaw).name; out.headingAt = sk.heading; }
    }
    // Sprung in der Position gegenüber der erwarteten Bewegung (rund um das Aufspringen)
    if (sk.grind || wasGrind) out.maxJump = Math.max(out.maxJump, prev.addScaledVector(pv, dt).distanceTo(sk.pos));
    if (sk.state === 'crash') break;
  }
  return out;
}
const sideRail = w.rails.find((x) => !x.chained && !x.next && x.style === 'rail' && x.len > 12) || w.rails.find((x) => !x.chained && !x.next && x.len > 8);
await test('Rail seitlich anspringen: 50° schräg, Winkel bleibt, kein Positionssprung', () => {
  for (const side of [1, -1]) {
    const o = railSideJump(sideRail, { approach: 50, side });
    assert.ok(o.grinded, `seitlich (${side}) nicht aufs Rail gekommen`);
    const exp = Math.atan2(Math.sin(o.heading0 - o.railYawG), Math.cos(o.heading0 - o.railYawG));
    assert.ok(Math.abs(o.yaw - exp) < 0.05, `Grind-Winkel ${(o.yaw * 57.3).toFixed(0)}° statt ${(exp * 57.3).toFixed(0)}°`);
    assert.ok(Math.abs(Math.abs(o.yaw) - 50 * Math.PI / 180) < 0.05, `Winkel zum Rail ${(o.yaw * 57.3).toFixed(0)}°`);
    assert.ok(o.maxJump < 0.4, `Positionssprung ${o.maxJump.toFixed(2)} m`);
    assert.ok(o.grindTime > 0.2, `nur ${o.grindTime.toFixed(2)} s auf dem Rail`);
  }
});
await test('Rail seitlich anspringen: quer gelandet = Slide (90°), längs gedreht = 50-50', () => {
  const slide = railSideJump(sideRail, { approach: 40, yawOff: 90 });
  assert.ok(slide.grinded, 'quer nicht aufs Rail gekommen');
  assert.ok(/slide/i.test(slide.style) && slide.style !== 'Wackel-Slide', `Stil ${slide.style}`);
  assert.ok(Math.abs(Math.abs(slide.yaw) - Math.PI / 2) < 0.06, `Winkel ${(slide.yaw * 57.3).toFixed(0)}°`);
  assert.ok(slide.maxJump < 0.4, `Positionssprung ${slide.maxJump.toFixed(2)} m`);
  const fifty = railSideJump(sideRail, { approach: 35, yawOff: 5 });
  assert.ok(fifty.grinded, '50-50 nicht aufs Rail gekommen');
  assert.ok(/50-50/.test(fifty.style), `Stil ${fifty.style}`);
  assert.ok(fifty.maxJump < 0.4, `Positionssprung ${fifty.maxJump.toFixed(2)} m`);
});
await test('Rail seitlich anspringen: zu kurz oder zu weit = daneben (kein Grind)', () => {
  for (const miss of [1.0, -1.1]) {
    const o = railSideJump(sideRail, { approach: 50, miss });
    assert.ok(!o.grinded, `${miss > 0 ? 'zu kurz' : 'zu weit'} gesprungen und trotzdem aufs Rail`);
  }
});
console.log('\nFreestyle-Park');
w = new World(freestyle);
await w.build(() => {});
sk = new Skier(w, new SkierModel(), hooks);
for (const [route, label] of [[[], 'Freestyle'], [['jib'], 'Jib-Linie']]) {
  await test(`komplette Abfahrt über ${label} ohne Sturz`, () => {
    runTimes[label] = fullRun(route).time;
  });
}
await test('Halfpipe hat Wände, Steilkurve ist geneigt', () => {
  const p = w.pathById.main, a = p.at(w.findS(p, [30, 1060]), {});
  const wall = w.surface(a.x + a.tz * 13.5, a.z - a.tx * 13.5) - a.y;
  assert.ok(wall > 2.5, `Wand nur ${wall.toFixed(1)} m`);
  const b = p.at(w.findS(p, [-38, 600]), {});
  const d = w.surface(b.x - b.tz * 20, b.z + b.tx * 20) - w.surface(b.x + b.tz * 20, b.z - b.tx * 20);
  assert.ok(Math.abs(d) > 6, `Steilkurve nur ${d.toFixed(1)} m Höhenunterschied`);
});
await test('Gebogenes Rail und Regenbogen: Grind läuft über alle Stücke', () => {
  const firsts = w.rails.filter((r) => !r.chained && r.next);
  assert.ok(firsts.length >= 4);
  for (const r of firsts) {
    let n = 0, total = 0;
    for (let x = r; x; x = x.next) { n++; total += x.len; }
    sk.placeAt(r.x0 - r.dx * 10, r.z0 - r.dz * 10, Math.atan2(r.dx, r.dz), 8);
    sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
    let maxT = 0;
    simulate(5, () => {
      if (sk.grind) { maxT = Math.max(maxT, sk.grind.total || 0); return { steer: Math.max(-1, Math.min(1, -(sk.grind.bal * 2.2 + sk.grind.balV * 0.7))) }; }
      const proj = (sk.pos.x - r.x0) * r.dx + (sk.pos.z - r.z0) * r.dz;
      const want = Math.atan2(r.x0 + r.dx * (proj + 6) - sk.pos.x, r.z0 + r.dz * (proj + 6) - sk.pos.z);
      const err = Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading));
      return { steer: Math.max(-1, Math.min(1, -err * 3)) };
    });
    const g = events.find((e) => e.type === 'grind' && e.res);
    assert.ok(g, `kein Grind auf ${r.style} @${r.s0.toFixed(0)} (${events.map((e) => e.type).join(',')})`);
    assert.ok(maxT > total * 0.6, `nur ${maxT.toFixed(1)} von ${total.toFixed(1)} m gegrindet`);
  }
});
await test('Lenkhilfe: richtet leicht schräge Ski aus, dreht rückwärts Fahrende nicht um', () => {
  const s0 = freeS(500);
  for (const [off, expectSmall] of [[0.3, true], [Math.PI - 0.3, false]]) {
    place('main', s0, 0, 16);
    const vdir = Math.atan2(sk.vel.x, sk.vel.z);
    sk.heading = vdir + off;
    sk.assist = 1;
    pisteOnly(() => simulate(1.2, () => ({})));
    sk.assist = 0.35;
    const d = Math.abs(Math.atan2(Math.sin(Math.atan2(sk.vel.x, sk.vel.z) - sk.heading), Math.cos(Math.atan2(sk.vel.x, sk.vel.z) - sk.heading)));
    if (expectSmall) assert.ok(d < 0.12, `noch ${d.toFixed(2)} rad schräg`);
    else assert.ok(d > Math.PI / 2, 'rückwärts fahrend wurde umgedreht');
  }
});

console.log('\nNeue Strecken');
for (const [id, mod] of [['firnwand', '../js/tracks/firnwand.js'], ['sturmkessel', '../js/tracks/sturmkessel.js']]) {
  await test(`${id}: Welt baut, Abfahrt Hauptpiste ohne Sturz (Ski, Hocke), keine Bäume auf Pisten`, async () => {
    const def = (await import(mod)).default;
    assert.equal(def.id, id);
    const keepW = w, keepSk = sk;
    w = new World(def);
    await w.build(() => {});
    sk = new Skier(w, new SkierModel(), hooks);
    try {
      assert.equal(w.obstacles.filter((o) => o.kind === 'tree').length, 0, 'Bäume auf der Piste');
      assert.ok(w.paths.length >= 4, 'zu wenige Wege');
      const r = fullRun([]);
      assert.ok(r.time < (def.medals.bronze * 1.3), `zu langsam: ${r.time}`);
    } finally { w = keepW; sk = keepSk; }
  });
}

console.log('\nTrick-System');
const jump = (tt, now, pitch, spin, q = 'clean', opts = {}) => {
  tt.takeoffAt(0, 0, 0);
  for (let i = 0; i < 60; i++) tt.update(1 / 60, 2, pitch, spin);
  return tt.land(q, now, opts);
};
await test('Sturz kostet die ungesicherte Kombo, auslaufende Kombo wird gesichert', () => {
  const tt = new TrickTracker(); tt.resetRun();
  jump(tt, 1, 0, Math.PI * 2);
  jump(tt, 3, -Math.PI * 2, 0);
  const before = tt.score;
  assert.ok(tt.pending > 0 && tt.combo === 2);
  const lost = tt.crashed();
  assert.equal(lost, before);
  assert.equal(tt.score, 0);
  jump(tt, 20, 0, Math.PI * 2);
  jump(tt, 22, 0, Math.PI * 3);
  const banked = tt.tick(30);
  assert.ok(banked > 0 && tt.pending === 0 && tt.score === banked);
  tt.crashed();
  assert.equal(tt.score, banked, 'gesicherte Punkte bleiben');
});
await test('Farmen lohnt sich nicht: gleicher Trick bringt immer weniger, Mini-Hüpfer nichts', () => {
  const tt = new TrickTracker(); tt.resetRun();
  const p = [];
  for (let i = 0; i < 4; i++) p.push(jump(tt, i * 10, 0, Math.PI).points);
  assert.ok(p[3] < p[0] * 0.5, p.join(','));
  tt.takeoffAt(0, 0, 0);
  for (let i = 0; i < 20; i++) tt.update(1 / 60, 0.3, 0, 0);
  assert.equal(tt.land('clean', 100), null);
});
await test('Grab zählt als Trick und wird benannt', () => {
  const tt = new TrickTracker(); tt.resetRun();
  const r = jump(tt, 1, 0, Math.PI, 'clean', { grab: 0.6, board: true });
  assert.ok(/Indy Grab/.test(r.name) && r.points > 400, `${r.name} ${r.points}`);
});

console.log('\nEndless Freeride');
w = new EndlessWorld(endlessDef);
await w.build(() => {});
sk = new Skier(w, new SkierModel(), hooks);
await test('3 km Abfahrt der Piste entlang ohne Sturz, Gelände wird nachgeladen', () => {
  place('main', 0, 0, 0);
  let t = 0;
  // Kicker auf der Linie werden angesprungen und sauber gelandet (Pilot hält die Lage gerade)
  while (sk.pos.z < 3000 && t < 400) {
    simulate(0.25, () => {
      const look = 10 + sk.speed * 0.6;
      const a = w.pathAt(sk.pos.z + look, {});
      const want = Math.atan2(a.x - sk.pos.x, a.z - sk.pos.z);
      const vdir = sk.speed > 2 ? Math.atan2(sk.vel.x, sk.vel.z) : sk.heading;
      const err = Math.atan2(Math.sin(want - vdir), Math.cos(want - vdir)) * 0.7 + Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading)) * 0.3;
      return { steer: Math.max(-1, Math.min(1, -err * 4.5)), throttle: 1, brake: sk.speed > 22 ? 1 : 0 };
    });
    t += 0.25;
    w.updateAround(sk.pos.x, sk.pos.z);
    assert.notEqual(sk.state, 'crash', `Sturz bei z=${sk.pos.z.toFixed(0)}: ${events.find((e) => e.type === 'crash')?.reason}`);
  }
  assert.ok(sk.pos.z >= 3000, `nur bis z=${sk.pos.z.toFixed(0)}`);
  assert.ok(w.chunkCache.size < 800, `zu viele Kacheln im Speicher: ${w.chunkCache.size}`);
  runTimes['Endless 3 km'] = t;
});
await test('weit vom Start (1000 km): Gelände stetig, Fahren funktioniert', () => {
  const z = 1e6;
  const a = w.pathAt(z, {});
  const h1 = w.surface(a.x, a.z), h2 = w.surface(a.x + 0.01, a.z + 0.01);
  assert.ok(Math.abs(h1 - h2) < 0.05, 'Sprung im Gelände');
  sk.placeAt(a.x, a.z, Math.atan2(a.tx, a.tz), 10);
  sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
  simulate(3, () => ({}));
  assert.ok(sk.speed > 5 && sk.state === 'ride', `v=${sk.speed.toFixed(1)} ${sk.state}`);
});
await test('überall befahrbar: keine Wände, Hänge flacher als 55° (Schluchtwände wie Quarterpipes)', () => {
  let worst = 0;
  for (let z = 100; z < 20000; z += 97) {
    for (let dx = -600; dx <= 600; dx += 37) {
      const x = w.cx(z) + dx;
      const g = Math.hypot(w.H0(x + 1, z) - w.H0(x - 1, z), w.H0(x, z + 1) - w.H0(x, z - 1)) / 2;
      worst = Math.max(worst, g);
    }
  }
  assert.ok(worst < Math.tan((55 * Math.PI) / 180), `steilste Stelle ${((Math.atan(worst) * 180) / Math.PI).toFixed(0)}°`);
  assert.ok(w.inBounds(1e7, -1e7, 25));
});
await test('Park-Abschnitte haben Rails, die man grinden kann', () => {
  let r = null;
  for (let j = 0; j < 400 && !r; j++) { const p = w.parkCell(j); if (p?.rails.length && p.rails[0].style === 'rail') r = p.rails[0]; }
  assert.ok(r, 'kein Rail gefunden');
  w.railKey = null; w.updateAround(r.x0, r.z0);
  assert.ok(w.rails.includes(r));
  sk.placeAt(r.x0 - r.dx * 10, r.z0 - r.dz * 10, Math.atan2(r.dx, r.dz), 8);
  sk.state = 'ride'; sk.invulnerable = 0; events.length = 0;
  simulate(4, () => {
    if (sk.grind) return { steer: Math.max(-1, Math.min(1, -(sk.grind.bal * 2.2 + sk.grind.balV * 0.7))) };
    const proj = (sk.pos.x - r.x0) * r.dx + (sk.pos.z - r.z0) * r.dz;
    const want = Math.atan2(r.x0 + r.dx * (proj + 6) - sk.pos.x, r.z0 + r.dz * (proj + 6) - sk.pos.z);
    const err = Math.atan2(Math.sin(want - sk.heading), Math.cos(want - sk.heading));
    return { steer: Math.max(-1, Math.min(1, -err * 3)), jumpPressed: proj > -2.6 && proj < -2.3, jumpHeld: proj > -2.6 && proj < -1.5 };
  });
  assert.ok(events.some((e) => e.type === 'grind' && e.res), `kein Grind (${events.map((e) => e.type).join(',')})`);
});
await test('Untergründe: Piste, Eis, unebener Schnee und Tiefschnee kommen vor', () => {
  const seen = { piste: 0, ice: 0, rough: 0, powder: 0 }, o = {};
  for (let i = 0; i < 4000; i++) {
    const z = i * 5, x = w.cx(z) + ((i * 37) % 200) - 100;
    w.surfaceAt(x, z, o);
    if (o.ice > 0.5) seen.ice++; else if (o.piste > 0.5) seen.piste++; else if (o.rough > 0.5) seen.rough++; else seen.powder++;
  }
  for (const k in seen) assert.ok(seen[k] > 20, `${k} fehlt (${JSON.stringify(seen)})`);
});
// ---------- Sponsoren ----------
{
  const { store: st } = await import('../js/core/storage.js');
  const SP = await import('../js/game/sponsors.js');
  const { SKINS, skinById } = await import('../js/player/skins.js');
  const keep = st.snapshot();
  const fresh = (extra = {}) => { st.replaceProfile({ coins: 0, ...extra }); const p = new Progress(); return { p, s: new SP.Sponsors(p) }; };
  const run = (o = {}) => ({ cheated: false, mode: 'race', trackId: 'adlerkamm', finished: true, crashes: 0, bestTrick: 0, score: 0, coins: 0, medal: null, dist: 0, speed: 50, time: 60, escaped: false, equip: 'ski', ...o });

  await test('Sponsoren: 5–8 Firmen mit Zielen, Stufen und je zwei Logo-Skins', () => {
    assert.ok(SP.SPONSORS.length >= 5 && SP.SPONSORS.length <= 8);
    const ids = new Set();
    for (const sp of SP.SPONSORS) {
      assert.ok(!ids.has(sp.id)); ids.add(sp.id);
      assert.ok(sp.goals.length >= 2 && sp.goals.length <= (sp.legend ? 4 : 3), sp.id);
      assert.ok((sp.legend ? [4] : [1, 2, 3]).includes(sp.tier));
      for (const g of sp.goals) assert.ok(SP.GOAL_TYPES[g.type], `${sp.id}: ${g.type}`);
      for (const id of [SP.baseSkinId(sp.id), SP.proSkinId(sp.id)]) assert.equal(skinById(id).id, id, `Skin ${id} fehlt`);
    }
    assert.ok(new Set(SP.SPONSORS.map((s) => s.type)).size >= 5, 'zu wenig verschiedene Branchen');
    assert.ok(SKINS.find((s) => s.id === 'std') && SKINS.find((s) => s.id === 'ice'), 'alte Skins müssen bleiben');
  });

  await test('Sponsoren: alter Spielstand ohne Sponsor-Daten lädt', () => {
    const { s } = fresh({ owned: { 'skin:fade': true }, stars: { adlerkamm: [true] } });
    assert.equal(s.active, null);
    assert.deepEqual(s.state.prog, {});
    assert.equal(s.recordRun(run()), null, 'ohne Vertrag passiert nichts');
    assert.equal(SP.normalizeSponsorState('kaputt').active, null);
    assert.equal(SP.normalizeSponsorState({ active: 'gibtsnicht' }).active, null);
  });

  await test('Sponsoren: Unterschreiben schaltet Grund-Skin frei, Sperren gelten', () => {
    const { p, s } = fresh();
    assert.equal(p.skinOwned('sp_knusper'), false);
    assert.equal(p.buySkin('sp_knusper'), false, 'Sponsor-Skins kann man nicht kaufen');
    assert.equal(s.sign('firnschmiede').ok, false, 'Stufe 3 ohne Sterne gesperrt');
    assert.equal(s.sign('knusper').ok, true);
    assert.equal(s.active.id, 'knusper');
    assert.ok(p.skinOwned('sp_knusper'));
    assert.equal(p.skinOwned('sp_knusper_pro'), false);
    assert.equal(st.snapshot().sponsor.active, 'knusper', 'Sponsor-Daten gehören zum Spielstand (Cloud-Sync)');
  });

  await test('Sponsoren: Fortschritt zählt, Handgeld, Prämie und Pro-Skin', () => {
    const { p, s } = fresh();
    s.sign('knusper'); // 5 Fahrten, 60 Münzen
    let res = s.recordRun(run({ coins: 25 }));
    assert.equal(res.bonus, 3);
    assert.equal(p.coins, 3);
    assert.equal(s.goals(s.active)[0].have, 1);
    assert.equal(s.goals(s.active)[1].have, 25);
    res = s.recordRun(run({ time: 5, coins: 10 }));
    assert.equal(res.bonus, 0, 'zu kurze Fahrt: kein Handgeld');
    assert.equal(s.goals(s.active)[0].have, 1, 'zu kurze Fahrt zählt nicht als Fahrt');
    res = s.recordRun(run({ coins: 30 }));
    assert.deepEqual(res.newGoals, ['60 Münzen einsammeln']);
    for (let i = 0; i < 2; i++) s.recordRun(run());
    res = s.recordRun(run());
    assert.equal(res.completed, true);
    assert.equal(res.reward, 120);
    assert.ok(p.skinOwned('sp_knusper_pro'));
    assert.equal(p.coins, 5 * 3 + 120);
    res = s.recordRun(run());
    assert.equal(res.completed, false, 'Prämie nur einmal');
    assert.equal(res.bonus, 3, 'Handgeld läuft weiter');
  });

  await test('Sponsoren: Freie Fahrt zählt erst ab Mindeststrecke (kein Stehen-und-Beenden)', () => {
    const { p, s } = fresh();
    s.sign('knusper');
    let res = s.recordRun(run({ mode: 'endless', finished: false, coins: 0, dist: 20, time: 60 }));
    assert.equal(res.bonus, 0, 'stehen bleiben bringt kein Handgeld');
    assert.equal(s.goals(s.active)[0].have, 0);
    res = s.recordRun(run({ mode: 'endless', finished: false, coins: 0, dist: SP.MIN_ENDLESS_DIST + 10, time: 20 }));
    assert.equal(res.bonus, 3);
    assert.equal(s.goals(s.active)[0].have, 1);
    assert.equal(p.coins, 3);
  });

  await test('Sponsoren: Bestwert-Ziele, Medaillen und Strecken-Ziele', () => {
    const { s } = fresh({ stars: { a: [1, 1, 1], b: [1, 1, 1], c: [1, 1, 1], d: [1, 1, 1], e: [1] }, medals: { a: 'gold', b: 'gold' } });
    assert.equal(s.sign('gletscherauge').ok, true);
    s.recordRun(run({ speed: 80 }));
    s.recordRun(run({ speed: 104 }));
    s.recordRun(run({ speed: 60 }));
    assert.equal(s.goals(s.active)[1].have, 104, 'Tempo: bester Wert zählt');
    s.recordRun(run({ medal: 'gold', trackId: 'adlerkamm' }));
    assert.equal(s.goals(s.active)[0].done, false, 'Gold auf falscher Strecke zählt nicht');
    s.recordRun(run({ medal: 'gold', trackId: 'sturmkessel' }));
    assert.equal(s.goals(s.active)[0].done, true);
    assert.equal(s.goals(s.active)[2].have, 5, 'sturzfreie Zielankünfte');
    s.recordRun(run({ crashes: 2 }));
    assert.equal(s.goals(s.active)[2].have, 5, 'mit Sturz zählt nicht');
  });

  await test('Sponsoren: Admin-Fahrten (Cheats) zählen nicht', () => {
    const { p, s } = fresh();
    s.sign('knusper');
    assert.equal(s.recordRun(run({ cheated: true, coins: 500 })), null);
    assert.equal(p.coins, 0);
    assert.deepEqual(s.state.prog, {});
    assert.equal(s.state.runs, 0);
  });

  await test('Sponsoren: Wechsel löscht offenen Fortschritt, Skins bleiben', () => {
    const { p, s } = fresh({ stars: { a: [1, 1] } });
    s.sign('knusper');
    s.recordRun(run({ coins: 20 }));
    const r = s.sign('glitzerkar');
    assert.equal(r.ok, true);
    assert.equal(r.lost, 'Knusperzacken');
    assert.equal(s.active.id, 'glitzerkar');
    s.sign('knusper');
    assert.equal(s.goals(s.active)[1].have, 0, 'Fortschritt beim alten Sponsor ist weg');
    assert.ok(p.skinOwned('sp_glitzerkar') && p.skinOwned('sp_knusper'));
    s.leave();
    assert.equal(s.active, null);
  });

  await test('Sponsoren: Ergebnis landet in der Münz-Aufstellung', () => {
    const ev = { earned: 10, breakdown: [['Eingesammelt', 10]] };
    SP.Sponsors.addToEval(ev, { name: 'Knusperzacken', bonus: 3, reward: 120 });
    assert.equal(ev.earned, 133);
    assert.equal(ev.breakdown.length, 3);
  });
  await test('Sponsor-Outfits: Unterschreiben gibt Team-Outfit, Erfüllen das Pro-Outfit (mit Meldungen)', () => {
    const { p, s } = fresh();
    assert.equal(SP.SPONSOR_OUTFITS.length, SP.SPONSORS.length * 2, 'je Sponsor Team und Pro');
    assert.equal(p.outfitOwned('sp_knusper'), false);
    const r = s.sign('knusper');
    assert.ok(p.outfitOwned('sp_knusper'), 'Team-Outfit nach Unterschrift');
    assert.equal(p.outfitOwned('sp_knusper_pro'), false);
    assert.deepEqual(r.gifts, ['Du hast das Knusperzacken Team-Outfit bekommen!', 'Du hast die Knusperzacken Team-Ski und das Team-Snowboard bekommen!']);
    assert.ok(st.snapshot().owned['outfit:sp_knusper'], 'liegt in owned (wird in der Cloud zusammengeführt)');
    s.recordRun(run({ coins: 60 }));
    for (let i = 0; i < 3; i++) assert.deepEqual(s.recordRun(run()).gifts, []);
    const res = s.recordRun(run());
    assert.equal(res.completed, true);
    assert.deepEqual(res.gifts, ['Du hast das Knusperzacken Pro-Outfit bekommen!', 'Du hast die Knusperzacken Pro-Ski und das Pro-Snowboard bekommen!']);
    assert.ok(p.outfitOwned('sp_knusper_pro'));
    // Kündigen und erneut unterschreiben: alles bleibt, keine doppelten Meldungen
    s.leave();
    assert.ok(p.outfitOwned('sp_knusper') && p.outfitOwned('sp_knusper_pro'), 'Outfits gehören einem für immer');
    assert.deepEqual(s.sign('knusper').gifts, []);
    assert.equal(p.grantOutfit('gibtsnicht'), false, 'unbekannte Outfits werden nicht gespeichert');
    // Zusammenführen zweier Spielstände verliert kein Outfit
    return import('../js/core/account.js').then(({ mergeSaves }) => {
      const m = mergeSaves({ owned: { 'outfit:sp_knusper': true } }, { owned: { 'outfit:sp_glitzerkar_pro': true } });
      assert.ok(m.owned['outfit:sp_knusper'] && m.owned['outfit:sp_glitzerkar_pro']);
    });
  });

  await test('Sponsor-Outfits: Admin-Fahrten (Cheats) schenken nichts', () => {
    const { p, s } = fresh();
    s.sign('knusper');
    for (let i = 0; i < 8; i++) assert.equal(s.recordRun(run({ cheated: true, coins: 100 })), null);
    assert.equal(p.outfitOwned('sp_knusper_pro'), false);
    assert.equal(p.skinOwned('sp_knusper_pro'), false);
    assert.equal(s.state.done.knusper, undefined);
  });

  await test('Inventar: Sponsor-Sachen erscheinen erst, wenn man sie besitzt', () => {
    const { p, s } = fresh();
    const ids = () => p.inventorySkins().map((sk) => sk.id);
    assert.ok(!ids().some((id) => skinById(id).sponsor), 'keine gesperrten Sponsor-Skins');
    assert.ok(ids().includes('fade') && ids().includes('gold'), 'normale Kauf- und Sterne-Skins bleiben sichtbar');
    assert.deepEqual(p.ownedOutfits(), []);
    s.sign('knusper');
    assert.ok(ids().includes('sp_knusper'));
    assert.ok(!ids().includes('sp_knusper_pro'), 'Pro-Modell erst nach erfülltem Vertrag');
    assert.deepEqual(p.ownedOutfits().map((o) => o.id), ['sp_knusper']);
  });

  await test('Sponsor-Outfits: alter Spielstand (schon unterschrieben/erfüllt) bekommt die Outfits beim Laden', () => {
    // Stand vor dem Update: Vertrag Glitzerkar erfüllt, Knusperzacken unterschrieben, nur die Skins im Besitz
    const { p, s } = fresh({
      owned: { 'skin:sp_knusper': true, 'skin:sp_glitzerkar': true, 'skin:sp_glitzerkar_pro': true, 'jacket:#e8352b': true },
      sponsor: { active: 'knusper', since: 1, prog: { 0: 2 }, signed: { glitzerkar: true, knusper: true }, done: { glitzerkar: true }, earned: {}, runs: 9 },
      look: { jacket: '#e8352b', skiSkin: 'sp_knusper' },
    });
    const gifts = s.syncRewards();
    assert.ok(p.outfitOwned('sp_knusper') && p.outfitOwned('sp_glitzerkar') && p.outfitOwned('sp_glitzerkar_pro'));
    assert.equal(p.outfitOwned('sp_knusper_pro'), false);
    assert.deepEqual(gifts, ['Du hast das Knusperzacken Team-Outfit bekommen!', 'Du hast das Glitzerkar Team-Outfit bekommen!', 'Du hast das Glitzerkar Pro-Outfit bekommen!']);
    assert.deepEqual(s.syncRewards(), [], 'nur einmal');
    assert.equal(s.state.prog[0], 2, 'Vertragsfortschritt bleibt');
    assert.ok(p.owned['jacket:#e8352b'], 'alte Käufe bleiben');
    // alter Look ohne outfit-Feld lädt mit eigener Kleidung
    assert.equal(upgradeLook(st.get('look')).outfit, 'none');
    assert.equal(upgradeLook(st.get('look')).skiSkin, 'sp_knusper');
  });

  await test('Sponsor-Outfits: Modell trägt Outfit ohne Gesicht/Haare zu ändern (Ski und Board)', () => {
    const { applyOutfit, outfitInfo } = OUT;
    const base = { ...DEFAULT_LOOK, hair: 'braids', skin: 'brown', face: 'square', jacket: '#123456' };
    const l = applyOutfit({ ...base, outfit: 'sp_pulverhai_pro' });
    assert.equal(outfitInfo('sp_pulverhai_pro').pro, true);
    assert.equal(l.pattern, 'sponsor');
    assert.notEqual(l.jacket, '#123456');
    for (const k of ['hair', 'skin', 'face', 'hairColor', 'eyes', 'beard', 'head', 'jacketStyle', 'lens']) assert.equal(l[k], base[k], k);
    assert.equal(applyOutfit({ ...base, outfit: 'none' }).jacket, '#123456');
    for (const equip of ['ski', 'board']) {
      const m = new SkierModel({ ...base, equip, outfit: 'sp_knusper' });
      m.setLook({ outfit: 'sp_knusper_pro', head: 'helmet' });
      m.setLook({ outfit: 'none' });
      assert.ok(m.hair && m.face, 'Gesicht und Haare bleiben');
    }
  });
  await test('RRacer Studios: finaler Sponsor, als letzter gelistet, schwerste Voraussetzung und Ziele', async () => {
    const rr = SP.sponsorById('rracer');
    assert.ok(rr, 'RRacer Studios fehlt');
    assert.equal(rr.name, 'RRacer Studios');
    assert.equal(SP.SPONSORS[SP.SPONSORS.length - 1].id, 'rracer', 'steht ganz am Ende');
    assert.ok(rr.legend && rr.tier > Math.max(...SP.SPONSORS.filter((s) => s !== rr).map((s) => s.tier)));
    const others = SP.SPONSORS.filter((s) => s !== rr);
    for (const k of ['stars', 'gold']) {
      const mx = Math.max(...others.map((s) => s.req?.[k] || 0));
      assert.ok((rr.req[k] || 0) > mx, `${k}: ${rr.req[k]} muss über ${mx} liegen`);
    }
    assert.ok(rr.req.gold > Math.max(...others.map((s) => s.req?.medals || 0)), 'mehr Gold als andere überhaupt Medaillen verlangen');
    assert.ok(rr.perRun > Math.max(...others.map((s) => s.perRun)) && rr.reward > Math.max(...others.map((s) => s.reward)), 'höchstes Handgeld und höchste Prämie');
    const best = (type, f = (g) => g.value) => Math.max(0, ...others.flatMap((s) => s.goals.filter((g) => g.type === type).map(f)));
    for (const g of rr.goals) if (['trick', 'speed'].includes(g.type)) assert.ok(g.value > best(g.type), `${g.type} schwerer als bisher`);
    assert.ok(rr.goals.some((g) => g.type === 'medal' && g.medal === 'gold' && g.value > best('medal', (x) => (x.medal === 'gold' ? x.value : 0))), 'mehr Goldmedaillen als bisher');
    // erreichbar: Voraussetzung nicht höher als im Spiel möglich
    const { TRACKS } = await import('../js/tracks/index.js');
    const race = TRACKS.filter((t) => t.medals);
    assert.ok(rr.req.gold <= race.length, 'Gold auf allen Rennstrecken ist möglich');
    assert.ok(rr.req.stars <= TRACKS.reduce((a, t) => a + (t.challenges || []).length, 0));
    assert.equal(SP.RRACER_SLOGAN.tag, 'GIG');
    assert.match(SP.RRACER_SLOGAN.team, /GIG/);
    assert.equal(SP.sloganFor(rr, true), SP.RRACER_SLOGAN.pro);
    for (const id of ['sp_rracer', 'sp_rracer_pro']) { assert.equal(skinById(id).id, id); assert.ok(SP.outfitById(id)); }
    assert.ok(skinById('sp_rracer_pro').glow, 'Pro-Modell leuchtet');
  });

  await test('RRacer Studios: gesperrt bis fast alles geschafft ist, Geschenke beim Unterschreiben und Erfüllen', () => {
    const allStars = { adlerkamm: [1, 1, 1], firnwand: [1, 1, 1], sturmkessel: [1, 1, 1], snowpark: [1, 1, 1], freestyle: [1, 1, 1], endless: [1] }; // 16 Sterne
    let { s } = fresh({ stars: allStars, medals: { adlerkamm: 'gold', firnwand: 'gold', sturmkessel: 'gold', snowpark: 'gold', freestyle: 'silver' } });
    assert.equal(s.sign('rracer').ok, false, 'mit 4× Gold noch gesperrt');
    assert.match(s.requirement(SP.sponsorById('rracer')).missing.join(), /Gold/);
    const medals = { adlerkamm: 'gold', firnwand: 'gold', sturmkessel: 'gold', snowpark: 'gold', freestyle: 'gold' };
    ({ s } = fresh({ stars: { adlerkamm: [1, 1, 1], firnwand: [1, 1, 1], sturmkessel: [1, 1, 1], snowpark: [1, 1, 1], freestyle: [1, 1] }, medals }));
    assert.equal(s.sign('rracer').ok, false, 'mit 14 Sternen und 5× Gold noch gesperrt');
    const f = fresh({ stars: allStars, medals });
    const p = f.p; s = f.s;
    const r = s.sign('rracer');
    assert.equal(r.ok, true);
    assert.deepEqual(r.gifts, ['Du hast das RRacer Studios Team-Outfit bekommen!', 'Du hast die RRacer Studios Team-Ski und das Team-Snowboard bekommen!']);
    assert.ok(p.outfitOwned('sp_rracer') && p.skinOwned('sp_rracer'));
    assert.ok(!p.outfitOwned('sp_rracer_pro') && !p.skinOwned('sp_rracer_pro'));
    // Admin-Fahrten bringen nichts, auch wenn sie alle Ziele „schaffen“ würden
    const mega = { medal: 'gold', trackId: 'firnwand', bestTrick: 9000, speed: 140 };
    for (let i = 0; i < 6; i++) assert.equal(s.recordRun(run({ ...mega, cheated: true })), null);
    assert.equal(p.coins, 0);
    assert.ok(!p.outfitOwned('sp_rracer_pro') && !p.skinOwned('sp_rracer_pro'));
    assert.deepEqual(s.state.prog, {});
    // echte Fahrten: Gold auf Firnwand, 5× Gold, großer Trick, Höchsttempo
    let res;
    for (let i = 0; i < 4; i++) { res = s.recordRun(run(mega)); assert.equal(res.completed, false); assert.deepEqual(res.gifts, []); }
    res = s.recordRun(run(mega));
    assert.equal(res.completed, true);
    assert.equal(res.reward, SP.sponsorById('rracer').reward);
    assert.deepEqual(res.gifts, ['Du hast das RRacer Studios Pro-Outfit bekommen!', 'Du hast die RRacer Studios Pro-Ski und das Pro-Snowboard bekommen!']);
    assert.ok(p.outfitOwned('sp_rracer_pro') && p.skinOwned('sp_rracer_pro'));
    assert.equal(p.coins, 5 * 25 + 2000);
  });

  st.replaceProfile(keep);
}

// ---------- Shop ----------
{
  const { store: st } = await import('../js/core/storage.js');
  const SH = await import('../js/game/shop.js');
  const SO = await import('../js/player/shop-outfits.js');
  const { SHOP_SKINS } = await import('../js/player/shop-skins.js');
  const { TRAILS } = await import('../js/game/trail-fx.js');
  const { mergeSaves } = await import('../js/core/account.js');
  const keep = st.snapshot();
  const keepNew = st.get('shopNew', []);
  const fresh = (extra = {}) => { st.replaceProfile({ coins: 0, ...extra }); return new Progress(); };

  await test('Shop: Katalog mit genug neuen Sachen, eindeutigen Schlüsseln und Seltenheiten', () => {
    assert.ok(SHOP_SKINS.filter((s) => !s.reward).length >= 12, 'mind. 12 neue Ski-/Board-Designs');
    assert.ok(SO.SHOP_OUTFITS.length >= 10 && SO.SHOP_HATS.length >= 6 && SO.SHOP_LENSES.length >= 6 && SO.SHOP_GLOVES.length >= 4 && SO.SHOP_PACKS.length >= 3);
    assert.equal(TRAILS.length, 4);
    const keys = new Set();
    for (const it of SH.CATALOG) {
      assert.ok(!keys.has(it.key), `doppelt: ${it.key}`); keys.add(it.key);
      assert.ok(SH.RARITY[it.rarity], `${it.id}: Seltenheit`);
      assert.ok(SH.CATS.some((c) => c.id === it.cat));
      if (it.reward) assert.ok(it.stars > 0, `${it.id}: Belohnung braucht Sterne`);
      else assert.ok(it.price > 0, `${it.id}: Preis`);
    }
    assert.ok(SH.CATALOG.some((i) => i.reward && i.cat === 'outfit') && SH.CATALOG.some((i) => i.rotation), 'Belohnungs- und Rotations-Sachen');
    // keine Sponsor-Sachen im Shop
    assert.ok(!SH.CATALOG.some((i) => i.id.startsWith('sp_')));
    for (const b of SH.BUNDLES) assert.equal(SH.bundleItems(b).length, b.items.length, b.id);
    // Preise passen zur Münz-Wirtschaft: nichts unter 100, Legendäres teuer
    assert.ok(SH.CATALOG.filter((i) => !i.legacy && !i.reward).every((i) => i.price >= 100));
    assert.ok(SH.CATALOG.filter((i) => i.rarity === 'legendary' && !i.legacy && !i.reward).every((i) => i.price >= 700));
  });

  await test('Shop: Tagesangebot ist pro Datum fest, wechselt um Mitternacht, 6 Plätze mit Angebot des Tages', () => {
    const a = SH.dailyOffers(new Date(2026, 11, 23, 0, 1)), b = SH.dailyOffers(new Date(2026, 11, 23, 23, 59));
    assert.deepEqual(a.map((o) => o.item.key), b.map((o) => o.item.key), 'gleicher Tag = gleiche Angebote');
    assert.equal(a.length, SH.DAILY_SLOTS);
    assert.equal(new Set(a.map((o) => o.item.key)).size, 6, 'keine Doppelten');
    assert.ok(a[0].deal && a[0].off >= 0.3 && a[0].off <= 0.5 && a[0].price < a[0].item.price);
    assert.ok(['epic', 'legendary'].includes(a[0].item.rarity));
    assert.ok(a.slice(1).every((o) => !o.deal && o.price === o.item.price));
    assert.ok(a.every((o) => !o.item.reward));
    assert.notEqual(SH.dayKey(new Date(2026, 11, 23, 23, 59)), SH.dayKey(new Date(2026, 11, 24, 0, 1)));
    // über zwei Wochen hinweg wechselt das Angebot
    const days = new Set(Array.from({ length: 14 }, (_, i) => SH.dailyOffers(new Date(2026, 11, 1 + i, 12)).map((o) => o.item.key).join()));
    assert.ok(days.size >= 12, `zu wenig Abwechslung (${days.size})`);
    assert.ok(SH.secondsToMidnight(new Date(2026, 11, 23, 23, 59, 0)) === 60);
  });

  await test('Shop: Kauf zieht genau einmal Münzen ab, ohne Münzen kein Kauf, Besitz bleibt', () => {
    const day = new Date(2026, 11, 23, 12);
    const offers = SH.dailyOffers(day);
    const item = SH.CATALOG.find((i) => !i.reward && !i.rotation && !offers.some((o) => o.item.key === i.key) && i.cat === 'outfit');
    let p = fresh({ coins: item.price - 1 });
    let r = SH.buyItem(p, item, day);
    assert.equal(r.ok, false); assert.equal(r.reason, 'coins'); assert.equal(r.missing, 1);
    assert.equal(p.coins, item.price - 1); assert.ok(!SH.isOwned(item));
    p = fresh({ coins: item.price + 50 });
    r = SH.buyItem(p, item, day);
    assert.equal(r.ok, true); assert.equal(p.coins, 50);
    r = SH.buyItem(p, item, day);
    assert.equal(r.already, true); assert.equal(p.coins, 50, 'zweiter Kauf kostet nichts');
    assert.ok(new Progress().owned[item.key], 'im Spielstand gespeichert');
    assert.ok(SH.newKeys().includes(item.key), 'als neu markiert');
    SH.clearNew(item.key);
    assert.ok(!SH.newKeys().includes(item.key));
    // Angebot des Tages zum reduzierten Preis
    p = fresh({ coins: 5000 });
    r = SH.buyItem(p, offers[0].item, day);
    assert.equal(r.price, offers[0].price); assert.equal(p.coins, 5000 - offers[0].price);
    // Legendäres nur im Angebot, Belohnungen nie
    const rot = SH.CATALOG.find((i) => i.rotation && !offers.some((o) => o.item.key === i.key));
    assert.equal(SH.buyItem(fresh({ coins: 99999 }), rot, day).reason, 'rotation');
    const rew = SH.CATALOG.find((i) => i.reward && i.cat === 'outfit');
    assert.equal(SH.buyItem(fresh({ coins: 99999 }), rew, day).reason, 'reward');
    // mit genug Sternen gehört die Belohnung dir
    fresh({ stars: { adlerkamm: Array(rew.stars).fill(true) } });
    assert.ok(SH.isOwned(rew) && new Progress().outfitOwned(rew.id));
  });

  await test('Shop: Pakete 25 % günstiger, Gekauftes wird nicht doppelt berechnet', () => {
    const b = SH.BUNDLES[0];
    const items = SH.bundleItems(b);
    const full = items.reduce((a, i) => a + i.price, 0);
    let p = fresh({ coins: 10000 });
    assert.equal(SH.bundlePrice(b).price, SH.discounted(full, 0.25));
    st.set('owned', { [items[0].key]: true });
    const bp = SH.bundlePrice(b);
    assert.equal(bp.open.length, items.length - 1);
    assert.equal(bp.full, full - items[0].price);
    const r = SH.buyBundle(p, b);
    assert.equal(r.ok, true); assert.equal(p.coins, 10000 - bp.price);
    assert.ok(items.every((i) => SH.isOwned(i)));
    assert.equal(SH.buyBundle(p, b).already, true); assert.equal(p.coins, 10000 - bp.price);
    p = fresh({ coins: 10 });
    assert.equal(SH.buyBundle(p, b).reason, 'coins'); assert.equal(p.coins, 10);
  });

  await test('Shop: alter Spielstand lädt, fremde Shop-Sachen fallen weg, Cloud-Merge behält Käufe', () => {
    const old = { jacket: '#e8352b', fit: 'race', head: 'helmet', skiSkin: 'fade', outfit: 'none' }; // Stand vor dem Shop
    const l = upgradeLook(old);
    assert.equal(l.hat, 'none'); assert.equal(l.trail, 'none'); assert.equal(l.glove, 'none'); assert.equal(l.skiSkin, 'fade');
    assert.doesNotThrow(() => new SkierModel(l));
    fresh({ coins: 0 });
    const bad = SH.sanitizeLook({ ...l, hat: 'hat_gold', trail: 'tr_aurora', outfit: 'of_stealth', lens: 'ln_night', glove: 'gl_chrome', packStyle: 'pk_gold' });
    assert.equal(bad.hat, 'none'); assert.equal(bad.trail, 'none'); assert.equal(bad.outfit, 'none'); assert.equal(bad.lens, 'mirror'); assert.equal(bad.glove, 'none'); assert.equal(bad.packStyle, 'none');
    // Sponsor-Outfits und alte Gläser bleiben unangetastet
    const ok = SH.sanitizeLook({ ...l, lens: 'iridium', outfit: 'sp_knusper' });
    assert.equal(ok.lens, 'iridium'); assert.equal(ok.outfit, 'sp_knusper');
    const m = mergeSaves({ coins: 100, owned: { 'hat:hat_racer': true } }, { coins: 50, owned: { 'trail:tr_ice': true, 'skin:sh_pixel': true } });
    assert.ok(m.owned['hat:hat_racer'] && m.owned['trail:tr_ice'] && m.owned['skin:sh_pixel']);
    // Inventar zeigt ungekaufte Shop-Skins nicht
    const p = fresh({ owned: { 'skin:sh_pixel': true } });
    const ids = p.inventorySkins().map((s) => s.id);
    assert.ok(ids.includes('sh_pixel') && !ids.includes('sh_dragon') && ids.includes('fade'));
  });

  await test('Shop: jedes Teil lässt sich anziehen (Ski und Snowboard), Optik übernimmt Schnitt und Farben', () => {
    for (const equip of ['ski', 'board']) {
      for (const it of SH.CATALOG.filter((i) => !i.legacy)) {
        const look = { ...DEFAULT_LOOK, equip, ...SH.lookPatch(it, { ...DEFAULT_LOOK, equip }) };
        const m = new SkierModel(look);
        assert.ok(m.root.children.length > 0, it.id);
        if (it.cat === 'outfit') { assert.equal(m.eff.sponsorOutfit, it.id); assert.equal(m.eff.pattern, 'sponsor'); }
        if (it.cat === 'hat') assert.equal(m.eff.head, SO.hatById(it.id).head);
        if (it.cat === 'glove') assert.equal(m.eff.gloves, SO.gloveById(it.id).color);
        assert.ok(SH.isEquipped(it, look), `${it.id} angezogen`);
      }
    }
    const aero = new SkierModel({ ...DEFAULT_LOOK, fit: 'free', pantsStyle: 'baggy', outfit: 'of_aero' });
    assert.equal(aero.eff.fit, 'race'); assert.equal(aero.eff.pantsStyle, 'slim');
    // Ausziehen setzt auf Standard zurück
    assert.deepEqual(SH.unequipPatch(SH.itemById('hat_racer')), { hat: 'none' });
  });

  st.replaceProfile(keep);
  st.set('shopNew', keepNew);
}

console.log('  Autopilot-Zeiten:', Object.entries(runTimes).map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(', '));

console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen\n`);
process.exit(failed ? 1 : 0);
