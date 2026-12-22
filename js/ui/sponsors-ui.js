// Sponsoren-Bildschirm, Sponsor-Abzeichen im HUD und Sponsor-Block in der Zielanzeige.
import { SPONSORS, TYPE_LABEL, Sponsors, sponsorById, logoUrl, baseSkinId, proSkinId } from '../game/sponsors.js';
import { skinPreview } from '../player/skins.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const coin = (n) => `<span class="coin-ico"></span>${Math.round(n).toLocaleString('de-DE')}`;
const tierHtml = (t) => `<span class="sp-tier" title="Stufe ${t}">${'★'.repeat(t)}<i>${'★'.repeat(3 - t)}</i></span>`;
const fmtGoal = (g) => (g.type === 'dist' ? `${(g.have / 1000).toFixed(1).replace('.', ',')}/${(g.value / 1000).toLocaleString('de-DE')} km`
  : g.type === 'speed' ? `${Math.round(g.have)}/${g.value} km/h` : `${Math.round(g.have).toLocaleString('de-DE')}/${g.value.toLocaleString('de-DE')}`);

function goalsHtml(goals, showProgress) {
  return goals.map((g) => {
    const p = Math.round((g.have / g.value) * 100);
    return `<div class="sp-goal ${g.done ? 'done' : ''}"><span>${g.done ? '✓ ' : ''}${esc(g.label)}</span>${showProgress ? `<em>${fmtGoal(g)}</em><i><b style="width:${p}%"></b></i>` : ''}</div>`;
  }).join('');
}

function gearHtml(sp, game, owns) {
  const col = game.look?.skis || '#1a7cf0';
  const one = (id, kind, label, have) => `<figure class="${have ? '' : 'locked'}" title="${esc(label)}"><div class="art ${kind}"><i style="background-image:url(${skinPreview(id, kind, col)})"></i></div><figcaption>${esc(label)}</figcaption></figure>`;
  return one(baseSkinId(sp.id), 'ski', 'Ski', owns(baseSkinId(sp.id)))
    + one(baseSkinId(sp.id), 'board', 'Board', owns(baseSkinId(sp.id)))
    + one(proSkinId(sp.id), 'ski', 'Pro', owns(proSkinId(sp.id)))
    + one(proSkinId(sp.id), 'board', 'Pro', owns(proSkinId(sp.id)));
}

