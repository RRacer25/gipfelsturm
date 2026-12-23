// Plattformunabhängiger Kern der API: Node (server/node.js) und Cloudflare (worker/) rufen dispatch() auf.
import { HttpError, bad, notFound, now } from './util.js';
import { config } from './config.js';
import * as auth from './auth.js';
import { q, tx } from './db.js';
import * as owner from './owner.js';
import * as mod from './moderation.js';

const MAX_SAVE = 200_000; // Zeichen; Spielstand ohne Geister ist deutlich kleiner
const MODES = ['race', 'tricks', 'avalanche'];

function parseBody(text) {
  if (!text) return {};
  if (text.length > MAX_SAVE + 10_000) throw bad('Anfrage zu groß.');
  try { return JSON.parse(text); } catch { throw bad('Ungültiges JSON.'); }
}

// Rang: 'owner' | 'mod' | 'player'; verified = blauer Haken
const roleOf = (acc) => (auth.isOwner(acc) ? 'owner' : acc.role === 'mod' ? 'mod' : 'player');
const profile = (acc) => ({ id: acc.id, nick: acc.nick, createdAt: acc.created_at, role: roleOf(acc), verified: !!acc.verified, ...(auth.isOwner(acc) ? { owner: true } : {}) });
const NOT_BANNED = 'account_id NOT IN (SELECT id FROM accounts WHERE banned = 1)';

function loadSave(accountId) {
  const r = q('SELECT data, rev, updated_at FROM saves WHERE account_id = ?').get(accountId);
  if (!r) return { data: null, rev: 0, updatedAt: 0 };
  let data = null;
  try { data = JSON.parse(r.data); } catch { /* defekt: wie leer behandeln */ }
  return { data, rev: r.rev, updatedAt: r.updated_at };
}

function storeSave(accountId, data, baseRev) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw bad('Spielstand fehlt.');
  const text = JSON.stringify(data);
  if (text.length > MAX_SAVE) throw bad('Spielstand zu groß.');
  return tx(() => {
    const cur = loadSave(accountId);
    if (Number(baseRev ?? -1) !== cur.rev) throw new HttpError(409, 'Spielstand wurde auf einem anderen Gerät geändert.', { save: cur });
    const rev = cur.rev + 1;
    const t = now();
    q('INSERT INTO saves (account_id, data, rev, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, rev = excluded.rev, updated_at = excluded.updated_at')
      .run(accountId, text, rev, t);
    return { rev, updatedAt: t };
  });
}

