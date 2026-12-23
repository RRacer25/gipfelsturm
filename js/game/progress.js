// Fortschritt: Münzkasse, freigeschaltete Ausrüstung, Sterne (Herausforderungen), Medaillen und Geister.

import { store } from '../core/storage.js';
import { skinById, SKINS } from '../player/skins.js';
import { SPONSOR_OUTFITS } from './sponsors.js';

export const MEDALS = ['bronze', 'silver', 'gold'];
export const MEDAL_LABEL = { gold: 'Gold', silver: 'Silber', bronze: 'Bronze' };
export const MEDAL_BONUS = { bronze: 20, silver: 40, gold: 80 };
export const STAR_BONUS = 30;

export const MODES = {
  race: { id: 'race', name: 'Zeitrennen', short: 'Rennen', desc: 'Gegen die Uhr und deinen Geist. Goldene Tore ziehen 2 Sekunden ab. Medaillen für schnelle Zeiten.' },
  tricks: { id: 'tricks', name: 'Trick-Attacke', short: 'Tricks', desc: '90 Sekunden, so viele Punkte wie möglich. Goldene Tore geben 5 Sekunden extra.' },
  endless: { id: 'endless', name: 'Freie Fahrt', short: 'Endlos', desc: 'Kein Ziel, keine Grenzen: fahr, so weit du willst. Esc beendet die Fahrt und zeigt deine Statistik.', endless: true },
  avalanche: { id: 'avalanche', name: 'Lawinen-Flucht', short: 'Lawine', desc: 'Eine Lawine rollt hinter dir her. Erreiche das Ziel, bevor sie dich einholt. Goldene Tore werfen sie zurück.' },
};

// Ausrüstung: die ersten drei Farben jeder Kategorie sind frei, der Rest kostet Münzen, Spezialfarben brauchen Sterne
export const SPECIALS = [
  { key: 'helmet', color: '#d4af37', label: 'Gold', stars: 3 },
  { key: 'jacket', color: '#d4af37', label: 'Gold', stars: 4 },
  { key: 'skis', color: '#d4af37', label: 'Gold', stars: 6 },
  { key: 'goggles', color: '#00ffd0', label: 'Neon', stars: 2 },
];

export function priceOf(key, color, index) {
  const sp = SPECIALS.find((s) => s.key === key && s.color === color);
  if (sp) return { coins: 0, stars: sp.stars };
  return { coins: index < 3 ? 0 : 40 + (index - 3) * 30, stars: 0 };
}

export class Progress {
  // immer frisch aus dem Speicher lesen: der Spielstand kann durch die Cloud-Synchronisierung ersetzt werden
  get owned() {
    return store.get('owned', {});
  }

  get coins() {
    return store.get('coins', 0);
  }

  addCoins(n) {
    store.set('coins', Math.max(0, this.coins + Math.round(n)));
  }

  // Sterne pro Strecke: Array von booleans
  stars(trackId) {
    return store.get('stars', {})[trackId] || [];
  }

  totalStars() {
    const all = store.get('stars', {});
    return Object.values(all).reduce((a, l) => a + l.filter(Boolean).length, 0);
  }

  medal(trackId) {
    return store.get('medals', {})[trackId] || null;
  }

  isOwned(key, color, index) {
    const p = priceOf(key, color, index);
    if (p.stars) return this.totalStars() >= p.stars || !!this.owned[`${key}:${color}`];
    return p.coins === 0 || !!this.owned[`${key}:${color}`];
  }

  // Kauf; gibt true zurück, wenn es geklappt hat
  buy(key, color, index) {
    if (this.isOwned(key, color, index)) return true;
    const p = priceOf(key, color, index);
    if (p.stars || this.coins < p.coins) return false;
    this.addCoins(-p.coins);
    store.set('owned', { ...this.owned, [`${key}:${color}`]: true });
    return true;
  }

  grant(key, color) {
    if (this.owned[`${key}:${color}`]) return;
    store.set('owned', { ...this.owned, [`${key}:${color}`]: true });
  }

  // Skins für Ski und Snowboard: einmal gekauft, auf beiden nutzbar
  skinOwned(id) {
    const sk = skinById(id);
    if (sk.sponsor) return !!this.owned[`skin:${id}`]; // Sponsor-Skins gibt es nur über Verträge
    if (sk.stars) return this.totalStars() >= sk.stars || !!this.owned[`skin:${id}`];
    return !sk.price || !!this.owned[`skin:${id}`];
  }

  buySkin(id) {
    if (this.skinOwned(id)) return true;
    const sk = skinById(id);
    if (sk.sponsor || sk.stars || this.coins < sk.price) return false;
    this.addCoins(-sk.price);
    store.set('owned', { ...this.owned, [`skin:${id}`]: true });
    return true;
  }

