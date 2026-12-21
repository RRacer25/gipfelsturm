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
  return n.length >= 3 && n.length <= 16 && /^[\p{L}\p{N}_\-. ]+$/u.test(n);
}
export function token(bytes = 32) { return randomBytes(bytes).toString('base64url'); }
export function sha256(s) { return createHash('sha256').update(s).digest('hex'); }
export function now() { return Date.now(); }

export class HttpError extends Error {
  constructor(status, message, extra = null) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'Nicht gefunden.') => new HttpError(404, msg);
