// Konten und Sitzungen: Passwörter mit scrypt, Sitzungs-Token nur als Hash gespeichert, begrenzte Anmeldeversuche.
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { q, tx } from './db.js';
import { config } from './config.js';
import { normalizeNick, cleanNick, validNick, token, sha256, now, bad, HttpError } from './util.js';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, n, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = scryptSync(String(pw), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: SCRYPT.r, p: SCRYPT.p });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

// Begrenzte Versuche: pro Konto und pro IP
const attempts = new Map();
const WINDOW = 15 * 60 * 1000, MAX_PER_NICK = 8, MAX_PER_IP = 30;
function hit(key) {
  const t = now();
  const arr = (attempts.get(key) || []).filter((x) => t - x < WINDOW);
  arr.push(t);
  attempts.set(key, arr);
  return arr.length;
}
function count(key) { const t = now(); return (attempts.get(key) || []).filter((x) => t - x < WINDOW).length; }
export function resetRateLimits() { attempts.clear(); }

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 200) throw bad('Passwort: mindestens 8 Zeichen.');
}

const NICK_RULE = 'Name: 3–16 Zeichen, Buchstaben, Zahlen, Leerzeichen, _ - .';

// Ist der Name gültig und noch frei? Gesperrt ist nur der genau gleiche Name
// („Max 1“ und „max 1“ sind zwei verschiedene Namen).
export const isOwner = (acc) => !!acc && acc.nick === config.ownerNick && !acc.banned;
const reserved = (nick) => normalizeNick(nick) === normalizeNick(config.ownerNick);

export function nameStatus(nick) {
  if (!validNick(nick)) return { valid: false, free: false, message: NICK_RULE };
  // Der Owner-Name ist reserviert (in jeder Schreibweise), damit sich niemand als Owner ausgeben kann
  if (reserved(nick)) return { valid: true, free: false, message: 'Dieser Name ist reserviert.' };
  if (q('SELECT 1 AS x FROM accounts WHERE nick_norm = ?').get(cleanNick(nick))) return { valid: true, free: false, message: 'Dieser Name ist schon vergeben.' };
  return { valid: true, free: true, message: 'Der Name ist noch frei.' };
}

export function register(nick, password, ip = '?', device = '') {
  if (!validNick(nick)) throw bad(NICK_RULE);
  checkPassword(password);
  if (count(`ip:${ip}:reg`) >= config.regPerIp) throw new HttpError(429, 'Zu viele neue Konten. Bitte später erneut versuchen.');
  hit(`ip:${ip}:reg`);
  const exact = cleanNick(nick);
  const hash = hashPassword(password);
  return tx(() => {
    const st = nameStatus(nick);
    if (!st.free) throw new HttpError(409, st.message);
    const t = now();
    const r = q('INSERT INTO accounts (nick, nick_norm, nick_key, pass_hash, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)')
      .run(exact, exact, normalizeNick(nick), hash, t, t);
    const id = Number(r.lastInsertRowid);
    return { id, session: createSession(id, device) };
  });
}

export function login(nick, password, ip = '?', device = '') {
  const norm = normalizeNick(nick);
  if (count(`nick:${norm}`) >= MAX_PER_NICK || count(`ip:${ip}`) >= MAX_PER_IP) {
    throw new HttpError(429, 'Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.');
  }
  // genauer Name; sonst bequem ohne Groß-/Kleinschreibung, wenn es nur ein passendes Konto gibt
  let acc = q('SELECT id, pass_hash FROM accounts WHERE nick_norm = ?').get(cleanNick(nick));
  if (!acc) {
    const similar = q('SELECT id, pass_hash FROM accounts WHERE nick_key = ? LIMIT 2').all(norm);
    if (similar.length === 1) acc = similar[0];
  }
  if (!acc || !verifyPassword(String(password ?? ''), acc.pass_hash)) {
    hit(`nick:${norm}`); hit(`ip:${ip}`);
    throw new HttpError(401, 'Name oder Passwort falsch.');
  }
  const full = q('SELECT * FROM accounts WHERE id = ?').get(acc.id);
  if (full.banned) {
    // Zeitsperre: Ende mit angeben (abgelaufene Sperren hebt server/moderation.js vorher auf)
    const until = full.ban_until ? ` bis ${new Date(full.ban_until).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} Uhr` : '';
    throw new HttpError(403, `Dieses Konto ist gesperrt${until}${full.ban_reason ? `: ${full.ban_reason}` : '.'}`, { banUntil: full.ban_until || null });
  }
  attempts.delete(`nick:${norm}`);
  q('UPDATE accounts SET last_login = ? WHERE id = ?').run(now(), acc.id);
  return { id: acc.id, session: createSession(acc.id, device) };
}

export function createSession(accountId, device = '') {
  const t = token();
  const ts = now();
  q('INSERT INTO sessions (token_hash, account_id, created_at, expires_at, device) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(t), accountId, ts, ts + config.sessionDays * 86400000, String(device).slice(0, 120));
  return t;
}

export function accountFromToken(t) {
  if (!t) return null;
  const s = q('SELECT account_id, expires_at, revoked FROM sessions WHERE token_hash = ?').get(sha256(t));
  if (!s || s.revoked || s.expires_at < now()) return null;
  const acc = q('SELECT * FROM accounts WHERE id = ?').get(s.account_id);
  if (!acc || acc.banned) return null;
  return acc;
}

export function revokeSession(t) { q('UPDATE sessions SET revoked = 1 WHERE token_hash = ?').run(sha256(t)); }
export function revokeAllSessions(accountId) { q('UPDATE sessions SET revoked = 1 WHERE account_id = ?').run(accountId); }

export function changePassword(accountId, oldPw, newPw) {
  const acc = q('SELECT pass_hash FROM accounts WHERE id = ?').get(accountId);
  if (!verifyPassword(String(oldPw ?? ''), acc.pass_hash)) throw new HttpError(401, 'Altes Passwort falsch.');
  checkPassword(newPw);
  q('UPDATE accounts SET pass_hash = ? WHERE id = ?').run(hashPassword(newPw), accountId);
  revokeAllSessions(accountId);
}

export function deleteAccount(accountId, pw) {
  const acc = q('SELECT nick, pass_hash FROM accounts WHERE id = ?').get(accountId);
  if (!verifyPassword(String(pw ?? ''), acc.pass_hash)) throw new HttpError(401, 'Passwort falsch.');
  if (acc.nick === config.ownerNick) throw new HttpError(403, 'Das Owner-Konto kann nicht gelöscht werden.');
  removeAccount(accountId);
}

export function removeAccount(accountId) {
  tx(() => {
    q('DELETE FROM scores WHERE account_id = ?').run(accountId);
    q('DELETE FROM saves WHERE account_id = ?').run(accountId);
    q('DELETE FROM sessions WHERE account_id = ?').run(accountId);
    q('DELETE FROM accounts WHERE id = ?').run(accountId);
  });
}