// ---- Online-Bestenliste: pro Konto und Liste nur der beste Eintrag ----
const boardKey = (track, mode) => {
  const t = String(track || '');
  if (!/^[a-z0-9-]{2,32}$/.test(t)) throw bad('Unbekannte Strecke.');
  if (!MODES.includes(mode)) throw bad('Unbekannter Modus.');
  return `${t}:${mode}`;
};
const ORDER = {
  race: 'time ASC, created_at ASC',
  tricks: 'score DESC, created_at ASC',
  avalanche: 'escaped DESC, dist DESC, time ASC, created_at ASC',
};
// Ist Eintrag a besser als b?
function better(mode, a, b) {
  if (!b) return true;
  if (mode === 'race') return a.time < b.time;
  if (mode === 'tricks') return a.score > b.score;
  if (a.escaped !== b.escaped) return a.escaped > b.escaped;
  if (a.dist !== b.dist) return a.dist > b.dist;
  return a.time < b.time;
}
function rankOf(board, mode, e) {
  let r;
  if (mode === 'race') r = q(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND ${NOT_BANNED} AND (time < ? OR (time = ? AND created_at < ?))`).get(board, e.time, e.time, e.created_at);
  else if (mode === 'tricks') r = q(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND ${NOT_BANNED} AND (score > ? OR (score = ? AND created_at < ?))`).get(board, e.score, e.score, e.created_at);
  else r = q(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND ${NOT_BANNED} AND (escaped > ? OR (escaped = ? AND (dist > ? OR (dist = ? AND (time < ? OR (time = ? AND created_at < ?))))))`)
    .get(board, e.escaped, e.escaped, e.dist, e.dist, e.time, e.time, e.created_at);
  return Number(r.n) + 1;
}
const num = (v, lo, hi) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw bad('Ungültiger Wert.'); return n; };

function submitScore(acc, b) {
  const mode = String(b.mode || '');
  const board = boardKey(b.track, mode);
  const e = {
    time: num(b.time ?? 0, 0, 3600),
    score: Math.round(num(b.score ?? 0, 0, 5_000_000)),
    dist: num(b.dist ?? 0, 0, 1),
    escaped: b.escaped ? 1 : 0,
    medal: ['gold', 'silver', 'bronze'].includes(b.medal) ? b.medal : null,
    created_at: now(),
  };
  if (mode === 'race' && e.time < 20) throw bad('Ungültige Zeit.');
  // Fahrten mit Admin-Werkzeugen oder dem Owner-Fahrzeug zählen nie
  if (b.cheated || b.vehicle || b.equip === 'sled') throw bad('Admin-Fahrten werden nicht gewertet.'); // Bergrettung zählt nie
  // Wartungsmodus, Fahrtenzähler, Verdachtsprüfung (unmögliche Zeiten/Tempo → Prüfliste statt Bestenliste)
  mod.assertSubmitsOpen();
  const topSpeed = b.topSpeed == null ? NaN : Number(b.topSpeed);
  return tx(() => {
    mod.countRun(acc);
    const why = mod.suspicion(board, mode, e, topSpeed);
    if (why) { mod.holdRun(acc, board, e, topSpeed, why); return { improved: false, rank: null, held: true }; }
    const prev = q('SELECT * FROM scores WHERE account_id = ? AND board = ?').get(acc.id, board);
    const improved = better(mode, e, prev);
    if (improved) {
      q('INSERT INTO scores (account_id, board, time, score, dist, escaped, medal, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id, board) DO UPDATE SET time = excluded.time, score = excluded.score, dist = excluded.dist, escaped = excluded.escaped, medal = excluded.medal, created_at = excluded.created_at')
        .run(acc.id, board, e.time, e.score, e.dist, e.escaped, e.medal, e.created_at);
    }
    const best = improved ? e : prev;
    return { improved, rank: rankOf(board, mode, best) };
  });
}

// Freigegebene (zurückgehaltene) Fahrt nachträglich eintragen, falls sie besser ist
function insertHeld(a, f) {
  const mode = f.board.split(':')[1];
  const e = { time: f.time, score: f.score, dist: f.dist, escaped: f.escaped, medal: f.medal, created_at: f.created_at };
  const prev = q('SELECT * FROM scores WHERE account_id = ? AND board = ?').get(a.id, f.board);
  if (!better(mode, e, prev)) return;
  q('INSERT INTO scores (account_id, board, time, score, dist, escaped, medal, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id, board) DO UPDATE SET time = excluded.time, score = excluded.score, dist = excluded.dist, escaped = excluded.escaped, medal = excluded.medal, created_at = excluded.created_at')
    .run(a.id, f.board, e.time, e.score, e.dist, e.escaped, e.medal, e.created_at);
}

const entry = (r, rank, meId) => ({ rank, nick: r.nick, verified: !!r.verified, time: r.time, score: r.score, dist: r.dist, escaped: !!r.escaped, medal: r.medal, date: r.created_at, me: r.account_id === meId });

function listBoard(acc, track, mode) {
  const board = boardKey(track, mode);
  const rows = q(`SELECT s.*, a.nick, a.verified FROM scores s JOIN accounts a ON a.id = s.account_id WHERE s.board = ? AND a.banned = 0 ORDER BY ${ORDER[mode]} LIMIT 10`).all(board);
  const entries = rows.map((r, i) => entry(r, i + 1, acc?.id));
  let me = null;
  if (acc) {
    const mine = q('SELECT s.*, a.nick, a.verified FROM scores s JOIN accounts a ON a.id = s.account_id WHERE s.account_id = ? AND s.board = ?').get(acc.id, board);
    if (mine) me = entry(mine, rankOf(board, mode, mine), acc.id);
  }
  const total = Number(q(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND ${NOT_BANNED}`).get(board).n);
  return { entries, me, total };
}

