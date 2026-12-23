// Shop: Katalog aller kaufbaren Sachen, tägliche Angebote (nach Datum, wechselt um Mitternacht Ortszeit),
// Pakete mit Rabatt, Kauf mit Münzen. Gekauftes landet im „owned“-Fach des Spielstands (wird mit der Cloud
// zusammengeführt). Ohne DOM nutzbar (Tests).

import { store } from '../core/storage.js';
import { SKINS } from '../player/skins.js';
import { SHOP_OUTFITS, SHOP_HATS, SHOP_LENSES, SHOP_GLOVES, SHOP_PACKS } from '../player/shop-outfits.js';
import { TRAILS } from './trail-fx.js';

export const RARITY = {
  common: { id: 'common', name: 'Gewöhnlich', color: '#b9c3cf', order: 0 },
  rare: { id: 'rare', name: 'Selten', color: '#3aa0ff', order: 1 },
  epic: { id: 'epic', name: 'Episch', color: '#b45cff', order: 2 },
  legendary: { id: 'legendary', name: 'Legendär', color: '#ffb020', order: 3 },
};

export const CATS = [
  { id: 'ski', name: 'Ski', icon: '⛷' },
  { id: 'board', name: 'Snowboards', icon: '🏂' },
  { id: 'outfit', name: 'Anzüge', icon: '🧥' },
  { id: 'hat', name: 'Helme & Mützen', icon: '⛑' },
  { id: 'lens', name: 'Brillen', icon: '🥽' },
  { id: 'glove', name: 'Handschuhe', icon: '🧤' },
  { id: 'pack', name: 'Rucksäcke', icon: '🎒' },
  { id: 'trail', name: 'Spuren-Effekte', icon: '✨' },
];

// Seltenheit der alten Skins nach Preis
const rarityByPrice = (p) => (p < 150 ? 'common' : p < 250 ? 'rare' : p < 450 ? 'epic' : 'legendary');

// owned-Schlüssel: Skins teilen sich das Fach mit dem Inventar (skin:<id>), Outfits mit den Sponsor-Outfits
const KEY_PREFIX = { ski: 'skin', board: 'skin', outfit: 'outfit', hat: 'hat', lens: 'lens', glove: 'glove', pack: 'pack', trail: 'trail' };

function build() {
  const items = [];
  const add = (cat, src, extra = {}) => items.push({
    id: src.id, cat, name: src.name, desc: src.desc, rarity: src.rarity || 'common',
    price: src.price || 0, stars: src.stars || 0, reward: !!src.reward || (!!src.stars && !src.price), rotation: !!src.rotation,
    key: `${KEY_PREFIX[cat]}:${src.id}`, ...extra,
  });
  for (const sk of SKINS) {
    if (sk.sponsor || sk.id === 'std') continue;
    if (sk.shop) { add(sk.for === 'board' ? 'board' : 'ski', sk, { glow: !!sk.glow, holo: !!sk.holo, metal: sk.metal || 0 }); continue; }
    // alte Skins: auf Ski und Brett nutzbar, im Shop unter „Ski“; freie (Preis 0) gehören allen
    if (!sk.price && !sk.stars) continue;
    add('ski', { ...sk, rarity: sk.stars ? 'legendary' : rarityByPrice(sk.price) }, { legacy: true, glow: !!sk.glow, holo: !!sk.holo, metal: sk.metal || 0 });
  }
  for (const o of SHOP_OUTFITS) add('outfit', o);
  for (const h of SHOP_HATS) add('hat', h);
  for (const l of SHOP_LENSES) add('lens', l);
  for (const g of SHOP_GLOVES) add('glove', g);
  for (const p of SHOP_PACKS) add('pack', p);
  for (const t of TRAILS) add('trail', t);
  return items;
}

export const CATALOG = build();
export const itemById = (id) => CATALOG.find((i) => i.id === id) || null;

