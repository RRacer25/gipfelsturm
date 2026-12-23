// Moderation: Rechte (Owner > Moderator > Spieler), Verwarnungen, Sperren mit Ablauf, Stummschalten,
// Namen zurücksetzen, Bestenlisten-Einträge entfernen, gemeldete/verdächtige Fahrten prüfen,
// Durchsagen, Wartungsmodus und Protokoll. Jede Aktion prüft die Rechte HIER auf dem Server –
// die Oberfläche blendet Knöpfe nur zusätzlich aus.
import { q, tx, onSchema } from './db.js';
import { config } from './config.js';
import { HttpError, bad, notFound, now, normalizeNick } from './util.js';
import { isOwner, revokeAllSessions } from './auth.js';

const MIN = 60_000, DAY = 86_400_000;
// Moderatoren dürfen höchstens so lange sperren; dauerhaft sperren darf nur der Owner
export const MOD_MAX_BAN_MIN = 7 * 24 * 60;

// ---------- Datenbank ----------
onSchema((d) => {
  const has = (sql) => { try { d.prepare(sql).all(); return true; } catch { return false; } };
  if (!has('SELECT ban_until FROM accounts LIMIT 1')) d.exec('ALTER TABLE accounts ADD COLUMN ban_until INTEGER');
  if (!has('SELECT muted_until, mute_reason FROM accounts LIMIT 1')) {
    d.exec('ALTER TABLE accounts ADD COLUMN muted_until INTEGER');
    d.exec('ALTER TABLE accounts ADD COLUMN mute_reason TEXT');
  }
  if (!has('SELECT runs, last_run FROM accounts LIMIT 1')) {
    d.exec('ALTER TABLE accounts ADD COLUMN runs INTEGER NOT NULL DEFAULT 0');
    d.exec('ALTER TABLE accounts ADD COLUMN last_run INTEGER');
  }
  d.exec(`CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, at INTEGER NOT NULL,
    actor TEXT, kind TEXT NOT NULL DEFAULT 'warn', message TEXT NOT NULL, seen_at INTEGER)`);
  d.exec('CREATE INDEX IF NOT EXISTS idx_notices_acc ON notices(account_id)');
  d.exec(`CREATE TABLE IF NOT EXISTS flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, account_id INTEGER NOT NULL, board TEXT NOT NULL,
    time REAL, score INTEGER, dist REAL, escaped INTEGER, medal TEXT, top_speed REAL, reason TEXT,
    reporter_id INTEGER, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open',
    reviewed_by TEXT, reviewed_at INTEGER)`);
  d.exec('CREATE INDEX IF NOT EXISTS idx_flags_status ON flags(status)');
  d.exec('CREATE INDEX IF NOT EXISTS idx_flags_acc ON flags(account_id)');
  d.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)');
});

// ---------- Rechte ----------
export const isMod = (acc) => !!acc && !acc.banned && acc.role === 'mod';
export const levelOf = (acc) => (isOwner(acc) ? 2 : isMod(acc) ? 1 : 0);
const targetLevel = (a) => (a.nick === config.ownerNick ? 2 : a.role === 'mod' ? 1 : 0);

// Wer darf was? 'mod' = Moderatoren und Owner, 'owner' = nur der Owner
export const PERMS = {
  view: 'mod', warn: 'mod', ban: 'mod', banPerm: 'owner', unban: 'mod', mute: 'mod', rename: 'mod',
  scores: 'mod', flags: 'mod', audit: 'mod', role: 'owner', broadcast: 'owner', maintenance: 'owner',
};
export function permsOf(acc) {
  const lv = levelOf(acc);
  return Object.keys(PERMS).filter((k) => lv >= (PERMS[k] === 'owner' ? 2 : 1));
}
// Für alle anderen sieht es aus, als gäbe es die Moderations-Adressen nicht
export function assertStaff(acc) {
  if (!levelOf(acc)) throw new HttpError(404, 'Unbekannter Endpunkt.');
}
export function assertPerm(acc, perm) {
  assertStaff(acc);
  const need = PERMS[perm] === 'owner' ? 2 : 1;
  if (levelOf(acc) < need) throw new HttpError(403, 'Das darf nur der Owner.');
}
// Moderatoren dürfen nur normale Spieler bearbeiten, niemand den Owner
function assertTarget(actor, a) {
  if (a.nick === config.ownerNick) throw new HttpError(403, 'Das Owner-Konto kann nicht bearbeitet werden.');
  if (levelOf(actor) < 2 && targetLevel(a) >= 1) throw new HttpError(403, 'Moderatoren können nur normale Spieler bearbeiten.');
}