// Routen: [Methode, Pfad, Handler(ctx), braucht Login]
const routes = [];
const route = (method, path, fn, needAuth = true) => routes.push({ method, path, fn, needAuth });

route('GET', '/api/health', () => ({ ok: true, game: 'gipfelsturm' }), false);
route('GET', '/api/name', ({ url }) => auth.nameStatus(url.searchParams.get('nick')), false);
route('POST', '/api/register', ({ b, ip, device }) => {
  const r = auth.register(b.nick, b.password, ip, device);
  // Gast-Fortschritt kann direkt mitgenommen werden
  if (b.save && typeof b.save === 'object') storeSave(r.id, b.save, 0);
  const acc = q('SELECT * FROM accounts WHERE id = ?').get(r.id);
  return { token: r.session, profile: profile(acc), save: loadSave(r.id) };
}, false);
route('POST', '/api/login', ({ b, ip, device }) => {
  const r = auth.login(b.nick, b.password, ip, device);
  const acc = q('SELECT * FROM accounts WHERE id = ?').get(r.id);
  return { token: r.session, profile: profile(acc), save: loadSave(r.id) };
}, false);
route('GET', '/api/me', ({ acc }) => profile(acc));
route('POST', '/api/logout', ({ token }) => { auth.revokeSession(token); return { ok: true }; });
route('POST', '/api/logout-all', ({ acc }) => { auth.revokeAllSessions(acc.id); return { ok: true }; });
route('POST', '/api/password', ({ acc, b }) => { auth.changePassword(acc.id, b.oldPassword, b.newPassword); return { ok: true }; });
route('POST', '/api/delete', ({ acc, b }) => { auth.deleteAccount(acc.id, b.password); return { ok: true }; });
route('GET', '/api/save', ({ acc }) => loadSave(acc.id));
route('POST', '/api/save', ({ acc, b }) => storeSave(acc.id, b.data, b.baseRev));
route('POST', '/api/score', ({ acc, b }) => submitScore(acc, b));
// Owner-Panel: jede Route prüft serverseitig, ob das Owner-Konto angemeldet ist
const O = (method, name, fn) => route(method, `/api/owner/${name}`, (ctx) => { owner.assertOwner(ctx.acc); return fn(ctx); });
O('GET', 'overview', () => owner.overview());
O('GET', 'players', ({ url }) => owner.players(url.searchParams.get('q'), url.searchParams.get('page')));
O('GET', 'player', ({ url }) => owner.player(Number(url.searchParams.get('id'))));
O('POST', 'coins', ({ acc, b }) => owner.coins(acc, b.id, b.op, b.amount));
O('POST', 'password', ({ acc, b }) => owner.resetPassword(acc, b.id, b.password));
O('POST', 'ban', ({ acc, b }) => owner.ban(acc, b.id, !!b.on, b.reason));
O('POST', 'score-delete', ({ acc, b }) => owner.deleteScore(acc, b.id, b.board));
O('POST', 'delete', ({ acc, b }) => owner.deleteAccount(acc, b.id, b.confirm));
O('POST', 'role', ({ acc, b }) => owner.setRole(acc, b.id, b.role));
O('POST', 'verify', ({ acc, b }) => owner.setVerified(acc, b.id, !!b.on));
O('GET', 'audit', () => owner.auditLog());
// Bergrettung (Owner-Fahrzeug): nur das angemeldete Owner-Konto bekommt die Freigabe, alle anderen sehen 404
O('POST', 'rescue', ({ acc }) => owner.callRescue(acc));
// Status für alle: Durchsage, Wartung; angemeldet zusätzlich eigene Verwarnungen/Stummschaltung
route('GET', '/api/status', ({ acc }) => mod.status(acc), false);
route('POST', '/api/status/ack', ({ acc, b }) => mod.ackNotices(acc, b.ids));
route('POST', '/api/report', ({ acc, b }) => mod.report(acc, boardKey(b.track, String(b.mode || '')), b.nick, b.reason));
// Moderation: Owner und Moderatoren. Jede Route prüft serverseitig das Recht (Nicht-Team: 404, fehlendes Recht: 403).
const M = (method, name, perm, fn) => route(method, `/api/mod/${name}`, (ctx) => { mod.assertPerm(ctx.acc, perm); return fn(ctx); });
const P = (url, k) => url.searchParams.get(k);
M('GET', 'me', 'view', ({ acc }) => ({ role: mod.levelOf(acc) === 2 ? 'owner' : 'mod', perms: mod.permsOf(acc), modMaxBanMin: mod.MOD_MAX_BAN_MIN }));
M('GET', 'overview', 'view', () => mod.overview());
M('GET', 'players', 'view', ({ url }) => mod.players(P(url, 'q'), P(url, 'filter'), P(url, 'page')));
M('GET', 'player', 'view', ({ acc, url }) => mod.player(acc, Number(P(url, 'id'))));
M('POST', 'warn', 'warn', ({ acc, b }) => mod.warn(acc, b.id, b.message));
M('POST', 'ban', 'ban', ({ acc, b }) => mod.ban(acc, b.id, b.minutes, b.reason));
M('POST', 'unban', 'unban', ({ acc, b }) => mod.unban(acc, b.id));
M('POST', 'mute', 'mute', ({ acc, b }) => mod.mute(acc, b.id, b.minutes, b.reason));
M('POST', 'rename', 'rename', ({ acc, b }) => mod.rename(acc, b.id));
M('POST', 'score-remove', 'scores', ({ acc, b }) => mod.removeScores(acc, b.id, b.board, b.reason, !!b.all));
M('GET', 'flags', 'flags', ({ url }) => mod.flagList(P(url, 'status') || 'open'));
M('POST', 'flag', 'flags', ({ acc, b }) => tx(() => mod.resolveFlag(acc, b.id, String(b.action || ''), insertHeld)));
M('POST', 'flags-clear', 'flags', ({ acc }) => mod.clearReports(acc));
M('GET', 'audit', 'audit', ({ url }) => mod.auditLog({ actor: P(url, 'actor'), action: P(url, 'action'), target: P(url, 'target'), since: P(url, 'since'), limit: P(url, 'limit') }));
M('POST', 'role', 'role', ({ acc, b }) => mod.setRole(acc, b.id, b.role));
M('POST', 'broadcast', 'broadcast', ({ acc, b }) => mod.setBroadcast(acc, b));
M('POST', 'maintenance', 'maintenance', ({ acc, b }) => mod.setMaintenance(acc, !!b.on, b.text));
route('GET', '/api/board', ({ acc, url }) => listBoard(acc, url.searchParams.get('track'), url.searchParams.get('mode')), false);

// CORS: die GitHub-Pages-Version ruft die API von einer anderen Adresse auf.
// Anmeldung läuft über einen Bearer-Token (keine Cookies), daher kein CSRF-Risiko.
export function corsHeaders(origin) {
  if (!origin || !config.allowedOrigins.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// req: { method, url (URL), headers (klein geschrieben), ip, bodyText() }  ->  { status, data }
export async function dispatch(req) {
  try {
    const r = routes.find((x) => x.method === req.method && x.path === req.url.pathname);
    if (!r) throw notFound('Unbekannter Endpunkt.');
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    mod.housekeeping();
    const acc = auth.accountFromToken(token);
    if (r.needAuth && !acc) throw new HttpError(401, 'Bitte neu anmelden.');
    const b = req.method === 'POST' ? parseBody(await req.bodyText()) : {};
    const device = String(req.headers['user-agent'] || '').slice(0, 120);
    const out = await r.fn({ b, acc, token, url: req.url, ip: req.ip, device });
    return { status: 200, data: out ?? { ok: true } };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, data: { error: e.message, ...(e.extra || {}) } };
    console.error(e);
    return { status: 500, data: { error: 'Interner Serverfehler.' } };
  }
}
