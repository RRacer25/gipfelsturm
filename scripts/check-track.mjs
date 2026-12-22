// Prüft eine Strecke: Autopilot-Abfahrten (Ski + Snowboard) über jede Route, Sprünge/Landungen,
// Steilheit, Unebenheiten, Bäume auf Pisten, Tempo. Start: node scripts/check-track.mjs js/tracks/adlerkamm.js [--json]
import { World } from '../js/world/world.js';
import { SkierModel } from '../js/player/skier-model.js';
import { Skier } from '../js/player/skier.js';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const file = process.argv[2];
const asJson = process.argv.includes('--json');
const only = (process.argv.find((a) => a.startsWith('--route=')) || '').slice(8);
const track = (await import(pathToFileURL(resolve(file)).href)).default;
const w = new World(track);
await w.build(() => {});
let events = [];
const hooks = {
  onLand: (e) => events.push({ type: 'land', ...e, x: sk.pos.x, z: sk.pos.z, v: sk.speed }),
  onCrash: (r) => events.push({ type: 'crash', reason: r }),
  onTakeoff: (j) => events.push({ type: 'takeoff', jumped: j, x: sk.pos.x, z: sk.pos.z, v: sk.speed }),
};
let sk = new Skier(w, new SkierModel(), hooks);
function place(pathId, s, lateral, speed) {
  const p = w.pathById[pathId];
  const a = p.at(s, {});
  sk.placeAt(a.x + a.tz * lateral, a.z - a.tx * lateral, Math.atan2(a.tx, a.tz), speed);
  sk.state = 'ride';
  sk.invulnerable = 0;
  events = [];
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


function fullRun(route, tuck) {
  place('main', w.start.s, 0, 0);
  let t = 0, progress = 0, crash = null;
  const pilots = {}, speeds = [];
  let prev = w.locate(sk.pos.x, sk.pos.z);
  while (t < 600 && progress < w.finish.progress) {
    let pathId = 'main';
    const loc = w.locate(sk.pos.x, sk.pos.z);
    for (const b of route) {
      const p = w.pathById[b];
      if (loc && loc.progress > p.fromS - 25 && loc.progress < p.toS - 2) pathId = b;
    }
    pilots[pathId] ||= pilot(pathId);
    const ap = pilots[pathId];
    simulate(0.25, () => ({ ...ap(), throttle: tuck ? 1 : 0, ...railOllie() }));
    t += 0.25;
    speeds.push(sk.speed * 3.6);
    if (sk.state === 'crash') {
      const l = w.locate(sk.pos.x, sk.pos.z);
      const tk = events.filter((e) => e.type === 'takeoff').slice(-1)[0];
      crash = { reason: events.find((e) => e.type === 'crash')?.reason, x: +sk.pos.x.toFixed(0), z: +sk.pos.z.toFixed(0), path: l?.path?.id, progress: +progress.toFixed(0), lastTakeoff: tk && { x: +tk.x.toFixed(0), z: +tk.z.toFixed(0), kmh: +(tk.v * 3.6).toFixed(0) } };
      break;
    }
    const l = w.locate(sk.pos.x, sk.pos.z, prev?.path);
    if (l) { progress = l.progress; prev = l; }
  }
  speeds.sort((a, b) => a - b);
  const q = (f) => +(speeds[Math.floor(f * (speeds.length - 1))] || 0).toFixed(0);
  const lands = events.filter((e) => e.type === 'land' && e.airTime > 0.45).map((e) => ({ q: e.quality, air: +e.airTime.toFixed(2), impact: +e.impact.toFixed(1), x: +e.x.toFixed(0), z: +e.z.toFixed(0), kmh: +(e.v * 3.6).toFixed(0) }));
  return { done: !crash && progress >= w.finish.progress, time: +t.toFixed(1), crash, kmh: { median: q(0.5), p90: q(0.9), max: q(1) }, landings: lands };
}

// Gelände entlang jeder Pfadmitte
function pathStats(p) {
  let maxSlope = 0, maxSlopeAt = null, maxJag = 0, jagAt = null;
  const ys = [];
  for (let s = 0; s < p.count - 1; s += 2) {
    const a = p.at(s, {});
    ys.push({ s, x: a.x, z: a.z, y: w.surface(a.x, a.z) });
  }
  for (let i = 1; i < ys.length - 1; i++) {
    const sl = Math.atan(Math.abs(ys[i + 1].y - ys[i].y) / 2) * 57.3;
    const onRamp = w.ramps.some((r) => r.path === p.id && ys[i].s > r.s - 3 && ys[i].s < r.s + r.length + 3);
    if (!onRamp && sl > maxSlope) { maxSlope = sl; maxSlopeAt = [+ys[i].x.toFixed(0), +ys[i].z.toFixed(0)]; }
    const jag = Math.abs(ys[i + 1].y - 2 * ys[i].y + ys[i - 1].y);
    if (!onRamp && jag > maxJag) { maxJag = jag; jagAt = [+ys[i].x.toFixed(0), +ys[i].z.toFixed(0)]; }
  }
  const trees = w.obstacles.filter((o) => o.kind === 'tree' && o.path === p).length;
  return { id: p.id, length: p.count, drop: +(p.y[0] - p.y[p.count - 1]).toFixed(0), maxSlopeDeg: +maxSlope.toFixed(0), maxSlopeAt, maxJag: +maxJag.toFixed(2), jagAt, treesOnPiste: trees, rocksOnPiste: w.obstacles.filter((o) => o.kind === 'rock' && o.path === p).length, ramps: w.ramps.filter((r) => r.path === p.id).length };
}

const routes = [[]].concat(w.paths.slice(1).map((p) => [p.id]));
const result = { track: track.id, paths: w.paths.map(pathStats), runs: [] };
for (const route of routes) {
  const label = route[0] || 'main';
  if (only && label !== only) continue;
  for (const equip of ['ski', 'board']) {
    sk.model = new SkierModel({ equip });
    for (const tuck of [false, true]) result.runs.push({ route: label, equip, tuck, ...fullRun(route, tuck) });
  }
}
result.ok = result.runs.every((r) => r.done);
if (asJson) console.log(JSON.stringify(result, null, 1));
else {
  console.log(`Strecke ${track.id}`);
  for (const p of result.paths) console.log(`  Pfad ${p.id}: ${p.length} m, ${p.drop} Hm, steilste ${p.maxSlopeDeg}° bei ${p.maxSlopeAt}, Unebenheit ${p.maxJag} bei ${p.jagAt}, Bäume ${p.treesOnPiste}, Felsen ${p.rocksOnPiste}, Rampen ${p.ramps}`);
  for (const r of result.runs) {
    const ls = r.landings.map((l) => `${l.q[0]}${l.air}s@${l.kmh}`).join(' ');
    console.log(`  ${r.done ? 'ok    ' : 'STURZ '} ${r.route}/${r.equip}/${r.tuck ? 'hocke' : 'normal'} ${r.time}s km/h ${r.kmh.median}/${r.kmh.p90}/${r.kmh.max}${r.crash ? ' ' + JSON.stringify(r.crash) : ''} Sprünge: ${ls}`);
  }
  console.log(result.ok ? 'ALLE FAHRTEN OK' : 'FEHLER');
}
process.exitCode = result.ok ? 0 : 1;
