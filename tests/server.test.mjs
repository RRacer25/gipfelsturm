// Tests für den Konto-Server (lokaler Node-Server mit Datenbank im Speicher) und das Zusammenführen von Spielständen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../server/node.js';
import { resetRateLimits, hashPassword } from '../server/auth.js';
import { q } from '../server/db.js';
import { mergeSaves } from '../js/core/account.js';

let server, base;
before(async () => {
  server = await start({ port: 0, dbPath: ':memory:' });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(path, body, token, extra = {}) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), headers: res.headers };
}

test('Registrieren, Anmelden, Abmelden', async () => {
  const r = await call('/api/register', { nick: 'Lena', password: 'schnee1234', save: { coins: 120, name: 'Lena' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.profile.nick, 'Lena');
  assert.equal(r.data.save.data.coins, 120);
  assert.equal(r.data.save.rev, 1);
  const dup = await call('/api/register', { nick: ' Lena ', password: 'schnee1234' });
  assert.equal(dup.status, 409, 'genau gleicher Name ist gesperrt');
  const short = await call('/api/register', { nick: 'Max', password: 'kurz' });
  assert.equal(short.status, 400);
  const wrong = await call('/api/login', { nick: 'Lena', password: 'falsch12345' });
  assert.equal(wrong.status, 401);
  const ok = await call('/api/login', { nick: ' LENA ', password: 'schnee1234' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.save.data.coins, 120, 'Spielstand kommt beim Anmelden mit');
  const me = await call('/api/me', undefined, ok.data.token);
  assert.equal(me.data.nick, 'Lena');
  await call('/api/logout', {}, ok.data.token);
  assert.equal((await call('/api/me', undefined, ok.data.token)).status, 401, 'Token nach Abmelden ungültig');
  assert.equal((await call('/api/me', undefined, r.data.token)).status, 200, 'andere Sitzung bleibt gültig');
  await call('/api/logout-all', {}, r.data.token);
  assert.equal((await call('/api/me', undefined, r.data.token)).status, 401);
});

test('Jeder Name nur einmal – nur der genau gleiche Name ist gesperrt', async () => {
  const a = await call('/api/register', { nick: 'Max 1', password: 'geheim1234' });
  assert.equal(a.status, 200);
  for (const n of ['Max 1', ' Max  1 ']) {
    assert.equal((await call('/api/register', { nick: n, password: 'geheim1234' })).status, 409, `„${n}“ muss abgelehnt werden`);
  }
  const b = await call('/api/register', { nick: 'max 1', password: 'anders1234' });
  assert.equal(b.status, 200, 'andere Groß-/Kleinschreibung ist ein anderer Name');
  assert.equal((await call('/api/register', { nick: 'Max-1', password: 'geheim1234' })).status, 200);
  assert.equal((await call(`/api/name?nick=${encodeURIComponent('Max 1')}`)).data.free, false);
  assert.equal((await call(`/api/name?nick=${encodeURIComponent('MAX 1')}`)).data.free, true);
  assert.equal((await call(`/api/name?nick=${encodeURIComponent('ab')}`)).data.valid, false);
  // Anmelden: genauer Name trifft das richtige Konto
  const la = await call('/api/login', { nick: 'Max 1', password: 'geheim1234' });
  assert.equal(la.data.profile.id, a.data.profile.id);
  const lb = await call('/api/login', { nick: 'max 1', password: 'anders1234' });
  assert.equal(lb.data.profile.id, b.data.profile.id);
  // ohne Groß-/Kleinschreibung nur, wenn es eindeutig ist
  assert.equal((await call('/api/login', { nick: 'MAX 1', password: 'geheim1234' })).status, 401, 'mehrdeutig: kein Raten');
  await call('/api/register', { nick: 'Schneeflocke', password: 'flocke1234' });
  assert.equal((await call('/api/login', { nick: 'schneeflocke', password: 'flocke1234' })).status, 200, 'eindeutig: bequem anmelden');
});

test('Spielstand speichern mit Konflikterkennung', async () => {
  const { data: { token } } = await call('/api/register', { nick: 'Tom', password: 'piste12345' });
  let s = await call('/api/save', undefined, token);
  const rev = s.data.rev;
  const up = await call('/api/save', { data: { coins: 10 }, baseRev: rev }, token);
  assert.equal(up.status, 200);
  assert.equal(up.data.rev, rev + 1);
  const stale = await call('/api/save', { data: { coins: 5 }, baseRev: rev }, token);
  assert.equal(stale.status, 409, 'veralteter Stand wird abgelehnt');
  assert.equal(stale.data.save.data.coins, 10, 'Server schickt aktuellen Stand mit');
  s = await call('/api/save', undefined, token);
  assert.equal(s.data.data.coins, 10);
  const big = await call('/api/save', { data: { x: 'a'.repeat(250_000) }, baseRev: s.data.rev }, token);
  assert.equal(big.status, 400);
});

test('Online-Bestenliste: nur beste Fahrt je Konto, Rang', async () => {
  const a = (await call('/api/register', { nick: 'Anna', password: 'abfahrt123' })).data.token;
  const b = (await call('/api/register', { nick: 'Ben', password: 'abfahrt123' })).data.token;
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 180 }, a)).data.rank, 1);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 170 }, b)).data.rank, 1);
  let r = await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 190 }, a);
  assert.equal(r.data.improved, false, 'langsamere Zeit ersetzt die Bestzeit nicht');
  assert.equal(r.data.rank, 2);
  r = await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 160, medal: 'silver' }, a);
  assert.equal(r.data.improved, true);
  assert.equal(r.data.rank, 1);
  const board = await call('/api/board?track=adlerkamm&mode=race', undefined, b);
  assert.deepEqual(board.data.entries.map((e) => e.nick), ['Anna', 'Ben']);
  assert.equal(board.data.entries[0].medal, 'silver');
  assert.equal(board.data.me.rank, 2);
  assert.equal(board.data.entries[1].me, true);
  // Tricks: höher ist besser; Lawine: Entkommen zählt zuerst
  await call('/api/score', { track: 'snowpark', mode: 'tricks', score: 9000, time: 90 }, a);
  await call('/api/score', { track: 'snowpark', mode: 'tricks', score: 12000, time: 90 }, b);
  assert.equal((await call('/api/board?track=snowpark&mode=tricks')).data.entries[0].nick, 'Ben');
  await call('/api/score', { track: 'snowpark', mode: 'avalanche', dist: 0.9, time: 60 }, a);
  await call('/api/score', { track: 'snowpark', mode: 'avalanche', dist: 1, escaped: true, time: 95 }, b);
  assert.equal((await call('/api/board?track=snowpark&mode=avalanche')).data.entries[0].nick, 'Ben');
  // Unsinnige Werte werden abgelehnt
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 3 }, a)).status, 400);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'fly', time: 100 }, a)).status, 400);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 100 })).status, 401, 'nur mit Anmeldung');
});