// Pakete: mehrere Sachen zusammen, 25 % günstiger als einzeln (bereits Gekauftes wird nicht berechnet)
export const BUNDLES = [
  { id: 'bd_racer', name: 'Rennfahrer-Paket', desc: 'Aero-Anzug, Renn-Helm, Renn-Handschuhe und Tempolinie-Ski', items: ['of_aero', 'hat_racer', 'gl_race', 'sh_speed'], off: 0.25 },
  { id: 'bd_retro86', name: 'Retro-86-Paket', desc: 'Einteiler, Bommelmütze, Retro-Rucksack und Neon-Welle-Ski', items: ['of_retro', 'hat_bommel', 'pk_retro', 'sh_retro'], off: 0.25 },
  { id: 'bd_night', name: 'Tarnkappen-Paket', desc: 'Carbon-Tech-Anzug, Carbon-Helm, Carbon-Rucksack und Tarnkappe-Board', items: ['of_carbon', 'hat_carbon', 'pk_tech', 'sh_stealth'], off: 0.25 },
  { id: 'bd_expedition', name: 'Expeditions-Paket', desc: 'Daune, Norweger-Mütze, Alpin-Rucksack und Eisblau-Brille', items: ['of_puffer', 'hat_nordic', 'pk_alpine', 'ln_ice'], off: 0.25 },
];
export const bundleItems = (b) => b.items.map(itemById).filter(Boolean);

// ---------- Tagesangebot ----------
// Datum als Schlüssel in Ortszeit (wechselt um Mitternacht)
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const DAILY_SLOTS = 6;
// 6 Angebote: Platz 0 = „Angebot des Tages“ (30–50 % Rabatt), dann gemischte Kategorien.
// Immer mindestens ein episches oder legendäres Teil. Nur kaufbare Sachen (keine Belohnungen).
export function dailyOffers(date = new Date()) {
  const key = dayKey(date);
  const r = rng(hash(`gipfelsturm-shop-${key}`));
  const pool = CATALOG.filter((i) => !i.reward && i.price > 0);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const chosen = [];
  const has = (it) => chosen.some((c) => c.key === it.key);
  // Angebot des Tages: episch oder legendär
  const top = pool.filter((i) => i.rarity === 'epic' || i.rarity === 'legendary');
  chosen.push(pick(top));
  // dann jeweils andere Kategorien, so weit möglich
  let guard = 0;
  while (chosen.length < DAILY_SLOTS && guard++ < 200) {
    const cats = new Set(chosen.map((c) => c.cat));
    const fresh = pool.filter((i) => !has(i) && (guard > 60 || !cats.has(i.cat)));
    if (!fresh.length) continue;
    // legendäre Sachen sind selten im Angebot
    const it = pick(fresh);
    if (it.rarity === 'legendary' && (r() < 0.55 || chosen.filter((c) => c.rarity === 'legendary').length >= 2) && guard < 120) continue;
    chosen.push(it);
  }
  const off = [0.3, 0.35, 0.4, 0.45, 0.5][Math.floor(r() * 5)];
  return chosen.map((it, i) => ({ item: it, deal: i === 0, off: i === 0 ? off : 0, price: i === 0 ? discounted(it.price, off) : it.price }));
}
export const discounted = (price, off) => Math.max(5, Math.round((price * (1 - off)) / 5) * 5);
// Sekunden bis Mitternacht (Ortszeit)
export function secondsToMidnight(now = new Date()) {
  const m = new Date(now);
  m.setHours(24, 0, 0, 0);
  return Math.max(0, Math.round((m - now) / 1000));
}

// ---------- Besitz und Kauf ----------
const owned = () => store.get('owned', {});
const totalStars = () => Object.values(store.get('stars', {})).reduce((a, l) => a + l.filter(Boolean).length, 0);

export function isOwned(item) {
  if (!item) return false;
  if (owned()[item.key]) return true;
  if (item.stars && totalStars() >= item.stars) {
    // Belohnung: mit genug Sternen frei; fest eintragen, damit sie auch bei weniger Sternen (anderes Konto-Merge) bleibt
    store.set('owned', { ...owned(), [item.key]: true });
    return true;
  }
  return false;
}

// Preis heute: im Tagesangebot evtl. reduziert; legendäre Rotations-Sachen nur, wenn sie im Angebot sind
export function priceToday(item, date = new Date()) {
  const o = dailyOffers(date).find((x) => x.item.key === item.key);
  if (o) return { price: o.price, buyable: true, deal: o.deal, off: o.off };
  if (item.reward) return { price: 0, buyable: false, reward: true };
  if (item.rotation) return { price: item.price, buyable: false, rotation: true };
  return { price: item.price, buyable: true };
}

