// Admin-Panel im Spiel (Taste Y, auf dem iPad die Krone im HUD). Nur für den Owner.
// Alles wirkt nur im eigenen Spiel; Fahrten mit aktiven Werkzeugen werden nie gewertet
// (keine Bestenliste, keine Sponsoren, keine Herausforderungen).

import { LOOK_OPTIONS } from './ui.js';
import { SKINS } from '../player/skins.js';
import { SPONSOR_OUTFITS } from '../game/sponsors.js';
import { store } from '../core/storage.js';
import { WEATHER } from '../game/admin-fx.js';
import { ensureAdminCss } from './notices.js';

const $ = (s) => document.querySelector(s);
const CROWN = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 18l1.5-10 5 4.5L12 5l2.5 7.5 5-4.5L21 18z" fill="currentColor"/></svg>';

// Schalter: key in game.cheats, Taste (e.code), Bereich
const TOGGLES = [
  { key: 'invisible', name: 'Unsichtbar', desc: 'Nur noch ein feiner Schimmer-Umriss', hot: 'Digit1', sec: 'rider' },
  { key: 'fly', name: 'Fliegen / Noclip', desc: 'W/S Tempo · A/D drehen · Leertaste hoch · Shift runter', hot: 'Digit2', sec: 'rider', also: { god: true } },
  { key: 'god', name: 'Unverwundbar', desc: 'Kein Sturz an Bäumen, Felsen oder bei Landungen', sec: 'rider' },
  { key: 'rocket', name: 'Raketenski', desc: 'Dauerschub mit Flammen aus den Ski', hot: 'Digit7', sec: 'rider' },
  { key: 'infBoost', name: 'Endlos-Boost', desc: 'Die Boost-Leiste bleibt immer voll', sec: 'rider' },
  { key: 'slowmo', name: 'Zeitlupe', desc: 'Die Welt läuft langsamer – Stärke unten einstellen', hot: 'Digit3', sec: 'time' },
  { key: 'freeze', name: 'Zeit anhalten', desc: 'Alles steht still, Effekte frieren ein', hot: 'Digit4', sec: 'time' },
  { key: 'freezeAva', name: 'Lawine stoppen', desc: 'Die Lawine bleibt stehen', sec: 'world' },
];
const SEGS = [
  { key: 'jump', name: 'Sprungkraft', sec: 'phys', opts: [[1, 'Normal'], [2, '×2'], [3, 'Super'], [5, 'Rakete']] },
  { key: 'gravity', name: 'Schwerkraft', sec: 'phys', opts: [[1, 'Erde'], [0.4, 'Mond'], [0.15, 'Schwebe'], [1.7, 'Schwer']] },
];
const dec = (v) => v.toFixed(1).replace('.', ',');
const SLIDERS = [
  { key: 'speed', name: 'Tempo', sec: 'phys', min: 1, max: 25, step: 0.5, fmt: (v) => (v >= 25 ? '∞' : `×${dec(v)}`) },
  { key: 'size', name: 'Größe', sec: 'rider', min: 0.3, max: 4, step: 0.1, fmt: (v) => (v < 0.7 ? `Mini ×${dec(v)}` : v > 1.6 ? `Riese ×${dec(v)}` : `×${dec(v)}`), presets: [[0.4, 'Winzig'], [1, 'Normal'], [2, 'Riese'], [3.5, 'Titan']] },
  { key: 'slowK', name: 'Zeitlupe-Stärke', sec: 'time', min: 0.05, max: 0.8, step: 0.05, fmt: (v) => `${Math.round(v * 100)} % Tempo` },
];
const ACTIONS = [
  { id: 'photo', name: 'Fotomodus', desc: 'Zeit steht, freie Kamera, Filter, Foto speichern', hot: 'KeyK', sec: 'time', run: true },
  { id: 'fireworks', name: 'Feuerwerk', desc: 'Raketen vor dir am Himmel', hot: 'Digit8', sec: 'fx' },
  { id: 'confetti', name: 'Konfetti', desc: 'Bunter Regen um den Fahrer', hot: 'Digit9', sec: 'fx' },
  { id: 'coins', name: 'Münzregen', desc: 'Nur Optik – keine echten Münzen', hot: 'Digit0', sec: 'fx' },
  { id: 'avalanche', name: 'Lawine auslösen', desc: 'Eine Lawine rollt hinter dir an (Optik)', hot: 'KeyB', sec: 'world', run: true },
];
const SECTIONS = [['rider', 'Fahrer'], ['phys', 'Physik'], ['time', 'Zeit & Kamera'], ['world', 'Wetter & Welt'], ['fx', 'Effekte'], ['tp', 'Teleport'], ['more', 'Extras & Server']];
const KEYNAME = (c) => (c ? c.replace('Digit', '').replace('Key', '') : '');
const FILTERS = [['none', 'Normal', ''], ['bw', 'S/W', 'grayscale(1) contrast(1.1)'], ['sepia', 'Sepia', 'sepia(0.8) contrast(1.05)'], ['vivid', 'Kräftig', 'saturate(1.6) contrast(1.12)'], ['cold', 'Kalt', 'hue-rotate(-12deg) saturate(1.2) brightness(1.05)'], ['warm', 'Warm', 'sepia(0.3) saturate(1.4) hue-rotate(-8deg)'], ['dream', 'Verträumt', 'brightness(1.12) saturate(1.25) contrast(0.88) blur(0.6px)']];
const fmtTod = (t) => `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.round((t % 1) * 60)).padStart(2, '0')} Uhr`;

