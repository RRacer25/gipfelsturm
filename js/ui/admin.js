// Admin-Panel im Spiel (Taste Y). Nur für den Owner, später auch für Moderatoren.
// Alles wirkt nur im eigenen Spiel; Fahrten mit aktiven Werkzeugen werden nicht gewertet.

import { LOOK_OPTIONS } from './ui.js';
import { SKINS } from '../player/skins.js';
import { SPONSOR_OUTFITS } from '../game/sponsors.js';
import { store } from '../core/storage.js';

const $ = (s) => document.querySelector(s);
const CROWN = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 18l1.5-10 5 4.5L12 5l2.5 7.5 5-4.5L21 18z" fill="currentColor"/></svg>';

const TOGGLES = [
  { key: 'fly', name: 'Fliegen', desc: 'W/S Tempo · A/D drehen · Leertaste hoch · Shift runter' },
  { key: 'god', name: 'Unverwundbar', desc: 'Kein Sturz an Bäumen, Felsen oder bei Landungen' },
  { key: 'slowmo', name: 'Zeitlupe', desc: 'Die Welt läuft in Zeitlupe – perfekt für Tricks' },
  { key: 'infBoost', name: 'Endlos-Boost', desc: 'Die Boost-Leiste bleibt immer voll' },
  { key: 'freezeAva', name: 'Lawine stoppen', desc: 'Die Lawine bleibt stehen' },
];
const SEGS = [
  { key: 'speed', name: 'Tempo', opts: [[1, 'Normal'], [1.5, '×1,5'], [2, '×2'], [3, '×3']] },
  { key: 'gravity', name: 'Schwerkraft', opts: [[1, 'Erde'], [0.4, 'Mond'], [0.15, 'Schwebe'], [1.7, 'Schwer']] },
  { key: 'jump', name: 'Sprungkraft', opts: [[1, 'Normal'], [2, '×2'], [3, '×3'], [5, 'Rakete']] },
  { key: 'size', name: 'Größe', opts: [[0.5, 'Mini'], [1, 'Normal'], [2, 'Riese'], [3.5, 'Titan']] },
];

function ensure() {
  let el = $('#admin');
  if (el) return el;
  el = document.createElement('section');
  el.id = 'admin';
  el.className = 'screen';
  el.innerHTML = '<div class="panel"></div>';
  document.body.appendChild(el);
  return el;
}

export function toggleAdmin(game) {
  if (!game.canAdmin()) return;
  if ($('#admin')?.classList.contains('show')) return closeAdmin(game);
  const el = ensure();
  // während der Fahrt anhalten, damit man in Ruhe klicken kann
  if (game.mode === 'play' || game.mode === 'countdown') {
    game.pausedFrom = game.mode;
    game.mode = 'paused';
    game.adminPaused = true;
    game.audio.silenceRide();
    game.ui.setHud(true, false);
  }
  render(game);
  el.classList.add('show');
}

export function closeAdmin(game) {
  $('#admin')?.classList.remove('show');
  if (game.adminPaused) {
    game.adminPaused = false;
    if (game.mode === 'paused') {
      game.mode = game.pausedFrom || 'play';
      game.ui.setHud(true, game.touchEnabled());
      game.clock.getDelta();
    }
  }
}