// ---------- Hilfen ----------
export function audit(actor, action, target, detail) {
  q('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)').run(now(), actor?.nick || 'System', action, target ?? null, detail ? JSON.stringify(detail) : null);
}
function getAcc(id) {
  const a = q('SELECT * FROM accounts WHERE id = ?').get(Number(id));
  if (!a) throw notFound('Spieler nicht gefunden.');
  return a;
}
const text = (v, max, what) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (what && !t) throw bad(`${what} fehlt.`);
  return t;
};
function kvGet(key) {
  const r = q('SELECT value FROM kv WHERE key = ?').get(key);
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}
function kvSet(key, val) {
  if (val == null) q('DELETE FROM kv WHERE key = ?').run(key);
  else q('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(val));
}

// Bei jeder Anfrage: abgelaufene Sperren/Stummschaltungen aufheben (Abfrage ohne Treffer schreibt nichts)
export function housekeeping() {
  const t = now();
  q('UPDATE accounts SET banned = 0, ban_reason = NULL, ban_until = NULL WHERE banned = 1 AND ban_until IS NOT NULL AND ban_until <= ?').run(t);
  q('UPDATE accounts SET muted_until = NULL, mute_reason = NULL WHERE muted_until IS NOT NULL AND muted_until <= ?').run(t);
}

// ---------- Öffentlich: Status (Durchsage, Wartung, eigene Verwarnungen) ----------
export function maintenance() {
  const m = kvGet('maintenance');
  return m?.on ? { on: true, text: m.text || 'Wartungsarbeiten: Online-Bestenlisten sind kurz pausiert.', since: m.since } : null;
}
export function broadcast() {
  const b = kvGet('broadcast');
  if (!b || (b.until && b.until <= now())) return null;
  return b;
}
export function status(acc) {
  const out = { maintenance: maintenance(), broadcast: broadcast(), at: now() };
  if (acc) {
    out.me = {
      nick: acc.nick,
      role: isOwner(acc) ? 'owner' : acc.role === 'mod' ? 'mod' : 'player',
      muted: acc.muted_until && acc.muted_until > now() ? { until: acc.muted_until, reason: acc.mute_reason || null } : null,
      notices: q('SELECT id, at, kind, message FROM notices WHERE account_id = ? AND seen_at IS NULL ORDER BY id').all(acc.id),
    };
  }
  return out;
}
export function ackNotices(acc, ids) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite).slice(0, 50);
  for (const id of list) q('UPDATE notices SET seen_at = ? WHERE id = ? AND account_id = ? AND seen_at IS NULL').run(now(), id, acc.id);
  return { ok: true };
}
// Für einen späteren Chat / Online-Modus
export const isMuted = (acc) => !!acc?.muted_until && acc.muted_until > now();

// ---------- Fahrten: Wartung, Verdachtsprüfung, Meldungen ----------
export function assertSubmitsOpen() {
  if (maintenance()) throw new HttpError(503, 'Wartungsmodus: Online-Bestenlisten sind gerade pausiert.');
}
export const MAX_SPEED = 65; // m/s (234 km/h) – deutlich über dem, was das Spiel erlaubt

