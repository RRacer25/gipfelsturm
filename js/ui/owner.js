// Admin-Zentrale (Owner) bzw. Moderation (Moderatoren): Spieler, Prüfliste, Protokoll, Server.
// Die Oberfläche zeigt nur, was der eigene Rang darf – jede Aktion prüft der Server trotzdem selbst.
import { account } from '../core/account.js';
import { fmtTime, badge } from './ui.js';
import { ensureAdminCss, refreshStatus, flash } from './notices.js';
import { TRACKS } from '../tracks/index.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
const ago = (t) => {
  if (!t) return 'nie';
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  return `vor ${Math.round(s / 86400)} Tagen`;
};
const left = (t) => {
  const m = Math.max(0, (t - Date.now()) / 60000);
  if (m < 60) return `${Math.ceil(m)} Min.`;
  if (m < 48 * 60) return `${Math.round(m / 60)} Std.`;
  return `${Math.round(m / 1440)} Tage`;
};
const num = (n) => Number(n || 0).toLocaleString('de-DE');
const MODE = { race: 'Zeitrennen', tricks: 'Trick-Attacke', avalanche: 'Lawinen-Flucht' };
const ACTION = {
  'role.mod': ['Zum Moderator gemacht', 'role'], 'role.player': ['Moderator-Rang entfernt', 'role'], verify: ['Blauen Haken vergeben', 'role'], unverify: ['Blauen Haken entfernt', 'role'],
  'coins.add': ['Münzen gegeben', 'coins'], 'coins.set': ['Münzen gesetzt', 'coins'], 'password.reset': ['Passwort zurückgesetzt', 'acc'],
  ban: ['Dauerhaft gesperrt', 'ban'], 'ban.temp': ['Zeitweise gesperrt', 'ban'], unban: ['Entsperrt', 'ok'], warn: ['Verwarnt', 'warn'], mute: ['Stummgeschaltet', 'warn'], unmute: ['Stummschaltung aufgehoben', 'ok'],
  rename: ['Name zurückgesetzt', 'warn'], 'score.delete': ['Bestenlisten-Eintrag gelöscht', 'score'], 'score.remove': ['Bestenlisten-Eintrag entfernt', 'score'], 'score.clear': ['Alle Einträge entfernt', 'score'],
  'account.delete': ['Konto gelöscht', 'ban'], 'flag.auto': ['Verdächtige Fahrt zurückgehalten', 'flag'], 'flag.approve': ['Fahrt freigegeben', 'ok'], 'flag.reject': ['Fahrt verworfen', 'score'],
  'flag.dismiss': ['Meldung abgewiesen', 'ok'], 'flag.remove': ['Gemeldeten Eintrag gelöscht', 'score'], 'flag.clear': ['Meldungen geleert', 'ok'],
  broadcast: ['Durchsage gesendet', 'srv'], 'broadcast.clear': ['Durchsage entfernt', 'srv'], 'maintenance.on': ['Wartungsmodus an', 'srv'], 'maintenance.off': ['Wartungsmodus aus', 'srv'], 'rescue.call': ['Bergrettung gerufen', 'srv'],
};
const ACTION_FILTERS = [['', 'Alle Aktionen'], ['ban', 'Sperren'], ['warn', 'Verwarnungen'], ['mute', 'Stumm'], ['rename', 'Namen'], ['score', 'Bestenliste'], ['flag', 'Prüfliste'], ['role', 'Ränge'], ['coins', 'Münzen'], ['broadcast', 'Durchsagen'], ['maintenance', 'Wartung']];
const WARN_TEMPLATES = ['Bitte keine beleidigenden Namen oder Nachrichten.', 'Dein Eintrag in der Bestenliste wirkt manipuliert. Beim nächsten Mal folgt eine Sperre.', 'Bitte respektvoll mit anderen Fahrern umgehen.'];
const BAN_OPTS = [[60, '1 Std.'], [1440, '1 Tag'], [4320, '3 Tage'], [10080, '7 Tage'], [43200, '30 Tage', 'owner'], [0, 'Dauerhaft', 'owner']];
const MUTE_OPTS = [[15, '15 Min.'], [60, '1 Std.'], [1440, '1 Tag'], [10080, '7 Tage']];
const STATUS = { open: 'offen', ok: 'unbegründet', removed: 'entfernt', rejected: 'verworfen', approved: 'freigegeben' };

let ui = null;
let el = null;
let tab = 'overview';
let search = '';
let filter = 'all';
let flagStatus = 'open';
const auditF = { actor: '', action: '', target: '', since: '' };
let me = { role: 'mod', perms: [] };
let openFlags = 0;
const isOwnerUi = () => me.role === 'owner';

