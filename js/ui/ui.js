// Menüs, HUD und Overlays. Reine DOM-Arbeit, die Spiellogik steckt in main.js.

import { QUALITY } from '../core/settings.js';
import { MODES, SPECIALS, priceOf, MEDAL_LABEL } from '../game/progress.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmtTime = (t) => {
  if (!isFinite(t)) return '–';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

export const DIFF_LABEL = { blau: 'LEICHT', rot: 'MITTEL', schwarz: 'SCHWER' };

export const LOOK_OPTIONS = {
  jacket: { label: 'Jacke', colors: ['#e8352b', '#ff8a00', '#ffd400', '#2bb673', '#1a7cf0', '#6b4cff', '#e83e8c', '#f2f4f7', '#1d232b'] },
  pants: { label: 'Hose', colors: ['#1f2630', '#3b4452', '#14365f', '#4a2f22', '#f2f4f7', '#e8352b', '#2d5b3a'] },
  helmet: { label: 'Helm', colors: ['#f4f6f8', '#111418', '#e8352b', '#1a7cf0', '#ffd400', '#ff8a00', '#2bb673'] },
  goggles: { label: 'Brille', colors: ['#ff9a1f', '#2fd3ff', '#b26bff', '#ff3b6b', '#35e08a', '#e9eef5'] },
  skis: { label: 'Ski', colors: ['#1a7cf0', '#e8352b', '#ffd400', '#111418', '#f2f4f7', '#2bb673', '#ff5fa2'] },
  gloves: { label: 'Handschuhe', colors: ['#15181c', '#e8352b', '#f2f4f7', '#1a7cf0', '#ff8a00'] },
};

for (const sp of SPECIALS) if (!LOOK_OPTIONS[sp.key].colors.includes(sp.color)) LOOK_OPTIONS[sp.key].colors.push(sp.color);

const coin = (n) => `<span class="coin-ico"></span>${Math.round(n).toLocaleString('de-DE')}`;
const starsHtml = (have, n) => `<span class="stars-inline">${Array.from({ length: n }, (_, i) => (have[i] ? '★' : '<i>★</i>')).join('')}</span>`;
const MODE_ICON = { race: '⏱', tricks: '🤸', avalanche: '🏔' };
const BOARD_KEY = (trackId, mode) => (mode === 'race' ? trackId : `${trackId}:${mode}`);
export { BOARD_KEY };

export const LOOK_PRESETS = [
  { name: 'Rennteam', look: { jacket: '#e8352b', pants: '#1f2630', helmet: '#f4f6f8', goggles: '#ff9a1f', skis: '#1a7cf0', gloves: '#15181c' } },
  { name: 'Gletscher', look: { jacket: '#f2f4f7', pants: '#14365f', helmet: '#1a7cf0', goggles: '#2fd3ff', skis: '#f2f4f7', gloves: '#1a7cf0' } },
  { name: 'Freeride', look: { jacket: '#ff8a00', pants: '#3b4452', helmet: '#111418', goggles: '#b26bff', skis: '#111418', gloves: '#15181c' } },
  { name: 'Retro', look: { jacket: '#6b4cff', pants: '#e83e8c', helmet: '#ffd400', goggles: '#35e08a', skis: '#ff5fa2', gloves: '#f2f4f7' } },
  { name: 'Wald', look: { jacket: '#2d5b3a', pants: '#4a2f22', helmet: '#f4f6f8', goggles: '#ff9a1f', skis: '#e8352b', gloves: '#4a2f22' } },
];

