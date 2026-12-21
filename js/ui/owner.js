// Owner-Panel: wird nur für das Owner-Konto geladen. Alle Aktionen prüft der Server noch einmal.
import { account } from '../core/account.js';
import { fmtTime, badge } from './ui.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
const num = (n) => Number(n || 0).toLocaleString('de-DE');
const MODE = { race: 'Zeitrennen', tricks: 'Trick-Attacke', avalanche: 'Lawinen-Flucht' };
const ACTION = { 'role.mod': 'Zum Moderator gemacht', 'role.player': 'Moderator-Rang entfernt', verify: 'Blauen Haken vergeben', unverify: 'Blauen Haken entfernt', 'coins.add': 'Münzen gegeben', 'coins.set': 'Münzen gesetzt', 'password.reset': 'Passwort zurückgesetzt', ban: 'Gesperrt', unban: 'Entsperrt', 'score.delete': 'Bestenlisten-Eintrag gelöscht', 'account.delete': 'Konto gelöscht' };

let ui = null;
let el = null;
let tab = 'overview';
let search = '';

function screen() {
  if (el) return el;
  el = document.createElement('section');
  el.id = 'owner';
  el.className = 'screen panel-screen';
  el.innerHTML = `<div class="panel wide owner-panel">
    <header><button class="back" data-go="menu" aria-label="Zurück">‹</button><h2>Owner-Panel</h2><span class="hdr-sub owner-tag">★ ${esc(account.current?.nick)}</span></header>
    <div class="tabs" id="ownTabs"><button data-t="overview">Übersicht</button><button data-t="players">Spieler</button><button data-t="audit">Protokoll</button></div>
    <div class="own-body" id="ownBody"></div>
  </div>`;
  document.body.appendChild(el);
  el.querySelector('#ownTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ui.game.audio.click();
    tab = b.dataset.t;
    render();
  });
  return el;
}

export function openOwner(u) {
  ui = u;
  if (!account.isOwner) return;
  screen();
  ui.show('owner');
  render();
}

const body = () => el.querySelector('#ownBody');
const loading = () => { body().innerHTML = '<p class="note">Lade …</p>'; };
const fail = (e) => { body().innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; };

function render() {
  for (const b of el.querySelectorAll('#ownTabs button')) b.classList.toggle('on', b.dataset.t === tab);
  if (tab === 'overview') return renderOverview();
  if (tab === 'players') return renderPlayers();
  return renderAudit();
}

async function renderOverview() {
  loading();
  try {
    const o = await account.api('/api/owner/overview');
    const tile = (k, v) => `<div><small>${k}</small><b>${num(v)}</b></div>`;
    body().innerHTML = `<div class="fin-grid own-grid">${tile('Konten', o.accounts)}${tile('Neu heute', o.newToday)}${tile('Neu diese Woche', o.newWeek)}${tile('Aktiv heute', o.activeToday)}${tile('Aktiv diese Woche', o.activeWeek)}${tile('Gesperrt', o.banned)}${tile('Bestenlisten-Einträge', o.scores)}</div>
      <h3>Neueste Spieler</h3>
      <div class="acct-list">${o.newest.map((p) => `<button class="acct-row own-row" data-id="${p.id}"><span class="nm">${esc(p.nick)}</span><small>${date(p.created_at)}</small></button>`).join('') || '<p class="note">Noch keine Spieler.</p>'}</div>`;
    bindRows();
  } catch (e) { fail(e); }
}

async function renderPlayers() {
  body().innerHTML = `<div class="row2 own-search"><input id="ownQ" placeholder="Spieler suchen …" value="${esc(search)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div><div id="ownList"><p class="note">Lade …</p></div>`;
  const input = body().querySelector('#ownQ');
  let t = 0;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { search = input.value; loadList(); }, 300); });
  loadList();
}

