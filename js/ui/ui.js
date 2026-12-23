// Menüs, HUD und Overlays. Reine DOM-Arbeit, die Spiellogik steckt in main.js.

import { QUALITY } from '../core/settings.js';
import { MODES, SPECIALS, priceOf, MEDAL_LABEL } from '../game/progress.js';
import { account } from '../core/account.js';
import { store as storeRef } from '../core/storage.js';
import { EQUIP, skinPreview, skinById } from '../player/skins.js';
import { DEFAULT_LOOK } from '../player/skier-model.js';
import { HAIR_COLORS } from '../player/hair.js';
import { renderSponsors, updateHudSponsor, menuSponsorText, sponsorFinishHtml } from './sponsors-ui.js';
import { outfitChipUrl } from '../player/sponsor-outfit.js';
import { renderShop, renderInventoryItems } from './shop-ui.js';
import { sledInventory } from '../vehicles/sled-ui.js';
import { gearKind } from '../player/gear.js';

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
  accent: { label: 'Zweitfarbe', colors: ['#15181c', '#f2f4f7', '#ff3b2f', '#1a7cf0', '#ffd400', '#2bb673', '#ff5fa2', '#6b4cff'] },
  pants: { label: 'Hose', colors: ['#1f2630', '#3b4452', '#14365f', '#4a2f22', '#f2f4f7', '#e8352b', '#2d5b3a'] },
  helmet: { label: 'Mütze / Helm', colors: ['#f4f6f8', '#111418', '#e8352b', '#1a7cf0', '#ffd400', '#ff8a00', '#2bb673'] },
  goggles: { label: 'Brille', colors: ['#ff9a1f', '#2fd3ff', '#b26bff', '#ff3b6b', '#35e08a', '#e9eef5'] },
  skis: { label: 'Ski', colors: ['#1a7cf0', '#e8352b', '#ffd400', '#111418', '#f2f4f7', '#2bb673', '#ff5fa2'] },
  gloves: { label: 'Handschuhe', colors: ['#15181c', '#e8352b', '#f2f4f7', '#1a7cf0', '#ff8a00'] },
};

for (const sp of SPECIALS) if (!LOOK_OPTIONS[sp.key].colors.includes(sp.color)) LOOK_OPTIONS[sp.key].colors.push(sp.color);