function screen() {
  if (el) return el;
  ensureAdminCss();
  el = document.createElement('section');
  el.id = 'owner';
  el.className = 'screen panel-screen';
  el.innerHTML = `<div class="panel wide owner-panel adz">
    <header><button class="back" data-go="menu" aria-label="Zurück">‹</button><h2 id="adzTitle">Admin-Zentrale</h2><span class="hdr-sub owner-tag" id="adzWho"></span></header>
    <div class="acct-actions own-rescue" id="adzRescue" hidden><button class="primary" id="ownRescue">Bergrettung rufen</button><small class="note">Owner-Schlitten · F im Spiel · Fahrten werden nicht gewertet</small></div>
    <div class="adz-tabs" id="ownTabs" role="tablist"></div>
    <div class="own-body adz-body" id="ownBody"></div>
  </div>`;
  document.body.appendChild(el);
  el.querySelector('#ownRescue').onclick = () => { ui.game.audio.click(); ui.game.rescue?.call(); };
  el.querySelector('#ownTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ui.game.audio.click();
    tab = b.dataset.t;
    render();
  });
  return el;
}

export async function openOwner(u) {
  ui = u;
  if (!account.isStaff) return;
  screen();
  ui.show('owner');
  body().innerHTML = '<p class="note">Lade …</p>';
  el.querySelector('#ownTabs').innerHTML = '';
  try {
    me = await account.api('/api/mod/me');
  } catch (e) {
    body().innerHTML = `<p class="acct-msg err">${esc(e.status === 404 ? 'Keine Berechtigung: Der Server kennt dieses Konto nicht als Team-Mitglied.' : e.message)}</p>`;
    return;
  }
  el.querySelector('#adzTitle').textContent = isOwnerUi() ? 'Admin-Zentrale' : 'Moderation';
  el.querySelector('#adzWho').textContent = `${isOwnerUi() ? '★' : '◆'} ${account.current?.nick || ''} · ${isOwnerUi() ? 'Owner' : 'Moderator'}`;
  el.querySelector('#adzRescue').hidden = !isOwnerUi();
  if (tab === 'server' && !isOwnerUi()) tab = 'overview';
  render();
}

const body = () => el.querySelector('#ownBody');
const spinner = '<div class="adz-loading"><span></span><span></span><span></span></div>';
const loading = () => { body().innerHTML = spinner; };
const fail = (e) => { body().innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; };

function renderTabs() {
  const tabs = [['overview', 'Übersicht'], ['players', 'Spieler'], ['flags', `Prüfliste${openFlags ? ` <i class="adz-count">${openFlags}</i>` : ''}`], ['audit', 'Protokoll']];
  if (isOwnerUi()) tabs.push(['server', 'Server']);
  el.querySelector('#ownTabs').innerHTML = tabs.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}" role="tab">${l}</button>`).join('');
}

function render() {
  renderTabs();
  body().scrollTop = 0;
  if (tab === 'overview') return renderOverview();
  if (tab === 'players') return renderPlayers();
  if (tab === 'flags') return renderFlags();
  if (tab === 'server') return renderServer();
  return renderAudit();
}

const tile = (k, v, cls = '') => `<div class="adz-tile ${cls}"><small>${k}</small><b>${typeof v === 'number' ? num(v) : v}</b></div>`;
function actionLine(r, withTarget = true) {
  const [label, cat] = ACTION[r.action] || [r.action, ''];
  const d = r.detail || {};
  let extra = '';
  if (r.action.startsWith('coins')) extra = `${num(d.before)} → ${num(d.after)}`;
  else if (r.action === 'rename') extra = `${esc(d.from)} → ${esc(d.to)}`;
  else if (d.minutes) extra = `${d.minutes >= 1440 ? `${Math.round(d.minutes / 1440)} Tag(e)` : d.minutes >= 60 ? `${Math.round(d.minutes / 60)} Std.` : `${d.minutes} Min.`}${d.reason ? ` · ${esc(d.reason)}` : ''}`;
  else if (d.reason) extra = esc(d.reason);
  else if (d.message) extra = `„${esc(d.message)}“`;
  else if (d.text) extra = `„${esc(d.text)}“`;
  else if (d.board) extra = boardName(d.board);
  if (d.count != null && r.action !== 'score.remove') extra += `${extra ? ' · ' : ''}${d.count}×`;
  return `<div class="adz-log ${cat}"><i></i><div><b>${esc(label)}${withTarget && r.target ? ` · <a data-nick="${esc(r.target)}">${esc(r.target)}</a>` : ''}</b>${extra ? `<small>${extra}</small>` : ''}</div><span>${esc(r.actor)}<br>${date(r.at)}</span></div>`;
}

