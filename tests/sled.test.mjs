// Tests für die Bergrettung (Owner-Schneemobil): Fahrphysik, Tricks/Landungen und die Server-Freigabe.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world/world.js';
import snowpark from '../js/tracks/snowpark.js';
import { SledPhysics, SLED_GRABS, sledGrabStyle } from '../js/vehicles/sled-physics.js';
import { TrickTracker } from '../js/player/tricks.js';
import { start } from '../server/node.js';
import { hashPassword } from '../server/auth.js';
import { q } from '../server/db.js';
import { SkierModel } from '../js/player/skier-model.js';
import { gearKind } from '../js/player/gear.js';

// flache Testwelt: Neigung slope (m/m bergab in +z), Eis optional
function flatWorld({ slope = 0, ice = 0, piste = 1 } = {}) {
  return {
    surface: (x, z) => -z * slope,
    surfaceAt: (x, z, out) => Object.assign(out, { piste, ice, rough: 0 }),
    colliders: { query: (x, z, r, buf) => { buf.length = 0; return buf; } },
    inBounds: () => true,
  };
}
const run = (p, seconds, input) => { for (let t = 0; t < seconds; t += 1 / 60) { p.update(1 / 60, typeof input === 'function' ? input(t) : { ...input }); } };

test('Gas, Bremse und Rückwärtsgang auf ebener Piste', () => {
  const p = new SledPhysics(flatWorld());
  p.placeAt(0, 0, 0, 0);
  run(p, 4, { throttle: 1 });
  assert.ok(p.vf > 15, `zu langsam: ${p.vf.toFixed(1)}`);
  run(p, 4, { brake: 1 });
  run(p, 3, { brake: 1 });
  assert.ok(p.vf < -1.5, `kein Rückwärtsgang: ${p.vf.toFixed(1)}`);
  assert.ok(p.vf > -7.5, 'rückwärts zu schnell');
});

test('Lenkung: rechts (+1) dreht nach rechts wie bei Ski und Brett', () => {
  const p = new SledPhysics(flatWorld());
  p.placeAt(0, 0, 0, 12);
  run(p, 1, { throttle: 0.5, steer: 1 });
  assert.ok(p.heading < -0.3, `heading ${p.heading.toFixed(2)}`);
  assert.ok(p.pos.x < 0, 'nach rechts (−x) gefahren');
});

test('Eis: Raupe rutscht in der Kurve deutlich mehr als auf Piste', () => {
  const slip = (ice) => {
    const p = new SledPhysics(flatWorld({ ice }));
    p.placeAt(0, 0, 0, 20);
    let lat = 0;
    run(p, 1.5, () => {
      const f = p.forward(p._v.f.clone());
      const l = { x: f.z, z: -f.x };
      lat = Math.max(lat, Math.abs(p.vel.x * l.x + p.vel.z * l.z));
      return { throttle: 1, steer: 1 };
    });
    return lat;
  };
  const snow = slip(0), ice = slip(1);
  assert.ok(ice > snow * 2 && ice > 2, `Eis ${ice.toFixed(2)} vs Schnee ${snow.toFixed(2)}`);
});

let park;
const kicker = (i, { flip = 0, spin = 0, grab = false, stopFlip = 2 * Math.PI - 1.3, stopSpin = 2 * Math.PI - 1.4 } = {}) => {
  const w = park;
  const r = w.ramps[i], path = w.pathById[r.path];
  const p = new SledPhysics(w);
  const a = path.at(r.s - 50, {});
  p.placeAt(a.x + a.tz * r.lateral, a.z - a.tx * r.lateral, Math.atan2(a.tx, a.tz), 15);
  const tr = new TrickTracker();
  tr.resetRun();
  const out = { landings: [], maxAir: 0 };
  let style = null;
  for (let t = 0; t < 9; t += 1 / 60) {
    const loc = path.nearest(p.pos.x, p.pos.z, 200, {});
    const inp = { throttle: 0, brake: 0, steer: 0, flip: 0, spin: 0, grab: false };
    if (loc && loc.s < r.s + r.length + 1) {
      const b = path.at(loc.s + 10, {});
      const want = Math.atan2(b.x + b.tz * r.lateral - p.pos.x, b.z - b.tx * r.lateral - p.pos.z);
      const err = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
      inp.steer = Math.max(-1, Math.min(1, -err * 3));
      inp.throttle = 1;
    }
    if (!p.grounded) {
      if (flip && Math.abs(p.air.pitch) < stopFlip) inp.flip = flip;
      if (spin && Math.abs(p.air.spin) < stopSpin) inp.spin = spin;
      if (grab && p.airTime > 0.3 && p.airTime < 0.9) inp.grab = true;
      out.maxAir = Math.max(out.maxAir, p.airTime);
    }
    p.update(1 / 60, inp);
    if (!p.grounded && tr.inAir) {
      if (p.air.grabbing && !style) style = sledGrabStyle(inp);
      tr.update(1 / 60, p.pos.y - w.surface(p.pos.x, p.pos.z), p.air.pitch, p.air.spin);
    }
    for (const e of p.events) {
      if (e.type === 'takeoff') { tr.takeoffAt(p.pos.x, p.pos.y, p.pos.z); style = null; }
      if (e.type === 'land' && tr.inAir) {
        const res = tr.land(e.quality, t, { switch: e.switch, grab: e.grab, grabName: style ? SLED_GRABS[style] : '' });
        if (e.air > 0.5) out.landings.push({ ...e, res });
      }
    }
    p.events.length = 0;
  }
  out.p = p;
  return out;
};