// Unmögliche Werte? Liefert einen Grund oder null. Vergleich mit den bisherigen Spitzenwerten der Liste.
export function suspicion(board, mode, e, topSpeed) {
  if (Number.isFinite(topSpeed) && topSpeed > MAX_SPEED) return `Unmögliches Tempo (${Math.round(topSpeed * 3.6)} km/h)`;
  const top = (sql) => q(sql).all(board);
  const VIS = 'board = ? AND account_id IN (SELECT id FROM accounts WHERE banned = 0)';
  if (mode === 'race') {
    const r = top(`SELECT time FROM scores WHERE ${VIS} ORDER BY time ASC LIMIT 3`);
    if (r.length >= 3 && e.time < r[0].time * 0.6) return `Unmöglich schnelle Zeit (${e.time.toFixed(1)} s, Bestzeit ${r[0].time.toFixed(1)} s)`;
  } else if (mode === 'tricks') {
    if (e.score > 2_000_000) return 'Unmöglich viele Trickpunkte';
    const r = top(`SELECT score FROM scores WHERE ${VIS} ORDER BY score DESC LIMIT 3`);
    if (r.length >= 3 && e.score > Math.max(50_000, r[0].score * 3)) return `Trickpunkte weit über dem Rekord (${e.score} statt ${r[0].score})`;
  } else if (mode === 'avalanche' && e.escaped) {
    const r = top(`SELECT time FROM scores WHERE ${VIS} AND escaped = 1 ORDER BY time ASC LIMIT 3`);
    if (r.length >= 3 && e.time < r[0].time * 0.6) return `Unmöglich schnelle Flucht (${e.time.toFixed(1)} s)`;
  }
  return null;
}
export function countRun(acc) {
  q('UPDATE accounts SET runs = runs + 1, last_run = ? WHERE id = ?').run(now(), acc.id);
}
// Verdächtige Fahrt zurückhalten: kommt erst nach Freigabe in die Bestenliste
export function holdRun(acc, board, e, topSpeed, reason) {
  q('INSERT INTO flags (kind, account_id, board, time, score, dist, escaped, medal, top_speed, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('auto', acc.id, board, e.time, e.score, e.dist, e.escaped, e.medal, Number.isFinite(topSpeed) ? topSpeed : null, reason, now());
  audit(null, 'flag.auto', acc.nick, { board, reason });
}

// Spieler melden einen Eintrag der Bestenliste
export function report(acc, board, nick, reason) {
  const t = q('SELECT a.id, a.nick, s.time, s.score, s.dist, s.escaped, s.medal FROM scores s JOIN accounts a ON a.id = s.account_id WHERE s.board = ? AND a.nick = ?').get(board, String(nick || ''));
  if (!t) throw notFound('Eintrag nicht gefunden.');
  if (t.id === acc.id) throw bad('Eigene Einträge kann man nicht melden.');
  const dup = q("SELECT 1 AS x FROM flags WHERE kind = 'report' AND account_id = ? AND board = ? AND reporter_id = ? AND status = 'open'").get(t.id, board, acc.id);
  if (dup) return { ok: true, duplicate: true };
  const open = Number(q("SELECT COUNT(*) AS n FROM flags WHERE kind = 'report' AND reporter_id = ? AND created_at > ?").get(acc.id, now() - DAY).n);
  if (open >= 20) throw new HttpError(429, 'Zu viele Meldungen heute.');
  q('INSERT INTO flags (kind, account_id, board, time, score, dist, escaped, medal, reason, reporter_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('report', t.id, board, t.time, t.score, t.dist, t.escaped, t.medal, text(reason, 120) || 'Gemeldet', acc.id, now());
  return { ok: true };
}

// ---------- Übersicht und Spieler ----------
export function overview() {
  const t = now();
  const n = (sql, ...a) => Number(q(sql).get(...a).n);
  return {
    accounts: n('SELECT COUNT(*) AS n FROM accounts'),
    newToday: n('SELECT COUNT(*) AS n FROM accounts WHERE created_at > ?', t - DAY),
    activeToday: n('SELECT COUNT(*) AS n FROM accounts WHERE last_login > ?', t - DAY),
    activeWeek: n('SELECT COUNT(*) AS n FROM accounts WHERE last_login > ?', t - 7 * DAY),
    banned: n('SELECT COUNT(*) AS n FROM accounts WHERE banned = 1'),
    muted: n('SELECT COUNT(*) AS n FROM accounts WHERE muted_until > ?', t),
    mods: n("SELECT COUNT(*) AS n FROM accounts WHERE role = 'mod'"),
    scores: n('SELECT COUNT(*) AS n FROM scores'),
    flagsOpen: n("SELECT COUNT(*) AS n FROM flags WHERE status = 'open'"),
    runsToday: n('SELECT COUNT(*) AS n FROM accounts WHERE last_run > ?', t - DAY),
    maintenance: maintenance(),
    broadcast: broadcast(),
    recent: q('SELECT at, actor, action, target FROM audit ORDER BY id DESC LIMIT 6').all(),
  };
}

const FILTERS = {
  all: '1 = 1',
  banned: 'a.banned = 1',
  muted: 'a.muted_until > :t',
  mods: "a.role = 'mod'",
  flagged: "a.id IN (SELECT account_id FROM flags WHERE status = 'open')",
  new: 'a.created_at > :d',
};
export function players(search, filter, page) {
  const p = Math.max(0, Math.floor(Number(page) || 0));
  const s = normalizeNick(search || '').replace(/[%_]/g, '');
  const where = (FILTERS[filter] || FILTERS.all).replace(':t', String(now())).replace(':d', String(now() - DAY));
  const rows = q(`SELECT a.id, a.nick, a.created_at, a.last_login, a.banned, a.ban_until, a.muted_until, a.role, a.verified, a.runs,
      (SELECT COUNT(*) FROM flags f WHERE f.account_id = a.id AND f.status = 'open') AS flags
    FROM accounts a WHERE a.nick_key LIKE ? AND ${where} ORDER BY ${s ? 'a.nick_key' : 'a.last_login DESC'} LIMIT 51 OFFSET ?`).all(`%${s}%`, p * 50);
  const t = now();
  const list = rows.slice(0, 50).map((r) => ({
    id: r.id, nick: r.nick, createdAt: r.created_at, lastLogin: r.last_login, banned: !!r.banned, banUntil: r.ban_until || null,
    muted: !!(r.muted_until && r.muted_until > t), role: r.nick === config.ownerNick ? 'owner' : r.role === 'mod' ? 'mod' : 'player',
    verified: !!r.verified, runs: r.runs || 0, flags: Number(r.flags) || 0,
  }));
  return { list, more: rows.length > 50, page: p };
}

export function player(actor, id) {
  const a = getAcc(id);
  const r = q('SELECT data FROM saves WHERE account_id = ?').get(a.id);
  let d = {};
  try { d = r ? JSON.parse(r.data) || {} : {}; } catch { /* leer */ }
  const t = now();
  const own = levelOf(actor) >= 2;
  return {
    id: a.id, nick: a.nick, createdAt: a.created_at, lastLogin: a.last_login, ageDays: Math.floor((t - a.created_at) / DAY),
    role: targetLevel(a) === 2 ? 'owner' : a.role === 'mod' ? 'mod' : 'player', verified: !!a.verified,
    banned: !!a.banned, banReason: a.ban_reason || null, banUntil: a.ban_until || null,
    muted: a.muted_until && a.muted_until > t ? { until: a.muted_until, reason: a.mute_reason || null } : null,
    runs: a.runs || 0, lastRun: a.last_run || null,
    coins: d.coins || 0,
    stars: Object.values(d.stars || {}).reduce((n, l) => n + (Array.isArray(l) ? l.filter(Boolean).length : 0), 0),
    medals: Object.keys(d.medals || {}).length, owned: Object.keys(d.owned || {}).length,
    sessions: Number(q('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ? AND revoked = 0 AND expires_at > ?').get(a.id, t).n),
    scores: q('SELECT board, time, score, dist, escaped, medal, created_at AS date FROM scores WHERE account_id = ? ORDER BY board').all(a.id).map((s) => ({ ...s, escaped: !!s.escaped })),
    flags: q('SELECT id, kind, board, time, score, reason, status, created_at AS date FROM flags WHERE account_id = ? ORDER BY id DESC LIMIT 20').all(a.id),
    notices: q('SELECT id, at, actor, message, seen_at AS seenAt FROM notices WHERE account_id = ? ORDER BY id DESC LIMIT 20').all(a.id),
    history: q('SELECT at, actor, action, detail FROM audit WHERE target = ? ORDER BY id DESC LIMIT 25').all(a.nick).map((h) => ({ ...h, detail: h.detail ? JSON.parse(h.detail) : null })),
    canEdit: targetLevel(a) === 0 || (own && targetLevel(a) === 1),
  };
}

// ---------- Aktionen ----------
export function warn(actor, id, message) {
  const a = getAcc(id);
  assertTarget(actor, a);
  const m = text(message, 300, 'Nachricht');
  q('INSERT INTO notices (account_id, at, actor, kind, message) VALUES (?, ?, ?, ?, ?)').run(a.id, now(), actor.nick, 'warn', m);
  audit(actor, 'warn', a.nick, { message: m });
  return { ok: true };
}

// minutes: Dauer in Minuten; 0/leer = dauerhaft (nur Owner)
export function ban(actor, id, minutes, reason) {
  const a = getAcc(id);
  assertTarget(actor, a);
  const min = Math.round(Number(minutes) || 0);
  if (min < 0 || min > 3650 * 24 * 60) throw bad('Ungültige Dauer.');
  if (!min) assertPerm(actor, 'banPerm');
  if (min > MOD_MAX_BAN_MIN && levelOf(actor) < 2) throw new HttpError(403, 'Moderatoren können höchstens 7 Tage sperren.');
  const why = text(reason, 120) || null;
  const until = min ? now() + min * MIN : null;
  tx(() => {
    q('UPDATE accounts SET banned = 1, ban_reason = ?, ban_until = ? WHERE id = ?').run(why, until, a.id);
    revokeAllSessions(a.id);
  });
  audit(actor, until ? 'ban.temp' : 'ban', a.nick, { reason: why, minutes: min || null, until });
  return { ok: true, until };
}
export function unban(actor, id) {
  const a = getAcc(id);
  assertTarget(actor, a);
  q('UPDATE accounts SET banned = 0, ban_reason = NULL, ban_until = NULL WHERE id = ?').run(a.id);
  audit(actor, 'unban', a.nick);
  return { ok: true };
}
export function mute(actor, id, minutes, reason) {
  const a = getAcc(id);
  assertTarget(actor, a);
  const min = Math.round(Number(minutes) || 0);
  if (min < 0 || min > 365 * 24 * 60) throw bad('Ungültige Dauer.');
  const why = text(reason, 120) || null;
  if (!min) {
    q('UPDATE accounts SET muted_until = NULL, mute_reason = NULL WHERE id = ?').run(a.id);
    audit(actor, 'unmute', a.nick);
    return { ok: true, until: null };
  }
  const until = now() + min * MIN;
  q('UPDATE accounts SET muted_until = ?, mute_reason = ? WHERE id = ?').run(until, why, a.id);
  audit(actor, 'mute', a.nick, { reason: why, minutes: min, until });
  return { ok: true, until };
}

// Anstößigen Namen durch einen neutralen ersetzen („Fahrer 4821“)
export function rename(actor, id) {
  const a = getAcc(id);
  assertTarget(actor, a);
  let nick = '';
  for (let i = 0; i < 50 && !nick; i++) {
    const c = `Fahrer ${1000 + Math.floor(Math.random() * 9000)}`;
    if (!q('SELECT 1 AS x FROM accounts WHERE nick_norm = ?').get(c)) nick = c;
  }
  if (!nick) throw bad('Kein freier Name gefunden.');
  q('UPDATE accounts SET nick = ?, nick_norm = ?, nick_key = ? WHERE id = ?').run(nick, nick, normalizeNick(nick), a.id);
  q('INSERT INTO notices (account_id, at, actor, kind, message) VALUES (?, ?, ?, ?, ?)')
    .run(a.id, now(), actor.nick, 'rename', `Dein Name wurde von der Moderation zurückgesetzt. Du heißt jetzt „${nick}“. Melde dich ab sofort mit diesem Namen an.`);
  audit(actor, 'rename', nick, { from: a.nick, to: nick });
  return { ok: true, nick };
}

// Einzelnen Eintrag (board) oder alle Einträge (board leer + all) eines Spielers entfernen
export function removeScores(actor, id, board, reason, all = false) {
  const a = getAcc(id);
  assertTarget(actor, a);
  const why = text(reason, 120, 'Grund');
  let r;
  if (all) r = q('DELETE FROM scores WHERE account_id = ?').run(a.id);
  else r = q('DELETE FROM scores WHERE account_id = ? AND board = ?').run(a.id, String(board || ''));
  if (!r.changes) throw notFound('Eintrag nicht gefunden.');
  q("UPDATE flags SET status = 'removed', reviewed_by = ?, reviewed_at = ? WHERE account_id = ? AND status = 'open' AND kind = 'report'" + (all ? '' : ' AND board = ?'))
    .run(actor.nick, now(), a.id, ...(all ? [] : [String(board)]));
  audit(actor, all ? 'score.clear' : 'score.remove', a.nick, { board: all ? null : board, reason: why, count: Number(r.changes) });
  return { ok: true, removed: Number(r.changes) };
}

// ---------- Prüfliste: zurückgehaltene und gemeldete Fahrten ----------
export function flagList(status = 'open') {
  const st = ['open', 'ok', 'removed', 'rejected', 'approved'].includes(status) ? status : 'open';
  return q(`SELECT f.*, a.nick, r.nick AS reporter FROM flags f JOIN accounts a ON a.id = f.account_id LEFT JOIN accounts r ON r.id = f.reporter_id
    WHERE f.status = ? ORDER BY f.id DESC LIMIT 100`).all(st)
    .map((f) => ({ id: f.id, kind: f.kind, nick: f.nick, accountId: f.account_id, board: f.board, time: f.time, score: f.score, dist: f.dist, escaped: !!f.escaped, topSpeed: f.top_speed, reason: f.reason, reporter: f.reporter || null, date: f.created_at, status: f.status, reviewedBy: f.reviewed_by }));
}

// action: approve (zurückgehaltene Fahrt freigeben) | reject (verwerfen) | dismiss (Meldung unbegründet) | remove (gemeldeten Eintrag löschen)
export function resolveFlag(actor, id, action, insertScore) {
  const f = q('SELECT * FROM flags WHERE id = ?').get(Number(id));
  if (!f) throw notFound('Eintrag nicht gefunden.');
  if (f.status !== 'open') throw bad('Schon erledigt.');
  const a = getAcc(f.account_id);
  if (levelOf(actor) < 2 && targetLevel(a) >= 1) throw new HttpError(403, 'Moderatoren können nur normale Spieler bearbeiten.');
  const set = (st) => q('UPDATE flags SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').run(st, actor.nick, now(), f.id);
  if (f.kind === 'auto') {
    if (action === 'approve') { insertScore(a, f); set('approved'); } else if (action === 'reject') set('rejected');
    else throw bad('Ungültige Aktion.');
  } else if (action === 'dismiss') set('ok');
  else if (action === 'remove') {
    q('DELETE FROM scores WHERE account_id = ? AND board = ?').run(a.id, f.board);
    q("UPDATE flags SET status = 'removed', reviewed_by = ?, reviewed_at = ? WHERE kind = 'report' AND account_id = ? AND board = ? AND status = 'open'").run(actor.nick, now(), a.id, f.board);
  } else throw bad('Ungültige Aktion.');
  audit(actor, `flag.${action}`, a.nick, { board: f.board, reason: f.reason });
  return { ok: true };
}
export function clearReports(actor) {
  const r = q("UPDATE flags SET status = 'ok', reviewed_by = ?, reviewed_at = ? WHERE kind = 'report' AND status = 'open'").run(actor.nick, now());
  audit(actor, 'flag.clear', null, { count: Number(r.changes) });
  return { ok: true, cleared: Number(r.changes) };
}

// ---------- Protokoll mit Filtern ----------
export function auditLog({ actor, action, target, since, limit } = {}) {
  const w = [], a = [];
  if (actor) { w.push('actor = ?'); a.push(String(actor)); }
  if (action) { w.push('(action = ? OR action LIKE ?)'); a.push(String(action), `${String(action).replace(/[%_]/g, '')}.%`); }
  if (target) { w.push('target LIKE ?'); a.push(`%${String(target).replace(/[%_]/g, '')}%`); }
  if (Number(since) > 0) { w.push('at >= ?'); a.push(Number(since)); }
  const n = Math.min(500, Math.max(1, Math.floor(Number(limit) || 150)));
  const rows = q(`SELECT id, at, actor, action, target, detail FROM audit ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ${n}`).all(...a);
  return {
    list: rows.map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })),
    actors: q('SELECT DISTINCT actor FROM audit ORDER BY actor LIMIT 50').all().map((r) => r.actor),
  };
}

