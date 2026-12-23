// Tests für das Admin-/Moderationssystem: Rechte (Owner > Moderator > Spieler) werden auf dem Server geprüft,
// Zeitsperren laufen ab, Durchsage, Wartungsmodus, Verwarnungen, Meldungen, verdächtige Fahrten, Einträge entfernen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../server/node.js';
import { hashPassword } from '../server/auth.js';
import { q } from '../server/db.js';
import { config } from '../server/config.js';

let server, base;
after(() => server.close());

async function call(path, body, token) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
async function reg(nick) {
  const r = await call('/api/register', { nick, password: 'passwort123' });
  assert.equal(r.status, 200, `${nick}: ${JSON.stringify(r.data)}`);
  return { id: r.data.profile.id, token: r.data.token };
}
const login = async (nick) => (await call('/api/login', { nick, password: 'passwort123' }));

let owner, modA, p1, p2, p3;
before(async () => {
  server = await start({ port: 0, dbPath: ':memory:' });
  base = `http://127.0.0.1:${server.address().port}`;
  q('INSERT INTO accounts (nick, nick_norm, nick_key, pass_hash, created_at, last_login) VALUES (?, ?, ?, ?, 1, 1)')
    .run(config.ownerNick, config.ownerNick, config.ownerNick.toLowerCase(), hashPassword('passwort123'));
  const o = await login(config.ownerNick);
  owner = { id: o.data.profile.id, token: o.data.token };
  modA = await reg('Moderatorin');
  p1 = await reg('Spieler Eins');
  p2 = await reg('Spieler Zwei');
  p3 = await reg('Spieler Drei');
  assert.equal((await call('/api/mod/role', { id: modA.id, role: 'mod' }, owner.token)).status, 200);
});

test('Nicht-Team sieht keine Moderations-Adressen (404), auch nicht mit Namen eines Mods', async () => {
  for (const path of ['/api/mod/me', '/api/mod/overview', '/api/mod/players', `/api/mod/player?id=${p2.id}`, '/api/mod/flags', '/api/mod/audit']) {
    assert.equal((await call(path, undefined, p1.token)).status, 404, path);
    assert.equal((await call(path)).status, 401, `${path} ohne Anmeldung`);
  }
  for (const [path, body] of [['/api/mod/warn', { id: p2.id, message: 'x' }], ['/api/mod/ban', { id: p2.id, minutes: 60 }], ['/api/mod/broadcast', { text: 'Hack' }], ['/api/mod/maintenance', { on: true }], ['/api/mod/role', { id: p1.id, role: 'mod' }], ['/api/mod/rename', { id: p2.id }]]) {
    assert.equal((await call(path, body, p1.token)).status, 404, path);
  }
  // Rechte hängen am Konto (Rang in der Datenbank), nicht am Namen
  assert.equal((await call('/api/register', { nick: config.ownerNick.toUpperCase(), password: 'passwort123' })).status, 409);
});