function bindCommon(root = body()) {
  for (const b of root.querySelectorAll('[data-jump]')) b.onclick = () => { ui.game.audio.click(); tab = b.dataset.jump; render(); };
  for (const a of root.querySelectorAll('a[data-nick]')) a.onclick = () => { ui.game.audio.click(); search = a.dataset.nick; filter = 'all'; tab = 'players'; render(); };
  for (const b of root.querySelectorAll('[data-pid]')) b.onclick = () => { ui.game.audio.click(); renderPlayer(Number(b.dataset.pid)); };
}
function bindSegs(root = body()) {
  for (const seg of root.querySelectorAll('.adz-seg')) {
    seg.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; ui.game.audio.click(); for (const x of seg.children) x.classList.toggle('on', x === b); };
  }
}

// ---------- Übersicht ----------
async function renderOverview() {
  loading();
  try {
    const o = await account.api('/api/mod/overview');
    openFlags = o.flagsOpen;
    renderTabs();
    body().innerHTML = `
      <div class="adz-status">
        <div class="adz-pill ${o.maintenance ? 'warn' : 'ok'}"><b>${o.maintenance ? 'Wartungsmodus AN' : 'Server läuft'}</b><small>${o.maintenance ? esc(o.maintenance.text) : 'Bestenlisten nehmen Fahrten an'}</small></div>
        <div class="adz-pill ${o.broadcast ? 'info' : ''}"><b>${o.broadcast ? 'Durchsage aktiv' : 'Keine Durchsage'}</b><small>${o.broadcast ? esc(o.broadcast.text) : '–'}</small></div>
        <button class="adz-pill ${o.flagsOpen ? 'alert' : ''}" data-jump="flags"><b>${o.flagsOpen} offene Prüfung${o.flagsOpen === 1 ? '' : 'en'}</b><small>Verdächtige und gemeldete Fahrten</small></button>
      </div>
      <div class="adz-grid">${tile('Konten', o.accounts)}${tile('Aktiv heute', o.activeToday)}${tile('Aktiv (7 Tage)', o.activeWeek)}${tile('Neu heute', o.newToday)}${tile('Fahrer heute', o.runsToday)}${tile('Bestenlisten-Einträge', o.scores)}${tile('Gesperrt', o.banned, o.banned ? 'bad' : '')}${tile('Stumm', o.muted)}${tile('Moderatoren', o.mods)}</div>
      <h3>Letzte Aktionen</h3>
      <div class="adz-list">${o.recent.map((r) => actionLine(r)).join('') || '<p class="note">Noch nichts passiert.</p>'}</div>`;
    bindCommon();
  } catch (e) { fail(e); }
}

// ---------- Spieler ----------
const FILTERS = [['all', 'Alle'], ['flagged', 'Mit Prüfung'], ['banned', 'Gesperrt'], ['muted', 'Stumm'], ['mods', 'Moderatoren'], ['new', 'Neu (24 h)']];
const roleTag = (r) => (r === 'owner' ? ' <span class="rank-tag owner">Owner</span>' : r === 'mod' ? ' <span class="rank-tag mod">Mod</span>' : '');

function renderPlayers() {
  body().innerHTML = `<div class="adz-search"><input id="ownQ" type="search" placeholder="Spieler suchen …" value="${esc(search)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="adz-chips">${FILTERS.map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="ownList"></div>`;
  const input = body().querySelector('#ownQ');
  let t = 0;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { search = input.value; loadList(); }, 280); });
  for (const b of body().querySelectorAll('[data-f]')) b.onclick = () => { ui.game.audio.click(); filter = b.dataset.f; renderPlayers(); };
  loadList();
}

