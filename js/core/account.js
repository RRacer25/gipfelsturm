// Konten wie bei Apfeljagd: Anmelden, Registrieren, Konto wechseln, Abmelden.
// Der Spielstand jedes Kontos liegt auf dem Server und wird automatisch synchronisiert.
// Mehrere Konten bleiben auf dem Gerät gespeichert, damit man schnell wechseln kann.

import { store, readKey, profileStorageKey, pickProfile, cmpFor, byForKey } from './storage.js';
import { API_URL } from './config.js';

const ACC_KEY = 'gipfelsturm.accounts';
const onPages = () => (globalThis.location?.hostname || '').endsWith('github.io');
const MEDAL_ORDER = [null, 'bronze', 'silver', 'gold'];

function loadState() {
  const s = readKey(ACC_KEY);
  return { list: Array.isArray(s.list) ? s.list : [], active: s.active ?? null, guestChosen: !!s.guestChosen };
}

// Zwei Spielstände zusammenführen (wenn auf zwei Geräten gleichzeitig gespielt wurde): nichts geht verloren
export function mergeSaves(a = {}, b = {}) {
  const out = { ...a, ...b };
  out.coins = Math.max(a.coins || 0, b.coins || 0);
  // Hat der Owner die Münzen geändert, gilt sein Wert
  const oa = a._ownerAt || 0, ob = b._ownerAt || 0;
  if (oa !== ob) {
    const w = oa > ob ? a : b;
    out.coins = w.coins || 0;
    out._ownerAt = Math.max(oa, ob);
  }
  out.owned = { ...(a.owned || {}), ...(b.owned || {}) };
  const stars = { ...(a.stars || {}) };
  for (const [t, l] of Object.entries(b.stars || {})) {
    const m = stars[t] || [];
    stars[t] = Array.from({ length: Math.max(m.length, l.length) }, (_, i) => !!(m[i] || l[i]));
  }
  out.stars = stars;
  const medals = { ...(a.medals || {}) };
  for (const [t, m] of Object.entries(b.medals || {})) if (MEDAL_ORDER.indexOf(m) > MEDAL_ORDER.indexOf(medals[t] ?? null)) medals[t] = m;
  out.medals = medals;
  const best = { ...(a.modeBest || {}) };
  for (const [k, v] of Object.entries(b.modeBest || {})) if (best[k] == null || v > best[k]) best[k] = v;
  out.modeBest = best;
  const board = { ...(a.board || {}) };
  for (const [k, l] of Object.entries(b.board || {})) {
    const seen = new Set();
    board[k] = [...(board[k] || []), ...l]
      .filter((e) => { const id = `${e.date}|${e.time}|${e.score}`; if (seen.has(id)) return false; seen.add(id); return true; })
      .sort(cmpFor(byForKey(k)))
      .slice(0, 50);
  }
  out.board = board;
  return out;
}

class AccountManager {
  constructor() {
    this.state = loadState();
    this.online = false;
    this.status = 'offline'; // offline | synced | saving | error | expired
    this.base = this.resolveBase();
    this.timer = 0;
    this.listeners = new Set();
  }

  resolveBase() {
    return (onPages() ? API_URL : '').replace(/\/+$/, '');
  }

  get serverConfigured() {
    return !onPages() || !!API_URL;
  }

  get current() {
    return this.state.list.find((a) => a.id === this.state.active) || null;
  }

  // Owner-Konto? (der Server prüft das bei jeder Owner-Aktion selbst noch einmal)
  get isOwner() {
    return !!this.current?.owner && !!this.current?.token;
  }

  // Moderator-Konto? (Rang kommt vom Server; jede Moderations-Aktion prüft der Server selbst)
  get isMod() {
    return this.current?.role === 'mod' && !!this.current?.token;
  }

  // Team (Owner oder Moderator): Admin-Zentrale sichtbar
  get isStaff() {
    return this.isOwner || this.isMod;
  }

  get accounts() {
    return this.state.list;
  }

  save() {
    try {
      localStorage.setItem(ACC_KEY, JSON.stringify(this.state));
    } catch { /* ignorieren */ }
  }

  setStatus(s) {
    this.status = s;
    for (const fn of this.listeners) fn(s);
  }

  onStatus(fn) {
    this.listeners.add(fn);
  }