test('Passwort ändern beendet alle Sitzungen, Konto löschen', async () => {
  const t = (await call('/api/register', { nick: 'Mia', password: 'altpass123' })).data.token;
  assert.equal((await call('/api/password', { oldPassword: 'falsch', newPassword: 'neupass123' }, t)).status, 401);
  assert.equal((await call('/api/password', { oldPassword: 'altpass123', newPassword: 'neupass123' }, t)).status, 200);
  assert.equal((await call('/api/me', undefined, t)).status, 401);
  const t2 = (await call('/api/login', { nick: 'Mia', password: 'neupass123' })).data.token;
  await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 100 }, t2);
  assert.equal((await call('/api/delete', { password: 'falsch' }, t2)).status, 401);
  assert.equal((await call('/api/delete', { password: 'neupass123' }, t2)).status, 200);
  assert.equal((await call('/api/login', { nick: 'Mia', password: 'neupass123' })).status, 401);
  const board = await call('/api/board?track=adlerkamm&mode=race');
  assert.ok(!board.data.entries.some((e) => e.nick === 'Mia'), 'Bestzeiten werden mitgelöscht');
});

test('Zu viele falsche Anmeldungen werden gebremst', async () => {
  resetRateLimits();
  await call('/api/register', { nick: 'Ole', password: 'richtig123' });
  for (let i = 0; i < 8; i++) await call('/api/login', { nick: 'Ole', password: 'falsch' + i });
  assert.equal((await call('/api/login', { nick: 'Ole', password: 'richtig123' })).status, 429);
  resetRateLimits();
});

