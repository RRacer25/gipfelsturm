// Cloudflare-Version: dieselbe Moderations-API läuft im Durable Object ("Accounts", worker/index.js).
// Hier wird der Worker mit einem nachgebauten ctx.storage.sql (node:sqlite) betrieben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// 'cloudflare:workers' gibt es nur bei Cloudflare – für den Test reicht eine leere Basisklasse
const stub = `data:text/javascript,${encodeURIComponent('export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }')}`;
const hooks = `export async function resolve(s, c, n) { return s === 'cloudflare:workers' ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : n(s, c); }`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);
const { Accounts } = await import('../worker/index.js');
const { hashPassword } = await import('../server/auth.js');

const db = new DatabaseSync(':memory:');
const sql = {
  exec(text, ...a) {
    const st = db.prepare(text);
    let rows;
    try { rows = st.all(...a); } catch (e) { if (!/does not return data/.test(e.message)) throw e; st.run(...a); rows = []; }
    return { toArray: () => rows, one: () => rows[0] };
  },
};
const storage = { sql, transactionSync(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
const obj = new Accounts({ storage }, { OWNER_NICK: 'WorkerChef' });
const call = async (p, b, t) => {
  const r = await obj.fetch(new Request(`http://worker${p}`, { method: b === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }));
  return { status: r.status, data: await r.json() };
};

test('Worker: Moderationsrechte, Verwarnung, Wartung, Prüfliste und Zeitsperre', async () => {
  db.prepare('INSERT INTO accounts (nick, nick_norm, nick_key, pass_hash, created_at, last_login) VALUES (?, ?, ?, ?, 1, 1)').run('WorkerChef', 'WorkerChef', 'workerchef', hashPassword('passwort123'));
  const o = (await call('/api/login', { nick: 'WorkerChef', password: 'passwort123' })).data;
  assert.ok(o.profile.owner);
  const p = (await call('/api/register', { nick: 'Spieler1', password: 'passwort123' })).data;
  const m = (await call('/api/register', { nick: 'Modi', password: 'passwort123' })).data;
  assert.equal((await call('/api/mod/overview', undefined, p.token)).status, 404);
  assert.equal((await call('/api/mod/role', { id: m.profile.id, role: 'mod' }, p.token)).status, 404);
  assert.equal((await call('/api/mod/role', { id: m.profile.id, role: 'mod' }, o.token)).status, 200);
  assert.equal((await call('/api/mod/broadcast', { text: 'x' }, m.token)).status, 403);
  assert.equal((await call('/api/mod/ban', { id: p.profile.id, minutes: 0 }, m.token)).status, 403);
  assert.equal((await call('/api/mod/warn', { id: p.profile.id, message: 'Hallo' }, m.token)).status, 200);
  assert.equal((await call('/api/status', undefined, p.token)).data.me.notices.length, 1);
  assert.equal((await call('/api/mod/broadcast', { text: 'Event!', minutes: 60 }, o.token)).status, 200);
  assert.equal((await call('/api/status')).data.broadcast.text, 'Event!');
  assert.equal((await call('/api/mod/maintenance', { on: true }, o.token)).status, 200);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 60, score: 1 }, p.token)).status, 503);
  await call('/api/mod/maintenance', { on: false }, o.token);
  assert.equal((await call('/api/score', { track: 'adlerkamm', mode: 'race', time: 60, score: 1, topSpeed: 99 }, p.token)).data.held, true);
  assert.equal((await call('/api/mod/flags', undefined, m.token)).data.length, 1);
  assert.equal((await call('/api/mod/ban', { id: p.profile.id, minutes: 60, reason: 'Test' }, m.token)).status, 200);
  assert.equal((await call('/api/login', { nick: 'Spieler1', password: 'passwort123' })).status, 403);
  db.prepare('UPDATE accounts SET ban_until = 1 WHERE id = ?').run(p.profile.id);
  assert.equal((await call('/api/login', { nick: 'Spieler1', password: 'passwort123' })).status, 200);
  assert.ok((await call('/api/mod/audit', undefined, m.token)).data.list.length > 3);
});