async function loadList(page = 0) {
  const box = body().querySelector('#ownList');
  if (!box) return;
  box.innerHTML = spinner;
  try {
    const r = await account.api(`/api/mod/players?q=${encodeURIComponent(search)}&filter=${filter}&page=${page}`);
    if (!body().querySelector('#ownList')) return;
    box.innerHTML = r.list.length
      ? `<div class="adz-list">${r.list.map((p) => `<button class="adz-prow ${p.banned ? 'banned' : ''}" data-pid="${p.id}">
          <span class="av">${esc((p.nick[0] || '?').toUpperCase())}</span>
          <span class="nm"><b>${esc(p.nick)}${badge(p.verified)}${roleTag(p.role)}</b><small>${p.runs} Fahrten · zuletzt ${ago(p.lastLogin)}</small></span>
          <span class="tags">${p.banned ? `<i class="t-ban">${p.banUntil ? `Gesperrt · ${left(p.banUntil)}` : 'Gesperrt'}</i>` : ''}${p.muted ? '<i class="t-mute">Stumm</i>' : ''}${p.flags ? `<i class="t-flag">${p.flags} Prüfung${p.flags > 1 ? 'en' : ''}</i>` : ''}</span></button>`).join('')}</div>
        <div class="acct-actions adz-pager">${page ? '<button data-page="-1">‹ Zurück</button>' : ''}${r.more ? '<button data-page="1">Weiter ›</button>' : ''}</div>`
      : '<p class="note">Keine Spieler gefunden.</p>';
    for (const b of box.querySelectorAll('[data-page]')) b.onclick = () => loadList(page + Number(b.dataset.page));
    bindCommon(box);
  } catch (e) { box.innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; }
}

function scoreText(s) {
  const mode = s.board.split(':')[1];
  if (mode === 'race') return fmtTime(s.time);
  if (mode === 'tricks') return `${num(s.score)} Punkte`;
  return s.escaped ? `Entkommen · ${fmtTime(s.time)}` : `${Math.round((s.dist || 0) * 100)} %`;
}
const trackName = (id) => TRACKS.find((t) => t.id === id)?.name || id;
const boardName = (b) => `${esc(trackName(b.split(':')[0]))} · ${MODE[b.split(':')[1]] || ''}`;