export function renderSponsors(ui) {
  const g = ui.game;
  const spx = g.sponsors;
  const st = spx.state;
  const pr = g.progress;
  const act = spx.active;
  $('#spWallet').innerHTML = `${coin(pr.coins)} · <span class="stars-inline">★</span> ${pr.totalStars()}`;
  $('#spActive').innerHTML = act
    ? `<img src="${logoUrl(act, 240, 80)}" alt=""><div><b>Du fährst für ${esc(act.full || act.name)}</b><small>${st.done[act.id] ? 'Vertrag erfüllt' : `${spx.goals(act).filter((x) => x.done).length}/${act.goals.length} Ziele`} · ${coin(act.perRun)} pro Fahrt · bisher verdient ${coin(st.earned[act.id] || 0)}</small></div>`
    : '<div><b>Noch kein Sponsor</b><small>Unterschreib einen Vertrag: Du bekommst Ski und Board mit Firmen-Logo, Handgeld pro Fahrt und eine Prämie für erfüllte Ziele.</small></div>';
  $('#spList').innerHTML = SPONSORS.map((sp) => {
    const rq = spx.requirement(sp);
    const isAct = st.active === sp.id;
    const done = !!st.done[sp.id];
    const locked = !rq.ok && !isAct;
    const confirm = ui.spConfirm === sp.id;
    let btn;
    if (isAct) btn = '<button class="sp-btn on" disabled>Aktiv</button><button class="sp-leave" data-leave="1">Vertrag kündigen</button>';
    else if (locked) btn = '<button class="sp-btn" disabled>Gesperrt</button>';
    else if (confirm) btn = `<button class="sp-btn warn" data-sign="${sp.id}">Wirklich wechseln?</button>`;
    else btn = `<button class="sp-btn" data-sign="${sp.id}">Vertrag unterschreiben</button>`;
    const confirmNote = confirm && act && !st.done[act.id] ? `<p class="sp-warn">Dein Fortschritt bei ${esc(act.name)} geht verloren.</p>` : '';
    return `<article class="sp-card ${isAct ? 'active' : ''} ${locked ? 'locked' : ''} ${done ? 'done' : ''}" style="--sp:${sp.colors.main};--sp2:${sp.colors.accent}">
      <div class="sp-logo"><img src="${logoUrl(sp, 360, 120)}" alt="${esc(sp.name)}">${done ? '<span class="sp-badge">ERFÜLLT</span>' : isAct ? '<span class="sp-badge act">AKTIV</span>' : ''}</div>
      <div class="sp-body">
        <div class="sp-meta"><span>${esc(TYPE_LABEL[sp.type])}</span>${tierHtml(sp.tier)}</div>
        <p class="sp-pitch">${esc(sp.pitch)}</p>
        <div class="sp-goals">${goalsHtml(spx.goals(sp), isAct || done)}</div>
        <div class="sp-rewards"><span>${coin(sp.perRun)} pro Fahrt</span><span>Prämie ${coin(sp.reward)} + Pro-Modell</span></div>
        <div class="sp-gear">${gearHtml(sp, g, (id) => pr.skinOwned(id))}</div>
        <p class="sp-req ${rq.ok ? 'ok' : ''}">${rq.ok ? (sp.req ? '✓ ' : '') + esc(Sponsors.reqText(sp)) : `🔒 ${esc(rq.missing.join(' · '))}`}</p>
        ${confirmNote}
        <div class="sp-actions">${btn}</div>
      </div>
    </article>`;
  }).join('');
  if (!ui.spBound) {
    ui.spBound = true;
    $('#spList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-sign],[data-leave]');
      if (!b || b.disabled) return;
      g.audio.click();
      if (b.dataset.leave) {
        if (ui.spConfirm !== 'leave') { ui.spConfirm = 'leave'; b.textContent = 'Wirklich kündigen?'; return; }
        ui.spConfirm = null;
        spx.leave();
        g.refreshSponsor();
        spMsg('Vertrag gekündigt. Deine Sponsor-Ski und -Boards behältst du.');
        renderSponsors(ui);
        return;
      }
      const id = b.dataset.sign;
      const cur = spx.state.active;
      const curSp = sponsorById(cur);
      // Wechsel mit offenem Fortschritt: zweimal tippen
      if (cur && cur !== id && !spx.state.done[cur] && ui.spConfirm !== id) {
        ui.spConfirm = id;
        renderSponsors(ui);
        spMsg(`Wechseln? Der Vertrag mit ${curSp.name} endet, sein Fortschritt geht verloren.`, true);
        return;
      }
      ui.spConfirm = null;
      const r = spx.sign(id);
      if (r.ok) { g.audio.coin?.(true); g.refreshSponsor(); }
      spMsg(r.msg, !r.ok);
      renderSponsors(ui);
    });
  }
}

function spMsg(text, warn = false) {
  const el = $('#spMsg');
  if (el) { el.textContent = text; el.style.color = warn ? '#ffd04d' : '#8fe3a8'; }
}

// Kleines Logo oben links im HUD: „du fährst für …“
export function updateHudSponsor(game) {
  const el = $('#hudSponsor');
  if (!el) return;
  const sp = game.sponsors?.active;
  if (!sp) { el.innerHTML = ''; el.hidden = true; return; }
  if (el.dataset.id !== sp.id || !el.innerHTML) {
    el.dataset.id = sp.id;
    el.innerHTML = `<small>Team</small><img src="${logoUrl(sp, 240, 80)}" alt="${esc(sp.name)}">`;
  }
  el.hidden = false;
}

export function menuSponsorText(game) {
  const sp = game.sponsors?.active;
  return sp ? `Team ${sp.name}` : 'Verträge & Logo-Skins';
}

// Sponsor-Block in der Zielanzeige
export function sponsorFinishHtml(res) {
  if (!res) return '';
  const sp = sponsorById(res.id);
  if (!sp) return '';
  const head = res.completed ? `Vertrag erfüllt! +${coin(res.reward)} und das ${esc(sp.name)} Pro-Modell`
    : res.newGoals.length ? `Sponsor-Ziel geschafft: ${esc(res.newGoals.join(' · '))}`
      : res.bonus ? `Handgeld von ${esc(sp.name)}: +${coin(res.bonus)}` : (res.mode === 'endless' ? `Zu kurz für Handgeld (mind. 15 s und 150 m)` : `Zu kurz für Handgeld (mind. 15 s)`);
  const goals = res.goals.map((g) => `<span class="${g.done ? 'done' : ''}">${g.done ? '✓' : '○'} ${esc(g.label)}${g.done ? '' : ` <em>${fmtGoal(g)}</em>`}</span>`).join('');
  return `<img src="${logoUrl(sp, 240, 80)}" alt=""><div><b class="${res.completed || res.newGoals.length ? 'new' : ''}">${head}</b><small>${goals}</small></div>`;
}
