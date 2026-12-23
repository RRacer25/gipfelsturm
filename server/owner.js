// Owner-Panel: nur für das Owner-Konto (siehe config.ownerNick). Jede Aktion wird protokolliert.
import { q, tx } from './db.js';
import { config } from './config.js';
import { HttpError, bad, notFound, now } from './util.js';
import { isOwner, hashPassword, revokeAllSessions, removeAccount } from './auth.js';

export function assertOwner(acc) {
  // Für alle anderen sieht es aus, als gäbe es diese Adressen nicht
  if (!isOwner(acc)) throw new HttpError(404, 'Unbekannter Endpunkt.');
}

function audit(actor, action, target, detail) {
  q('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)').run(now(), actor.nick, action, target ?? null, detail ? JSON.stringify(detail) : null);
}

function getAcc(id) {
  const a = q('SELECT * FROM accounts WHERE id = ?').get(Number(id));
  if (!a) throw notFound('Spieler nicht gefunden.');
  return a;
}
const protect = (a, what) => { if (a.nick === config.ownerNick) throw bad(`Das Owner-Konto kann nicht ${what} werden.`); };

function saveOf(id) {
  const r = q('SELECT data, rev FROM saves WHERE account_id = ?').get(id);
  let data = {};
  try { data = r ? JSON.parse(r.data) || {} : {}; } catch { /* leer */ }
  return { data, rev: r ? r.rev : 0 };
}
const starsOf = (d) => Object.values(d.stars || {}).reduce((n, l) => n + (Array.isArray(l) ? l.filter(Boolean).length : 0), 0);

export function overview() {
  const t = now(), day = 86400000;
  const n = (sql, ...a) => Number(q(sql).get(...a).n);
  return {
    accounts: n('SELECT COUNT(*) AS n FROM accounts'),
    newToday: n('SELECT COUNT(*) AS n FROM accounts WHERE created_at > ?', t - day),
    newWeek: n('SELECT COUNT(*) AS n FROM accounts WHERE created_at > ?', t - 7 * day),
    activeToday: n('SELECT COUNT(*) AS n FROM accounts WHERE last_login > ?', t - day),
    activeWeek: n('SELECT COUNT(*) AS n FROM accounts WHERE last_login > ?', t - 7 * day),
    banned: n('SELECT COUNT(*) AS n FROM accounts WHERE banned = 1'),
    scores: n('SELECT COUNT(*) AS n FROM scores'),
    newest: q('SELECT id, nick, created_at FROM accounts ORDER BY id DESC LIMIT 5').all(),
  };
}

export function players(search, page) {
  const p = Math.max(0, Math.floor(Number(page) || 0));
  const s = String(search || '').trim().toLocaleLowerCase('de-DE');
  const rows = s
    ? q('SELECT a.id, a.nick, a.created_at, a.last_login, a.banned, a.role, a.verified, s.data FROM accounts a LEFT JOIN saves s ON s.account_id = a.id WHERE a.nick_key LIKE ? ORDER BY a.nick_key LIMIT 51 OFFSET ?').all(`%${s.replace(/[%_]/g, '')}%`, p * 50)
    : q('SELECT a.id, a.nick, a.created_at, a.last_login, a.banned, a.role, a.verified, s.data FROM accounts a LEFT JOIN saves s ON s.account_id = a.id ORDER BY a.last_login DESC LIMIT 51 OFFSET ?').all(p * 50);
  const list = rows.slice(0, 50).map((r) => {
    let d = {};
    try { d = r.data ? JSON.parse(r.data) || {} : {}; } catch { /* leer */ }
    return { id: r.id, nick: r.nick, createdAt: r.created_at, lastLogin: r.last_login, banned: !!r.banned, coins: d.coins || 0, stars: starsOf(d), owner: r.nick === config.ownerNick, mod: r.role === 'mod', verified: !!r.verified };
  });
  return { list, more: rows.length > 50, page: p };
}

export function player(id) {
  const a = getAcc(id);
  const { data } = saveOf(a.id);
  const scores = q('SELECT board, time, score, dist, escaped, medal, created_at FROM scores WHERE account_id = ? ORDER BY board').all(a.id);
  const sessions = Number(q('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ? AND revoked = 0 AND expires_at > ?').get(a.id, now()).n);
  return {
    id: a.id, nick: a.nick, createdAt: a.created_at, lastLogin: a.last_login, banned: !!a.banned, banReason: a.ban_reason, owner: a.nick === config.ownerNick,
    mod: a.role === 'mod', verified: !!a.verified,
    coins: data.coins || 0, stars: starsOf(data), medals: data.medals || {}, owned: Object.keys(data.owned || {}).length, sessions,
    scores: scores.map((s) => ({ board: s.board, time: s.time, score: s.score, dist: s.dist, escaped: !!s.escaped, medal: s.medal, date: s.created_at })),
  };
}

