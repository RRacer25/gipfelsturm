// Shop-Bildschirm und die Shop-Sachen im Inventar (Filter, „Neu“-Markierung, Anziehen/Ausziehen).
// Beim Auswählen probiert der Fahrer das Teil an (Vorschau, ohne zu speichern); Ski/Bretter drehen sich daneben.

import * as THREE from 'three';
import {
  CATALOG, CATS, RARITY, BUNDLES, dailyOffers, priceToday, isOwned, buyItem, buyBundle, bundlePrice,
  secondsToMidnight, dayKey, lookPatch, unequipPatch, isEquipped, newKeys, clearNew,
} from '../game/shop.js';
import { skinPreview, skinById } from '../player/skins.js';
import { shopOutfitChipUrl, hatChipUrl, lensChipUrl, gloveChipUrl, packChipUrl } from '../player/shop-outfits.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const coin = (n) => `<span class="coin-ico"></span>${Math.round(n).toLocaleString('de-DE')}`;
const catName = (id) => CATS.find((c) => c.id === id)?.name || id;

// ---------- Vorschau (Anprobieren) ----------
export function setShopPreview(game, item) {
  if (!item) return endShopPreview(game);
  const patch = lookPatch(item, game.look);
  if (item.cat === 'lens') patch.gogglePos = 'eyes';
  game.previewLook = { ...game.look, ...patch };
  game.previewItem = item;
  game.model?.setLook(game.previewLook);
}
export function endShopPreview(game) {
  if (!game.previewLook) return;
  game.previewLook = null;
  game.previewItem = null;
  game.model?.setLook(game.look);
}

// Kamera im Shop: Fahrer rechts neben der Liste, langsame Fahrt um ihn herum; Brillen/Helme näher am Kopf
export class ShopCamera {
  constructor() {
    this.t = 0;
    this.v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.q = new THREE.Quaternion();
    this.zoom = 0;
  }
  update(dt, camera, root, item) {
    this.t += dt;
    const head = item && (item.cat === 'hat' || item.cat === 'lens');
    const hands = item && item.cat === 'glove';
    const back = item && (item.cat === 'pack' || item.cat === 'trail');
    this.zoom += ((head ? 1 : hands ? 0.45 : 0) - this.zoom) * Math.min(1, dt * 3);
    const [pos, fwd, right, tgt] = this.v;
    root.getWorldPosition(pos);
    root.getWorldQuaternion(this.q);
    fwd.set(0, 0, 1).applyQuaternion(this.q); fwd.y = 0; fwd.normalize();
    right.set(fwd.z, 0, -fwd.x);
    const swing = Math.sin(this.t * 0.35) * 0.55 + (back ? 1.9 : 0);
    const dist = 3.3 - this.zoom * 1.55 + (back ? 0.6 : 0);
    const dir = fwd.clone().multiplyScalar(Math.cos(swing)).addScaledVector(right, Math.sin(swing));
    camera.position.copy(pos).addScaledVector(dir, dist);
    camera.position.y += 1.15 + this.zoom * 0.55;
    // Fahrer rechts vom Panel: Ziel entlang der Bildschirm-Rechten (nicht der Fahrer-Rechten) nach links schieben,
    // damit es auch bei der Rückansicht (Rucksack/Spur) passt
    const wide = camera.aspect > 1.1;
    right.set(dir.z, 0, -dir.x).normalize(); // Blick geht entlang -dir; Bildschirm-rechts = (-dir) x oben
    tgt.copy(pos).addScaledVector(right, (wide ? -0.62 : 0.2) * (1 - this.zoom * 0.7));
    tgt.y += 0.95 + this.zoom * 0.72;
    camera.lookAt(tgt);
  }
}

