// Server-Status für alle Spieler: Durchsage-Banner, Wartungsmodus, Verwarnungen der Moderation
// (erscheinen beim nächsten Abruf und müssen bestätigt werden) und „Eintrag melden“ in der Bestenliste.
import { account } from '../core/account.js';

const POLL_MS = 60_000;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let game = null;
let last = null;
let timer = 0;
const shownNotices = new Set();

export function ensureAdminCss() {
  if (document.getElementById('adminCss')) return;
  const l = document.createElement('link');
  l.id = 'adminCss';
  l.rel = 'stylesheet';
  l.href = new URL('../../css/admin.css', import.meta.url).href;
  document.head.appendChild(l);
}

export function startNotices(g) {
  game = g;
  ensureAdminCss();
  document.addEventListener('click', onReportClick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStatus(); });
  refreshStatus();
  // Tastenkürzel der Admin-Werkzeuge (nur Owner; geprüft bei jedem Tastendruck)
  if (g.canAdmin?.()) import('./admin.js').then((m) => m.bindAdminHotkeys(g)).catch(() => {});
  // Banner nur in Menüs zeigen, nicht während der Fahrt
  setInterval(renderBanner, 600);
}

export async function refreshStatus() {
  clearTimeout(timer);
  timer = setTimeout(refreshStatus, POLL_MS);
  if (!account.online) return null;
  try {
    last = await account.api('/api/status', undefined, { timeout: 6000 });
  } catch (e) {
    if (e.status === 401 && account.current?.token) account.expire();
    return null;
  }
  const me = last.me;
  if (me && account.current) {
    // Name von der Moderation zurückgesetzt / Rang geändert → lokal übernehmen
    const a = account.current;
    let changed = false;
    if (me.nick && a.nick !== me.nick) { a.nick = me.nick; if (game) game.playerName = me.nick; changed = true; }
    if (me.role && a.role !== me.role && me.role !== 'owner') { a.role = me.role; changed = true; }
    if (changed) { account.save(); game?.ui?.renderChip?.(); }
    const fresh = (me.notices || []).filter((n) => !shownNotices.has(n.id));
    if (fresh.length) showNotices(fresh);
  }
  renderBanner();
  return last;
}

export const lastStatus = () => last;

function bannerEl() {
  let el = document.getElementById('gsBanner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gsBanner';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      if (!e.target.closest('.x')) return;
      try { localStorage.setItem('gipfelsturm.bcDismissed', String(last?.broadcast?.id || '')); } catch { /* egal */ }
      renderBanner();
    });
  }
  return el;
}

function renderBanner() {
  const el = bannerEl();
  const riding = game && ['play', 'countdown', 'loading', 'paused', 'finished'].includes(game.mode);
  const parts = [];
  if (last?.maintenance) parts.push(`<div class="bn maint"><b>Wartung</b><span>${esc(last.maintenance.text)}</span></div>`);
  const b = last?.broadcast;
  let dismissed = '';
  try { dismissed = localStorage.getItem('gipfelsturm.bcDismissed') || ''; } catch { /* egal */ }
  if (b && String(b.id) !== dismissed) parts.push(`<div class="bn ${esc(b.level || 'info')}"><b>${b.level === 'event' ? 'Event' : b.level === 'warn' ? 'Wichtig' : 'Info'}</b><span>${esc(b.text)}</span><button class="x" aria-label="Ausblenden">×</button></div>`);
  const html = parts.join('');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.classList.toggle('show', !!html && !riding && !document.body.classList.contains('photo-mode'));
  // Panels rutschen unter das Banner, statt davon verdeckt zu werden (css/admin.css)
  document.body.classList.toggle('has-banner', el.classList.contains('show'));
  if (el.classList.contains('show')) document.body.style.setProperty('--banner-h', `${el.offsetHeight + 14}px`);
}

function showNotices(list) {
  for (const n of list) shownNotices.add(n.id);
  let el = document.getElementById('gsNotice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gsNotice';
    document.body.appendChild(el);
  }
  // während der Fahrt pausieren, damit man die Nachricht in Ruhe lesen kann
  if (game && game.mode === 'play') game.action?.('pause');
  const warn = list.some((n) => n.kind === 'warn');
  el.innerHTML = `<div class="gs-modal">
    <div class="gs-modal-ico ${warn ? 'warn' : ''}">${warn ? '!' : 'i'}</div>
    <h2>${warn ? 'Verwarnung der Moderation' : 'Nachricht der Moderation'}</h2>
    ${list.map((n) => `<p class="gs-msg">${esc(n.message)}<small>${new Date(n.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></p>`).join('')}
    ${warn ? '<p class="gs-hint">Bitte halte dich an die Regeln. Wiederholte Verstöße können zu einer Sperre führen.</p>' : ''}
    <button class="primary" id="gsAck">Verstanden</button>
  </div>`;
  el.classList.add('show');
  el.querySelector('#gsAck').onclick = async () => {
    game?.audio?.click();
    el.classList.remove('show');
    try { await account.api('/api/status/ack', { ids: list.map((n) => n.id) }); } catch { /* beim nächsten Abruf erneut */ shownNotices.clear(); }
  };
}

async function onReportClick(e) {
  const b = e.target.closest('.rep-btn');
  if (!b) return;
  e.stopPropagation();
  game?.audio?.click();
  const reason = prompt(`Eintrag von „${b.dataset.rep}“ melden?\nGrund (z. B. „unmögliche Zeit“):`, 'Unmögliche Zeit');
  if (reason == null) return;
  try {
    const r = await account.api('/api/report', { track: b.dataset.track, mode: b.dataset.mode, nick: b.dataset.rep, reason });
    flash(r.duplicate ? 'Schon gemeldet' : 'Gemeldet – danke!', 'Die Moderation sieht sich das an.');
    b.disabled = true;
    b.classList.add('done');
  } catch (err) {
    flash('Melden fehlgeschlagen', err.message, true);
  }
}

// Kurze Meldung oben in der Mitte (funktioniert auch in Menüs, anders als der HUD-Toast)
let flashT = 0;
export function flash(text, sub = '', err = false) {
  ensureAdminCss();
  let el = document.getElementById('gsFlash');
  if (!el) { el = document.createElement('div'); el.id = 'gsFlash'; document.body.appendChild(el); }
  el.innerHTML = `<b>${esc(text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`;
  el.classList.toggle('err', !!err);
  el.classList.add('show');
  clearTimeout(flashT);
  flashT = setTimeout(() => el.classList.remove('show'), 2600);
}