// Münzen geben/abziehen/setzen. _ownerAt sorgt dafür, dass das Spiel den neuen Wert übernimmt.
export function coins(actor, id, op, amount) {
  const a = getAcc(id);
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n) || Math.abs(n) > 10_000_000) throw bad('Ungültige Anzahl.');
  if (!['add', 'set'].includes(op)) throw bad('Ungültige Aktion.');
  return tx(() => {
    const { data, rev } = saveOf(a.id);
    const before = data.coins || 0;
    data.coins = Math.max(0, op === 'set' ? n : before + n);
    data._ownerAt = now();
    q('INSERT INTO saves (account_id, data, rev, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, rev = excluded.rev, updated_at = excluded.updated_at')
      .run(a.id, JSON.stringify(data), rev + 1, now());
    audit(actor, op === 'set' ? 'coins.set' : 'coins.add', a.nick, { before, after: data.coins });
    return { coins: data.coins };
  });
}

export function resetPassword(actor, id, password) {
  const a = getAcc(id);
  if (a.nick === config.ownerNick && actor.id !== a.id) throw bad('Nicht erlaubt.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw bad('Passwort: mindestens 8 Zeichen.');
  q('UPDATE accounts SET pass_hash = ? WHERE id = ?').run(hashPassword(password), a.id);
  revokeAllSessions(a.id);
  audit(actor, 'password.reset', a.nick);
  return { ok: true };
}

export function ban(actor, id, on, reason) {
  const a = getAcc(id);
  protect(a, 'gesperrt');
  const why = on ? String(reason || '').trim().slice(0, 120) || null : null;
  q('UPDATE accounts SET banned = ?, ban_reason = ?, ban_until = NULL WHERE id = ?').run(on ? 1 : 0, why, a.id);
  if (on) revokeAllSessions(a.id);
  audit(actor, on ? 'ban' : 'unban', a.nick, why ? { reason: why } : null);
  return { ok: true };
}

export function deleteScore(actor, id, board) {
  const a = getAcc(id);
  const r = q('DELETE FROM scores WHERE account_id = ? AND board = ?').run(a.id, String(board || ''));
  if (!r.changes) throw notFound('Eintrag nicht gefunden.');
  audit(actor, 'score.delete', a.nick, { board });
  return { ok: true };
}

export function deleteAccount(actor, id, confirm) {
  const a = getAcc(id);
  protect(a, 'gelöscht');
  if (confirm !== a.nick) throw bad('Zur Bestätigung den Namen genau eingeben.');
  removeAccount(a.id);
  audit(actor, 'account.delete', a.nick);
  return { ok: true };
}

// Moderator-Rang: Rechte siehe server/moderation.js (PERMS)
export function setRole(actor, id, role) {
  const a = getAcc(id);
  protect(a, 'herabgestuft');
  if (!['mod', 'player'].includes(role)) throw bad('Unbekannter Rang.');
  q('UPDATE accounts SET role = ? WHERE id = ?').run(role, a.id);
  audit(actor, role === 'mod' ? 'role.mod' : 'role.player', a.nick);
  return { ok: true };
}

// Blauer Haken hinter dem Namen
export function setVerified(actor, id, on) {
  const a = getAcc(id);
  q('UPDATE accounts SET verified = ? WHERE id = ?').run(on ? 1 : 0, a.id);
  audit(actor, on ? 'verify' : 'unverify', a.nick);
  return { ok: true };
}

export function auditLog() {
  return q('SELECT at, actor, action, target, detail FROM audit ORDER BY id DESC LIMIT 100').all()
    .map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
}

// Bergrettungs-Schlitten: Freigabe kommt nur vom Server (assertOwner in der Route), Aufruf wird protokolliert
export function callRescue(actor) {
  // Freigabe wird bei jedem Spielstart geprüft – ins Protokoll höchstens alle 6 Stunden, damit es lesbar bleibt
  const lastCall = q("SELECT at FROM audit WHERE action = 'rescue.call' AND actor = ? ORDER BY id DESC LIMIT 1").get(actor.nick);
  if (!lastCall || Date.now() - lastCall.at > 6 * 3600_000) audit(actor, 'rescue.call', null);
  return { ok: true, owner: true, vehicle: 'rescue', plate: 'OWNER-1' };
}