export class UI {
  constructor(game) {
    this.game = game;
    this.current = null;
    this.prev = 'menu';
    this.trickTimer = 0;
    this.toastTimer = 0;
    document.addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      const act = e.target.closest('[data-act]');
      if (go) { game.audio.click(); this.onGo(go.dataset.go); }
      if (act) { game.audio.click(); game.action(act.dataset.act); }
    });
    $('#boardTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      for (const x of $('#boardTabs').children) x.classList.toggle('on', x === b);
      this.renderBoard(b.dataset.by);
    });
    document.getElementById('modeList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b) return;
      game.audio.click();
      game.startRun(b.dataset.mode);
    });
    $('#btnPause').addEventListener('click', () => game.action('pause'));
    $('#btnRespawn').addEventListener('click', () => game.action('checkpoint'));
    $('#btnRespawn').addEventListener('touchstart', (e) => { e.preventDefault(); game.action('checkpoint'); }, { passive: false });
    $('#riderName').addEventListener('input', (e) => game.setName(e.target.value));
    this.bindSettings();
  }

  onGo(id) {
    if (id === 'back') return this.show(this.backTarget || 'menu');
    if (id === 'play') return this.game.startRun(this.game.modeId || 'race');
    this.show(id);
  }

  show(id) {
    for (const s of document.querySelectorAll('.screen')) {
      if (s.id === 'touch' || s.id === 'hud') continue;
      s.classList.toggle('show', s.id === id);
    }
    if (id === 'settings') this.backTarget = this.current === 'pause' ? 'pause' : 'menu';
    this.prev = this.current;
    this.current = id;
    if (id === 'menu') this.renderMenu();
    if (id === 'modes') this.renderModes();
    if (id === 'tracks') this.renderTracks();
    if (id === 'rider') this.renderRider();
    if (id === 'board') {
      for (const x of $('#boardTabs').children) x.classList.toggle('on', x.dataset.by === 'time');
      this.renderBoard('time');
    }
    if (id === 'settings') this.syncSettings();
    this.game.onScreen(id);
  }

  setHud(on, touch) {
    $('#hud').classList.toggle('show', on);
    $('#touch').classList.toggle('show', on && touch);
  }

  progress(p, text) {
    $('#loadBar').style.width = `${Math.round(p * 100)}%`;
    if (text) $('#loadText').textContent = text;
  }

  // ---------- Menü ----------
  renderMenu() {
    const t = this.game.trackDef;
    $('#menuPlaySub').textContent = t.name;
    const best = this.game.board.best(t.id);
    $('#menuTrack').innerHTML = `
      <span class="diff ${t.difficulty}">${DIFF_LABEL[t.difficulty]}</span>
      <h3>${esc(t.name)}</h3>
      <p>${esc(t.description)}</p>
      <div class="stats">
        <div><small>Länge</small><b>${(this.game.world.pathById.main.length / 1000).toFixed(1).replace('.', ',')} km</b></div>
        <div><small>Bestzeit</small><b>${best ? fmtTime(best.time) : '–'}</b></div>
        <div><small>Sterne</small><b>${starsHtml(this.game.progress.stars(t.id), (t.challenges || []).length)}</b></div>
      </div>`;
    $('#keysHint').style.display = this.game.touchEnabled() ? 'none' : '';
    $('#menuWallet').innerHTML = `${coin(this.game.progress.coins)} &nbsp;·&nbsp; <span class="stars-inline">★</span> ${this.game.progress.totalStars()}`;
  }

  renderModes() {
    const g = this.game;
    const t = g.trackDef;
    const pr = g.progress;
    $('#modesTrack').textContent = t.name;
    const best = g.board.best(t.id);
    const medal = pr.medal(t.id);
    const m = t.medals;
    const info = {
      race: `<div class="best">${medal ? `<span class="medal-dot ${medal}"></span>${MEDAL_LABEL[medal]} · ` : ''}Bestzeit ${best ? fmtTime(best.time) : '–'}</div>
        ${m ? `<div class="medals"><span><span class="medal-dot gold"></span>${fmtTime(m.gold)}</span><span><span class="medal-dot silver"></span>${fmtTime(m.silver)}</span><span><span class="medal-dot bronze"></span>${fmtTime(m.bronze)}</span></div>` : ''}`,
      tricks: `<div class="best">Rekord ${pr.modeBest(t.id, 'tricks') != null ? pr.modeBest(t.id, 'tricks').toLocaleString('de-DE') + ' Punkte' : '–'}</div>`,
      avalanche: (() => {
        const b = pr.modeBest(t.id, 'avalanche');
        return `<div class="best">${b == null ? 'Noch nicht versucht' : b >= 1 ? 'Entkommen!' : `Bestweite ${Math.round(b * 100)} % der Strecke`}</div>`;
      })(),
    };
    $('#modeList').innerHTML = Object.values(MODES)
      .map((md) => `<button class="mode-card" data-mode="${md.id}"><span class="ico">${MODE_ICON[md.id]}</span><h4>${md.name}</h4><p>${md.desc}</p>${info[md.id]}</button>`)
      .join('');
    const have = pr.stars(t.id);
    $('#challengeBox').innerHTML = (t.challenges || []).length
      ? `<h5>HERAUSFORDERUNGEN · ${t.name.toUpperCase()}</h5>` +
        t.challenges.map((c, i) => `<div class="chal ${have[i] ? 'done' : ''}"><span class="st">★</span><span>${esc(c.label)}</span></div>`).join('')
      : '';
  }

  renderTracks() {
    const g = this.game;
    $('#trackList').innerHTML =
      g.tracks
        .map((t) => {
          const best = g.board.best(t.id);
          return `<button class="track-item ${t.id === g.trackDef.id ? 'sel' : ''}" data-track="${esc(t.id)}">
          <div class="art" ${t.timeOfDay === 'abend' ? 'style="background:linear-gradient(160deg,#f2a27a 0%,#ffd9bf 45%,#fff3e8 60%,#e9c6b5 100%)"' : ''}>${trackArt(t)}</div>
          <div class="body"><span class="diff ${t.difficulty}">${DIFF_LABEL[t.difficulty]}</span>
          <h4>${esc(t.name)}</h4><p>${esc(t.subtitle)} · Bestzeit ${best ? fmtTime(best.time) : '–'}</p>
          <p>${starsHtml(g.progress.stars(t.id), (t.challenges || []).length)} ${g.progress.medal(t.id) ? `&nbsp;<span class="medal-dot ${g.progress.medal(t.id)}"></span>${MEDAL_LABEL[g.progress.medal(t.id)]}` : ''}</p>
          <p>${t.paths.map((p) => esc(p.name)).join(' · ')}</p></div></button>`;
        })
        .join('') +
      '';
    for (const b of document.querySelectorAll('[data-track]')) {
      b.addEventListener('click', () => {
        g.audio.click();
        g.selectTrack(b.dataset.track);
        this.show('menu');
      });
    }
  }

  // ---------- Charakter ----------
  renderRider() {
    const g = this.game;
    const pr = g.progress;
    $('#riderName').value = g.playerName;
    $('#riderWallet').innerHTML = `${coin(pr.coins)} · <span class="stars-inline">★</span> ${pr.totalStars()}`;
    const idxOf = (key, c) => LOOK_OPTIONS[key].colors.indexOf(c);
    const presetMissing = (p) => Object.entries(p.look).filter(([k, c]) => !pr.isOwned(k, c, idxOf(k, c)));
    $('#riderPresets').innerHTML = LOOK_PRESETS.map((p, i) => {
      const miss = presetMissing(p);
      const cost = miss.reduce((a, [k, c]) => a + priceOf(k, c, idxOf(k, c)).coins, 0);
      return `<button data-preset="${i}" class="${miss.length ? 'locked' : ''}">${esc(p.name)}${miss.length ? ` · ${coin(cost)}` : ''}</button>`;
    }).join('');
    for (const b of document.querySelectorAll('[data-preset]')) {
      b.onclick = () => {
        g.audio.click();
        const p = LOOK_PRESETS[+b.dataset.preset];
        const miss = presetMissing(p);
        const cost = miss.reduce((a, [k, c]) => a + priceOf(k, c, idxOf(k, c)).coins, 0);
        if (miss.length) {
          if (miss.some(([k, c]) => priceOf(k, c, idxOf(k, c)).stars) || pr.coins < cost) return this.riderMsg(`Dafür fehlen dir noch Münzen (${cost} nötig).`);
          for (const [k, c] of miss) pr.buy(k, c, idxOf(k, c));
          g.audio.coin(true);
        }
        g.setLook(p.look);
        this.renderRider();
      };
    }
    $('#riderOptions').innerHTML = Object.entries(LOOK_OPTIONS)
      .map(([key, o]) => `<div class="field"><span>${o.label}</span><div class="swatches">${o.colors
        .map((c, i) => {
          const owned = pr.isOwned(key, c, i);
          const price = priceOf(key, c, i);
          const tag = price.stars ? `★${price.stars}` : `${price.coins}`;
          return `<button data-look="${key}" data-color="${c}" data-i="${i}" class="${g.look[key] === c ? 'on' : ''} ${owned ? '' : 'locked'} ${price.stars ? 'stars' : ''}" data-price="${owned ? '' : tag}" style="background:${c}" aria-label="${o.label} ${c}${owned ? '' : ` gesperrt, ${tag}`}"></button>`;
        })
        .join('')}</div></div>`)
      .join('') + '<p class="note" id="riderMsg">Münzen sammelst du auf der Strecke. Spezialfarben schaltest du mit Sternen aus den Herausforderungen frei.</p>';
    for (const b of document.querySelectorAll('[data-look]')) {
      b.onclick = () => {
        g.audio.click();
        const key = b.dataset.look, c = b.dataset.color, i = +b.dataset.i;
        if (!pr.isOwned(key, c, i)) {
          const price = priceOf(key, c, i);
          if (price.stars) return this.riderMsg(`Wird mit ${price.stars} Sternen freigeschaltet (du hast ${pr.totalStars()}).`);
          if (!pr.buy(key, c, i)) return this.riderMsg(`Kostet ${price.coins} Münzen, du hast ${pr.coins}.`);
          g.audio.coin(true);
          g.setLook({ [key]: c });
          return this.renderRider();
        }
        g.setLook({ [key]: c });
        for (const x of document.querySelectorAll(`[data-look="${key}"]`)) x.classList.toggle('on', x === b);
      };
    }
  }

  riderMsg(text) {
    const el = $('#riderMsg');
    if (el) { el.textContent = text; el.style.color = '#ffd04d'; }
  }

  // ---------- Bestenliste ----------
  renderBoard(mode) {
    const g = this.game;
    const t = g.trackDef;
    $('#boardTrack').textContent = `Strecke: ${t.name} · Strecke wechseln über die Streckenauswahl`;
    const by = mode === 'race' || mode === 'time' ? 'time' : mode === 'tricks' ? 'score' : 'dist';
    const key = BOARD_KEY(t.id, mode === 'time' ? 'race' : mode);
    const list = g.board.list(key, by);
    const main = (e) => (by === 'time' ? fmtTime(e.time) : by === 'score' ? e.score.toLocaleString('de-DE') : e.escaped ? 'Entkommen' : `${Math.round(e.dist * 100)} %`);
    const sub = (e) => (by === 'time' ? `${(e.score || 0).toLocaleString('de-DE')} Pkt.` : by === 'score' ? `${e.coins ?? 0} Münzen` : fmtTime(e.time));
    $('#boardList').innerHTML = list.length
      ? list.map((e, i) => `<div class="row-entry"><span class="rk">${i + 1}</span><span class="nm">${e.medal ? `<span class="medal-dot ${e.medal}"></span>` : ''}${esc(e.name || 'Fahrer')}</span>
          <span class="v">${main(e)}</span>
          <span class="v2">${sub(e)}<br>${new Date(e.date).toLocaleDateString('de-DE')}</span></div>`).join('')
      : `<div class="empty">Noch keine Einträge auf ${esc(t.name)}. Fahr die erste!</div>`;
  }

  // ---------- Einstellungen ----------
  bindSettings() {
    const g = this.game;
    const seg = (id, opts, key) => {
      const el = $(id);
      el.innerHTML = opts.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        g.audio.click();
        g.updateSettings({ [key]: b.dataset.v });
        this.syncSettings();
      });
    };
    seg('#setQuality', Object.entries(QUALITY).map(([k, q]) => [k, q.label]), 'quality');
    seg('#setTouch', [['auto', 'Automatisch'], ['an', 'An'], ['aus', 'Aus']], 'touchControls');
    const range = (id, key, fmt) => {
      $(id).addEventListener('input', (e) => {
        g.updateSettings({ [key]: parseFloat(e.target.value) }, true);
        if (fmt) fmt(e.target.value);
      });
      $(id).addEventListener('change', (e) => g.updateSettings({ [key]: parseFloat(e.target.value) }));
    };
    range('#setRes', 'resolution', (v) => ($('#setResVal').textContent = `${Math.round(v * 100)} %`));
    range('#setCamDist', 'cameraDistance');
    range('#setMaster', 'master');
    range('#setMusic', 'music');
    range('#setSfx', 'sfx');
    const tog = (id, key) => $(id).addEventListener('change', (e) => g.updateSettings({ [key]: e.target.checked }));
    tog('#setSnow', 'snowfall');
    tog('#setFps', 'showFps');
    tog('#setShake', 'cameraShake');
    tog('#setSpeedFx', 'speedFx');
    tog('#setGhost', 'ghost');
  }

  syncSettings() {
    const s = this.game.settings;
    for (const b of $('#setQuality').children) b.classList.toggle('on', b.dataset.v === s.quality);
    for (const b of $('#setTouch').children) b.classList.toggle('on', b.dataset.v === s.touchControls);
    $('#setRes').value = s.resolution;
    $('#setResVal').textContent = `${Math.round(s.resolution * 100)} %`;
    $('#setCamDist').value = s.cameraDistance;
    $('#setMaster').value = s.master;
    $('#setMusic').value = s.music;
    $('#setSfx').value = s.sfx;
    $('#setSnow').checked = s.snowfall;
    $('#setFps').checked = s.showFps;
    $('#setShake').checked = s.cameraShake;
    $('#setSpeedFx').checked = s.speedFx;
    $('#setGhost').checked = s.ghost;
  }

  // ---------- HUD ----------
  buildProgress(checkpoints, total) {
    const tr = $('#hudTrack');
    for (const c of tr.querySelectorAll('.cp')) c.remove();
    this.cpEls = checkpoints.map((c) => {
      const el = document.createElement('b');
      el.className = 'cp';
      el.style.left = `${(c.progress / total) * 100}%`;
      tr.appendChild(el);
      return el;
    });
  }

  hud({ time, cpText, progress, score, combo, speed, fps, doneCps, coins = 0, ghost = null, ava = null, modeText = '', modeWarn = false, boost = 0, boosting = false }) {
    $('#hudTime').textContent = fmtTime(time);
    $('#hudCp').textContent = cpText;
    const p = Math.max(0, Math.min(1, progress));
    $('#hudFill').style.width = `${p * 100}%`;
    $('#hudDot').style.left = `${p * 100}%`;
    const gd = $('#hudGhost');
    gd.classList.toggle('on', ghost != null);
    if (ghost != null) gd.style.left = `${Math.max(0, Math.min(1, ghost)) * 100}%`;
    const av = $('#hudAva');
    av.classList.toggle('on', ava != null);
    if (ava != null) av.style.left = `${Math.max(0, Math.min(1, ava)) * 100}%`;
    $('#hudScore').textContent = Math.round(score).toLocaleString('de-DE');
    const c = $('#hudCombo');
    c.textContent = combo > 1 ? `Kombo x${combo}` : 'Punkte';
    c.classList.toggle('combo', combo > 1);
    $('#hudCoins').textContent = coins;
    const kmh = Math.round(speed * 3.6);
    $('#hudSpeed').textContent = kmh;
    $('#speedArc').style.strokeDashoffset = String(157 * (1 - Math.min(1, kmh / 140)));
    $('#fps').textContent = fps ? `${fps} FPS` : '';
    if (this.cpEls) this.cpEls.forEach((el, i) => el.classList.toggle('done', doneCps.has(i)));
    const hm = $('#hudMode');
    if (hm.innerHTML !== modeText) hm.innerHTML = modeText;
    hm.classList.toggle('warn', modeWarn);
    $('#hudBoost').style.width = `${Math.round(boost * 100)}%`;
    const bw = $('#hudBoostWrap');
    bw.classList.toggle('full', boost >= 0.999);
    bw.classList.toggle('on', boosting);
    const bb = document.getElementById('btnBoost');
    if (bb) bb.classList.toggle('ready', boost > 0.15);
  }

  setTouchHints(touch) {
    $('#hudBoostKey').textContent = touch ? 'Boost-Knopf halten' : 'Shift halten';
    $('#hudBoostWrap').classList.toggle('touch', !!touch);
  }

  delta(d) {
    const el = $('#hudDelta');
    if (d == null) { el.className = 'delta'; return; }
    el.textContent = `${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
    el.className = `delta show ${d <= 0 ? 'fast' : 'slow'}`;
    clearTimeout(this.deltaT);
    this.deltaT = setTimeout(() => (el.className = 'delta'), 3000);
  }

  bonus(text, cls = '') {
    const el = $('#bonusPop');
    el.textContent = text;
    el.className = `bonus-pop ${cls}`;
    void el.offsetWidth;
    el.className = `bonus-pop show ${cls}`;
  }

  avaFx(level) {
    $('#avafx').style.opacity = Math.max(0, Math.min(1, level)).toFixed(2);
  }

  speedFx(level, boost) {
    const el = $('#speedfx');
    const o = Math.max(0, Math.min(1, level));
    el.style.opacity = o.toFixed(2);
    el.classList.toggle('boost', boost);
    if (o > 0.01) el.style.transform = `rotate(${(Math.random() * 6).toFixed(2)}deg) scale(${(1 + Math.random() * 0.03).toFixed(3)})`;
  }

  trick(name, sub, kind = '', hold = 1.6) {
    const el = $('#trickPop');
    el.innerHTML = `<b>${esc(name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    el.className = `trick-pop show ${kind}`;
    this.trickTimer = hold;
  }

  clearTrick() {
    $('#trickPop').className = 'trick-pop';
    this.trickTimer = 0;
  }

  toast(text, sub = '', hold = 2) {
    const el = $('#toast');
    el.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    el.classList.add('show');
    this.toastTimer = hold;
  }

  hideToast() {
    $('#toast').classList.remove('show');
    this.toastTimer = 0;
  }

  countdown(text) {
    const el = $('#countdown');
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth;
    if (text) el.classList.add('pop');
  }

  setAir(on) {
    $('#touch').classList.toggle('air', on);
  }

  tick(dt) {
    if (this.trickTimer > 0 && (this.trickTimer -= dt) <= 0) this.clearTrick();
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.hideToast();
  }

  showFinish(r) {
    $('#finTrack').textContent = `${r.track} · ${MODES[r.mode].name}`;
    $('#finTitle').textContent = r.title;
    $('#finGrid').innerHTML = r.stats.map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('');
    const ev = r.eval;
    $('#finMedal').innerHTML = ev.medal
      ? `<span class="big ${ev.medal}">★</span><div>${MEDAL_LABEL[ev.medal]}-Medaille${ev.newMedal ? ' – neu!' : ''}<small>${r.nextMedal || ''}</small></div>`
      : r.nextMedal ? `<div><small>${esc(r.nextMedal)}</small></div>` : '';
    $('#finBest').textContent = r.bestLine || '';
    $('#finTrick').textContent = r.trickLine || '';
    const t = this.game.trackDef;
    $('#finStars').innerHTML = (t.challenges || [])
      .map((c, i) => `<div class="chal ${ev.stars[i] ? 'done' : ''} ${ev.newStars.includes(i) ? 'new' : ''}"><span class="st">★</span><span>${esc(c.label)}${ev.newStars.includes(i) ? ' – geschafft!' : ''}</span></div>`)
      .join('');
    $('#finCoins').innerHTML = `<b>+${coin(ev.earned)}</b> &nbsp; ${ev.breakdown.map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || 'Keine Münzen diesmal'} &nbsp;·&nbsp; Kasse: ${coin(this.game.progress.coins)}`;
    this.show('finish');
  }
}

// kleine Streckenkarte als SVG aus den Kontrollpunkten (Talrichtung nach rechts)
function trackArt(t) {
  const pts = t.paths.flatMap((p) => p.points.map((q) => [q[0], q[1]]));
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const W = 300, H = 120, midX = (minX + maxX) / 2;
  const map = (p) => `${(14 + ((p[1] - minZ) / (maxZ - minZ)) * (W - 28)).toFixed(1)},${(H * 0.55 + ((p[0] - midX) / (maxX - minX + 1)) * H * 0.7).toFixed(1)}`;
  const lines = t.paths.map((p, i) => {
    const d = [...(p.from ? [p.from] : []), ...p.points.map((q) => [q[0], q[1]]), ...(p.to ? [p.to] : [])].map(map).join(' ');
    return `<polyline points="${d}" fill="none" stroke="${i === 0 ? '#ff4b2b' : '#1d2733'}" stroke-width="${i === 0 ? 4 : 2.5}" stroke-linecap="round" stroke-linejoin="round" ${i ? 'stroke-dasharray="6 5"' : ''}/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="M0 60 L40 26 L70 46 L110 10 L150 42 L190 16 L230 44 L270 22 L300 34 L300 120 L0 120Z" fill="rgba(255,255,255,0.5)"/>${lines.join('')}</svg>`;
}