test('Schanzen im Snowpark: langer Sprung, saubere Landung ohne Trick', async () => {
  park = new World(snowpark);
  await park.build(() => {});
  for (const i of [1, 6, 9]) {
    const r = kicker(i);
    assert.ok(r.maxAir > 1.5, `Rampe ${i}: nur ${r.maxAir.toFixed(2)} s in der Luft`);
    const l = r.landings[0];
    assert.ok(l && l.quality !== 'crash', `Rampe ${i}: ${l?.quality} ${l?.reason}`);
  }
});

test('Backflip (Salto), Frontflip und 360 mit dem Schlitten', () => {
  const back = kicker(6, { flip: -1 }).landings[0];
  assert.ok(back && back.quality !== 'crash', `Backflip: ${back?.quality} ${back?.reason}`);
  assert.equal(back.res.name, 'Backflip');
  assert.ok(back.res.points > 600);
  const front = kicker(6, { flip: 1 }).landings[0];
  assert.equal(front?.res?.name, 'Frontflip');
  const spin = kicker(6, { spin: 1 }).landings[0];
  assert.equal(spin?.res?.name, '360');
});

test('Grab-Trick „Superman“ wird mit eigenem Namen gewertet', () => {
  const l = kicker(6, { grab: true }).landings[0];
  assert.ok(l && l.quality !== 'crash', `${l?.quality}`);
  assert.equal(l.res.name, 'Superman');
  assert.equal(sledGrabStyle({ brake: 1 }), 'nohander');
  assert.equal(sledGrabStyle({ steer: -1 }), 'cancan');
  assert.equal(sledGrabStyle({ throttle: 1 }), 'superman');
});

test('halber Salto: Landung auf dem Dach ist ein Sturz, der Schlitten richtet sich wieder auf', () => {
  const r = kicker(6, { flip: -1, stopFlip: Math.PI });
  const l = r.landings[0];
  assert.equal(l?.quality, 'crash');
  const p = r.p;
  assert.ok(p.wreck === 0 && p.wreckRoll === 0, 'nach dem Sturz wieder aufgerichtet');
  assert.ok(p.grounded);
});

test('Ausrüstung „sled“: Fahrer behält Ski oder Brett für Fahrten ohne Schlitten, alte Spielstände bleiben gültig', () => {
  assert.equal(gearKind({ equip: 'sled', equipBase: 'board' }), 'board');
  assert.equal(gearKind({ equip: 'sled' }), 'ski');
  assert.equal(gearKind({ equip: 'board' }), 'board');
  assert.equal(gearKind({}), 'ski');
  const m = new SkierModel({ equip: 'sled', equipBase: 'board' });
  assert.equal(m.equip, 'board');
  m.setLook({ equip: 'sled', equipBase: 'ski' });
  assert.equal(m.equip, 'ski');
  assert.equal(m.skis.length, 2);
});

// ---------- Server: Freigabe nur für das Owner-Konto ----------
let server, base;
before(async () => {
  server = await start({ port: 0, dbPath: ':memory:' });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function call(path, body, token) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

test('Bergrettung: nur der angemeldete Owner bekommt die Freigabe, Fahrten zählen nie', async () => {
  q("INSERT INTO accounts (nick, nick_norm, nick_key, pass_hash, created_at, last_login) VALUES ('RRacer25', 'RRacer25', 'rracer25', ?, 1, 1)").run(hashPassword('owner12345'));
  const ot = (await call('/api/login', { nick: 'RRacer25', password: 'owner12345' })).data.token;
  // Spieler mit ähnlichem Anzeigenamen bekommt nichts
  const pl = await call('/api/register', { nick: 'RRacer 25', password: 'spieler1234' });
  assert.equal(pl.status, 200);
  const pt = pl.data.token;
  assert.equal((await call('/api/owner/rescue', {}, pt)).status, 404, 'Spieler: 404');
  assert.equal((await call('/api/owner/rescue', {})).status, 401, 'ohne Anmeldung: 401');
  const ok = await call('/api/owner/rescue', {}, ot);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.owner, true);
  assert.equal(ok.data.vehicle, 'rescue');
  assert.equal((await call('/api/me', undefined, ot)).data.owner, true);
  assert.equal((await call('/api/me', undefined, pt)).data.owner, undefined);
  // Ranglisten: Schlitten-Fahrten werden abgelehnt – auch vom Owner
  const entry = { track: 'snowpark', mode: 'race', time: 50, score: 100, topSpeed: 20 };
  assert.equal((await call('/api/score', { ...entry, equip: 'sled' }, ot)).status, 400);
  assert.equal((await call('/api/score', { ...entry, vehicle: true }, pt)).status, 400);
  assert.equal((await call('/api/score', { ...entry, equip: 'sled' }, pt)).status, 400);
});