// ---------- Owner: Ränge, Durchsage, Wartung ----------
export function setRole(actor, id, role) {
  const a = getAcc(id);
  if (a.nick === config.ownerNick) throw bad('Das Owner-Konto kann nicht herabgestuft werden.');
  if (!['mod', 'player'].includes(role)) throw bad('Unbekannter Rang.');
  q('UPDATE accounts SET role = ? WHERE id = ?').run(role, a.id);
  audit(actor, role === 'mod' ? 'role.mod' : 'role.player', a.nick);
  return { ok: true };
}
export function setBroadcast(actor, b) {
  if (b?.clear) {
    kvSet('broadcast', null);
    audit(actor, 'broadcast.clear');
    return { broadcast: null };
  }
  const msg = text(b?.text, 200, 'Text');
  const min = Math.round(Number(b?.minutes) || 0);
  if (min < 0 || min > 30 * 24 * 60) throw bad('Ungültige Dauer.');
  const level = ['info', 'event', 'warn'].includes(b?.level) ? b.level : 'info';
  const val = { id: now(), text: msg, level, until: min ? now() + min * MIN : null, by: actor.nick };
  kvSet('broadcast', val);
  audit(actor, 'broadcast', null, { text: msg, level, minutes: min || null });
  return { broadcast: val };
}
export function setMaintenance(actor, on, msg) {
  const val = on ? { on: true, text: text(msg, 160) || null, since: now() } : null;
  kvSet('maintenance', val);
  audit(actor, on ? 'maintenance.on' : 'maintenance.off', null, on && val.text ? { text: val.text } : null);
  return { maintenance: maintenance() };
}