  async api(path, body, { timeout = 8000, keepalive = false } = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    const token = this.current?.token;
    let res;
    try {
      res = await fetch(`${this.base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        keepalive,
      });
    } catch {
      const e = new Error('Keine Verbindung zum Server. Internet prüfen und nochmal versuchen.');
      e.status = 0;
      throw e;
    } finally {
      clearTimeout(t);
    }
    let data = {};
    try { data = await res.json(); } catch { /* keine JSON-Antwort */ }
    if (!res.ok) {
      const e = new Error(data.error || `Fehler ${res.status}`);
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data;
  }

  // Beim Start: Spielstand-Fach wählen, Server prüfen, neuesten Stand holen
  async boot() {
    store.useProfile(this.current?.id ?? null);
    store.onChange(() => this.markDirty());
    addEventListener('pagehide', () => this.flush(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(true); });
    if (!this.serverConfigured) return;
    try {
      const h = await this.api('/api/health', undefined, { timeout: 4000 });
      this.online = h.game === 'gipfelsturm';
    } catch {
      this.online = false;
    }
    if (!this.online || !this.current?.token) return;
    try {
      const me = await this.api('/api/me');
      const a = this.current;
      a.nick = me.nick;
      a.owner = !!me.owner;
      a.verified = !!me.verified;
      a.role = me.role;
      this.save();
      await this.pull();
    } catch (e) {
      if (e.status === 401) this.expire();
    }
  }

  needsAuthPrompt() {
    return this.online && !this.current && !this.state.guestChosen;
  }

  expire() {
    const a = this.current;
    if (a) { a.token = null; this.save(); }
    this.setStatus('expired');
  }

  // Serverstand mit dem lokalen Stand abgleichen
  async pull(serverSave) {
    const a = this.current;
    const s = serverSave || (await this.api('/api/save'));
    const local = store.snapshot();
    if (s.data && s.rev > (a.rev || 0)) {
      if (a.dirty) {
        store.replaceProfile(mergeSaves(s.data, local));
        a.rev = s.rev;
        this.save();
        await this.push();
      } else {
        store.replaceProfile(s.data);
        a.rev = s.rev;
        this.save();
        this.setStatus('synced');
      }
    } else if (a.dirty || !s.data || s.rev < (a.rev || 0)) {
      a.rev = s.rev;
      a.dirty = true;
      this.save();
      await this.push();
    } else {
      this.setStatus('synced');
    }
  }

  markDirty() {
    const a = this.current;
    if (!a) return;
    if (!a.dirty) { a.dirty = true; this.save(); }
    if (!this.online || !a.token) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push().catch(() => {}), 1500);
  }

  async push(retry = true) {
    const a = this.current;
    if (!a?.token || !this.online) return;
    clearTimeout(this.timer);
    this.setStatus('saving');
    try {
      const r = await this.api('/api/save', { data: store.snapshot(), baseRev: a.rev || 0 });
      a.rev = r.rev;
      a.dirty = false;
      this.save();
      this.setStatus('synced');
    } catch (e) {
      if (e.status === 409 && e.data?.save && retry) {
        store.replaceProfile(mergeSaves(e.data.save.data || {}, store.snapshot()));
        a.rev = e.data.save.rev;
        this.save();
        return this.push(false);
      }
      if (e.status === 401) return this.expire();
      this.setStatus('error');
      // später nochmal versuchen
      this.timer = setTimeout(() => this.push().catch(() => {}), 30000);
    }
  }

  // beim Schließen der Seite noch schnell speichern
  flush(keepalive = false) {
    const a = this.current;
    if (!a?.dirty || !a.token || !this.online) return;
    if (keepalive) {
      this.api('/api/save', { data: store.snapshot(), baseRev: a.rev || 0 }, { keepalive: true })
        .then((r) => { a.rev = r.rev; a.dirty = false; this.save(); })
        .catch(() => {});
      return;
    }
    return this.push();
  }

  // ---- Anmelden, Registrieren, Wechseln ----
  remember(r) {
    const list = this.state.list.filter((a) => a.id !== r.profile.id);
    const prev = this.state.list.find((a) => a.id === r.profile.id);
    list.unshift({ id: r.profile.id, nick: r.profile.nick, token: r.token, owner: !!r.profile.owner, verified: !!r.profile.verified, role: r.profile.role, rev: prev?.rev || 0, dirty: prev?.dirty || false });
    this.state.list = list;
    this.state.active = r.profile.id;
    this.save();
    store.useProfile(r.profile.id);
  }

  async login(nick, password) {
    const r = await this.api('/api/login', { nick, password });
    await this.flush();
    this.remember(r);
    await this.pull(r.save).catch(() => {});
    return r.profile;
  }

  async register(nick, password, takeGuest) {
    const data = takeGuest ? store.guestSnapshot() : {};
    data.name = nick;
    const r = await this.api('/api/register', { nick, password, save: data });
    await this.flush();
    this.remember(r);
    store.replaceProfile(r.save.data || data);
    this.current.rev = r.save.rev;
    this.current.dirty = false;
    this.save();
    return r.profile;
  }

  // zu einem gespeicherten Konto wechseln (Seite wird danach neu geladen)
  async switchTo(id) {
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, 2500))]);
    this.state.active = id;
    this.save();
  }

  async playAsGuest() {
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, 2500))]);
    this.state.active = null;
    this.state.guestChosen = true;
    this.save();
  }

  chooseGuest() {
    this.state.guestChosen = true;
    this.save();
  }

  // Konto von diesem Gerät entfernen (Abmelden). Der Spielstand bleibt auf dem Server.
  async logout(all = false) {
    const a = this.current;
    if (!a) return;
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, 2500))]);
    try { if (a.token) await this.api(all ? '/api/logout-all' : '/api/logout', {}); } catch { /* trotzdem lokal abmelden */ }
    this.forget(a.id);
  }

  forget(id) {
    this.state.list = this.state.list.filter((a) => a.id !== id);
    if (this.state.active === id) this.state.active = null;
    this.save();
    try { localStorage.removeItem(profileStorageKey(id)); } catch { /* ignorieren */ }
  }

  async changePassword(oldPassword, newPassword) {
    await this.api('/api/password', { oldPassword, newPassword });
    // alle Sitzungen sind danach beendet: direkt neu anmelden
    const nick = this.current.nick;
    const r = await this.api('/api/login', { nick, password: newPassword });
    this.remember(r);
  }

  async deleteAccount(password) {
    await this.api('/api/delete', { password });
    this.forget(this.current.id);
  }

  // Ist ein Name noch frei? (für die Anzeige beim Registrieren)
  async nameStatus(nick) {
    return this.api(`/api/name?nick=${encodeURIComponent(nick)}`, undefined, { timeout: 5000 });
  }

  // ---- Online-Bestenliste ----
  async submitScore(entry) {
    if (!this.online || !this.current?.token) return null;
    try {
      return await this.api('/api/score', entry);
    } catch (e) {
      if (e.status === 401) this.expire();
      return null;
    }
  }

  async board(track, mode) {
    return this.api(`/api/board?track=${encodeURIComponent(track)}&mode=${encodeURIComponent(mode)}`);
  }
}

export const account = new AccountManager();
export { pickProfile };
