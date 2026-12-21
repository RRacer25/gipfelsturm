// Tests für den Konto-Server (lokaler Node-Server mit Datenbank im Speicher) und das Zusammenführen von Spielständen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../server/node.js';
import { resetRateLimits } from '../server/auth.js';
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