const store_hasGuestProgress = () => {
  const g = storeRef.guestSnapshot();
  return !!(g.coins || g.stars || g.medals || (g.board && Object.keys(g.board).length));
};
// Blauer Haken hinter dem Namen (vom Owner vergeben)
export const badge = (on) => (on ? '<span class="vbadge" title="Verifiziert" aria-label="verifiziert"><svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="4" transform="rotate(-12 12 12)" fill="#1d8cf8"/><path d="M7.6 12.2l3 3 5.8-6" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : '');
export const ROLE_LABEL = { owner: 'Owner', mod: 'Moderator', player: 'Spieler' };
const coin = (n) => `<span class="coin-ico"></span>${Math.round(n).toLocaleString('de-DE')}`;
const starsHtml = (have, n) => `<span class="stars-inline">${Array.from({ length: n }, (_, i) => (have[i] ? '★' : '<i>★</i>')).join('')}</span>`;
const MODE_ICON = { race: '⏱', tricks: '🤸', avalanche: '🏔', endless: '∞' };
const BOARD_KEY = (trackId, mode) => (mode === 'race' ? trackId : `${trackId}:${mode}`);
export { BOARD_KEY };

// Gesicht, Schnitt, Kopfbedeckung und Muster: frei wählbar
export const STYLE_OPTIONS = {
  skin: { label: 'Hautton', items: [['fair', 'Sehr hell'], ['light', 'Hell'], ['medium', 'Mittel'], ['olive', 'Oliv'], ['brown', 'Braun'], ['dark', 'Dunkel']] },
  face: { label: 'Gesicht', items: [['oval', 'Oval'], ['square', 'Kantig'], ['narrow', 'Schmal']] },
  eyes: { label: 'Augen', items: [['brown', 'Braun'], ['blue', 'Blau'], ['green', 'Grün'], ['grey', 'Grau']] },
  beard: { label: 'Bart', items: [['none', 'Ohne'], ['stubble', 'Dreitagebart'], ['beard', 'Vollbart']] },
  hair: { label: 'Frisur', items: [['short', 'Kurz'], ['ponytail', 'Pferdeschwanz'], ['long', 'Lang offen'], ['braids', 'Zöpfe'], ['curls', 'Locken']] },
  hairColor: { label: 'Haarfarbe', swatch: true, items: HAIR_COLORS },
  fit: { label: 'Schnitt', items: [['free', 'Freeride (weit)'], ['race', 'Rennanzug (eng)']] },
  jacketStyle: { label: 'Jackenart', items: [['shell', 'Shell'], ['anorak', 'Anorak'], ['puffer', 'Daune']] },
  pantsStyle: { label: 'Hosenschnitt', items: [['baggy', 'Baggy (weit)'], ['slim', 'Slim (schmal)']] },
  head: { label: 'Kopf', items: [['beanie', 'Mütze'], ['helmet', 'Helm'], ['skate', 'Freeride-Helm'], ['hood', 'Kapuze über Helm']] },
  goggleStyle: { label: 'Brillenform', items: [['cyl', 'Zylindrisch'], ['sphere', 'Sphärisch']] },
  gogglePos: { label: 'Brille', items: [['auto', 'Automatisch'], ['eyes', 'Auf den Augen'], ['forehead', 'Auf der Stirn']] },
  lens: { label: 'Brillenglas', items: [['mirror', 'Verspiegelt'], ['iridium', 'Regenbogen'], ['smoke', 'Getönt']] },
  hands: { label: 'Hände', items: [['gloves', 'Handschuhe'], ['mittens', 'Fäustlinge']] },
  pack: { label: 'Rucksack', items: [['none', 'Ohne'], ['pack', 'Freeride-Rucksack']] },
  pattern: { label: 'Jacken-Muster', items: [['split', 'Diagonal'], ['block', 'Brustband'], ['stripe', 'Seitenstreifen'], ['solid', 'Einfarbig']] },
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
    this.giftQueue = [];
    this.giftUntil = 0; // Echtzeit (ms), unabhängig von Zeitlupe und Bildrate
    this.giftNext = 0;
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
    $('#btnCam').addEventListener('click', (e) => { e.currentTarget.blur(); game.cycleCamera(); });
    $('#btnAdmin').addEventListener('click', (e) => { e.currentTarget.blur(); game.openAdmin(); });
    $('#btnRespawn').addEventListener('click', () => game.action('checkpoint'));
    $('#btnRespawn').addEventListener('touchstart', (e) => { e.preventDefault(); game.action('checkpoint'); }, { passive: false });
    $('#riderName').addEventListener('input', (e) => game.setName(e.target.value));
    this.bindSettings();
    this.bindAccount();
    this.boardSrc = account.online && account.current ? 'online' : 'local';
    $('#boardSrc').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      this.boardSrc = b.dataset.src;
      this.renderBoard(this.boardMode || 'time');
    });
  }

  onGo(id) {
    if (id === 'account' && !account.current && !account.accounts.length && account.online) return this.openAuth('register');
    if (id === 'back') return this.show(this.backTarget || 'menu');
    if (id === 'authback') return this.show(this.authReturn || 'menu');
    if (id === 'owner') return import('./owner.js').then((m) => m.openOwner(this));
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
    if (id === 'inventory') this.renderInventory();
    if (id === 'shop') renderShop(this);
    if (id === 'sponsors') renderSponsors(this);
    if (id === 'board') {
      for (const x of $('#boardTabs').children) x.classList.toggle('on', x.dataset.by === 'time');
      this.renderBoard('time');
    }
    if (id === 'settings') this.syncSettings();
    if (id === 'account') this.renderAccount();
    this.game.onScreen(id);
  }

  setHud(on, touch) {
    $('#hud').classList.toggle('show', on);
    $('#touch').classList.toggle('show', on && touch);
    $('#btnAdmin').hidden = !this.game.canAdmin();
    if (on) updateHudSponsor(this.game);
  }

  progress(p, text) {
    $('#loadBar').style.width = `${Math.round(p * 100)}%`;
    if (text) $('#loadText').textContent = text;
  }

  // ---------- Menü ----------
  renderMenu() {
    const t = this.game.trackDef;
    $('#menuPlaySub').textContent = t.name;
    if ($('#menuSponsorSub')) $('#menuSponsorSub').textContent = menuSponsorText(this.game);
    const best = this.game.board.best(t.id);
    $('#menuTrack').innerHTML = `
      <span class="diff ${t.difficulty}">${DIFF_LABEL[t.difficulty]}</span>
      <h3>${esc(t.name)}</h3>
      <p>${esc(t.description)}</p>
      <div class="stats">
        <div><small>Länge</small><b>${this.game.world.endless ? '∞' : (this.game.world.pathById.main.length / 1000).toFixed(1).replace('.', ',') + ' km'}</b></div>
        <div><small>Bestzeit</small><b>${best ? fmtTime(best.time) : '–'}</b></div>
        <div><small>Sterne</small><b>${starsHtml(this.game.progress.stars(t.id), (t.challenges || []).length)}</b></div>
      </div>`;
    $('#keysHint').style.display = this.game.touchEnabled() ? 'none' : '';
    this.renderChip();
    // Admin-Zentrale nur für das Team (Owner/Moderatoren; der Server prüft jede Aktion)
    let ob = document.getElementById('ownerBtn');
    if (account.isStaff && account.online && !ob) {
      ob = document.createElement('button');
      ob.id = 'ownerBtn';
      ob.className = 'owner-btn';
      ob.dataset.go = 'owner';
      ob.innerHTML = account.isOwner ? '<b>Admin-Zentrale</b><small>Owner</small>' : '<b>Moderation</b><small>Team</small>';
      document.querySelector('#menu .menu-nav').appendChild(ob);
    }
    if (ob && !(account.isStaff && account.online)) ob.remove();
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
      endless: (() => {
        const b = pr.modeBest(t.id, 'endless');
        return `<div class="best">${b == null ? 'Noch nicht gefahren' : `Bestweite ${(b / 1000).toFixed(2).replace('.', ',')} km`}</div>`;
      })(),
      avalanche: (() => {
        const b = pr.modeBest(t.id, 'avalanche');
        return `<div class="best">${b == null ? 'Noch nicht versucht' : b >= 1 ? 'Entkommen!' : `Bestweite ${Math.round(b * 100)} % der Strecke`}</div>`;
      })(),
    };
    $('#modeList').innerHTML = Object.values(MODES)
      .filter((md) => !!md.endless === !!t.endless)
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
          <h4>${esc(t.name)}</h4><p>${esc(t.subtitle)} · ${t.endless ? `Bestweite ${g.progress.modeBest(t.id, 'endless') != null ? (g.progress.modeBest(t.id, 'endless') / 1000).toFixed(2).replace('.', ',') + ' km' : '–'}` : `Bestzeit ${best ? fmtTime(best.time) : '–'}`}</p>
          <p>${starsHtml(g.progress.stars(t.id), (t.challenges || []).length)} ${g.progress.medal(t.id) ? `&nbsp;<span class="medal-dot ${g.progress.medal(t.id)}"></span>${MEDAL_LABEL[g.progress.medal(t.id)]}` : ''}</p>
          <p>${t.paths ? t.paths.map((p) => esc(p.name)).join(' · ') : 'Pisten · Tiefschnee · Wälder · Kicker · Park'}</p></div></button>`;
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
    $('#riderName').disabled = !!account.current;
    $('#riderName').title = account.current ? 'Mit Konto fährst du unter deinem Kontonamen' : '';
    $('#riderWallet').innerHTML = `${coin(pr.coins)} · <span class="stars-inline">★</span> ${pr.totalStars()}`;
    this.renderOutfits($('#riderOutfit'), () => this.renderRider());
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
    $('#riderStyle').innerHTML = Object.entries(STYLE_OPTIONS)
      .map(([key, o]) => `<div class="field"><span>${o.label}</span><div class="seg style-seg n${o.items.length}">${o.items
        .map(([v, l]) => `<button data-style="${key}" data-v="${v}" class="${(g.look[key] || DEFAULT_LOOK[key]) === v ? 'on' : ''}">${o.swatch ? `<i class="dot" style="background:${v}"></i>` : ''}${esc(l)}</button>`)
        .join('')}</div></div>`)
      .join('');
    for (const b of document.querySelectorAll('[data-style]')) {
      b.onclick = () => {
        g.audio.click();
        g.setLook({ [b.dataset.style]: b.dataset.v });
        for (const x of document.querySelectorAll(`[data-style="${b.dataset.style}"]`)) x.classList.toggle('on', x === b);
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

  // Sponsor-Outfits: nur die, die man besitzt (sonst bleibt der Bereich leer). Gesicht und Haare bleiben beim Wechsel.
  renderOutfits(el, rerender, label = 'Outfit', note = 'Sponsor-Outfit an: Die Farben unten gelten für deine eigene Kleidung. Gesicht, Frisur und Schnitt bleiben.') {
    if (!el) return;
    const g = this.game;
    const outs = g.progress.ownedOutfits();
    if (!outs.length) { el.innerHTML = ''; return; }
    const cur = g.look.outfit || 'none';
    const L = g.look;
    const own = `<button data-outfit="none" class="${cur === 'none' ? 'on' : ''}"><i class="own" style="background:linear-gradient(180deg, ${L.jacket} 0 62%, ${L.pants} 62%)"></i>Eigene Kleidung</button>`;
    el.innerHTML = `<div class="field">${label ? `<span>${esc(label)}</span>` : ''}<div class="outfit-pick">${own}${outs.map((o) => `<button data-outfit="${o.id}" class="${cur === o.id ? 'on' : ''}" title="${esc(o.name)}">${o.pro ? '<span class="pro">PRO</span>' : ''}<img src="${outfitChipUrl(o.id)}" alt="">${esc(o.short)}</button>`).join('')}</div></div>${cur !== 'none' && note ? `<p class="outfit-note">${esc(note)}</p>` : ''}`;
    for (const b of el.querySelectorAll('[data-outfit]')) {
      b.onclick = () => {
        g.audio.click();
        g.setLook({ outfit: b.dataset.outfit });
        rerender();
      };
    }
  }

  // ---------- Inventar ----------
  renderInventory() {
    const g = this.game;
    const pr = g.progress;
    const equip = gearKind(g.look); // Bergrettung: Skins für das Gerät ohne Schlitten
    $('#invWallet').innerHTML = `${coin(pr.coins)} · <span class="stars-inline">★</span> ${pr.totalStars()}`;
    const icon = {
      ski: '<svg viewBox="0 0 40 40"><path d="M12 4c2 0 2.5 2 2.5 4L15 36h-4l.5-28c0-2 .5-4 .5-4z M28 4c-2 0-2.5 2-2.5 4L25 36h4l-.5-28c0-2-.5-4-.5-4z" fill="currentColor"/></svg>',
      board: '<svg viewBox="0 0 40 40"><rect x="13" y="3" width="14" height="34" rx="7" fill="currentColor"/><rect x="15" y="12" width="10" height="3" rx="1" fill="#10161e"/><rect x="15" y="25" width="10" height="3" rx="1" fill="#10161e"/></svg>',
    };
    $('#equipPick').innerHTML = Object.values(EQUIP).map((e) => `<button data-equip="${e.id}" class="${equip === e.id ? 'on' : ''}"><b>${icon[e.id]}${esc(e.name)}</b><small>${esc(e.desc)}</small></button>`).join('');
    for (const b of document.querySelectorAll('[data-equip]')) {
      b.onclick = () => {
        g.audio.click();
        g.setLook({ equip: b.dataset.equip });
        this.renderInventory();
      };
    }
    sledInventory(this); // Owner: dritte Ausrüstung „Bergrettung“ (nur nach Server-Bestätigung)
    $('#invSkinTitle').textContent = equip === 'board' ? 'Snowboard-Skins' : 'Ski-Skins';
    const cur = equip === 'board' ? g.look.boardSkin || 'std' : g.look.skiSkin || 'std';
    // Sponsor-Skins erscheinen erst, wenn man sie hat (keine gesperrten Vorschauen)
    $('#skinGrid').innerHTML = pr.inventorySkins().map((sk) => {
      const owned = pr.skinOwned(sk.id);
      // Oberseite und Belag nebeneinander
      const url = skinPreview(sk.id, equip, g.look.skis);
      const baseUrl = skinPreview(sk.id, equip, g.look.skis, 'base');
      const art = `<i style="background-image:url(${url})"></i><i class="base" style="background-image:url(${baseUrl})"></i>`;
      const price = owned ? `<span class="price have">${cur === sk.id ? 'Ausgerüstet' : 'Im Besitz'}</span>`
        : sk.stars ? `<span class="price">★ ${sk.stars} Sterne</span>` : `<span class="price">${coin(sk.price)}</span>`;
      const cls = ['skin-card', cur === sk.id ? 'on' : '', owned ? '' : 'locked', sk.glow ? 'glow' : '', sk.holo ? 'holo' : '', sk.metal >= 0.9 || sk.id === 'ice' ? 'metal' : ''].join(' ');
      const fx = sk.glow ? 'LEUCHTET' : sk.holo ? 'HOLO' : sk.metal >= 0.9 ? 'CHROM' : '';
      return `<button class="${cls}" data-skin="${sk.id}" title="${esc(sk.desc)}">${sk.sponsor ? `<span class="tag sponsor">SPONSOR</span>` : ''}${fx ? `<span class="tag fx">${fx}</span>` : ''}<div class="art ${equip}">${art}</div><b>${esc(sk.name)}</b>${price}</button>`;
    }).join('');
    for (const b of document.querySelectorAll('[data-skin]')) {
      b.onclick = () => {
        g.audio.click();
        const id = b.dataset.skin;
        const sk = skinById(id);
        if (!pr.skinOwned(id)) {
          if (sk.sponsor) return;
          if (sk.stars) return this.invMsg(`${sk.name} wird mit ${sk.stars} Sternen freigeschaltet (du hast ${pr.totalStars()}).`);
          if (!pr.buySkin(id)) return this.invMsg(`${sk.name} kostet ${sk.price} Münzen, du hast ${pr.coins}.`);
          g.audio.coin(true);
        }
        g.setLook(equip === 'board' ? { boardSkin: id } : { skiSkin: id });
        this.renderInventory();
        this.invMsg(`${sk.name}: ${sk.desc}`, true);
      };
    }
    const box = $('#invOutfits');
    if (box) {
      this.renderOutfits(box, () => this.renderInventory(), null, 'Sponsor-Outfit an: Gesicht, Frisur und Schnitt bleiben. Eigene Farben stellst du unter Charakter ein.');
      if (box.innerHTML) box.insertAdjacentHTML('afterbegin', '<h3 class="inv-h" style="margin-top:16px">Sponsor-Outfits</h3>');
    }
    renderInventoryItems(this); // Shop-Sachen mit Filtern und „Neu“-Markierung
  }

  invMsg(text, ok = false) {
    const el = $('#invMsg');
    if (el) { el.textContent = text; el.style.color = ok ? '' : '#ffd04d'; }
  }

  riderMsg(text) {
    const el = $('#riderMsg');
    if (el) { el.textContent = text; el.style.color = '#ffd04d'; }
  }

  // ---------- Bestenliste ----------
  renderBoard(mode) {
    const g = this.game;
    const t = g.trackDef;
    this.boardMode = mode;
    $('#boardTrack').textContent = `Strecke: ${t.name} · Strecke wechseln über die Streckenauswahl`;
    const by = mode === 'race' || mode === 'time' ? 'time' : mode === 'tricks' ? 'score' : 'dist';
    const modeId = mode === 'time' ? 'race' : mode;
    const canOnline = account.online;
    const src = canOnline ? this.boardSrc : 'local';
    $('#boardSrc').style.display = canOnline ? '' : 'none';
    for (const x of $('#boardSrc').children) x.classList.toggle('on', x.dataset.src === src);
    const main = (e) => (by === 'time' ? fmtTime(e.time) : by === 'score' ? e.score.toLocaleString('de-DE') : e.escaped ? 'Entkommen' : `${Math.round(e.dist * 100)} %`);
    const sub = (e) => (by === 'time' ? `${(e.score || 0).toLocaleString('de-DE')} Pkt.` : by === 'score' ? (e.coins != null ? `${e.coins} Münzen` : fmtTime(e.time)) : fmtTime(e.time));
    // Melden-Knopf (Online, angemeldet, fremder Eintrag) – Klick behandelt js/ui/notices.js
    const rep = (e) => (src === 'online' && account.current?.token && !e.me && e.nick ? `<button class="rep-btn" data-rep="${esc(e.nick)}" data-track="${esc(t.id)}" data-mode="${modeId}" title="Eintrag melden" aria-label="Eintrag melden">⚑</button>` : '');
    const row = (e, rank) => `<div class="row-entry ${e.me ? 'me' : ''}"><span class="rk">${rank}</span><span class="nm">${e.medal ? `<span class="medal-dot ${e.medal}"></span>` : ''}${esc(e.name || e.nick || 'Fahrer')}${badge(e.verified)}${rep(e)}</span>
          <span class="v">${main(e)}</span>
          <span class="v2">${sub(e)}<br>${new Date(e.date).toLocaleDateString('de-DE')}</span></div>`;
    if (src === 'local') {
      const list = g.board.list(BOARD_KEY(t.id, modeId), by);
      $('#boardNote').textContent = account.current ? `Deine Fahrten als ${account.current.nick} auf diesem Gerät.` : 'Gespeichert auf diesem Gerät.';
      $('#boardList').innerHTML = list.length ? list.map((e, i) => row(e, i + 1)).join('') : `<div class="empty">Noch keine Einträge auf ${esc(t.name)}. Fahr die erste!</div>`;
      return;
    }
    $('#boardNote').textContent = account.current ? 'Online-Bestenliste: die beste Fahrt jedes Kontos.' : 'Online-Bestenliste. Melde dich an, um selbst eingetragen zu werden.';
    $('#boardList').innerHTML = '<div class="empty">Lade Online-Bestenliste …</div>';
    const ticket = (this.boardTicket = (this.boardTicket || 0) + 1);
    account.board(t.id, modeId).then((r) => {
      if (ticket !== this.boardTicket || this.current !== 'board') return;
      let html = r.entries.length ? r.entries.map((e) => row(e, e.rank)).join('') : `<div class="empty">Noch niemand online auf ${esc(t.name)}. Fahr die erste Zeit!</div>`;
      if (r.me && r.me.rank > r.entries.length) html += `<div class="board-sep">⋯</div>${row(r.me, r.me.rank)}`;
      if (r.total) html += `<p class="note">${r.total} Fahrer in dieser Liste</p>`;
      $('#boardList').innerHTML = html;
    }).catch((e) => {
      if (ticket !== this.boardTicket) return;
      $('#boardList').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    });
  }

  // ---------- Konten ----------
  renderChip() {
    const a = account.current;
    const chip = $('#acctChip');
    if (!account.serverConfigured && !a) { chip.style.display = 'none'; return; }
    chip.style.display = '';
    const sub = a
      ? account.status === 'expired' ? 'Bitte neu anmelden' : account.online ? (account.status === 'error' ? 'Speichern fehlgeschlagen' : 'Online gespeichert') : 'Offline'
      : 'Anmelden / Konto erstellen';
    chip.innerHTML = `<span class="av ${a ? '' : 'guest'}">${a ? esc(a.nick[0].toUpperCase()) : '?'}</span><span><span class="nm">${a ? esc(a.nick) : 'Gast'}${badge(a?.verified)}</span><small>${sub}</small></span>`;
  }

  bindAccount() {
    let tab = 'login';
    const setTab = (t) => {
      tab = t;
      for (const b of $('#authTabs').children) b.classList.toggle('on', b.dataset.tab === t);
      $('#authSubmit').innerHTML = `<b>${t === 'login' ? 'Anmelden' : 'Konto erstellen'}</b>`;
      $('#authPw').autocomplete = t === 'login' ? 'current-password' : 'new-password';
      $('#authPw').placeholder = t === 'login' ? '' : 'mindestens 8 Zeichen';
      $('#authNameHint').textContent = '';
      if (t === 'register') this.checkName?.();
      const guest = store_hasGuestProgress();
      $('#authTakeWrap').classList.toggle('hidden', t !== 'register' || !guest || !!account.current);
      $('#authErr').textContent = '';
    };
    this.setAuthTab = setTab;
    // Beim Registrieren schon beim Tippen zeigen, ob der Name frei ist
    let nameTimer = 0, nameTicket = 0;
    this.checkName = () => {
      clearTimeout(nameTimer);
      const el = $('#authNameHint');
      const nick = $('#authNick').value.trim();
      if (tab !== 'register' || !account.online || !nick) { el.textContent = ''; el.className = 'name-hint'; return; }
      nameTimer = setTimeout(async () => {
        const my = ++nameTicket;
        try {
          const r = await account.nameStatus(nick);
          if (my !== nameTicket || tab !== 'register') return;
          el.textContent = r.free ? `✓ ${r.message}` : `✗ ${r.message}`;
          el.className = `name-hint ${r.free ? 'ok' : 'bad'}`;
        } catch { el.textContent = ''; }
      }, 350);
    };
    $('#authNick').addEventListener('input', () => this.checkName());
    $('#authTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) { this.game.audio.click(); setTab(b.dataset.tab); }
    });
    $('#authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nick = $('#authNick').value.trim();
      const pw = $('#authPw').value;
      $('#authErr').textContent = '';
      $('#authSubmit').disabled = true;
      $('#authSubmit').innerHTML = '<b>Einen Moment …</b>';
      try {
        if (tab === 'login') await account.login(nick, pw);
        else await account.register(nick, pw, $('#authTake').checked && !$('#authTakeWrap').classList.contains('hidden'));
        $('#authSubmit').innerHTML = '<b>Willkommen!</b>';
        location.reload();
      } catch (err) {
        $('#authSubmit').disabled = false;
        setTab(tab);
        $('#authErr').textContent = err.message;
      }
    });
    $('#authGuest').addEventListener('click', async () => {
      this.game.audio.click();
      if (account.current) {
        await account.playAsGuest();
        location.reload();
        return;
      }
      account.chooseGuest();
      this.show('menu');
    });
    account.onStatus(() => {
      if (this.current === 'menu') this.renderChip();
      if (this.current === 'account') this.renderAccountStatus();
    });
  }

  // Anmeldebildschirm öffnen. from: Bildschirm für „Zurück“
  openAuth(t = 'login', nick = '') {
    this.authReturn = this.current && this.current !== 'auth' ? this.current : 'menu';
    this.show('auth');
    this.setAuthTab(t);
    $('#authNick').value = nick;
    $('#authPw').value = '';
    const first = account.needsAuthPrompt();
    $('#authBack').style.display = first ? 'none' : '';
    $('#authGuest').style.display = account.current ? 'none' : '';
    $('#authIntro').style.display = first || !account.accounts.length ? '' : 'none';
    if (!account.online) $('#authErr').textContent = account.serverConfigured ? 'Der Konto-Server ist gerade nicht erreichbar.' : 'Online-Konten sind auf dieser Seite noch nicht eingerichtet.';
  }

  renderAccountStatus() {
    const st = account.status;
    const a = account.current;
    const text = !account.serverConfigured ? 'nicht eingerichtet'
      : !account.online ? 'offline'
      : !a ? 'Gast'
      : st === 'saving' ? 'speichert …' : st === 'error' ? 'Speichern fehlgeschlagen' : st === 'expired' ? 'abgemeldet' : 'online gespeichert';
    $('#acctStatus').innerHTML = `<span class="sync-dot ${!account.online ? 'offline' : st}"></span>${text}`;
  }

  renderAccount() {
    const g = this.game;
    const a = account.current;
    this.renderAccountStatus();
    const pr = g.progress;
    const av = (n, guest) => `<span class="av ${guest ? 'guest' : ''}">${guest ? '?' : esc(n[0].toUpperCase())}</span>`;
    const rank = a && a.role && a.role !== 'player' ? ` · <span class="rank-tag ${a.role}">${ROLE_LABEL[a.role]}</span>` : '';
    let html = `<div class="acct-card">${av(a?.nick, !a)}<div><b>${a ? esc(a.nick) : 'Gast'}${badge(a?.verified)}</b>
      <small>${coin(pr.coins)} · <span class="stars-inline">★</span> ${pr.totalStars()}${rank} · ${a ? (account.online ? 'Fortschritt wird online gespeichert' : 'offline, wird später gespeichert') : 'Fortschritt nur auf diesem Gerät'}</small></div></div>`;
    if (!account.serverConfigured) {
      html += '<p class="note">Online-Konten sind auf dieser Seite noch nicht eingerichtet. Du spielst als Gast, dein Fortschritt bleibt auf diesem Gerät.</p>';
    } else if (!account.online) {
      html += '<p class="note">Der Konto-Server ist gerade nicht erreichbar. Du kannst trotzdem spielen und zwischen den Konten auf diesem Gerät wechseln.</p>';
    }
    if (a && account.status === 'expired') {
      html += `<div class="acct-actions" style="margin-top:12px"><button class="primary" data-acc="relogin">Neu anmelden</button></div>`;
    }
    // Konto wechseln
    html += '<h3>Konto wechseln</h3><div class="acct-list">';
    for (const x of account.accounts) {
      const on = a && x.id === a.id;
      html += `<div class="acct-row ${on ? 'on' : ''}">${av(x.nick)}<span class="nm">${esc(x.nick)}${badge(x.verified)}${on ? ' · aktiv' : ''}</span>
        ${on ? '' : `<button class="go" data-acc="switch" data-id="${x.id}">Wechseln</button>`}
        <button class="x" data-acc="forget" data-id="${x.id}" title="Von diesem Gerät entfernen" aria-label="${esc(x.nick)} von diesem Gerät entfernen">✕</button></div>`;
    }
    html += `<div class="acct-row ${a ? '' : 'on'}">${av('', true)}<span class="nm">Gast${a ? '' : ' · aktiv'}</span>${a ? '<button data-acc="guest">Wechseln</button>' : ''}</div>`;
    html += '</div>';
    if (account.online) {
      html += `<div class="acct-actions" style="margin-top:10px"><button data-acc="add">+ Anderes Konto anmelden</button><button data-acc="new">Neues Konto erstellen</button></div>`;
    }
    if (a && account.online && account.status !== 'expired') {
      html += `<h3>Einstellungen</h3><div class="acct-actions">
        <button data-acc="logout">Abmelden</button>
        <button data-acc="logoutall">Auf allen Geräten abmelden</button>
        <button data-acc="pw">Passwort ändern</button>
        <button class="danger" data-acc="del">Konto löschen</button></div>
        <div class="acct-form" id="formPw"><div class="row2"><input type="password" id="pwOld" placeholder="Altes Passwort" autocomplete="current-password"><input type="password" id="pwNew" placeholder="Neues Passwort (mind. 8 Zeichen)" autocomplete="new-password"><button data-acc="pwgo">Ändern</button></div></div>
        <div class="acct-form" id="formDel"><p class="note" style="margin:0 0 8px">Das Konto, der Online-Spielstand und alle Online-Bestzeiten werden endgültig gelöscht.</p><div class="row2"><input type="password" id="delPw" placeholder="Passwort zur Bestätigung" autocomplete="current-password"><button data-acc="delgo" style="background:#c0392b">Endgültig löschen</button></div></div>`;
    }
    html += '<p class="acct-msg" id="acctMsg"></p>';
    $('#acctBody').innerHTML = html;
    const msg = (t, cls = '') => { const el = $('#acctMsg'); el.textContent = t; el.className = `acct-msg ${cls}`; };
    for (const b of document.querySelectorAll('[data-acc]')) {
      b.onclick = async () => {
        g.audio.click();
        const id = Number(b.dataset.id);
        try {
          switch (b.dataset.acc) {
            case 'switch': msg('Wechsle Konto …'); await account.switchTo(id); location.reload(); break;
            case 'guest': msg('Wechsle zu Gast …'); await account.playAsGuest(); location.reload(); break;
            case 'forget': {
              const x = account.accounts.find((y) => y.id === id);
              if (!confirm(`${x.nick} von diesem Gerät entfernen? Der Online-Spielstand bleibt erhalten, du kannst dich jederzeit wieder anmelden.`)) return;
              const wasActive = a && a.id === id;
              if (wasActive) await account.logout(); else account.forget(id);
              if (wasActive) location.reload(); else this.renderAccount();
              break;
            }
            case 'add': this.openAuth('login'); break;
            case 'new': this.openAuth('register'); break;
            case 'relogin': this.openAuth('login', a.nick); break;
            case 'logout': msg('Melde ab …'); await account.logout(); location.reload(); break;
            case 'logoutall':
              if (!confirm('Auf allen Geräten abmelden (auch auf diesem)?')) return;
              msg('Melde überall ab …'); await account.logout(true); location.reload(); break;
            case 'pw': $('#formPw').classList.toggle('open'); $('#formDel').classList.remove('open'); break;
            case 'del': $('#formDel').classList.toggle('open'); $('#formPw').classList.remove('open'); break;
            case 'pwgo':
              await account.changePassword($('#pwOld').value, $('#pwNew').value);
              $('#formPw').classList.remove('open');
              msg('Passwort geändert. Andere Geräte wurden abgemeldet.', 'ok');
              break;
            case 'delgo':
              if (!confirm(`Konto ${a.nick} wirklich endgültig löschen?`)) return;
              await account.deleteAccount($('#delPw').value);
              location.reload();
              break;
          }
        } catch (err) {
          msg(err.message, 'err');
        }
      };
    }
  }

  onlineRank(o) {
    const el = $('#finOnline');
    if (!o || this.current !== 'finish') return;
    el.textContent = o.held ? 'Online-Bestenliste: Fahrt wird von der Moderation geprüft.' : `Online-Bestenliste: Platz ${o.rank}${o.improved ? ' · neue persönliche Bestleistung' : ''}`;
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
    const tog = (id, key) => $(id).addEventListener('change', (e) => g.updateSettings({ [key]: e.target.checked }));
    const range = (id, key, fmt) => {
      $(id).addEventListener('input', (e) => {
        g.updateSettings({ [key]: parseFloat(e.target.value) }, true);
        if (fmt) fmt(e.target.value);
      });
      $(id).addEventListener('change', (e) => g.updateSettings({ [key]: parseFloat(e.target.value) }));
    };
    range('#setRes', 'resolution', (v) => ($('#setResVal').textContent = `${Math.round(v * 100)} %`));
    range('#setCamDist', 'cameraDistance');
    range('#setAssist', 'steerAssist', (v) => ($('#setAssistVal').textContent = `${Math.round(v)} %`));
    tog('#setBoost', 'boost');
    range('#setMaster', 'master');
    range('#setMusic', 'music');
    range('#setSfx', 'sfx');
    tog('#setAutoQ', 'autoQuality');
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
    $('#setAssist').value = s.steerAssist;
    $('#setAssistVal').textContent = `${Math.round(s.steerAssist)} %`;
    $('#setBoost').checked = !!s.boost;
    $('#setMaster').value = s.master;
    $('#setMusic').value = s.music;
    $('#setSfx').value = s.sfx;
    $('#setAutoQ').checked = s.autoQuality !== false;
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
    $('#speedArc').style.strokeDashoffset = String(157 * (1 - Math.min(1, kmh / 170)));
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

  // Geschenk-Meldungen (z. B. vom Sponsor) nacheinander zeigen, auch in Menüs
  gifts(list) {
    for (const t of list || []) if (t) this.giftQueue.push(t);
    if (!this.giftUntil && this.giftQueue.length) this.nextGift();
  }

  nextGift() {
    const el = $('#giftToast');
    const t = this.giftQueue.shift();
    if (!el || !t) return;
    el.innerHTML = `${esc(t)}<small>Liegt jetzt in deinem Inventar</small>`;
    el.classList.add('show');
    this.giftUntil = performance.now() + 3200;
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
    const now = performance.now();
    if (this.giftUntil && now >= this.giftUntil) { $('#giftToast')?.classList.remove('show'); this.giftUntil = 0; this.giftNext = now + 350; }
    else if (!this.giftUntil && this.giftQueue.length && now >= this.giftNext) this.nextGift();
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
    const fsp = $('#finSponsor');
    if (fsp) { fsp.innerHTML = sponsorFinishHtml(r.sponsor); fsp.hidden = !r.sponsor; }
    $('#finOnline').textContent = account.current && account.online ? 'Online-Bestenliste wird aktualisiert …' : '';
    $('#finCoins').innerHTML = `<b>+${coin(ev.earned)}</b> &nbsp; ${ev.breakdown.map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || 'Keine Münzen diesmal'} &nbsp;·&nbsp; Kasse: ${coin(this.game.progress.coins)}`;
    this.show('finish');
  }
}

// kleine Streckenkarte als SVG aus den Kontrollpunkten (Talrichtung nach rechts)
function trackArt(t) {
  if (!t.paths) {
    // Endless: geschwungene Linie, die aus dem Bild hinausläuft
    const d = Array.from({ length: 31 }, (_, i) => `${i * 10},${(66 + Math.sin(i * 0.55) * 18 + Math.sin(i * 1.7) * 5).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 300 120" preserveAspectRatio="none"><path d="M0 60 L40 26 L70 46 L110 10 L150 42 L190 16 L230 44 L270 22 L300 34 L300 120 L0 120Z" fill="rgba(255,255,255,0.5)"/><polyline points="${d}" fill="none" stroke="#ff4b2b" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 0"/><text x="286" y="108" text-anchor="end" font-size="34" font-weight="800" fill="#1d2733">∞</text></svg>`;
  }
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