// Kauf: zieht genau einmal Münzen ab. Rückgabe { ok, reason }
export function buyItem(progress, item, date = new Date()) {
  if (!item) return { ok: false, reason: 'unknown' };
  if (isOwned(item)) return { ok: true, already: true };
  const p = priceToday(item, date);
  if (!p.buyable) return { ok: false, reason: p.reward ? 'reward' : 'rotation' };
  if (progress.coins < p.price) return { ok: false, reason: 'coins', missing: p.price - progress.coins };
  progress.addCoins(-p.price);
  store.set('owned', { ...owned(), [item.key]: true });
  markNew([item.key]);
  return { ok: true, price: p.price };
}

export function bundlePrice(b) {
  const list = bundleItems(b);
  const open = list.filter((i) => !isOwned(i));
  const full = open.reduce((a, i) => a + i.price, 0);
  return { full, price: open.length ? discounted(full, b.off) : 0, open, list, savings: full - (open.length ? discounted(full, b.off) : 0) };
}

export function buyBundle(progress, b) {
  const bp = bundlePrice(b);
  if (!bp.open.length) return { ok: true, already: true };
  if (progress.coins < bp.price) return { ok: false, reason: 'coins', missing: bp.price - progress.coins };
  progress.addCoins(-bp.price);
  const o = { ...owned() };
  for (const i of bp.open) o[i.key] = true;
  store.set('owned', o);
  markNew(bp.open.map((i) => i.key));
  return { ok: true, price: bp.price, items: bp.open };
}

// „Neu“-Markierung für frisch gekaufte Sachen (nur auf diesem Gerät)
export function newKeys() {
  const v = store.get('shopNew', []);
  return Array.isArray(v) ? v : [];
}
export function markNew(keys) {
  store.set('shopNew', [...new Set([...newKeys(), ...keys])]);
}
export function clearNew(key) {
  store.set('shopNew', key ? newKeys().filter((k) => k !== key) : []);
}

// Was das Anziehen eines Teils an der Optik ändert (für Vorschau und Inventar)
export function lookPatch(item, look = {}) {
  switch (item.cat) {
    case 'ski': return look.equip === 'board' && item.legacy ? { boardSkin: item.id } : { equip: 'ski', skiSkin: item.id };
    case 'board': return { equip: 'board', boardSkin: item.id };
    case 'outfit': return { outfit: item.id };
    case 'hat': return { hat: item.id };
    case 'lens': return { lens: item.id };
    case 'glove': return { glove: item.id };
    case 'pack': return { pack: 'pack', packStyle: item.id };
    case 'trail': return { trail: item.id };
    default: return {};
  }
}
// Ausziehen (zurück auf Standard)
export function unequipPatch(item) {
  switch (item.cat) {
    case 'outfit': return { outfit: 'none' };
    case 'hat': return { hat: 'none' };
    case 'lens': return { lens: 'mirror' };
    case 'glove': return { glove: 'none' };
    case 'pack': return { packStyle: 'none' };
    case 'trail': return { trail: 'none' };
    default: return {};
  }
}
export function isEquipped(item, look) {
  switch (item.cat) {
    case 'ski': case 'board': return look.skiSkin === item.id || look.boardSkin === item.id;
    case 'outfit': return look.outfit === item.id;
    case 'hat': return look.hat === item.id;
    case 'lens': return look.lens === item.id;
    case 'glove': return look.glove === item.id;
    case 'pack': return look.pack === 'pack' && look.packStyle === item.id;
    case 'trail': return look.trail === item.id;
    default: return false;
  }
}

// Spielstand-Bereinigung: Auswahl, die man nicht (mehr) besitzt, wird beim Laden zurückgesetzt
export function sanitizeLook(look) {
  const out = { ...look };
  const check = (cat, id, reset) => {
    if (!id || id === 'none') return;
    const it = CATALOG.find((i) => i.cat === cat && i.id === id);
    if (it && !isOwned(it)) Object.assign(out, reset);
  };
  check('hat', look.hat, { hat: 'none' });
  check('glove', look.glove, { glove: 'none' });
  check('pack', look.packStyle, { packStyle: 'none' });
  check('trail', look.trail, { trail: 'none' });
  check('outfit', look.outfit, { outfit: 'none' });
  check('lens', look.lens, { lens: 'mirror' });
  return out;
}