function render(game) {
  const c = game.cheats;
  const inRun = !!game.race && !game.race.finished;
  const panel = $('#admin .panel');
  panel.innerHTML = `
    <header><h2>${CROWN} Admin-Panel</h2><button class="back" id="admClose" aria-label="Schließen">×</button></header>
    <p class="adm-note">Nur für dich sichtbar. Fahrten mit aktiven Werkzeugen werden <span class="adm-warn">nicht gewertet</span> und kommen in keine Bestenliste. Y öffnet und schließt das Panel.</p>
    <div class="adm-row"><span>Werkzeuge</span><div class="adm-grid">
      ${TOGGLES.map((t) => `<button class="adm-tog ${c[t.key] ? 'on' : ''}" data-tog="${t.key}"><b>${t.name}</b><small>${t.desc}</small></button>`).join('')}
    </div></div>
    ${SEGS.map((sg) => `<div class="adm-row"><span>${sg.name}</span><div class="adm-seg">${sg.opts.map(([v, l]) => `<button data-seg="${sg.key}" data-v="${v}" class="${c[sg.key] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`).join('')}
    <div class="adm-row"><span>Teleport${inRun ? '' : ' (nur während einer Fahrt)'}</span><div class="adm-seg">
      <button data-tp="start" ${inRun ? '' : 'disabled'}>Start</button>
      <button data-tp="cp" ${inRun ? '' : 'disabled'}>Nächster Checkpoint</button>
      <button data-tp="ramp" ${inRun ? '' : 'disabled'}>Nächste Schanze</button>
      <button data-tp="finish" ${inRun ? '' : 'disabled'}>Vors Ziel</button>
    </div></div>
    <div class="adm-row"><span>Extras</span><div class="adm-seg">
      <button data-x="coins">+1.000 Münzen</button>
      <button data-x="unlock">Alles freischalten</button>
      <button data-x="reset">Alles aus</button>
    </div></div>
    <div class="adm-row"><span>Server</span><div class="adm-seg">
      <button data-x="players" ${inRun ? 'disabled' : ''}>Spieler verwalten</button>
    </div></div>
    <p class="adm-note" id="admMsg">${inRun ? 'Fahrt ist pausiert, solange das Panel offen ist.' : ''}</p>`;
  panel.querySelector('#admClose').onclick = () => closeAdmin(game);
  for (const b of panel.querySelectorAll('[data-tog]')) {
    b.onclick = () => {
      game.audio.click();
      c[b.dataset.tog] = !c[b.dataset.tog];
      apply(game);
      render(game);
    };
  }
  for (const b of panel.querySelectorAll('[data-seg]')) {
    b.onclick = () => {
      game.audio.click();
      c[b.dataset.seg] = +b.dataset.v;
      apply(game);
      render(game);
    };
  }
  for (const b of panel.querySelectorAll('[data-tp]')) {
    b.onclick = () => {
      game.audio.click();
      teleport(game, b.dataset.tp);
      closeAdmin(game);
    };
  }
  for (const b of panel.querySelectorAll('[data-x]')) {
    b.onclick = () => {
      game.audio.click();
      extra(game, b.dataset.x);
    };
  }
}

function msg(text) {
  const el = $('#admMsg');
  if (el) el.textContent = text;
}

function apply(game) {
  if (game.race && game.cheatsActive()) game.race.cheated = true;
  game.model.root.scale.setScalar(game.cheats.size);
  if (game.chase) game.applyCamDistance();
}

function teleport(game, where) {
  const w = game.world, sk = game.skier, r = game.race;
  if (!r) return;
  r.cheated = true;
  const loc = w.locate(sk.pos.x, sk.pos.z) || r.lastLoc;
  const prog = loc?.progress ?? 0;
  let path = w.pathById.main, s = w.start.s, lat = 0, speed = 0;
  if (where === 'cp') {
    const cp = w.checkpoints.filter((c) => c.progress > prog + 5).sort((a, b) => a.progress - b.progress)[0];
    if (cp) { path = cp.path; s = cp.s - 4; speed = 12; } else where = 'finish';
  }
  if (where === 'ramp') {
    const ramp = w.ramps.map((rp) => ({ rp, p: w.locate(...rampXZ(rp))?.progress ?? 0 })).filter((x) => x.p > prog + 10).sort((a, b) => a.p - b.p)[0];
    if (ramp) { path = ramp.rp.path ? w.pathById[ramp.rp.path] || path : path; s = ramp.rp.s - 45; lat = ramp.rp.lateral || 0; speed = 18; } else where = 'finish';
  }
  if (where === 'finish') { path = w.finish.path; s = w.finish.s - 70; speed = 14; }
  const a = path.at(Math.max(0, s), {});
  const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
  sk.placeAt(x, z, Math.atan2(a.tx, a.tz), speed);
  sk.state = 'ride';
  r.lastLoc = w.locate(x, z);
  r.offTimer = 0;
  r.crashTimer = 0;
  game.chase.snap(sk);
}

function rampXZ(rp) {
  return [rp.ox ?? rp.x ?? 0, rp.oz ?? rp.z ?? 0];
}

function extra(game, what) {
  const pr = game.progress;
  if (what === 'coins') {
    pr.addCoins(1000);
    msg(`+1.000 Münzen · Kasse: ${pr.coins.toLocaleString('de-DE')}`);
  } else if (what === 'unlock') {
    const owned = { ...pr.owned };
    for (const [k, o] of Object.entries(LOOK_OPTIONS)) for (const col of o.colors) owned[`${k}:${col}`] = true;
    for (const sk of SKINS) owned[`skin:${sk.id}`] = true;
    for (const o of SPONSOR_OUTFITS) owned[`outfit:${o.id}`] = true;
    store.set('owned', owned);
    msg('Alle Farben, Skins und Outfits freigeschaltet.');
  } else if (what === 'reset') {
    Object.assign(game.cheats, { fly: false, god: false, speed: 1, gravity: 1, jump: 1, turn: 1, slowmo: false, infBoost: false, size: 1, freezeAva: false });
    apply(game);
    render(game);
    msg('Alle Werkzeuge aus. Die nächste Fahrt wird wieder gewertet.');
  } else if (what === 'players') {
    closeAdmin(game);
    game.ui.onGo('owner');
  }
}