async function loadList(page = 0) {
  const box = body().querySelector('#ownList');
  if (!box) return;
  try {
    const r = await account.api(`/api/owner/players?q=${encodeURIComponent(search)}&page=${page}`);
    if (!body().querySelector('#ownList')) return;
    box.innerHTML = r.list.length
      ? `<div class="acct-list">${r.list.map((p) => `<button class="acct-row own-row ${p.banned ? 'banned' : ''}" data-id="${p.id}">
          <span class="nm">${p.owner ? '★ ' : ''}${esc(p.nick)}${badge(p.verified)}${p.mod ? ' <span class="rank-tag mod">Mod</span>' : ''}${p.banned ? ' · gesperrt' : ''}</span>
          <small><span class="coin-ico"></span>${num(p.coins)} · ★ ${p.stars} · zuletzt ${date(p.lastLogin)}</small></button>`).join('')}</div>
        <div class="acct-actions" style="margin-top:8px">${page ? '<button data-page="-1">‹ Zurück</button>' : ''}${r.more ? '<button data-page="1">Weiter ›</button>' : ''}</div>`
      : '<p class="note">Keine Spieler gefunden.</p>';
    for (const b of box.querySelectorAll('[data-page]')) b.onclick = () => loadList(page + Number(b.dataset.page));
    bindRows();
  } catch (e) { box.innerHTML = `<p class="acct-msg err">${esc(e.message)}</p>`; }
}

function bindRows() {
  for (const b of body().querySelectorAll('.own-row')) b.onclick = () => { ui.game.audio.click(); renderPlayer(Number(b.dataset.id)); };
}

function scoreText(s) {
  const mode = s.board.split(':')[1];
  if (mode === 'race') return fmtTime(s.time);
  if (mode === 'tricks') return `${num(s.score)} Punkte`;
  return s.escaped ? 'Entkommen' : `${Math.round(s.dist * 100)} %`;
}