let query = '';
let hotkeysBound = false;
let photoFilter = 'none';
let vignette = false;

function ensure() {
  let el = $('#admin');
  if (el) return el;
  ensureAdminCss();
  el = document.createElement('section');
  el.id = 'admin';
  el.className = 'screen';
  el.innerHTML = '<div class="panel adm2"></div>';
  document.body.appendChild(el);
  return el;
}

// Tastenkürzel (nur Owner, nicht beim Tippen, ohne Strg/Cmd/Alt)
export function bindAdminHotkeys(game) {
  if (hotkeysBound) return;
  hotkeysBound = true;
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !game.canAdmin()) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (game.cheats.photo && e.code !== 'KeyK') return;
    const t = TOGGLES.find((x) => x.hot === e.code);
    const a = ACTIONS.find((x) => x.hot === e.code);
    if (t) { flip(game, t); hint(game, t.name, game.cheats[t.key] ? 'AN' : 'AUS'); }
    else if (a) doAction(game, a.id, true);
    else if (e.code === 'Digit5') { setVal(game, 'jump', game.cheats.jump === 3 ? 1 : 3); hint(game, 'Supersprung', game.cheats.jump === 3 ? 'AN' : 'AUS'); }
    else if (e.code === 'Digit6') { setVal(game, 'gravity', game.cheats.gravity === 0.4 ? 1 : 0.4); hint(game, 'Mond-Schwerkraft', game.cheats.gravity === 0.4 ? 'AN' : 'AUS'); }
    else return;
    if ($('#admin')?.classList.contains('show')) render(game);
  });
}

function hint(game, text, sub) {
  if (game.mode === 'play' || game.mode === 'countdown' || game.mode === 'finished') game.ui.toast(text, sub, 1.1);
}

export function toggleAdmin(game) {
  if (!game.canAdmin()) return;
  bindAdminHotkeys(game);
  if ($('#admin')?.classList.contains('show')) return closeAdmin(game);
  if (game.cheats.photo) return;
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
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
  if (game.adminPaused) {
    game.adminPaused = false;
    if (game.mode === 'paused') {
      game.mode = game.pausedFrom || 'play';
      game.ui.setHud(true, game.touchEnabled());
      game.clock.getDelta();
    }
  }
}

const inRunOf = (game) => !!game.race && !game.race.finished;
const match = (...s) => !query || s.join(' ').toLocaleLowerCase('de-DE').includes(query);