test('Moderator: eingeschränkte Rechte', async () => {
  const me = await call('/api/mod/me', undefined, modA.token);
  assert.equal(me.data.role, 'mod');
  assert.ok(me.data.perms.includes('warn') && !me.data.perms.includes('broadcast') && !me.data.perms.includes('role'));
  assert.equal((await call('/api/mod/players', undefined, modA.token)).status, 200);
  // nur Owner
  assert.equal((await call('/api/mod/broadcast', { text: 'Hallo' }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/maintenance', { on: true }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/role', { id: p1.id, role: 'mod' }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/ban', { id: p1.id, minutes: 0, reason: 'dauerhaft' }, modA.token)).status, 403, 'dauerhaft sperren nur Owner');
  assert.equal((await call('/api/mod/ban', { id: p1.id, minutes: 8 * 24 * 60 }, modA.token)).status, 403, 'höchstens 7 Tage');
  // Owner-Werkzeuge (Münzen, Passwort) bleiben für Mods unsichtbar
  assert.equal((await call('/api/owner/coins', { id: p1.id, op: 'set', amount: 5 }, modA.token)).status, 404);
  // Mods dürfen weder den Owner noch andere Mods bearbeiten
  assert.equal((await call('/api/mod/ban', { id: owner.id, minutes: 60 }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/warn', { id: owner.id, message: 'hi' }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/rename', { id: owner.id }, owner.token)).status, 403, 'auch der Owner benennt sich nicht um');
  const mod2 = await reg('Zweiter Mod');
  await call('/api/mod/role', { id: mod2.id, role: 'mod' }, owner.token);
  assert.equal((await call('/api/mod/mute', { id: mod2.id, minutes: 10 }, modA.token)).status, 403);
  assert.equal((await call('/api/mod/mute', { id: mod2.id, minutes: 10 }, owner.token)).status, 200, 'Owner darf Mods bearbeiten');
  // Herabgestufter Mod verliert sofort alle Rechte
  await call('/api/mod/role', { id: mod2.id, role: 'player' }, owner.token);
  assert.equal((await call('/api/mod/players', undefined, mod2.token)).status, 404);
});

test('Verwarnung erscheint beim nächsten Abruf und kann bestätigt werden', async () => {
  assert.equal((await call('/api/mod/warn', { id: p2.id, message: 'Bitte fair bleiben!' }, modA.token)).status, 200);
  const st = await call('/api/status', undefined, p2.token);
  assert.equal(st.data.me.notices.length, 1);
  assert.equal(st.data.me.notices[0].message, 'Bitte fair bleiben!');
  await call('/api/status/ack', { ids: [st.data.me.notices[0].id] }, p2.token);
  assert.equal((await call('/api/status', undefined, p2.token)).data.me.notices.length, 0);
  // fremde Verwarnungen kann man nicht bestätigen
  await call('/api/mod/warn', { id: p2.id, message: 'Zweite' }, modA.token);
  const n = (await call('/api/status', undefined, p2.token)).data.me.notices[0];
  await call('/api/status/ack', { ids: [n.id] }, p1.token);
  assert.equal((await call('/api/status', undefined, p2.token)).data.me.notices.length, 1);
  const det = await call(`/api/mod/player?id=${p2.id}`, undefined, modA.token);
  assert.equal(det.data.notices.length, 2);
  assert.ok(det.data.ageDays >= 0 && 'runs' in det.data && 'coins' in det.data);
});

test('Zeitsperre läuft automatisch ab, dauerhafte Sperre nicht', async () => {
  const r = await call('/api/mod/ban', { id: p3.id, minutes: 30, reason: 'Beleidigung' }, modA.token);
  assert.equal(r.status, 200);
  assert.ok(r.data.until > Date.now());
  assert.equal((await call('/api/me', undefined, p3.token)).status, 401, 'Sitzungen beendet');
  const l = await login('Spieler Drei');
  assert.equal(l.status, 403);
  assert.match(l.data.error, /gesperrt bis .*Beleidigung/);
  // Zeit vorspulen: Sperre ist abgelaufen
  q('UPDATE accounts SET ban_until = ? WHERE id = ?').run(Date.now() - 1000, p3.id);
  const l2 = await login('Spieler Drei');
  assert.equal(l2.status, 200, 'nach Ablauf wieder anmelden');
  p3.token = l2.data.token;
  const pl = await call(`/api/mod/player?id=${p3.id}`, undefined, owner.token);
  assert.equal(pl.data.banned, false);
  // dauerhaft (Owner) bleibt
  await call('/api/mod/ban', { id: p3.id, minutes: 0, reason: 'Cheats' }, owner.token);
  assert.equal((await login('Spieler Drei')).status, 403);
  assert.equal((await call('/api/mod/unban', { id: p3.id }, modA.token)).status, 200);
  assert.equal((await login('Spieler Drei')).status, 200);
  // Stummschalten läuft ebenfalls ab
  await call('/api/mod/mute', { id: p3.id, minutes: 5, reason: 'Spam' }, modA.token);
  const t3 = (await login('Spieler Drei')).data.token;
  assert.ok((await call('/api/status', undefined, t3)).data.me.muted.until > Date.now());
  q('UPDATE accounts SET muted_until = ? WHERE id = ?').run(Date.now() - 1, p3.id);
  assert.equal((await call('/api/status', undefined, t3)).data.me.muted, null);
});

test('Durchsage für alle mit Ablauf', async () => {
  const b = await call('/api/mod/broadcast', { text: 'Heute Abend Rennen!', level: 'event', minutes: 60 }, owner.token);
  assert.equal(b.status, 200);
  const st = await call('/api/status');
  assert.equal(st.data.broadcast.text, 'Heute Abend Rennen!');
  assert.equal(st.data.broadcast.level, 'event');
  // abgelaufen
  q("UPDATE kv SET value = json_set(value, '$.until', ?) WHERE key = 'broadcast'").run(Date.now() - 1);
  assert.equal((await call('/api/status')).data.broadcast, null);
  await call('/api/mod/broadcast', { text: 'Dauerhaft' }, owner.token);
  assert.equal((await call('/api/status')).data.broadcast.until, null);
  await call('/api/mod/broadcast', { clear: true }, owner.token);
  assert.equal((await call('/api/status')).data.broadcast, null);
});

test('Wartungsmodus blockiert Einreichungen', async () => {
  await call('/api/mod/maintenance', { on: true, text: 'Kurze Pause' }, owner.token);
  assert.equal((await call('/api/status')).data.maintenance.text, 'Kurze Pause');
  const r = await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 120 }, p1.token);
  assert.equal(r.status, 503);
  assert.equal((await call('/api/board?track=adlerkamm&mode=race')).data.total, 0);
  await call('/api/mod/maintenance', { on: false }, owner.token);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 120 }, p1.token)).status, 200);
});