// ---------- Vorschaubilder ----------
const trailCache = new Map();
function trailChipUrl(id) {
  if (trailCache.has(id)) return trailCache.get(id);
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#0d1420'; g.fillRect(0, 0, 96, 96);
  let s = id.length * 7;
  const R = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 70; i++) {
    const t = i / 70, x = 10 + t * 76, y = 70 - Math.sin(t * 3.2) * 30 + (R() - 0.5) * 16;
    let col = '#ffffff';
    if (id === 'tr_ember') col = `hsl(${10 + R() * 30},100%,${50 + R() * 20}%)`;
    if (id === 'tr_aurora') col = `hsl(${130 + t * 150},90%,60%)`;
    if (id === 'tr_ice') col = '#9fe6ff';
    g.globalAlpha = 0.3 + t * 0.7;
    g.fillStyle = col;
    const r = id === 'tr_aurora' ? 5 : 1.5 + R() * 2.5;
    if (id === 'tr_ice' && i % 4 === 0) { g.fillRect(x - 5, y - 0.8, 10, 1.6); g.fillRect(x - 0.8, y - 5, 1.6, 10); }
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  const url = c.toDataURL();
  trailCache.set(id, url);
  return url;
}
function art(item, look) {
  if (item.cat === 'ski' || item.cat === 'board') {
    const kind = item.cat === 'board' ? 'board' : 'ski';
    return `<div class="art ${kind}"><i style="background-image:url(${skinPreview(item.id, kind, look.skis)})"></i><i class="base" style="background-image:url(${skinPreview(item.id, kind, look.skis, 'base')})"></i></div>`;
  }
  const url = { outfit: shopOutfitChipUrl, hat: hatChipUrl, lens: lensChipUrl, glove: gloveChipUrl, pack: packChipUrl, trail: trailChipUrl }[item.cat]?.(item.id) || '';
  return `<div class="art chip"><img src="${url}" alt=""></div>`;
}
function fxTag(item) {
  const sk = item.cat === 'ski' || item.cat === 'board' ? skinById(item.id) : null;
  if (!sk) return '';
  return sk.glow ? 'LEUCHTET' : sk.holo ? 'HOLO' : sk.metal >= 0.8 ? 'CHROM' : '';
}

// ---------- Shop-Bildschirm ----------
const state = { tab: 'daily', sel: null, confirm: null, msg: '', msgOk: true, timer: 0 };

export function renderShop(ui) {
  const g = ui.game;
  const look = g.look;
  const el = $('#shopBody');
  if (!el) return;
  $('#shopWallet').innerHTML = `${coin(g.progress.coins)} · <span class="stars-inline">★</span> ${g.progress.totalStars()}`;
  const tabs = [['daily', 'Tagesangebot'], ['bundles', 'Pakete'], ...CATS.map((c) => [c.id, c.name])];
  $('#shopTabs').innerHTML = tabs.map(([id, n]) => `<button data-shoptab="${id}" class="${state.tab === id ? 'on' : ''}">${esc(n)}</button>`).join('');
  let html = '';
  if (state.tab === 'daily') {
    const offers = dailyOffers();
    html = `<div class="shop-timer">Neue Angebote in <b id="shopCountdown">${fmtLeft(secondsToMidnight())}</b></div><div class="shop-grid daily">${offers.map((o) => card(o.item, look, o)).join('')}</div>`;
  } else if (state.tab === 'bundles') {
    html = `<div class="bundle-list">${BUNDLES.map((b) => bundleCard(b, look)).join('')}</div>`;
  } else {
    const list = CATALOG.filter((i) => i.cat === state.tab).sort((a, b) => (a.reward - b.reward) || (RARITY[a.rarity].order - RARITY[b.rarity].order) || a.price - b.price);
    html = `<div class="shop-grid">${list.map((i) => card(i, look)).join('')}</div>`;
  }
  el.innerHTML = html;
  renderDetail(ui);
  bind(ui);
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    if (ui.current !== 'shop') { clearInterval(state.timer); return; }
    const cd = $('#shopCountdown');
    if (cd) cd.textContent = fmtLeft(secondsToMidnight());
    // Mitternacht: neue Angebote
    if (state.day && state.day !== dayKey()) { state.day = dayKey(); renderShop(ui); }
  }, 1000);
  state.day = dayKey();
}

function fmtLeft(s) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

function priceHtml(item, offer) {
  if (isOwned(item)) return '<span class="price have">Im Besitz</span>';
  const p = offer ? { price: offer.price, buyable: true, off: offer.off } : priceToday(item);
  if (p.reward) return `<span class="price reward">★ ${item.stars} Sterne</span>`;
  if (p.rotation) return `<span class="price rot">Nur im Tagesangebot</span>`;
  return `<span class="price">${p.off ? `<s>${item.price}</s>` : ''}${coin(p.price)}</span>`;
}