async function renderPlayer(id, note = null) {
  loading();
  let p;
  try { p = await account.api(`/api/mod/player?id=${id}`); } catch (e) { return fail(e); }
  const own = isOwnerUi();
  const edit = p.canEdit;
  const banOpts = BAN_OPTS.filter((o) => !o[2] || own);
  const openF = p.flags.filter((f) => f.status === 'open').length;
  body().innerHTML = `<div class="acct-actions"><button data-a="back">‹ Zurück</button></div>
    <div class="adz-hero ${p.banned ? 'banned' : ''}">
      <span class="av big">${esc((p.nick[0] || '?').toUpperCase())}</span>
      <div><b class="nm">${esc(p.nick)}${badge(p.verified)}${roleTag(p.role)}</b>
        <small>Konto Nr. ${p.id} · ${p.ageDays} Tage alt (seit ${date(p.createdAt)})</small>
        <small>Angemeldet ${ago(p.lastLogin)} · letzte Fahrt ${ago(p.lastRun)} · ${p.sessions} Gerät${p.sessions === 1 ? '' : 'e'}</small>
        ${p.banned ? `<small class="st-ban">${p.banUntil ? `Gesperrt bis ${date(p.banUntil)} (noch ${left(p.banUntil)})` : 'Dauerhaft gesperrt'}${p.banReason ? ` – ${esc(p.banReason)}` : ''}</small>` : ''}
        ${p.muted ? `<small class="st-mute">Stumm bis ${date(p.muted.until)}${p.muted.reason ? ` – ${esc(p.muted.reason)}` : ''}</small>` : ''}
      </div>
    </div>
    <div class="adz-grid">${tile('Fahrten', p.runs)}${tile('Münzen', p.coins)}${tile('Sterne', p.stars)}${tile('Medaillen', p.medals)}${tile('Teile', p.owned)}${tile('Offene Prüfungen', openF, openF ? 'bad' : '')}</div>
    ${edit ? `
    <div class="adz-sec"><h3>Verwarnen</h3>
      <div class="adz-chips small">${WARN_TEMPLATES.map((t, i) => `<button data-tpl="${i}">${esc(t.slice(0, 32))}…</button>`).join('')}</div>
      <div class="own-form"><textarea id="adzWarn" rows="2" maxlength="300" placeholder="Nachricht an den Spieler (erscheint beim nächsten Öffnen des Spiels)"></textarea><button data-a="warn">Verwarnen</button></div></div>
    <div class="adz-sec"><h3>${p.banned ? 'Sperre' : 'Sperren'}</h3>
      ${p.banned ? '<div class="own-form"><button data-a="unban" class="ok">Entsperren</button></div>' : `
      <div class="adz-seg" id="adzBanDur">${banOpts.map(([m, l], i) => `<button data-m="${m}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="own-form"><input id="adzBanWhy" maxlength="120" placeholder="Grund (sieht der Spieler beim Anmelden)"><button data-a="ban" class="danger">Sperren</button></div>`}</div>
    <div class="adz-sec"><h3>Stummschalten <small>für Chat &amp; Online-Modus</small></h3>
      ${p.muted ? '<div class="own-form"><button data-a="unmute" class="ok">Stummschaltung aufheben</button></div>' : `
      <div class="adz-seg" id="adzMuteDur">${MUTE_OPTS.map(([m, l], i) => `<button data-m="${m}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="own-form"><input id="adzMuteWhy" maxlength="120" placeholder="Grund (optional)"><button data-a="mute">Stummschalten</button></div>`}</div>
    <div class="adz-sec"><h3>Name</h3><div class="own-form"><span class="adz-hint">Anstößiger Name? Wird durch „Fahrer 1234“ ersetzt, der Spieler bekommt eine Nachricht.</span><button data-a="rename">Namen zurücksetzen</button></div></div>`
    : `<p class="note adz-lock">${p.role === 'owner' ? 'Das Owner-Konto kann nicht moderiert werden.' : 'Moderatoren können nur normale Spieler bearbeiten.'}</p>`}
    <div class="adz-sec"><h3>Bestenliste ${edit && p.scores.length > 1 ? '<button class="adz-mini danger" data-a="clear">Alle entfernen</button>' : ''}</h3>
    ${p.scores.length ? `<div class="adz-list">${p.scores.map((s) => `<div class="adz-row"><span class="nm">${boardName(s.board)}</span><small>${scoreText(s)} · ${date(s.date)}</small>${edit ? `<button class="x" data-a="score" data-board="${esc(s.board)}">Entfernen</button>` : ''}</div>`).join('')}</div>` : '<p class="note">Keine Einträge.</p>'}</div>
    ${p.flags.length ? `<div class="adz-sec"><h3>Prüfungen</h3><div class="adz-list">${p.flags.map((f) => `<div class="adz-row"><span class="nm">${f.kind === 'auto' ? 'Automatisch' : 'Gemeldet'} · ${boardName(f.board)}</span><small>${esc(f.reason || '')} · ${STATUS[f.status] || f.status} · ${date(f.date)}</small></div>`).join('')}</div></div>` : ''}
    ${p.notices.length ? `<div class="adz-sec"><h3>Nachrichten an den Spieler</h3><div class="adz-list">${p.notices.map((n) => `<div class="adz-row"><span class="nm">„${esc(n.message)}“</span><small>${esc(n.actor || '')} · ${date(n.at)} · ${n.seenAt ? 'gelesen' : 'ungelesen'}</small></div>`).join('')}</div></div>` : ''}
    ${p.history.length ? `<div class="adz-sec"><h3>Verlauf</h3><div class="adz-list">${p.history.map((h) => actionLine({ ...h, target: null }, false)).join('')}</div></div>` : ''}
    ${own ? `<div class="adz-sec owner-only"><h3>Owner-Werkzeuge</h3>
      <div class="acct-actions">
        ${p.role === 'owner' ? '' : `<button data-a="mod" class="${p.role === 'mod' ? '' : 'primary'}">${p.role === 'mod' ? 'Moderator-Rang entfernen' : 'Zum Moderator machen'}</button>`}
        <button data-a="verify" class="${p.verified ? '' : 'primary'}">${p.verified ? 'Blauen Haken entfernen' : 'Blauen Haken vergeben'} ${badge(true)}</button>
      </div>
      <div class="own-form"><input id="ownCoins" type="number" inputmode="numeric" placeholder="Münzen, z. B. 100"><button data-a="add">Geben</button><button data-a="sub">Abziehen</button><button data-a="set">Setzen</button></div>
      <div class="own-form"><input id="ownPw" type="text" placeholder="Neues Passwort (mind. 8 Zeichen)" autocomplete="off"><button data-a="pw">Passwort setzen</button></div>
      ${p.role === 'owner' ? '' : `<div class="own-form"><input id="ownDel" placeholder="Zum Löschen „${esc(p.nick)}“ eingeben" autocomplete="off"><button data-a="del" class="danger">Konto löschen</button></div>`}
    </div>` : ''}
    <p class="acct-msg" id="ownMsg"></p>`;
  const msg = (t, cls = '') => { const m = body().querySelector('#ownMsg'); if (m) { m.textContent = t; m.className = `acct-msg ${cls}`; } flash(t, '', cls === 'err'); };
  if (note) msg(note, 'ok');
  bindSegs();
  for (const b of body().querySelectorAll('[data-tpl]')) b.onclick = () => { body().querySelector('#adzWarn').value = WARN_TEMPLATES[+b.dataset.tpl]; };
  const segVal = (sel) => Number(body().querySelector(`${sel} .on`)?.dataset.m ?? 60);
  const v = (sel) => body().querySelector(sel)?.value ?? '';
  for (const b of body().querySelectorAll('[data-a]')) {
    b.onclick = async () => {
      ui.game.audio.click();
      try {
        switch (b.dataset.a) {
          case 'back': return render();
          case 'warn':
            await account.api('/api/mod/warn', { id, message: v('#adzWarn') });
            return renderPlayer(id, `${p.nick} wurde verwarnt. Die Nachricht erscheint beim nächsten Öffnen des Spiels.`);
          case 'ban': {
            const m = segVal('#adzBanDur');
            if (!confirm(`${p.nick} ${m ? `für ${body().querySelector('#adzBanDur .on').textContent}` : 'dauerhaft'} sperren? Der Spieler wird überall abgemeldet und verschwindet aus der Bestenliste.`)) return;
            await account.api('/api/mod/ban', { id, minutes: m, reason: v('#adzBanWhy') });
            return renderPlayer(id, m ? 'Zeitweise gesperrt – die Sperre endet automatisch.' : 'Dauerhaft gesperrt.');
          }
          case 'unban': await account.api('/api/mod/unban', { id }); return renderPlayer(id, 'Entsperrt.');
          case 'mute': await account.api('/api/mod/mute', { id, minutes: segVal('#adzMuteDur'), reason: v('#adzMuteWhy') }); return renderPlayer(id, 'Stummgeschaltet.');
          case 'unmute': await account.api('/api/mod/mute', { id, minutes: 0 }); return renderPlayer(id, 'Stummschaltung aufgehoben.');
          case 'rename': {
            if (!confirm(`Namen „${p.nick}“ zurücksetzen?`)) return;
            const r = await account.api('/api/mod/rename', { id });
            return renderPlayer(id, `Neuer Name: ${r.nick}`);
          }
          case 'score': case 'clear': {
            const all = b.dataset.a === 'clear';
            const why = prompt(all ? `Alle Einträge von ${p.nick} entfernen. Grund:` : `Eintrag von ${p.nick} entfernen. Grund:`, 'Verdächtige Zeit');
            if (!why) return;
            await account.api('/api/mod/score-remove', { id, board: b.dataset.board, all, reason: why });
            return renderPlayer(id, all ? 'Alle Einträge entfernt.' : 'Eintrag entfernt.');
          }
          case 'add': case 'sub': case 'set': {
            const n = Math.round(Number(v('#ownCoins')));
            if (!Number.isFinite(n) || v('#ownCoins') === '') return msg('Bitte eine Anzahl eingeben.', 'err');
            const r = await account.api('/api/owner/coins', { id, op: b.dataset.a === 'set' ? 'set' : 'add', amount: b.dataset.a === 'sub' ? -n : n });
            return renderPlayer(id, `${p.nick} hat jetzt ${num(r.coins)} Münzen. Der Spieler sieht sie beim nächsten Öffnen des Spiels.`);
          }
          case 'mod':
            await account.api('/api/mod/role', { id, role: p.role === 'mod' ? 'player' : 'mod' });
            return renderPlayer(id, p.role === 'mod' ? `${p.nick} ist kein Moderator mehr.` : `${p.nick} ist jetzt Moderator.`);
          case 'verify':
            await account.api('/api/owner/verify', { id, on: !p.verified });
            return renderPlayer(id, p.verified ? 'Blauer Haken entfernt.' : 'Blauer Haken vergeben.');
          case 'pw':
            await account.api('/api/owner/password', { id, password: v('#ownPw') });
            return renderPlayer(id, `Neues Passwort gesetzt. Alle Geräte von ${p.nick} wurden abgemeldet.`);
          case 'del':
            if (!confirm(`Konto ${p.nick} endgültig löschen?`)) return;
            await account.api('/api/owner/delete', { id, confirm: v('#ownDel') });
            flash('Konto gelöscht.');
            return render();
        }
      } catch (e) { msg(e.message, 'err'); }
    };
  }
}

// ---------- Prüfliste: automatisch zurückgehaltene und gemeldete Fahrten ----------
async function renderFlags() {
  body().innerHTML = `<div class="adz-chips">${[['open', 'Offen'], ['approved', 'Freigegeben'], ['rejected', 'Verworfen'], ['removed', 'Entfernt'], ['ok', 'Unbegründet']].map(([k, l]) => `<button data-fs="${k}" class="${flagStatus === k ? 'on' : ''}">${l}</button>`).join('')}
    ${flagStatus === 'open' ? '<button class="adz-mini" data-clear="1">Alle Meldungen leeren</button>' : ''}</div><div id="adzFlags"></div>`;
  for (const b of body().querySelectorAll('[data-fs]')) b.onclick = () => { ui.game.audio.click(); flagStatus = b.dataset.fs; renderFlags(); };
  const clr = body().querySelector('[data-clear]');
  if (clr) clr.onclick = async () => {
    if (!confirm('Alle offenen Meldungen als unbegründet schließen? (Automatisch zurückgehaltene Fahrten bleiben.)')) return;
    try { const r = await account.api('/api/mod/flags-clear', {}); flash(`${r.cleared} Meldungen geschlossen.`); renderFlags(); } catch (e) { flash(e.message, '', true); }
  };
  const box = body().querySelector('#adzFlags');
  box.innerHTML = spinner;
  try {
    const list = await account.api(`/api/mod/flags?status=${flagStatus}`);
    if (flagStatus === 'open') { openFlags = list.length; renderTabs(); }
    box.innerHTML = list.length ? `<div class="adz-flags">${list.map((f) => {
      const mode = f.board.split(':')[1];
      const val = mode === 'race' ? fmtTime(f.time) : mode === 'tricks' ? `${num(f.score)} Punkte` : f.escaped ? `Entkommen · ${fmtTime(f.time)}` : `${Math.round((f.dist || 0) * 100)} %`;
      return `<div class="adz-flag ${f.kind}">
        <div class="hd"><i>${f.kind === 'auto' ? 'Automatisch erkannt' : 'Gemeldet'}</i><span>${date(f.date)}</span></div>
        <b><a data-pid="${f.accountId}">${esc(f.nick)}</a> · ${boardName(f.board)}</b>
        <div class="val">${val}</div>${f.topSpeed ? `<div class="spd ${f.topSpeed > 40 ? 'hot' : ''}">Höchsttempo ${Math.round(f.topSpeed * 3.6)} km/h</div>` : ''}
        <small>${esc(f.reason || '')}${f.reporter ? ` · gemeldet von ${esc(f.reporter)}` : ''}${f.reviewedBy ? ` · ${STATUS[f.status]} von ${esc(f.reviewedBy)}` : ''}</small>
        ${f.status === 'open' ? `<div class="acts">${f.kind === 'auto'
          ? `<button data-fa="approve" data-id="${f.id}" class="ok">Freigeben</button><button data-fa="reject" data-id="${f.id}" class="danger">Verwerfen</button>`
          : `<button data-fa="dismiss" data-id="${f.id}">Unbegründet</button><button data-fa="remove" data-id="${f.id}" class="danger">Eintrag löschen</button>`}</div>` : ''}
      </div>`;
    }).join('')}</div>` : `<p class="note adz-empty">${flagStatus === 'open' ? 'Alles erledigt – keine offenen Prüfungen.' : 'Keine Einträge.'}</p>`;
    for (const b of box.querySelectorAll('[data-fa]')) b.onclick = async () => {
      ui.game.audio.click();
      try { await account.api('/api/mod/flag', { id: Number(b.dataset.id), action: b.dataset.fa }); flash('Erledigt.'); renderFlags(); } catch (e) { flash(e.message, '', true); }
    };
    for (const a of box.querySelectorAll('a[data-pid]')) a.onclick = () => { ui.game.audio.click(); renderPlayer(Number(a.dataset.pid)); };
  } catch (e) { box.innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; }
}

// ---------- Protokoll mit Filtern ----------
function renderAudit() {
  body().innerHTML = `<div class="adz-filters">
      <select id="afActor" aria-label="Person"><option value="">Alle Personen</option></select>
      <select id="afAction" aria-label="Aktion">${ACTION_FILTERS.map(([k, l]) => `<option value="${k}" ${auditF.action === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="afSince" aria-label="Zeitraum"><option value="">Gesamter Zeitraum</option><option value="1" ${auditF.since === '1' ? 'selected' : ''}>Letzte 24 Std.</option><option value="7" ${auditF.since === '7' ? 'selected' : ''}>Letzte 7 Tage</option></select>
      <input id="afTarget" type="search" placeholder="Betroffener Spieler …" value="${esc(auditF.target)}" autocomplete="off" autocapitalize="off" spellcheck="false">
    </div><div id="adzAudit"></div>`;
  const reload = async () => {
    const box = body().querySelector('#adzAudit');
    if (!box) return;
    box.innerHTML = spinner;
    const since = auditF.since ? Date.now() - Number(auditF.since) * 86400000 : '';
    try {
      const r = await account.api(`/api/mod/audit?actor=${encodeURIComponent(auditF.actor)}&action=${encodeURIComponent(auditF.action)}&target=${encodeURIComponent(auditF.target)}&since=${since}`);
      const sel = body().querySelector('#afActor');
      if (sel && sel.options.length <= 1) sel.innerHTML = `<option value="">Alle Personen</option>${r.actors.map((a) => `<option ${auditF.actor === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}`;
      box.innerHTML = r.list.length ? `<div class="adz-list">${r.list.map((x) => actionLine(x)).join('')}</div><p class="note">${r.list.length} Einträge</p>` : '<p class="note">Keine passenden Einträge.</p>';
      bindCommon(box);
    } catch (e) { box.innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; }
  };
  const on = (id, key) => body().querySelector(id).addEventListener('change', (e) => { auditF[key] = e.target.value; reload(); });
  on('#afActor', 'actor'); on('#afAction', 'action'); on('#afSince', 'since');
  let t = 0;
  body().querySelector('#afTarget').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { auditF.target = e.target.value; reload(); }, 300); });
  reload();
}