  // Skin schenken (z. B. vom Sponsor); true, wenn er neu ist
  grantSkin(id) {
    if (this.owned[`skin:${id}`]) return false;
    store.set('owned', { ...this.owned, [`skin:${id}`]: true });
    return true;
  }

  // Inventar: Sponsor-Skins tauchen erst auf, wenn man sie besitzt (keine gesperrten Vorschauen)
  inventorySkins() {
    // Shop-Skins ebenso: die gibt es im Shop, im Inventar stehen nur gekaufte
    return SKINS.filter((sk) => !(sk.sponsor || sk.shop) || this.skinOwned(sk.id));
  }

  // Sponsor-Outfits (nur über Verträge, nie zu kaufen)
  outfitOwned(id) {
    return !!this.owned[`outfit:${id}`];
  }

  grantOutfit(id) {
    if (!SPONSOR_OUTFITS.some((o) => o.id === id) || this.outfitOwned(id)) return false;
    store.set('owned', { ...this.owned, [`outfit:${id}`]: true });
    return true;
  }

  ownedOutfits() {
    return SPONSOR_OUTFITS.filter((o) => this.outfitOwned(o.id));
  }

  medalFor(track, time) {
    const m = track.medals;
    if (!m) return null;
    if (time <= m.gold) return 'gold';
    if (time <= m.silver) return 'silver';
    if (time <= m.bronze) return 'bronze';
    return null;
  }

  // Auswertung nach einer Fahrt. ctx: { mode, finished, crashes, bestTrick, coins, score, grindTime, escaped, time }
  evaluate(track, ctx) {
    const out = { newStars: [], medal: null, newMedal: false, earned: 0, breakdown: [] };
    const starsAll = store.get('stars', {});
    const have = starsAll[track.id] || [];
    (track.challenges || []).forEach((c, i) => {
      if (have[i]) return;
      if (checkChallenge(c, ctx)) {
        have[i] = true;
        out.newStars.push(i);
      }
    });
    starsAll[track.id] = have;
    store.set('stars', starsAll);
    out.stars = have;
    // Münzen: eingesammelte + Punkte/1000
    const fromCoins = ctx.coins || 0;
    const fromScore = Math.floor((ctx.score || 0) / 1000);
    if (fromCoins) out.breakdown.push(['Eingesammelt', fromCoins]);
    if (fromScore) out.breakdown.push(['Punkte-Bonus', fromScore]);
    out.earned += fromCoins + fromScore;
    if (out.newStars.length) {
      out.breakdown.push([`Neue Sterne (${out.newStars.length})`, STAR_BONUS * out.newStars.length]);
      out.earned += STAR_BONUS * out.newStars.length;
    }
    if (ctx.mode === 'race' && ctx.finished) {
      const m = this.medalFor(track, ctx.time);
      out.medal = m;
      const medals = store.get('medals', {});
      const prev = medals[track.id];
      if (m && MEDALS.indexOf(m) > MEDALS.indexOf(prev)) {
        out.newMedal = true;
        const bonus = MEDAL_BONUS[m] - (prev ? MEDAL_BONUS[prev] : 0);
        out.breakdown.push([`${MEDAL_LABEL[m]}-Medaille`, bonus]);
        out.earned += bonus;
        medals[track.id] = m;
        store.set('medals', medals);
      }
    }
    this.addCoins(out.earned);
    return out;
  }

  // Bestwerte je Strecke und Modus (Lawine: Meter, Tricks: Punkte)
  modeBest(trackId, mode) {
    return store.get('modeBest', {})[`${trackId}:${mode}`] ?? null;
  }

  setModeBest(trackId, mode, value, higherIsBetter = true) {
    const all = store.get('modeBest', {});
    const k = `${trackId}:${mode}`;
    const prev = all[k];
    const better = prev == null || (higherIsBetter ? value > prev : value < prev);
    if (better) {
      all[k] = value;
      store.set('modeBest', all);
    }
    return { better, prev };
  }

  ghost(trackId) {
    return store.get(`ghost.${trackId}`, null);
  }

  saveGhost(trackId, g) {
    store.set(`ghost.${trackId}`, g);
  }
}

export function checkChallenge(c, ctx) {
  switch (c.type) {
    case 'clean': return ctx.finished && ctx.crashes === 0;
    case 'trick': return (ctx.bestTrick || 0) >= c.value;
    case 'coins': return (ctx.coins || 0) >= c.value;
    case 'score': return (ctx.score || 0) >= c.value;
    case 'grind': return (ctx.grindTime || 0) >= c.value;
    case 'avalanche': return ctx.mode === 'avalanche' && ctx.escaped;
    default: return false;
  }
}