function card(item, look, offer = null) {
  const r = RARITY[item.rarity];
  const owned = isOwned(item);
  const sel = state.sel && state.sel.type === 'item' && state.sel.key === item.key;
  const fx = fxTag(item);
  const eq = owned && isEquipped(item, look);
  return `<button class="shop-card r-${item.rarity} ${sel ? 'on' : ''} ${owned ? 'owned' : ''} ${offer?.deal ? 'deal' : ''}" data-item="${esc(item.key)}" style="--rc:${r.color}">
    ${offer?.deal ? `<span class="deal-tag">ANGEBOT DES TAGES &nbsp;−${Math.round(offer.off * 100)} %</span>` : ''}
    ${fx ? `<span class="tag fx">${fx}</span>` : ''}${eq ? '<span class="tag eq">AN</span>' : ''}
    ${art(item, look)}
    <span class="rar">${r.name}</span>
    <b>${esc(item.name)}</b>
    ${offer ? `<small class="cat">${esc(catName(item.cat))}</small>` : ''}
    ${priceHtml(item, offer)}
  </button>`;
}

function bundleCard(b, look) {
  const bp = bundlePrice(b);
  const sel = state.sel && state.sel.type === 'bundle' && state.sel.id === b.id;
  const done = !bp.open.length;
  return `<button class="bundle-card ${sel ? 'on' : ''} ${done ? 'owned' : ''}" data-bundle="${b.id}">
    <div class="b-items">${bp.list.map((i) => `<span class="b-it r-${i.rarity}" style="--rc:${RARITY[i.rarity].color}">${art(i, look)}${isOwned(i) ? '<em>✓</em>' : ''}</span>`).join('')}</div>
    <div class="b-info"><b>${esc(b.name)}</b><small>${esc(b.desc)}</small>
    ${done ? '<span class="price have">Alles im Besitz</span>' : `<span class="price"><s>${bp.full}</s>${coin(bp.price)} <em class="save">Du sparst ${bp.savings}</em></span>`}</div>
  </button>`;
}

function selected() {
  const s = state.sel;
  if (!s) return null;
  if (s.type === 'bundle') return { bundle: BUNDLES.find((b) => b.id === s.id) };
  return { item: CATALOG.find((i) => i.key === s.key) };
}

function renderDetail(ui) {
  const g = ui.game;
  const box = $('#shopDetail');
  const s = selected();
  if (!s) { box.innerHTML = `<p class="note">${state.msg ? esc(state.msg) : 'Tippe auf ein Teil, um es anzuprobieren. Münzen verdienst du bei jeder Fahrt.'}</p>`; return; }
  let html = '';
  if (s.item) {
    const it = s.item;
    const r = RARITY[it.rarity];
    const owned = isOwned(it);
    const offer = dailyOffers().find((o) => o.item.key === it.key);
    const p = offer ? { price: offer.price, buyable: true } : priceToday(it);
    let btn = '';
    if (owned) btn = isEquipped(it, g.look) ? '<button class="btn" data-shopact="unequip">Ausziehen</button>' : '<button class="btn primary" data-shopact="equip">Ausrüsten</button>';
    else if (p.reward) btn = `<span class="hint">Belohnung: ab ${it.stars} Sternen frei (du hast ${g.progress.totalStars()})</span>`;
    else if (!p.buyable) btn = '<span class="hint">Legendär: nur kaufbar, wenn es im Tagesangebot ist</span>';
    else if (state.confirm === it.key) btn = `<span class="confirm">Für ${coin(p.price)} kaufen?</span><button class="btn primary" data-shopact="buy">Ja, kaufen</button><button class="btn" data-shopact="cancel">Abbrechen</button>`;
    else btn = `<button class="btn primary ${g.progress.coins < p.price ? 'poor' : ''}" data-shopact="ask">Kaufen · ${coin(p.price)}</button>`;
    html = `<div class="d-head"><span class="rar" style="color:${r.color}">${r.name} · ${esc(catName(it.cat))}</span><b>${esc(it.name)}</b><small>${esc(it.desc)}</small></div><div class="d-act">${btn}</div>`;
  } else {
    const b = s.bundle;
    const bp = bundlePrice(b);
    let btn = '';
    if (!bp.open.length) btn = '<span class="hint">Du hast schon alles aus diesem Paket.</span>';
    else if (state.confirm === b.id) btn = `<span class="confirm">Für ${coin(bp.price)} kaufen?</span><button class="btn primary" data-shopact="buybundle">Ja, kaufen</button><button class="btn" data-shopact="cancel">Abbrechen</button>`;
    else btn = `<button class="btn primary ${g.progress.coins < bp.price ? 'poor' : ''}" data-shopact="askbundle">Paket kaufen · ${coin(bp.price)}</button>`;
    html = `<div class="d-head"><span class="rar">Paket · ${bp.open.length} von ${bp.list.length} fehlen dir</span><b>${esc(b.name)}</b><small>${esc(b.desc)}${bp.open.length ? ` · statt ${bp.full} nur ${bp.price}` : ''}</small></div><div class="d-act">${btn}</div>`;
  }
  if (state.msg) html += `<p class="d-msg ${state.msgOk ? 'ok' : 'bad'}">${esc(state.msg)}</p>`;
  box.innerHTML = html;
}