// ---------- Server (nur Owner): Durchsage, Wartungsmodus ----------
async function renderServer() {
  loading();
  let o;
  try { o = await account.api('/api/mod/overview'); } catch (e) { return fail(e); }
  const b = o.broadcast, m = o.maintenance;
  body().innerHTML = `
    <div class="adz-sec"><h3>Durchsage an alle Spieler</h3>
      ${b ? `<div class="adz-bc ${esc(b.level)}"><b>Aktuell:</b> ${esc(b.text)}<small>${b.until ? `bis ${date(b.until)}` : 'ohne Ablauf'} · von ${esc(b.by)}</small></div>` : '<p class="note">Keine Durchsage aktiv.</p>'}
      <div class="own-form"><textarea id="bcText" rows="2" maxlength="200" placeholder="z. B. Heute 20 Uhr: Rennen auf dem Adlerkamm!"></textarea></div>
      <div class="adz-row2"><span>Art</span><div class="adz-seg" id="bcLevel"><button data-v="info" class="on">Info</button><button data-v="event">Event</button><button data-v="warn">Wichtig</button></div></div>
      <div class="adz-row2"><span>Dauer</span><div class="adz-seg" id="bcDur"><button data-v="60">1 Std.</button><button data-v="1440" class="on">1 Tag</button><button data-v="10080">7 Tage</button><button data-v="0">Unbegrenzt</button></div></div>
      <div class="acct-actions"><button class="primary" data-s="bc">Senden</button>${b ? '<button data-s="bcclear">Durchsage entfernen</button>' : ''}</div>
      <p class="note">Spieler sehen die Durchsage spätestens nach einer Minute als Banner im Menü.</p></div>
    <div class="adz-sec ${m ? 'maint-on' : ''}"><h3>Wartungsmodus ${m ? '<span class="rank-tag owner">AN</span>' : ''}</h3>
      <p class="note">Blockiert neue Einträge in die Online-Bestenlisten und zeigt allen ein Wartungs-Banner. Spielen geht weiter.</p>
      <div class="own-form"><input id="mtText" maxlength="160" placeholder="Text (optional)" value="${esc(m?.text || '')}"><button data-s="mt" class="${m ? 'ok' : 'danger'}">${m ? 'Wartung beenden' : 'Wartung starten'}</button></div></div>`;
  bindSegs();
  const val = (sel) => body().querySelector(`${sel} .on`)?.dataset.v;
  for (const x of body().querySelectorAll('[data-s]')) x.onclick = async () => {
    ui.game.audio.click();
    try {
      if (x.dataset.s === 'bc') await account.api('/api/mod/broadcast', { text: body().querySelector('#bcText').value, level: val('#bcLevel'), minutes: Number(val('#bcDur')) });
      if (x.dataset.s === 'bcclear') await account.api('/api/mod/broadcast', { clear: true });
      if (x.dataset.s === 'mt') await account.api('/api/mod/maintenance', { on: !m, text: body().querySelector('#mtText').value });
      flash('Gespeichert.');
      refreshStatus();
      renderServer();
    } catch (e) { flash(e.message, '', true); }
  };
}
