import { randomBytes, createHash } from 'node:crypto';

// Nickname-Normalisierung: Trimmen, NFKC, Groß-/Kleinschreibung zusammenfalten.
export function normalizeNick(nick) {
  return String(nick ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');
}
export function cleanNick(nick) {
  return String(nick ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
}
export function validNick(nick) {
  const n = cleanNick(nick);
  return n.length >= 3 && n.length <= 16 && /^[\p{L}\p{N}_\-. ]+$/u.test(n) && nameKey(n).length >= 3;
}
// Schlüssel für die Eindeutigkeit: Namen, die gleich aussehen oder sich nur in Schreibweise,
// Akzenten oder Trennzeichen unterscheiden, gelten als derselbe Name.
// „Max 1“, „max_1“, „MAX-1“, „Mäx1“, „Maxl“ und „MaxI“ → alle „maxl“
export function nameKey(nick) {
  return String(nick ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('de-DE')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s_\-.]/g, '')
    .replace(/0/g, 'o')
    .replace(/[1i|]/g, 'l');
}
export function token(bytes = 32) { return randomBytes(bytes).toString('base64url'); }
export function sha256(s) { return createHash('sha256').update(s).digest('hex'); }
export function now() { return Date.now(); }

export class HttpError extends Error {
  constructor(status, message, extra = null) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'Nicht gefunden.') => new HttpError(404, msg);