function say(ui, msg, ok = true) {
  state.msg = msg;
  state.msgOk = ok;
}

function bind(ui) {
  const g = ui.game;
  for (const b of document.querySelectorAll('[data-shoptab]')) {
    b.onclick = () => { g.audio.click(); state.tab = b.dataset.shoptab; state.confirm = null; renderShop(ui); };
  }
  for (const b of document.querySelectorAll('#shopBody [data-item]')) {
    b.onclick = () => {
      g.audio.click();
      const it = CATALOG.find((i) => i.key === b.dataset.item);
      state.sel = { type: 'item', key: it.key };
      state.confirm = null;
      state.msg = '';
      setShopPreview(g, it);
      renderShop(ui);
    };
  }
  for (const b of document.querySelectorAll('#shopBody [data-bundle]')) {
    b.onclick = () => {
      g.audio.click();
      state.sel = { type: 'bundle', id: b.dataset.bundle };
      state.confirm = null;
      state.msg = '';
      // Vorschau: das Outfit aus dem Paket anprobieren
      const bd = BUNDLES.find((x) => x.id === b.dataset.bundle);
      const its = bundlePrice(bd).list;
      g.previewLook = its.reduce((l, it) => ({ ...l, ...lookPatch(it, l) }), { ...g.look });
      g.previewItem = its.find((i) => i.cat === 'ski' || i.cat === 'board') || its[0];
      g.model?.setLook(g.previewLook);
      renderShop(ui);
    };
  }
  for (const b of document.querySelectorAll('[data-shopact]')) {
    b.onclick = () => {
      g.audio.click();
      const s = selected();
      const act = b.dataset.shopact;
      if (act === 'cancel') state.confirm = null;
      if (act === 'ask' && s?.item) {
        const p = dailyOffers().find((o) => o.item.key === s.item.key)?.price ?? priceToday(s.item).price;
        if (g.progress.coins < p) say(ui, `Dir fehlen noch ${p - g.progress.coins} Münzen. Fahr ein paar Runden!`, false);
        else state.confirm = s.item.key;
      }
      if (act === 'askbundle' && s?.bundle) {
        const bp = bundlePrice(s.bundle);
        if (g.progress.coins < bp.price) say(ui, `Dir fehlen noch ${bp.price - g.progress.coins} Münzen für das Paket.`, false);
        else state.confirm = s.bundle.id;
      }
      if (act === 'buy' && s?.item) {
        const res = buyItem(g.progress, s.item);
        state.confirm = null;
        if (res.ok) {
          g.audio.coin(true);
          equip(g, s.item);
          say(ui, `Du hast ${s.item.name} bekommen!`);
          ui.gifts?.([`Du hast ${s.item.name} bekommen!`]);
        } else say(ui, res.reason === 'coins' ? `Dir fehlen noch ${res.missing} Münzen.` : 'Das kannst du heute nicht kaufen.', false);
      }
      if (act === 'buybundle' && s?.bundle) {
        const res = buyBundle(g.progress, s.bundle);
        state.confirm = null;
        if (res.ok && !res.already) {
          g.audio.coin(true);
          for (const it of res.items) equip(g, it);
          say(ui, `Du hast das ${s.bundle.name} bekommen!`);
          ui.gifts?.(res.items.map((it) => `Du hast ${it.name} bekommen!`));
        } else if (!res.ok) say(ui, `Dir fehlen noch ${res.missing} Münzen.`, false);
      }
      if (act === 'equip' && s?.item) { equip(g, s.item); say(ui, `${s.item.name} angezogen.`); }
      if (act === 'unequip' && s?.item) { g.setLook(unequipPatch(s.item)); setShopPreview(g, null); say(ui, `${s.item.name} ausgezogen.`); }
      renderShop(ui);
    };
  }
}

