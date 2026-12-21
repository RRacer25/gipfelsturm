// Menüs, HUD und Overlays. Reine DOM-Arbeit, die Spiellogik steckt in main.js.

import { QUALITY } from '../core/settings.js';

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
    $('#btnPause').addEventListener('click', () => game.action('pause'));
    $('#btnRespawn').addEventListener('click', () => game.action('checkpoint'));
    $('#btnRespawn').addEventListener('touchstart', (e) => { e.preventDefault(); game.action('checkpoint'); }, { passive: false });
    $('#riderName').addEventListener('input', (e) => game.setName(e.target.value));
    this.bindSettings();
  }

  onGo(id) {
    if (id === 'back') return this.show(this.backTarget || 'menu');
    if (id === 'play') return this.game.startRun();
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
    if (id === 'tracks') this.renderTracks();
    if (id === 'rider') this.renderRider();
    if (id === 'board') this.renderBoard('time');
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
    const bestScore = this.game.board.list(t.id, 'score')[0];
    $('#menuTrack').innerHTML = `
      <span class="diff ${t.difficulty}">${DIFF_LABEL[t.difficulty]}</span>
      <h3>${esc(t.name)}</h3>
      <p>${esc(t.description)}</p>
      <div class="stats">
        <div><small>Länge</small><b>${(this.game.world.pathById.main.length / 1000).toFixed(1).replace('.', ',')} km</b></div>
        <div><small>Bestzeit</small><b>${best ? fmtTime(best.time) : '–'}</b></div>
        <div><small>Rekord</small><b>${bestScore ? bestScore.score.toLocaleString('de-DE') : '–'}</b></div>
      </div>`;
    $('#keysHint').style.display = this.game.touchEnabled() ? 'none' : '';
  }

  renderTracks() {
    const g = this.game;
    $('#trackList').innerHTML =
      g.tracks
        .map((t) => {
          const best = g.board.best(t.id);
          return `<button class="track-item ${t.id === g.trackDef.id ? 'sel' : ''}" data-track="${esc(t.id)}">
          <div class="art">${trackArt(t)}</div>
          <div class="body"><span class="diff ${t.difficulty}">${DIFF_LABEL[t.difficulty]}</span>
          <h4>${esc(t.name)}</h4><p>${esc(t.subtitle)} · Bestzeit ${best ? fmtTime(best.time) : '–'}</p>
          <p>${t.paths.map((p) => esc(p.name)).join(' · ')}</p></div></button>`;
        })
        .join('') +
      `<div class="track-item locked"><div class="art" style="background:linear-gradient(160deg,#28344a,#55657d)"></div>
       <div class="body"><h4>Weitere Strecken</h4><p>Neue Strecken lassen sich als eigene Datei in js/tracks/ ergänzen.</p></div></div>`;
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
    $('#riderName').value = g.playerName;
    $('#riderPresets').innerHTML = LOOK_PRESETS.map((p, i) => `<button data-preset="${i}">${esc(p.name)}</button>`).join('');
    for (const b of document.querySelectorAll('[data-preset]')) {
      b.onclick = () => { g.audio.click(); g.setLook(LOOK_PRESETS[+b.dataset.preset].look); this.renderRider(); };
    }
    $('#riderOptions').innerHTML = Object.entries(LOOK_OPTIONS)
      .map(([key, o]) => `<div class="field"><span>${o.label}</span><div class="swatches">${o.colors
        .map((c) => `<button data-look="${key}" data-color="${c}" class="${g.look[key] === c ? 'on' : ''}" style="background:${c}" aria-label="${o.label} ${c}"></button>`)
        .join('')}</div></div>`)
      .join('');
    for (const b of document.querySelectorAll('[data-look]')) {
      b.onclick = () => {
        g.audio.click();
        g.setLook({ [b.dataset.look]: b.dataset.color });
        for (const x of document.querySelectorAll(`[data-look="${b.dataset.look}"]`)) x.classList.toggle('on', x === b);
      };
    }
  }

  // ---------- Bestenliste ----------
  renderBoard(by) {
    const g = this.game;
    const list = g.board.list(g.trackDef.id, by);
    $('#boardList').innerHTML = list.length
      ? list.map((e, i) => `<div class="row-entry"><span class="rk">${i + 1}</span><span class="nm">${esc(e.name || 'Fahrer')}</span>
          <span class="v">${by === 'time' ? fmtTime(e.time) : e.score.toLocaleString('de-DE')}</span>
          <span class="v2">${by === 'time' ? `${e.score.toLocaleString('de-DE')} Pkt.` : fmtTime(e.time)}<br>${new Date(e.date).toLocaleDateString('de-DE')}</span></div>`).join('')
      : `<div class="empty">Noch keine Zeiten auf ${esc(g.trackDef.name)}. Fahr die erste!</div>`;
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

  hud({ time, cpText, progress, score, combo, speed, fps, doneCps }) {
    $('#hudTime').textContent = fmtTime(time);
    $('#hudCp').textContent = cpText;
    const p = Math.max(0, Math.min(1, progress));
    $('#hudFill').style.width = `${p * 100}%`;
    $('#hudDot').style.left = `${p * 100}%`;
    $('#hudScore').textContent = Math.round(score).toLocaleString('de-DE');
    const c = $('#hudCombo');
    c.textContent = combo > 1 ? `Kombo x${combo}` : 'Punkte';
    c.classList.toggle('combo', combo > 1);
    const kmh = Math.round(speed * 3.6);
    $('#hudSpeed').textContent = kmh;
    $('#speedArc').style.strokeDashoffset = String(157 * (1 - Math.min(1, kmh / 120)));
    $('#fps').textContent = fps ? `${fps} FPS` : '';
    if (this.cpEls) this.cpEls.forEach((el, i) => el.classList.toggle('done', doneCps.has(i)));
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
    $('#finTrack').textContent = r.track;
    $('#finTitle').textContent = r.rank === 1 ? 'Neue Bestzeit!' : 'Im Ziel!';
    $('#finTime').textContent = fmtTime(r.time);
    $('#finScore').textContent = r.score.toLocaleString('de-DE');
    $('#finSpeed').textContent = `${Math.round(r.maxSpeed * 3.6)} km/h`;
    $('#finCrashes').textContent = r.crashes;
    $('#finBest').textContent = `Platz ${r.rank} in der Bestenliste${r.prevBest ? ` · Vorherige Bestzeit ${fmtTime(r.prevBest)}` : ''}`;
    $('#finTrick').textContent = r.bestTrick ? `Bester Trick: ${r.bestTrick.name} (${r.bestTrick.points.toLocaleString('de-DE')} Punkte)` : 'Tipp: Mit Leertaste abspringen und in der Luft die Pfeiltasten für Saltos und Drehungen nutzen.';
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