test('CORS nur für erlaubte Seiten, Server-Dateien nicht abrufbar', async () => {
  const ok = await fetch(base + '/api/health', { headers: { Origin: 'https://rracer25.github.io' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://rracer25.github.io');
  const pre = await fetch(base + '/api/save', { method: 'OPTIONS', headers: { Origin: 'https://rracer25.github.io' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
  const evil = await fetch(base + '/api/health', { headers: { Origin: 'https://boese.example' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(base + '/index.html')).status, 200);
  assert.equal((await fetch(base + '/js/main.js')).status, 200);
  assert.equal((await fetch(base + '/server/auth.js')).status, 404);
  assert.equal((await fetch(base + '/package.json')).status, 404);
  assert.equal((await fetch(base + '/js/../server/auth.js')).status, 404);
});

test('Owner-Panel: nur für RRacer25, Name reserviert', async () => {
  resetRateLimits();
  // Das Owner-Konto gibt es auf dem echten Server schon; hier direkt anlegen
  q("INSERT INTO accounts (nick, nick_norm, nick_key, pass_hash, created_at, last_login) VALUES ('RRacer25', 'RRacer25', 'rracer25', ?, 1, 1)").run(hashPassword('owner12345'));
  for (const n of ['RRacer25', 'rracer25', 'RRACER25', ' RRacer25 ']) {
    assert.equal((await call('/api/register', { nick: n, password: 'fake123456' })).status, 409, `${n} ist reserviert`);
  }
  const ow = await call('/api/login', { nick: 'RRacer25', password: 'owner12345' });
  assert.equal(ow.data.profile.owner, true);
  const ot = ow.data.token;
  const pl = await call('/api/register', { nick: 'Spieler X', password: 'spieler123', save: { coins: 50 } });
  const pt = pl.data.token, pid = pl.data.profile.id;
  assert.equal(pl.data.profile.owner, undefined, 'normale Spieler sind kein Owner');
  // Normale Spieler und Gäste kommen nicht ans Panel
  for (const path of ['/api/owner/overview', '/api/owner/players', `/api/owner/player?id=${pid}`, '/api/owner/audit']) {
    assert.equal((await call(path, undefined, pt)).status, 404);
    assert.equal((await call(path)).status, 401);
  }
  assert.equal((await call('/api/owner/coins', { id: pid, op: 'set', amount: 999999 }, pt)).status, 404);
  // Owner sieht alles
  const ov = await call('/api/owner/overview', undefined, ot);
  assert.ok(ov.data.accounts >= 2);
  const list = await call(`/api/owner/players?q=${encodeURIComponent('spieler x')}`, undefined, ot);
  assert.equal(list.data.list[0].nick, 'Spieler X');
  assert.equal(list.data.list[0].coins, 50);
  // Münzen
  assert.equal((await call('/api/owner/coins', { id: pid, op: 'add', amount: 25 }, ot)).data.coins, 75);
  assert.equal((await call('/api/owner/coins', { id: pid, op: 'set', amount: 10 }, ot)).data.coins, 10);
  const save = await call('/api/save', undefined, pt);
  assert.equal(save.data.data.coins, 10);
  assert.ok(save.data.data._ownerAt > 0, 'Spiel erkennt die Owner-Änderung');
  // Bestenliste
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 50 }, pt);
  assert.equal((await call('/api/owner/score-delete', { id: pid, board: 'snowpark:race' }, ot)).status, 200);
  assert.ok(!(await call('/api/board?track=snowpark&mode=race')).data.entries.some((e) => e.nick === 'Spieler X'));
  // Sperren
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 51 }, pt);
  assert.equal((await call('/api/owner/ban', { id: pid, on: true, reason: 'Schummeln' }, ot)).status, 200);
  assert.equal((await call('/api/me', undefined, pt)).status, 401, 'gesperrt: abgemeldet');
  const lb = await call('/api/login', { nick: 'Spieler X', password: 'spieler123' });
  assert.equal(lb.status, 403);
  assert.match(lb.data.error, /Schummeln/);
  assert.ok(!(await call('/api/board?track=snowpark&mode=race')).data.entries.some((e) => e.nick === 'Spieler X'), 'gesperrt: nicht in der Bestenliste');
  await call('/api/owner/ban', { id: pid, on: false }, ot);
  // Passwort zurücksetzen
  assert.equal((await call('/api/owner/password', { id: pid, password: 'neu1234567' }, ot)).status, 200);
  assert.equal((await call('/api/login', { nick: 'Spieler X', password: 'neu1234567' })).status, 200);
  // Owner-Konto ist geschützt
  const oid = ow.data.profile.id;
  assert.equal((await call('/api/owner/ban', { id: oid, on: true }, ot)).status, 400);
  assert.equal((await call('/api/owner/delete', { id: oid, confirm: 'RRacer25' }, ot)).status, 400);
  assert.equal((await call('/api/delete', { password: 'owner12345' }, ot)).status, 403);
  // Löschen mit Bestätigung
  assert.equal((await call('/api/owner/delete', { id: pid, confirm: 'falsch' }, ot)).status, 400);
  assert.equal((await call('/api/owner/delete', { id: pid, confirm: 'Spieler X' }, ot)).status, 200);
  const log = await call('/api/owner/audit', undefined, ot);
  assert.deepEqual(log.data.slice(0, 3).map((r) => r.action), ['account.delete', 'password.reset', 'unban']);
});

test('Owner vergibt Moderator-Rang und blauen Haken', async () => {
  resetRateLimits();
  const ot = (await call('/api/login', { nick: 'RRacer25', password: 'owner12345' })).data.token;
  const p = await call('/api/register', { nick: 'Hakenfahrer', password: 'haken12345' });
  const pid = p.data.profile.id, pt = p.data.token;
  assert.equal(p.data.profile.role, 'player');
  assert.equal(p.data.profile.verified, false);
  // nur der Owner darf
  assert.equal((await call('/api/owner/role', { id: pid, role: 'mod' }, pt)).status, 404);
  assert.equal((await call('/api/owner/verify', { id: pid, on: true }, pt)).status, 404);
  assert.equal((await call('/api/owner/role', { id: pid, role: 'mod' }, ot)).status, 200);
  assert.equal((await call('/api/owner/verify', { id: pid, on: true }, ot)).status, 200);
  const me = await call('/api/me', undefined, pt);
  assert.equal(me.data.role, 'mod');
  assert.equal(me.data.verified, true);
  assert.equal(me.data.owner, undefined, 'Moderator ist kein Owner');
  assert.equal((await call('/api/owner/overview', undefined, pt)).status, 404, 'Moderator hat (noch) keine Owner-Rechte');
  // Haken in der Bestenliste
  await call('/api/score', { track: 'adlerkamm', mode: 'tricks', score: 777, time: 90 }, pt);
  const b = await call('/api/board?track=adlerkamm&mode=tricks');
  assert.equal(b.data.entries.find((e) => e.nick === 'Hakenfahrer').verified, true);
  // Owner-Detail zeigt beides
  const d = await call(`/api/owner/player?id=${pid}`, undefined, ot);
  assert.deepEqual([d.data.mod, d.data.verified], [true, true]);
  // wieder entfernen
  await call('/api/owner/role', { id: pid, role: 'player' }, ot);
  await call('/api/owner/verify', { id: pid, on: false }, ot);
  const me2 = await call('/api/me', undefined, pt);
  assert.deepEqual([me2.data.role, me2.data.verified], ['player', false]);
  assert.equal((await call('/api/owner/role', { id: pid, role: 'admin' }, ot)).status, 400, 'unbekannter Rang');
  // Owner selbst: Rang bleibt Owner, Haken darf er sich geben
  const oid = (await call('/api/me', undefined, ot)).data.id;
  assert.equal((await call('/api/owner/role', { id: oid, role: 'player' }, ot)).status, 400);
  assert.equal((await call('/api/owner/verify', { id: oid, on: true }, ot)).status, 200);
  const om = await call('/api/me', undefined, ot);
  assert.deepEqual([om.data.role, om.data.verified], ['owner', true]);
  const log = await call('/api/owner/audit', undefined, ot);
  assert.ok(log.data.some((r) => r.action === 'role.mod' && r.target === 'Hakenfahrer'));
});

test('Owner-Münzen haben beim Zusammenführen Vorrang', () => {
  const server = { coins: 10, _ownerAt: 500 };
  const local = { coins: 300 };
  assert.equal(mergeSaves(server, local).coins, 10);
  assert.equal(mergeSaves({ coins: 10 }, { coins: 300 }).coins, 300, 'ohne Owner-Änderung gilt der höhere Wert');
});

test('Spielstände zusammenführen verliert nichts', () => {
  const a = { coins: 100, owned: { 'jacket:#ff8a00': true }, stars: { adlerkamm: [true, false, false] }, medals: { adlerkamm: 'bronze' }, modeBest: { 'snowpark:tricks': 5000 },
    board: { adlerkamm: [{ time: 170, score: 1, date: 1 }] } };
  const b = { coins: 80, owned: { 'helmet:#e8352b': true }, stars: { adlerkamm: [false, false, true], snowpark: [true] }, medals: { adlerkamm: 'gold' }, modeBest: { 'snowpark:tricks': 4000 },
    board: { adlerkamm: [{ time: 160, score: 2, date: 2 }, { time: 170, score: 1, date: 1 }] }, look: { jacket: '#ff8a00' } };
  const m = mergeSaves(a, b);
  assert.equal(m.coins, 100);
  assert.deepEqual(Object.keys(m.owned).sort(), ['helmet:#e8352b', 'jacket:#ff8a00']);
  assert.deepEqual(m.stars.adlerkamm, [true, false, true]);
  assert.deepEqual(m.stars.snowpark, [true]);
  assert.equal(m.medals.adlerkamm, 'gold');
  assert.equal(m.modeBest['snowpark:tricks'], 5000);
  assert.deepEqual(m.board.adlerkamm.map((e) => e.time), [160, 170], 'doppelte Einträge entfernt, sortiert');
  assert.equal(m.look.jacket, '#ff8a00');
});