function equip(g, item) {
  const patch = lookPatch(item, g.look);
  g.setLook(patch); // „Neu“ bleibt, bis man es im Inventar antippt
  if (g.previewLook) g.previewLook = { ...g.previewLook, ...patch };
}

// ---------- Inventar: eigene Shop-Sachen mit Filtern ----------
const inv = { cat: 'all', rar: 'all' };

export function renderInventoryItems(ui) {
  const g = ui.game;
  const anchor = $('#invOutfits');
  if (!anchor) return;
  let box = $('#invItems');
  if (!box) {
    box = document.createElement('div');
    box.id = 'invItems';
    anchor.insertAdjacentElement('beforebegin', box);
  }
  // nur Shop-Sachen, die man besitzt (alte Skins stehen schon oben im Skin-Raster)
  const mine = CATALOG.filter((i) => !i.legacy && isOwned(i));
  const fresh = new Set(newKeys());
  const cats = CATS.filter((c) => mine.some((i) => i.cat === c.id));
  const list = mine.filter((i) => (inv.cat === 'all' || i.cat === inv.cat) && (inv.rar === 'all' || i.rarity === inv.rar))
    .sort((a, b) => (fresh.has(b.key) - fresh.has(a.key)) || (RARITY[b.rarity].order - RARITY[a.rarity].order));
  const chip = (kind, id, name, on, color) => `<button data-inv${kind}="${id}" class="${on ? 'on' : ''}" ${color ? `style="--rc:${color}"` : ''}>${color ? '<i class="rdot"></i>' : ''}${esc(name)}</button>`;
  box.innerHTML = `<h3 class="inv-h" style="margin-top:16px">Meine Shop-Sachen ${fresh.size ? `<span class="new-count">${fresh.size} neu</span>` : ''}</h3>
    ${mine.length ? `<div class="inv-filter">${chip('cat', 'all', 'Alle', inv.cat === 'all')}${cats.map((c) => chip('cat', c.id, c.name, inv.cat === c.id)).join('')}</div>
    <div class="inv-filter rar">${chip('rar', 'all', 'Jede Seltenheit', inv.rar === 'all')}${Object.values(RARITY).map((r) => chip('rar', r.id, r.name, inv.rar === r.id, r.color)).join('')}</div>
    <div class="shop-grid inv">${list.map((i) => {
      const eq = isEquipped(i, g.look);
      return `<button class="shop-card r-${i.rarity} ${eq ? 'on' : ''}" data-invitem="${esc(i.key)}" style="--rc:${RARITY[i.rarity].color}">${fresh.has(i.key) ? '<span class="tag new">NEU</span>' : ''}${eq ? '<span class="tag eq">AN</span>' : ''}${art(i, g.look)}<span class="rar">${RARITY[i.rarity].name}</span><b>${esc(i.name)}</b><small class="cat">${esc(catName(i.cat))}</small></button>`;
    }).join('') || '<p class="note">Nichts in diesem Filter.</p>'}</div>` : ''}
    <button class="btn shop-link" data-go="shop">Zum Shop${mine.length ? '' : ' – neue Anzüge, Helme, Brillen und Spuren-Effekte'}</button>`;
  for (const b of box.querySelectorAll('[data-invcat]')) b.onclick = () => { g.audio.click(); inv.cat = b.dataset.invcat; renderInventoryItems(ui); };
  for (const b of box.querySelectorAll('[data-invrar]')) b.onclick = () => { g.audio.click(); inv.rar = b.dataset.invrar; renderInventoryItems(ui); };
  for (const b of box.querySelectorAll('[data-invitem]')) {
    b.onclick = () => {
      g.audio.click();
      const it = CATALOG.find((i) => i.key === b.dataset.invitem);
      clearNew(it.key);
      if (isEquipped(it, g.look) && it.cat !== 'ski' && it.cat !== 'board') {
        g.setLook(unequipPatch(it));
        ui.invMsg?.(`${it.name} ausgezogen.`, true);
      } else {
        // Skins: auf das gerade gewählte Gerät (Ski oder Brett)
        const patch = it.cat === 'ski' || it.cat === 'board' ? (g.look.equip === 'board' ? { boardSkin: it.id } : { skiSkin: it.id }) : lookPatch(it, g.look);
        g.setLook(patch);
        ui.invMsg?.(`${it.name}: ${it.desc}`, true);
      }
      ui.renderInventory();
    };
  }
}