async function renderPlayer(id) {
  loading();
  let p;
  try { p = await account.api(`/api/owner/player?id=${id}`); } catch (e) { return fail(e); }
  const back = tab === 'overview' ? 'Übersicht' : 'Spielerliste';
  body().innerHTML = `<div class="acct-actions"><button data-a="back">‹ ${back}</button></div>
    <div class="acct-card" style="margin-top:10px"><span class="av">${esc(p.nick[0].toUpperCase())}</span><div><b>${p.owner ? '★ ' : ''}${esc(p.nick)}${badge(p.verified)}</b>${p.owner ? ' <span class="rank-tag owner">Owner</span>' : p.mod ? ' <span class="rank-tag mod">Moderator</span>' : ''}
      <small>Konto Nr. ${p.id} · seit ${date(p.createdAt)} · zuletzt ${date(p.lastLogin)} · ${p.sessions} angemeldete Geräte</small>
      ${p.banned ? `<small class="own-banned">Gesperrt${p.banReason ? `: ${esc(p.banReason)}` : ''}</small>` : ''}</div></div>
    <div class="fin-grid own-grid" style="margin-top:10px"><div><small>Münzen</small><b>${num(p.coins)}</b></div><div><small>Sterne</small><b>${p.stars}</b></div><div><small>Gekaufte Teile</small><b>${p.owned}</b></div><div><small>Medaillen</small><b>${Object.keys(p.medals).length}</b></div></div>
    <h3>Rang und Haken</h3>
    <div class="acct-actions">
      ${p.owner ? '' : `<button data-a="mod" class="${p.mod ? '' : 'primary'}">${p.mod ? 'Moderator-Rang entfernen' : 'Zum Moderator machen'}</button>`}
      <button data-a="verify" class="${p.verified ? '' : 'primary'}">${p.verified ? 'Blauen Haken entfernen' : 'Blauen Haken vergeben'} ${badge(true)}</button>
    </div>
    <p class="note" style="margin-top:6px">Moderatoren haben noch keine besonderen Rechte. Der blaue Haken steht hinter dem Namen, zum Beispiel in der Bestenliste.</p>
    <h3>Münzen</h3>
    <div class="row2 own-form"><input id="ownCoins" type="number" inputmode="numeric" placeholder="Anzahl, z. B. 100"><button data-a="add">Geben</button><button data-a="sub">Abziehen</button><button data-a="set">Setzen</button></div>
    <h3>Bestenliste</h3>
    ${p.scores.length ? `<div class="acct-list">${p.scores.map((s) => `<div class="acct-row"><span class="nm">${esc(s.board.split(':')[0])} · ${MODE[s.board.split(':')[1]] || ''}</span><small>${scoreText(s)} · ${date(s.date)}</small><button class="x" data-a="score" data-board="${esc(s.board)}">Löschen</button></div>`).join('')}</div>` : '<p class="note">Keine Einträge.</p>'}
    <h3>Konto</h3>
    <div class="row2 own-form"><input id="ownPw" type="text" placeholder="Neues Passwort (mind. 8 Zeichen)" autocomplete="off"><button data-a="pw">Passwort setzen</button></div>
    ${p.owner ? '' : `<div class="row2 own-form"><input id="ownReason" placeholder="Grund (optional)"><button data-a="ban" class="${p.banned ? '' : 'danger'}">${p.banned ? 'Entsperren' : 'Sperren'}</button></div>
    <div class="row2 own-form"><input id="ownDel" placeholder="Zum Löschen „${esc(p.nick)}“ eingeben" autocomplete="off"><button data-a="del" class="danger">Konto löschen</button></div>`}
    <p class="acct-msg" id="ownMsg"></p>`;
  const msg = (t, cls = '') => { const m = body().querySelector('#ownMsg'); if (m) { m.textContent = t; m.className = `acct-msg ${cls}`; } };
  for (const b of body().querySelectorAll('[data-a]')) {
    b.onclick = async () => {
      ui.game.audio.click();
      const v = (sel) => body().querySelector(sel)?.value ?? '';
      try {
        switch (b.dataset.a) {
          case 'back': return render();
          case 'add': case 'sub': case 'set': {
            const n = Math.round(Number(v('#ownCoins')));
            if (!Number.isFinite(n) || v('#ownCoins') === '') return msg('Bitte eine Anzahl eingeben.', 'err');
            const op = b.dataset.a === 'set' ? 'set' : 'add';
            const r = await account.api('/api/owner/coins', { id, op, amount: b.dataset.a === 'sub' ? -n : n });
            await renderPlayer(id);
            return msg(`${p.nick} hat jetzt ${num(r.coins)} Münzen. Der Spieler sieht sie beim nächsten Öffnen des Spiels.`, 'ok');
          }
          case 'mod':
            await account.api('/api/owner/role', { id, role: p.mod ? 'player' : 'mod' });
            await renderPlayer(id);
            return msg(p.mod ? `${p.nick} ist kein Moderator mehr.` : `${p.nick} ist jetzt Moderator.`, 'ok');
          case 'verify':
            await account.api('/api/owner/verify', { id, on: !p.verified });
            await renderPlayer(id);
            return msg(p.verified ? 'Blauer Haken entfernt.' : `${p.nick} hat jetzt den blauen Haken. Er sieht ihn beim nächsten Öffnen des Spiels.`, 'ok');
          case 'score':
            if (!confirm(`Eintrag von ${p.nick} aus der Bestenliste löschen?`)) return;
            await account.api('/api/owner/score-delete', { id, board: b.dataset.board });
            await renderPlayer(id);
            return msg('Eintrag gelöscht.', 'ok');
          case 'pw':
            await account.api('/api/owner/password', { id, password: v('#ownPw') });
            await renderPlayer(id);
            return msg(`Neues Passwort für ${p.nick} gesetzt. Alle Geräte des Spielers wurden abgemeldet.`, 'ok');
          case 'ban':
            if (!p.banned && !confirm(`${p.nick} sperren? Der Spieler wird überall abgemeldet und verschwindet aus der Bestenliste.`)) return;
            await account.api('/api/owner/ban', { id, on: !p.banned, reason: v('#ownReason') });
            await renderPlayer(id);
            return msg(p.banned ? 'Entsperrt.' : 'Gesperrt.', 'ok');
          case 'del':
            if (!confirm(`Konto ${p.nick} endgültig löschen?`)) return;
            await account.api('/api/owner/delete', { id, confirm: v('#ownDel') });
            render();
            return;
        }
      } catch (e) { msg(e.message, 'err'); }
    };
  }
}

async function renderAudit() {
  loading();
  try {
    const list = await account.api('/api/owner/audit');
    body().innerHTML = list.length
      ? `<div class="acct-list">${list.map((r) => {
        const d = r.detail || {};
        const extra = r.action.startsWith('coins') ? ` (${num(d.before)} → ${num(d.after)})` : d.reason ? ` (${esc(d.reason)})` : d.board ? ` (${esc(d.board)})` : '';
        return `<div class="acct-row"><span class="nm">${esc(ACTION[r.action] || r.action)}: ${esc(r.target)}${extra}</span><small>${date(r.at)}</small></div>`;
      }).join('')}</div>`
      : '<p class="note">Noch keine Owner-Aktionen.</p>';
  } catch (e) { fail(e); }
}