test('Verdächtige Fahrten werden zurückgehalten und geprüft', async () => {
  const t = [p1, p2, p3].map((p) => p.token);
  t[2] = (await login('Spieler Drei')).data.token;
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 100 }, t[0]);
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 105 }, t[1]);
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 110 }, t[2]);
  // unmöglich schnell im Vergleich zum Feld
  const cheat = await reg('Raketenmann');
  const r = await call('/api/score', { track: 'snowpark', mode: 'race', time: 30 }, cheat.token);
  assert.equal(r.status, 200);
  assert.equal(r.data.held, true);
  assert.ok(!(await call('/api/board?track=snowpark&mode=race')).data.entries.some((e) => e.nick === 'Raketenmann'), 'nicht in der Bestenliste');
  // unmögliches Tempo
  const r2 = await call('/api/score', { track: 'adlerkamm', mode: 'tricks', score: 500, time: 90, topSpeed: 120 }, cheat.token);
  assert.equal(r2.data.held, true);
  const flags = await call('/api/mod/flags', undefined, modA.token);
  const mine = flags.data.filter((f) => f.nick === 'Raketenmann');
  assert.equal(mine.length, 2);
  assert.ok(mine.every((f) => f.kind === 'auto' && f.reason));
  const ov = await call('/api/mod/overview', undefined, modA.token);
  assert.ok(ov.data.flagsOpen >= 2);
  // freigeben → steht in der Liste; verwerfen → nicht
  const race = mine.find((f) => f.board === 'snowpark:race');
  assert.equal((await call('/api/mod/flag', { id: race.id, action: 'approve' }, modA.token)).status, 200);
  assert.equal((await call('/api/board?track=snowpark&mode=race')).data.entries[0].nick, 'Raketenmann');
  const tr = mine.find((f) => f.board === 'adlerkamm:tricks');
  assert.equal((await call('/api/mod/flag', { id: tr.id, action: 'reject' }, modA.token)).status, 200);
  assert.equal((await call('/api/mod/flag', { id: tr.id, action: 'reject' }, modA.token)).status, 400, 'schon erledigt');
  assert.equal((await call('/api/board?track=adlerkamm&mode=tricks')).data.total, 0);
  const pl = await call(`/api/mod/player?id=${cheat.id}`, undefined, modA.token);
  assert.equal(pl.data.runs, 2);
});