function render(game) {
  const c = game.cheats;
  const inRun = inRunOf(game);
  const panel = $('#admin .panel');
  const scroll = panel.querySelector('.adm2-body')?.scrollTop || 0;
  const active = TOGGLES.filter((t) => c[t.key]).length + (c.speed !== 1) + (c.size !== 1) + (c.jump !== 1) + (c.gravity !== 1) + ((c.weather && c.weather !== 'orig') || c.tod != null ? 1 : 0);
  const tog = (t) => (match(t.name, t.desc) ? `<button class="adm-tog ${c[t.key] ? 'on' : ''}" data-tog="${t.key}"><b>${t.name}</b><small>${t.desc}</small>${t.hot ? `<kbd>${KEYNAME(t.hot)}</kbd>` : ''}</button>` : '');
  const act = (a) => (match(a.name, a.desc) ? `<button class="adm-tog act ${a.id === 'photo' && c.photo ? 'on' : ''}" data-act="${a.id}" ${a.run && !inRun ? 'disabled' : ''}><b>${a.name}</b><small>${a.run && !inRun ? 'nur während einer Fahrt' : a.desc}</small>${a.hot ? `<kbd>${KEYNAME(a.hot)}</kbd>` : ''}</button>` : '');
  const seg = (sg) => (match(sg.name) ? `<div class="adm-row"><span>${sg.name}${sg.key === 'jump' ? ' <kbd>5</kbd>' : sg.key === 'gravity' ? ' <kbd>6</kbd>' : ''}</span><div class="adm-seg">${sg.opts.map(([v, l]) => `<button data-seg="${sg.key}" data-v="${v}" class="${c[sg.key] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : '');
  const slider = (s) => (match(s.name) ? `<div class="adm-row"><span>${s.name} <output id="out-${s.key}">${s.fmt(c[s.key])}</output></span>
    <input type="range" class="adm-range" data-sl="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${c[s.key]}" aria-label="${s.name}">
    ${s.presets ? `<div class="adm-seg small">${s.presets.map(([v, l]) => `<button data-seg="${s.key}" data-v="${v}" class="${c[s.key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}</div>` : '');
  const sec = (id, inner) => {
    const html = inner.trim();
    if (!html) return '';
    return `<section class="adm-sec" data-sec="${id}"><h3>${SECTIONS.find((s) => s[0] === id)[1]}</h3>${html}</section>`;
  };
  const by = (s) => (x) => x.sec === s;
  const tod = c.tod;
  const touch = !!game.touchEnabled?.();
  panel.classList.toggle('touch', touch);
  panel.innerHTML = `
    <header><h2>${CROWN} Admin-Panel</h2>${active ? `<span class="adm-badge">${active} aktiv</span>` : ''}<button class="back" id="admClose" aria-label="Schließen">×</button></header>
    <div class="adm-search"><input id="admQ" type="search" placeholder="Werkzeug suchen …" value="${query.replace(/"/g, '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="adm2-body">
    <p class="adm-note">Nur für dich. Fahrten mit aktiven Werkzeugen werden <span class="adm-warn">nie gewertet</span> (keine Bestenliste, keine Sponsoren, keine Herausforderungen). ${touch ? 'Die Krone oben rechts öffnet und schließt das Panel.' : '<kbd>Y</kbd> öffnet und schließt.'}</p>
    ${sec('rider', `<div class="adm-grid">${TOGGLES.filter(by('rider')).map(tog).join('')}</div>${SLIDERS.filter(by('rider')).map(slider).join('')}`)}
    ${sec('phys', `${SLIDERS.filter(by('phys')).map(slider).join('')}${SEGS.filter(by('phys')).map(seg).join('')}`)}
    ${sec('time', `<div class="adm-grid">${TOGGLES.filter(by('time')).map(tog).join('')}${ACTIONS.filter(by('time')).map(act).join('')}</div>${SLIDERS.filter(by('time')).map(slider).join('')}`)}
    ${sec('world', `${match('Wetter Sonnig Nacht Schneesturm Abendrot') ? `<div class="adm-row"><span>Wetter</span><div class="adm-seg">${WEATHER.map(([k, l]) => `<button data-weather="${k}" class="${c.weather === k && tod == null ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
      ${match('Tageszeit Uhrzeit Nacht Morgen Abend') ? `<div class="adm-row"><span>Tageszeit <output id="out-tod">${tod == null ? 'aus' : fmtTod(tod)}</output></span>
        <input type="range" class="adm-range tod" id="admTod" min="0" max="23.75" step="0.25" value="${tod ?? 12}" aria-label="Tageszeit">
        <div class="adm-seg small"><button data-tod="7">Morgen</button><button data-tod="13">Mittag</button><button data-tod="19.5">Abend</button><button data-tod="23">Nacht</button><button data-tod="off" class="${tod == null ? 'on' : ''}">Aus</button></div></div>` : ''}
      <div class="adm-grid">${ACTIONS.filter(by('world')).map(act).join('')}${TOGGLES.filter(by('world')).map(tog).join('')}</div>`)}
    ${sec('fx', `<div class="adm-grid three">${ACTIONS.filter(by('fx')).map(act).join('')}</div>`)}
    ${match('Teleport Karte Start Checkpoint Schanze Ziel') ? sec('tp', `<div class="adm-map-wrap">${inRun && !game.world.endless ? '<canvas id="admMap" class="adm-map"></canvas><small class="adm-note">Auf die Karte tippen: dorthin teleportieren. <i style="color:#36d27a">●</i> Start · <i style="color:#2fa8ff">●</i> Checkpoint · <i style="color:#ff9a2a">▲</i> Schanze · <i style="color:#ff4b2b">●</i> Ziel · <i style="color:#ffd04d">●</i> Du</small>' : `<p class="adm-note">${game.world.endless ? 'Endless hat keine feste Karte.' : 'Die Karte gibt es während einer Fahrt.'}</p>`}</div>
      <div class="adm-seg">
        <button data-tp="start" ${inRun ? '' : 'disabled'}>Start</button><button data-tp="cp" ${inRun ? '' : 'disabled'}>Nächster CP</button><button data-tp="ramp" ${inRun ? '' : 'disabled'}>Nächste Schanze</button><button data-tp="finish" ${inRun ? '' : 'disabled'}>Vors Ziel</button>
      </div>`) : ''}
    ${sec('more', `${match('Münzen freischalten Alles aus Extras') ? '<div class="adm-row"><span>Extras</span><div class="adm-seg"><button data-x="coins">+1.000 Münzen</button><button data-x="unlock">Alles freischalten</button><button data-x="reset">Alles aus</button></div></div>' : ''}
      ${game.rescue && match('Fahrzeug Bergrettung') ? `<div class="adm-row"><span>Fahrzeug</span><div class="adm-seg"><button data-x="rescue" class="${game.rescue?.active ? 'on' : ''}">${game.rescue?.active ? 'Auf Ski/Brett wechseln (F)' : 'Bergrettung rufen (F)'}</button></div></div>` : ''}
      ${match('Server Spieler Moderation Admin-Zentrale') ? `<div class="adm-row"><span>Server</span><div class="adm-seg"><button data-x="players" ${inRun ? 'disabled' : ''}>Admin-Zentrale öffnen</button></div></div>` : ''}`)}
    <p class="adm-note" id="admMsg">${inRun ? 'Fahrt ist pausiert, solange das Panel offen ist.' : ''}</p>
    </div>`;
  panel.querySelector('.adm2-body').scrollTop = scroll;
  panel.querySelector('#admClose').onclick = () => closeAdmin(game);
  const q = panel.querySelector('#admQ');
  q.oninput = () => {
    query = q.value.trim().toLocaleLowerCase('de-DE');
    const pos = q.selectionStart;
    render(game);
    const nq = $('#admQ');
    nq.focus({ preventScroll: true });
    nq.setSelectionRange(pos, pos);
  };
  q.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAdmin(game); } };
  for (const b of panel.querySelectorAll('[data-tog]')) {
    b.onclick = () => { game.audio.click(); flip(game, TOGGLES.find((t) => t.key === b.dataset.tog)); render(game); };
  }
  for (const b of panel.querySelectorAll('[data-seg]')) {
    b.onclick = () => { game.audio.click(); setVal(game, b.dataset.seg, +b.dataset.v); render(game); };
  }
  for (const s of panel.querySelectorAll('[data-sl]')) {
    s.oninput = () => {
      const def = SLIDERS.find((x) => x.key === s.dataset.sl);
      setVal(game, def.key, +s.value);
      panel.querySelector(`#out-${def.key}`).textContent = def.fmt(+s.value);
    };
    s.onchange = () => render(game);
  }
  for (const b of panel.querySelectorAll('[data-act]')) b.onclick = () => { game.audio.click(); doAction(game, b.dataset.act); };
  for (const b of panel.querySelectorAll('[data-weather]')) b.onclick = () => { game.audio.click(); game.adminFx.setWeather(b.dataset.weather); render(game); };
  const todEl = panel.querySelector('#admTod');
  if (todEl) {
    todEl.oninput = () => { game.adminFx.setTimeOfDay(+todEl.value); panel.querySelector('#out-tod').textContent = fmtTod(+todEl.value); };
    todEl.onchange = () => render(game);
  }
  for (const b of panel.querySelectorAll('[data-tod]')) {
    b.onclick = () => {
      game.audio.click();
      if (b.dataset.tod === 'off') game.adminFx.setWeather(game.cheats.weather === 'tod' ? 'orig' : game.cheats.weather);
      else game.adminFx.setTimeOfDay(+b.dataset.tod);
      render(game);
    };
  }
  for (const b of panel.querySelectorAll('[data-tp]')) b.onclick = () => { game.audio.click(); teleport(game, b.dataset.tp); closeAdmin(game); };
  for (const b of panel.querySelectorAll('[data-x]')) b.onclick = () => { game.audio.click(); extra(game, b.dataset.x); };
  drawMap(game, panel.querySelector('#admMap'));
}

function msg(text) {
  const el = $('#admMsg');
  if (el) el.textContent = text;
}

function flip(game, t) {
  const c = game.cheats;
  c[t.key] = !c[t.key];
  if (t.also && c[t.key]) Object.assign(c, t.also);
  if (t.key === 'freeze' && !c.freeze && c.photo) stopPhoto(game);
  apply(game);
}

function setVal(game, key, v) {
  game.cheats[key] = v;
  apply(game);
}

function apply(game) {
  if (game.race && !game.race.finished && game.cheatsActive()) game.race.cheated = true;
  game.model.root.scale.setScalar(game.cheats.size);
  if (game.chase) game.applyCamDistance();
}

function doAction(game, id, fromKey = false) {
  const fx = game.adminFx;
  const inRun = inRunOf(game);
  if (id === 'photo') {
    if (game.cheats.photo) return stopPhoto(game);
    if (!inRun) { if (!fromKey) msg('Den Fotomodus gibt es während einer Fahrt.'); return; }
    closeAdmin(game);
    return startPhoto(game);
  }
  if (id === 'avalanche') {
    if (!inRun) return msg('Nur während einer Fahrt.');
    const r = fx.avalanche();
    msg(r);
    if (fromKey) hint(game, 'Lawine', r); else closeAdmin(game);
    return;
  }
  if (id === 'fireworks') fx.fireworks();
  else if (id === 'confetti') fx.confetti();
  else if (id === 'coins') fx.coinRain();
  const names = { fireworks: 'Feuerwerk!', confetti: 'Konfetti!', coins: 'Münzregen!' };
  msg(`${names[id]}${inRun ? ' Diese Fahrt zählt jetzt nicht mehr.' : ''}`);
  if (fromKey) hint(game, names[id], 'nur Optik');
  else if (inRun) closeAdmin(game);
}

// ---------- Fotomodus ----------
function startPhoto(game) {
  game.adminFx.onPhotoExit = () => stopPhoto(game);
  game.adminFx.setPhoto(true);
  document.body.classList.add('photo-mode');
  let bar = $('#photoBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'photoBar';
    document.body.appendChild(bar);
    const v = document.createElement('div');
    v.id = 'photoVignette';
    document.body.appendChild(v);
  }
  const draw = () => {
    bar.innerHTML = `<div class="pb-title"><b>Fotomodus</b><small>${game.touchEnabled() ? 'Ziehen: drehen · Zwei Finger: Zoom' : 'Ziehen: drehen · Mausrad: Zoom · WASD/Q/E: freie Kamera · Esc: beenden'}</small></div>
      <div class="adm-seg pb-filters">${FILTERS.map(([k, l]) => `<button data-f="${k}" class="${photoFilter === k ? 'on' : ''}">${l}</button>`).join('')}<button data-vig="1" class="${vignette ? 'on' : ''}">Vignette</button></div>
      <div class="pb-acts"><button data-pa="snap" class="primary">Foto speichern</button><button data-pa="exit">Beenden</button></div>`;
    for (const b of bar.querySelectorAll('[data-f]')) b.onclick = () => { game.audio.click(); photoFilter = b.dataset.f; applyFilter(game); draw(); };
    bar.querySelector('[data-vig]').onclick = () => { game.audio.click(); vignette = !vignette; applyFilter(game); draw(); };
    bar.querySelector('[data-pa="snap"]').onclick = () => { game.audio.click(); snapshot(game); };
    bar.querySelector('[data-pa="exit"]').onclick = () => { game.audio.click(); stopPhoto(game); };
  };
  draw();
  applyFilter(game);
  bar.classList.add('show');
}

function stopPhoto(game) {
  game.adminFx.setPhoto(false);
  document.body.classList.remove('photo-mode');
  $('#photoBar')?.classList.remove('show');
  game.renderer.domElement.style.filter = '';
  $('#photoVignette')?.classList.remove('show');
}

function applyFilter(game) {
  game.renderer.domElement.style.filter = FILTERS.find((f) => f[0] === photoFilter)[2];
  $('#photoVignette')?.classList.toggle('show', vignette);
}

function snapshot(game) {
  const g = game;
  g.renderer.render(g.scene, g.camera);
  const src = g.renderer.domElement;
  const cv = document.createElement('canvas');
  cv.width = src.width;
  cv.height = src.height;
  const ctx = cv.getContext('2d');
  const f = FILTERS.find((x) => x[0] === photoFilter)[2];
  if (f && 'filter' in ctx) ctx.filter = f;
  ctx.drawImage(src, 0, 0);
  ctx.filter = 'none';
  if (vignette) {
    const gr = ctx.createRadialGradient(cv.width / 2, cv.height / 2, Math.min(cv.width, cv.height) * 0.35, cv.width / 2, cv.height / 2, Math.max(cv.width, cv.height) * 0.7);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, cv.width, cv.height);
  }
  ctx.font = `italic 800 ${Math.round(cv.height * 0.035)}px "Barlow Condensed", sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.textAlign = 'right';
  ctx.fillText('GIPFELSTURM', cv.width - cv.height * 0.03, cv.height * 0.96);
  const a = document.createElement('a');
  a.download = `gipfelsturm-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.href = cv.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------- Teleport ----------
function teleport(game, where) {
  const w = game.world, sk = game.skier, r = game.race, fx = game.adminFx;
  if (!r) return;
  const loc = w.locate(sk.pos.x, sk.pos.z) || r.lastLoc;
  const prog = loc?.progress ?? 0;
  let path = w.pathById.main, s = w.start.s, lat = 0, speed = 0;
  if (where === 'cp') {
    const cp = w.checkpoints.filter((c) => c.progress > prog + 5).sort((a, b) => a.progress - b.progress)[0];
    if (cp) { path = cp.path; s = cp.s - 4; speed = 12; } else where = 'finish';
  }
  if (where === 'ramp') {
    const ramp = w.ramps.map((rp) => ({ rp, p: w.locate(rp.ox ?? 0, rp.oz ?? 0)?.progress ?? 0 })).filter((x) => x.p > prog + 10).sort((a, b) => a.p - b.p)[0];
    if (ramp) { path = ramp.rp.path ? w.pathById[ramp.rp.path] || path : path; s = ramp.rp.s - 45; lat = ramp.rp.facing ? 0 : ramp.rp.lateral || 0; speed = 18; } else where = 'finish';
  }
  if (where === 'finish') { path = w.finish.path; s = w.finish.s - 70; speed = 14; }
  fx.teleport(path, Math.max(0, s), lat, speed);
}

const MARK_COL = { start: '#36d27a', cp: '#2fa8ff', ramp: '#ff9a2a', finish: '#ff4b2b' };
function drawMap(game, cv) {
  if (!cv) return;
  const data = game.adminFx.mapData();
  if (!data) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 360, H = cv.clientHeight || 220;
  cv.width = W * dpr;
  cv.height = H * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const l of data.lines) for (const p of l.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const pad = 16;
  const k = Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, z1 - z0));
  const ox = (W - (x1 - x0) * k) / 2, oz = (H - (z1 - z0) * k) / 2;
  const P = (x, z) => [ox + (x - x0) * k, oz + (z - z0) * k];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const l of data.lines) {
    ctx.strokeStyle = l.main ? 'rgba(255,255,255,0.92)' : 'rgba(190,215,240,0.55)';
    ctx.lineWidth = l.main ? 4 : 2.5;
    ctx.beginPath();
    l.pts.forEach((p, i) => { const [x, y] = P(p.x, p.z); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  }
  ctx.font = '700 10px Barlow, sans-serif';
  for (const m of data.marks) {
    const [x, y] = P(m.x, m.z);
    ctx.fillStyle = MARK_COL[m.kind];
    ctx.beginPath();
    if (m.kind === 'ramp') { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y + 4); ctx.lineTo(x - 5, y + 4); ctx.closePath(); } else ctx.arc(x, y, m.kind === 'cp' ? 4.5 : 6, 0, Math.PI * 2);
    ctx.fill();
    if (m.kind === 'start' || m.kind === 'finish') { ctx.fillStyle = '#fff'; ctx.fillText(m.label, x + 8, y + 3); }
  }
  const sk = game.skier;
  const [rx, ry] = P(sk.pos.x, sk.pos.z);
  ctx.fillStyle = '#ffd04d';
  ctx.strokeStyle = '#10161e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(rx, ry, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  cv.onclick = (e) => {
    const r = cv.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null, bd = 16;
    for (const m of data.marks) { const [x, y] = P(m.x, m.z); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { path: m.path, s: m.s, lat: m.lat || 0 }; } }
    if (!best) {
      bd = 14;
      for (const l of data.lines) for (const p of l.pts) { const [x, y] = P(p.x, p.z); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { path: l.path, s: p.s, lat: 0 }; } }
    }
    if (!best) return msg('Bitte näher an eine Piste tippen.');
    game.audio.click();
    game.adminFx.teleport(best.path, best.s, best.lat, 10);
    closeAdmin(game);
  };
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
    if (game.cheats.photo) stopPhoto(game);
    Object.assign(game.cheats, { fly: false, god: false, speed: 1, gravity: 1, jump: 1, turn: 1, slowmo: false, infBoost: false, size: 1, freezeAva: false, invisible: false, freeze: false, rocket: false, slowK: 0.35 });
    game.adminFx.setWeather('orig');
    apply(game);
    render(game);
    msg('Alle Werkzeuge aus. Die nächste Fahrt wird wieder gewertet.');
  } else if (what === 'rescue') {
    // Owner-Schlitten: Server bestätigt die Freigabe (js/vehicles/rescue.js), Fahrt wird nicht gewertet
    closeAdmin(game);
    if (game.rescue?.active) game.rescue.toggle(); else game.rescue?.call();
  } else if (what === 'players') {
    closeAdmin(game);
    game.ui.onGo('owner');
  }
}