test('Melden und Einträge entfernen (mit Grund)', async () => {
  const rep = await call('/api/report', { track: 'snowpark', mode: 'race', nick: 'Raketenmann', reason: 'Zu schnell' }, p1.token);
  assert.equal(rep.status, 200);
  assert.equal((await call('/api/report', { track: 'snowpark', mode: 'race', nick: 'Raketenmann' }, p1.token)).data.duplicate, true);
  assert.equal((await call('/api/report', { track: 'snowpark', mode: 'race', nick: 'Spieler Eins' }, p1.token)).status, 400, 'nicht sich selbst');
  assert.equal((await call('/api/report', { track: 'snowpark', mode: 'race', nick: 'Raketenmann' })).status, 401);
  const f = (await call('/api/mod/flags', undefined, owner.token)).data.find((x) => x.kind === 'report');
  assert.equal(f.reporter, 'Spieler Eins');
  assert.equal((await call('/api/mod/flag', { id: f.id, action: 'remove' }, modA.token)).status, 200);
  assert.ok(!(await call('/api/board?track=snowpark&mode=race')).data.entries.some((e) => e.nick === 'Raketenmann'));
  // einzelnen Eintrag direkt entfernen: Grund ist Pflicht
  assert.equal((await call('/api/mod/score-remove', { id: p2.id, board: 'snowpark:race' }, modA.token)).status, 400);
  assert.equal((await call('/api/mod/score-remove', { id: p2.id, board: 'snowpark:race', reason: 'Bug ausgenutzt' }, modA.token)).status, 200);
  assert.ok(!(await call('/api/board?track=snowpark&mode=race')).data.entries.some((e) => e.nick === 'Spieler Zwei'));
  // alle Einträge
  const r = await call('/api/mod/score-remove', { id: p1.id, all: true, reason: 'Reset' }, owner.token);
  assert.ok(r.data.removed >= 1);
  // Meldungen gesammelt leeren
  await call('/api/score', { track: 'snowpark', mode: 'race', time: 99 }, p1.token);
  await call('/api/report', { track: 'snowpark', mode: 'race', nick: 'Spieler Eins' }, p2.token);
  assert.ok((await call('/api/mod/flags-clear', {}, modA.token)).data.cleared >= 1);
  assert.equal((await call('/api/mod/flags', undefined, modA.token)).data.filter((x) => x.kind === 'report').length, 0);
});

test('Namen zurücksetzen und Protokoll mit Filtern', async () => {
  const bad = await reg('Doofname');
  const r = await call('/api/mod/rename', { id: bad.id }, modA.token);
  assert.equal(r.status, 200);
  assert.match(r.data.nick, /^Fahrer \d{4}$/);
  assert.equal((await call('/api/me', undefined, bad.token)).data.nick, r.data.nick);
  const st = await call('/api/status', undefined, bad.token);
  assert.equal(st.data.me.notices[0].kind ?? 'rename', 'rename');
  const log = await call('/api/mod/audit?actor=Moderatorin&action=ban', undefined, owner.token);
  assert.ok(log.data.list.length >= 1 && log.data.list.every((e) => e.actor === 'Moderatorin' && e.action.startsWith('ban')));
  assert.ok(log.data.actors.includes(config.ownerNick));
  const ren = await call('/api/mod/audit?action=rename', undefined, modA.token);
  assert.equal(ren.data.list[0].detail.from, 'Doofname');
  const tgt = await call(`/api/mod/audit?target=${encodeURIComponent('Spieler Drei')}`, undefined, modA.token);
  assert.ok(tgt.data.list.length >= 3);
});

test('Admin-Fahrten (Werkzeuge aus dem Y-Menü) werden nie gewertet – auch nicht vom Owner', async () => {
  for (const tok of [p1.token, owner.token]) {
    const r = await call('/api/score', { track: 'snowpark', mode: 'race', time: 90, cheated: true }, tok);
    assert.equal(r.status, 400);
  }
  const b = await call('/api/board?track=snowpark&mode=race');
  assert.ok(!b.data.list?.some((e) => e.time === 90));
  // Mods sehen die Server-Seite (Durchsage/Wartung) nicht in ihren Rechten
  const me = await call('/api/mod/me', undefined, modA.token);
  assert.ok(!me.data.perms.includes('maintenance'));
});
