// Sponsoren: Verträge mit erfundenen Firmen. Man unterschreibt immer nur bei einer Firma,
// fährt dann „für sie“ (Logo im HUD, am Start und auf Ski/Board) und bekommt pro Fahrt ein kleines Handgeld.
// Jeder Vertrag hat 2–3 Ziele; wer alle schafft, bekommt eine Prämie und ein exklusives Pro-Modell.
// Alle Namen und Logos sind frei erfunden und werden prozedural auf ein Canvas gemalt.
// Fahrten mit Admin-Cheats zählen nie.

import { store } from '../core/storage.js';
import { drawRREmblem, drawRRWordmark, drawRRLines, drawSpeedSwoosh, carbon, RR_RED, RR_BLACK, RR_WHITE } from './rracer-logo.js';

export const SPONSOR_KEY = 'sponsor';
export const MIN_RUN_TIME = 15; // kürzere Fahrten bringen kein Handgeld (gegen Neustart-Farmen)
export const MIN_ENDLESS_DIST = 150; // Freie Fahrt: mindestens so viele Meter, sonst zählt Stehenbleiben + Beenden
export const TYPE_LABEL = {
  gear: 'Ski & Boards', board: 'Snowboards', drink: 'Energy-Drink', clothing: 'Outdoor-Bekleidung',
  optics: 'Brillen & Helme', resort: 'Skigebiet', snack: 'Snacks', studio: 'Game-Studio',
};

// Spruch auf der RRacer-Studios-Ausrüstung: GIG = „Glück ist Geil“. tag steht groß auf Ski, Board und Jacke,
// team/pro ist die ausgeschriebene Zeile (Jackenrücken, Ski/Board, Start-Banner). Hier einfach ändern.
export const RRACER_SLOGAN = { tag: 'GIG', text: '', team: 'GIG', pro: 'GIG' };
export const sloganFor = (sp, pro) => (sp?.slogan ? (pro ? sp.slogan.pro : sp.slogan.team) : '');
const MEDAL_RANK = { bronze: 1, silver: 2, gold: 3 };
const MEDAL_NAME = { bronze: 'Bronze', silver: 'Silber', gold: 'Gold' };
const num = (n) => Math.round(n).toLocaleString('de-DE');

// Zieltypen. cum: wird über alle Fahrten des Vertrags aufsummiert, sonst zählt der beste Einzelwert.
export const GOAL_TYPES = {
  runs: { cum: true, text: (g) => `${g.value} Fahrten beenden`, val: (g, r) => (r.counts ? 1 : 0) },
  clean: { cum: true, text: (g) => `${g.value}× ohne Sturz ins Ziel`, val: (g, r) => (r.finished && r.mode !== 'endless' && r.crashes === 0 ? 1 : 0) },
  medal: {
    cum: true,
    text: (g) => `${g.value}× mindestens ${MEDAL_NAME[g.medal]}${g.trackName ? ` auf ${g.trackName}` : ''}`,
    val: (g, r) => (r.medal && MEDAL_RANK[r.medal] >= MEDAL_RANK[g.medal] && (!g.track || g.track === r.trackId) ? 1 : 0),
  },
  coins: { cum: true, text: (g) => `${num(g.value)} Münzen einsammeln`, val: (g, r) => r.coins || 0 },
  escape: { cum: true, text: (g) => `${g.value}× der Lawine entkommen`, val: (g, r) => (r.mode === 'avalanche' && r.escaped ? 1 : 0) },
  board: { cum: true, text: (g) => `${g.value} Fahrten auf dem Snowboard`, val: (g, r) => (r.counts && r.equip === 'board' ? 1 : 0) },
  trick: { cum: false, text: (g) => `Ein Trick mit ${num(g.value)} Punkten`, val: (g, r) => r.bestTrick || 0 },
  score: { cum: false, text: (g) => `${num(g.value)} Punkte in einer Fahrt`, val: (g, r) => r.score || 0 },
  speed: { cum: false, text: (g) => `${g.value} km/h Höchsttempo`, val: (g, r) => r.speed || 0 },
  dist: { cum: false, text: (g) => `Freie Fahrt: ${(g.value / 1000).toLocaleString('de-DE')} km am Stück`, val: (g, r) => (r.mode === 'endless' ? r.dist || 0 : 0) },
};
export const goalLabel = (g) => g.label || GOAL_TYPES[g.type].text(g);

// req: Voraussetzung zum Unterschreiben (stars: Sterne gesamt, medals: Medaillen gesamt, gold: Goldmedaillen)
export const SPONSORS = [
  {
    id: 'knusper', name: 'Knusperzacken', type: 'snack', tier: 1, emblem: 'zigzag', pattern: 'dots',
    colors: { main: '#f2a516', dark: '#5b2c0f', accent: '#e8352b', light: '#fff4d6' },
    pitch: 'Der Knusperriegel für die Gondel. Wir suchen junge Talente, die jeden Tag auf der Piste stehen.',
    req: null, perRun: 3, reward: 120,
    goals: [{ type: 'runs', value: 5 }, { type: 'coins', value: 60 }],
  },
  {
    id: 'glitzerkar', name: 'Glitzerkar', full: 'Bergbahnen Glitzerkar', type: 'resort', tier: 1, emblem: 'kar', pattern: 'peaks',
    colors: { main: '#1f6fd1', dark: '#0c2547', accent: '#9fe8ff', light: '#ffffff' },
    pitch: 'Dein Hausberg sucht ein Gesicht für die Saison. Fahr sauber, fahr weit – wir zahlen den Skipass.',
    req: { stars: 2 }, perRun: 4, reward: 180,
    goals: [{ type: 'clean', value: 3 }, { type: 'dist', value: 2000 }, { type: 'medal', medal: 'bronze', value: 1 }],
  },
  {
    id: 'frostfunke', name: 'Frostfunke', type: 'drink', tier: 2, emblem: 'funke', pattern: 'sparks',
    colors: { main: '#38e1ff', dark: '#0a1630', accent: '#d6ff3a', light: '#ffffff' },
    pitch: 'Eiskalt geladen. Wir wollen Tempo sehen, große Tricks und Fahrer, die der Lawine davonfahren.',
    req: { stars: 5 }, perRun: 6, reward: 300,
    goals: [{ type: 'speed', value: 95 }, { type: 'trick', value: 2000 }, { type: 'escape', value: 2 }],
  },
  {
    id: 'pulverhai', name: 'Pulverhai', full: 'Pulverhai Boards', type: 'board', tier: 2, emblem: 'hai', pattern: 'waves',
    colors: { main: '#ff5a36', dark: '#122033', accent: '#e9f4ff', light: '#ffffff' },
    pitch: 'Handgepresste Freestyle-Boards. Zeig uns Style im Park – am liebsten seitwärts auf dem Brett.',
    req: { medals: 2 }, perRun: 6, reward: 320,
    goals: [{ type: 'board', value: 4 }, { type: 'score', value: 12000 }],
  },
  {
    id: 'firstlicht', name: 'Firstlicht', full: 'Firstlicht Outdoor', type: 'clothing', tier: 2, emblem: 'first', pattern: 'stripes',
    colors: { main: '#2f7d4f', dark: '#14261c', accent: '#ffb43a', light: '#f4efe2' },
    pitch: 'Jacken für den ersten Sonnenstrahl am Grat. Wir statten Fahrer aus, die konstant vorne mitfahren.',
    req: { stars: 7, medals: 3 }, perRun: 7, reward: 350,
    goals: [{ type: 'medal', medal: 'silver', value: 2 }, { type: 'clean', value: 5 }, { type: 'dist', value: 3000 }],
  },
  {
    id: 'gletscherauge', name: 'Gletscherauge', full: 'Gletscherauge Optik', type: 'optics', tier: 3, emblem: 'auge', pattern: 'grid',
    colors: { main: '#7b5cff', dark: '#120f24', accent: '#5ef2d2', light: '#ffffff' },
    pitch: 'Brillen und Helme für Profis. Wer bei uns unterschreibt, fährt Gold auf den schweren Strecken.',
    req: { stars: 10, gold: 2 }, perRun: 9, reward: 500,
    goals: [{ type: 'medal', medal: 'gold', track: 'sturmkessel', trackName: 'Sturmkessel', value: 1 }, { type: 'speed', value: 110 }, { type: 'clean', value: 6 }],
  },
  {
    id: 'firnschmiede', name: 'Firnschmiede', type: 'gear', tier: 3, emblem: 'schmiede', pattern: 'chevron',
    colors: { main: '#c9cfd6', dark: '#16181d', accent: '#ff6a1a', light: '#ffffff' },
    pitch: 'Ski und Boards aus der Bergschmiede. Unser Werksteam ist klein – nur die Besten bekommen einen Platz.',
    req: { stars: 13, gold: 4 }, perRun: 12, reward: 700,
    goals: [{ type: 'medal', medal: 'gold', value: 3 }, { type: 'trick', value: 3000 }, { type: 'dist', value: 5000 }],
  },
  // Finale: das Studio hinter dem Spiel. Nur wer auf allen Rennstrecken Gold hat (und fast alle Sterne), darf unterschreiben.
  {
    id: 'rracer', name: 'RRacer Studios', type: 'studio', tier: 4, legend: true, emblem: 'rr', pattern: 'speed', slogan: RRACER_SLOGAN,
    colors: { main: RR_RED, dark: RR_BLACK, accent: '#ff2a1f', light: '#ffffff' },
    proTrim: '#ff1a12', // Zierfarbe der Pro-Ausstattung (statt Gold)
    pitch: 'Das Studio hinter Gipfelsturm. Wir nehmen nur Legenden: Gold überall, Vollgas und die größten Tricks am Berg.',
    req: { stars: 16, gold: 5 }, perRun: 25, reward: 2000,
    goals: [
      { type: 'medal', medal: 'gold', track: 'firnwand', trackName: 'Firnwand', value: 1 },
      { type: 'medal', medal: 'gold', value: 5 },
      { type: 'trick', value: 4000 },
      { type: 'speed', value: 125 },
    ],
  },
];

export const sponsorById = (id) => SPONSORS.find((s) => s.id === id) || null;
export const baseSkinId = (id) => `sp_${id}`;
export const proSkinId = (id) => `sp_${id}_pro`;
export const GOLD = '#d4af37'; // Zierfarbe der Pro-Ausstattung

// Sponsor-Kleidung: Team-Outfit beim Unterschreiben, Pro-Outfit für den erfüllten Vertrag (Besitz: owned['outfit:<id>'])
export const outfitId = (id, pro = false) => (pro ? `sp_${id}_pro` : `sp_${id}`);
export const SPONSOR_OUTFITS = SPONSORS.flatMap((sp) => [
  { id: outfitId(sp.id), sponsor: sp.id, pro: false, name: `${sp.name} Team-Outfit`, short: `${sp.name} Team` },
  { id: outfitId(sp.id, true), sponsor: sp.id, pro: true, name: `${sp.name} Pro-Outfit`, short: `${sp.name} Pro` },
]);
export const outfitById = (id) => SPONSOR_OUTFITS.find((o) => o.id === id) || null;

// Meldungen, wenn man etwas vom Sponsor bekommt
export const giftText = (sp, pro, what) => (what === 'outfit'
  ? `Du hast das ${sp.name} ${pro ? 'Pro' : 'Team'}-Outfit bekommen!`
  : `Du hast die ${sp.name} ${pro ? 'Pro' : 'Team'}-Ski und das ${pro ? 'Pro' : 'Team'}-Snowboard bekommen!`);
// Belohnungen in Worten (Sponsoren-Bildschirm zeigt keine Vorschau von Dingen, die man noch nicht hat)
export const REWARD_TEXT = { sign: 'Team-Outfit, Ski & Snowboard mit Logo', done: 'Pro-Outfit + Pro-Modell' };

// Skin-Einträge für skins.js: je Sponsor ein Grundmodell (beim Unterschreiben) und ein Pro-Modell (Vertrag erfüllt)
export const SPONSOR_SKINS = SPONSORS.flatMap((sp) => [
  { id: baseSkinId(sp.id), name: sp.name, desc: `Sponsor-Modell von ${sp.full || sp.name} – gibt es beim Unterschreiben des Vertrags`, sponsor: sp.id, side: sp.colors.main, pole: sp.colors.dark, bind: sp.colors.accent },
  sp.legend
    ? { id: proSkinId(sp.id), name: `${sp.name} Pro`, desc: `Exklusives Pro-Modell von ${sp.full || sp.name} – nur für erfüllte Verträge`, sponsor: sp.id, exclusive: true, rough: 0.25, glow: 0.9, side: sp.proTrim, pole: sp.colors.dark, bind: sp.colors.main }
    : { id: proSkinId(sp.id), name: `${sp.name} Pro`, desc: `Exklusives Pro-Modell von ${sp.full || sp.name} – nur für erfüllte Verträge`, sponsor: sp.id, exclusive: true, metal: 0.45, rough: 0.22, side: sp.colors.accent, pole: sp.colors.accent, bind: sp.colors.main },
]);

// ---------- Spielstand ----------
const EMPTY = () => ({ active: null, since: 0, prog: {}, signed: {}, done: {}, earned: {}, runs: 0 });

// alte Spielstände (ohne Sponsor-Daten) und kaputte Werte vertragen
export function normalizeSponsorState(s) {
  const o = EMPTY();
  if (!s || typeof s !== 'object') return o;
  o.active = typeof s.active === 'string' && sponsorById(s.active) ? s.active : null;
  o.since = Number(s.since) || 0;
  for (const k of ['prog', 'signed', 'done', 'earned']) if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) o[k] = { ...s[k] };
  o.runs = Number(s.runs) || 0;
  return o;
}

export class Sponsors {
  // progress: Progress-Instanz (Münzen, Sterne, Medaillen, Skin-Besitz)
  constructor(progress) {
    this.progress = progress;
  }

  get state() {
    return normalizeSponsorState(store.get(SPONSOR_KEY, null));
  }

  save(s) {
    store.set(SPONSOR_KEY, s);
  }

  get active() {
    return sponsorById(this.state.active);
  }

  // Erfolge, die für Voraussetzungen zählen
  stats() {
    const medals = Object.values(store.get('medals', {})).filter(Boolean);
    return { stars: this.progress.totalStars(), medals: medals.length, gold: medals.filter((m) => m === 'gold').length };
  }

  // { ok, missing: [Text] }
  requirement(sp) {
    const r = sp.req || {};
    const st = this.stats();
    const missing = [];
    if (r.stars && st.stars < r.stars) missing.push(`★ ${st.stars}/${r.stars} Sterne`);
    if (r.medals && st.medals < r.medals) missing.push(`${st.medals}/${r.medals} Medaillen`);
    if (r.gold && st.gold < r.gold) missing.push(`${st.gold}/${r.gold} Goldmedaillen`);
    return { ok: !missing.length, missing };
  }

  static reqText(sp) {
    const r = sp.req || {};
    const p = [];
    if (r.stars) p.push(`${r.stars} Sterne`);
    if (r.medals) p.push(`${r.medals} Medaillen`);
    if (r.gold) p.push(`${r.gold}× Gold`);
    return p.length ? p.join(' · ') : 'Keine Voraussetzung';
  }

  // Fortschritt der Ziele eines Sponsors: [{ label, have, value, done }]
  goals(sp, s = this.state) {
    const done = !!s.done[sp.id];
    const own = s.active === sp.id;
    return sp.goals.map((g, i) => {
      const have = done ? g.value : own ? Math.min(g.value, s.prog[i] || 0) : 0;
      return { label: goalLabel(g), have, value: g.value, done: have >= g.value, type: g.type };
    });
  }

  // Vertrag unterschreiben. Ein laufender Vertrag bei einer anderen Firma verfällt (Fortschritt weg).
  sign(id) {
    const sp = sponsorById(id);
    if (!sp) return { ok: false, msg: 'Unbekannter Sponsor.' };
    const s = this.state;
    if (s.active === id) return { ok: true, msg: `Du fährst schon für ${sp.name}.` };
    const rq = this.requirement(sp);
    if (!rq.ok) return { ok: false, msg: `Noch gesperrt: ${rq.missing.join(', ')}.` };
    const lost = s.active && !s.done[s.active] && Object.values(s.prog).some((v) => v > 0) ? sponsorById(s.active) : null;
    s.active = id;
    s.since = Date.now();
    s.prog = {};
    s.signed[id] = true;
    this.save(s);
    const gifts = this.grantRewards(sp, false);
    if (s.done[id]) gifts.push(...this.grantRewards(sp, true));
    return { ok: true, lost: lost?.name || null, gifts, msg: `Vertrag mit ${sp.full || sp.name} unterschrieben!${gifts.length ? ' Deine Team-Ausrüstung liegt im Inventar.' : ''}` };
  }

  // Outfit und Ski/Board eines Sponsors schenken; gibt die Meldungen für alles neu Bekommene zurück
  grantRewards(sp, pro) {
    const gifts = [];
    if (this.progress.grantOutfit(outfitId(sp.id, pro))) gifts.push(giftText(sp, pro, 'outfit'));
    if (this.progress.grantSkin(pro ? proSkinId(sp.id) : baseSkinId(sp.id))) gifts.push(giftText(sp, pro, 'gear'));
    return gifts;
  }

  // Spielstände von vor der Sponsor-Kleidung: wer schon unterschrieben bzw. erfüllt hat, bekommt die Sachen nachträglich
  syncRewards() {
    const s = this.state;
    const gifts = [];
    for (const sp of SPONSORS) {
      if (s.signed[sp.id] || s.active === sp.id || s.done[sp.id]) gifts.push(...this.grantRewards(sp, false));
      if (s.done[sp.id]) gifts.push(...this.grantRewards(sp, true));
    }
    return gifts;
  }

  leave() {
    const s = this.state;
    if (!s.active) return;
    s.active = null;
    s.prog = {};
    this.save(s);
  }

  // Eine beendete Fahrt auswerten. Gibt null zurück, wenn kein Vertrag läuft oder die Fahrt nicht zählt.
  // run: { cheated, mode, trackId, finished, crashes, bestTrick, score, coins, medal, dist, speed, time, escaped, equip }
  recordRun(run) {
    if (!run || run.cheated) return null; // Admin-Fahrten zählen nie
    const s = this.state;
    const sp = sponsorById(s.active);
    if (!sp) return null;
    const r = { ...run, counts: (run.time || 0) >= MIN_RUN_TIME && (run.mode !== 'endless' || (run.dist || 0) >= MIN_ENDLESS_DIST) };
    const wasDone = !!s.done[sp.id];
    const before = this.goals(sp, s);
    if (!wasDone) {
      sp.goals.forEach((g, i) => {
        const t = GOAL_TYPES[g.type];
        if (!t) return;
        const v = t.val(g, r);
        const cur = s.prog[i] || 0;
        s.prog[i] = Math.min(g.value, t.cum ? cur + v : Math.max(cur, v));
      });
    }
    const bonus = r.counts ? sp.perRun : 0;
    if (r.counts) s.runs++;
    const after = this.goals(sp, s);
    const newGoals = after.filter((g, i) => g.done && !before[i].done).map((g) => g.label);
    let completed = false, reward = 0, skin = null, gifts = [];
    if (!wasDone && after.every((g) => g.done)) {
      completed = true;
      reward = sp.reward;
      skin = proSkinId(sp.id);
      s.done[sp.id] = true;
    }
    const total = bonus + reward;
    if (total) s.earned[sp.id] = (s.earned[sp.id] || 0) + total;
    this.save(s);
    if (total) this.progress.addCoins(total);
    if (skin) gifts = this.grantRewards(sp, true);
    return { id: sp.id, name: sp.name, bonus, reward, skin, completed, gifts, newGoals, goals: after, counted: r.counts, mode: r.mode };
  }

  // Ergebnis in die Münz-Aufstellung der Zielanzeige eintragen
  static addToEval(ev, res) {
    if (!ev || !res) return ev;
    if (res.bonus) { ev.breakdown.push([`Sponsor ${res.name}`, res.bonus]); ev.earned += res.bonus; }
    if (res.reward) { ev.breakdown.push(['Vertrag erfüllt', res.reward]); ev.earned += res.reward; }
    return ev;
  }
}

// ---------- Logos und Grafiken (Canvas) ----------
const TAU = Math.PI * 2;
const FONT = '"Arial Black", Impact, "Arial Narrow", Arial, sans-serif';
const hasDom = typeof document !== 'undefined';

function poly(g, pts) {
  g.beginPath();
  pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
  g.closePath();
}

// Bildmarke (ohne Schrift), zentriert bei cx/cy, Radius s
export function drawEmblem(g, sp, cx, cy, s) {
  const c = sp.colors;
  g.save();
  g.translate(cx, cy);
  g.lineJoin = 'round'; g.lineCap = 'round';
  switch (sp.emblem) {
    case 'zigzag': { // Riegel mit knusprigem Zackenrand und Nüssen
      g.fillStyle = c.dark;
      g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      g.fillStyle = c.main;
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push([-s * 0.78 + i * s * 0.195, i % 2 ? -s * 0.48 : -s * 0.2]);
      for (let i = 8; i >= 0; i--) pts.push([-s * 0.78 + i * s * 0.195, i % 2 ? s * 0.48 : s * 0.2]);
      poly(g, pts); g.fill();
      g.fillStyle = c.light;
      for (const [x, y] of [[-0.4, 0], [0.05, -0.08], [0.45, 0.04]]) { g.beginPath(); g.ellipse(x * s, y * s, s * 0.11, s * 0.08, 0.5, 0, TAU); g.fill(); }
      g.strokeStyle = c.accent; g.lineWidth = s * 0.1;
      g.beginPath(); g.arc(0, 0, s * 0.94, 0, TAU); g.stroke();
      break;
    }
    case 'kar': { // Kreis mit Gipfeln, Seilbahn und Glitzerstern
      g.fillStyle = c.main;
      g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(0, 0, s * 0.92, 0, TAU); g.clip();
      g.fillStyle = c.light;
      poly(g, [[-s, s * 0.5], [-s * 0.35, -s * 0.35], [0, s * 0.05], [s * 0.35, -s * 0.55], [s, s * 0.5], [s, s], [-s, s]]); g.fill();
      g.fillStyle = c.dark;
      poly(g, [[-s, s * 0.75], [s, s * 0.45], [s, s], [-s, s]]); g.fill();
      g.strokeStyle = c.dark; g.lineWidth = s * 0.05;
      g.beginPath(); g.moveTo(-s, -s * 0.15); g.lineTo(s, -s * 0.7); g.stroke();
      g.fillStyle = c.dark; g.fillRect(-s * 0.18, -s * 0.36, s * 0.2, s * 0.17);
      g.restore();
      g.fillStyle = c.accent;
      const st = (x, y, r) => { poly(g, [[x, y - r], [x + r * 0.25, y - r * 0.25], [x + r, y], [x + r * 0.25, y + r * 0.25], [x, y + r], [x - r * 0.25, y + r * 0.25], [x - r, y], [x - r * 0.25, y - r * 0.25]]); g.fill(); };
      st(-s * 0.55, -s * 0.5, s * 0.22);
      break;
    }
    case 'funke': { // Sechseck mit Schneeflocke und Blitz
      g.fillStyle = c.dark;
      poly(g, Array.from({ length: 6 }, (_, i) => [Math.cos(i / 6 * TAU + Math.PI / 6) * s, Math.sin(i / 6 * TAU + Math.PI / 6) * s])); g.fill();
      g.strokeStyle = c.main; g.lineWidth = s * 0.09;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * s * 0.72, Math.sin(a) * s * 0.72); g.stroke();
      }
      g.fillStyle = c.accent;
      poly(g, [[s * 0.12, -s * 0.78], [-s * 0.32, s * 0.08], [-s * 0.02, s * 0.08], [-s * 0.14, s * 0.78], [s * 0.34, -s * 0.12], [s * 0.04, -s * 0.12]]); g.fill();
      g.strokeStyle = c.dark; g.lineWidth = s * 0.05; g.stroke();
      break;
    }
    case 'hai': { // Flosse, die aus einer Pulverwelle auftaucht
      g.fillStyle = c.dark;
      g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      g.fillStyle = c.main;
      g.beginPath(); g.moveTo(-s * 0.45, s * 0.25); g.quadraticCurveTo(-s * 0.05, -s * 0.3, s * 0.25, -s * 0.75); g.quadraticCurveTo(s * 0.18, -s * 0.15, s * 0.5, s * 0.25); g.closePath(); g.fill();
      g.save(); g.beginPath(); g.arc(0, 0, s * 0.96, 0, TAU); g.clip();
      g.fillStyle = c.accent;
      g.beginPath(); g.moveTo(-s, s * 0.3);
      for (let i = 0; i < 8; i++) g.quadraticCurveTo(-s + (i + 0.5) * s * 0.25, s * (i % 2 ? 0.12 : 0.42), -s + (i + 1) * s * 0.25, s * 0.28);
      g.lineTo(s, s); g.lineTo(-s, s); g.closePath(); g.fill();
      g.restore();
      break;
    }
    case 'first': { // Sonne geht hinter dem Grat auf
      g.fillStyle = c.light;
      g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(0, 0, s * 0.9, 0, TAU); g.clip();
      g.fillStyle = c.accent;
      g.beginPath(); g.arc(s * 0.1, s * 0.05, s * 0.42, 0, TAU); g.fill();
      g.strokeStyle = c.accent; g.lineWidth = s * 0.07;
      for (let i = 0; i < 7; i++) { const a = Math.PI + (i + 0.5) / 7 * Math.PI; g.beginPath(); g.moveTo(s * 0.1 + Math.cos(a) * s * 0.55, s * 0.05 + Math.sin(a) * s * 0.55); g.lineTo(s * 0.1 + Math.cos(a) * s * 0.8, s * 0.05 + Math.sin(a) * s * 0.8); g.stroke(); }
      g.fillStyle = c.main;
      poly(g, [[-s, s * 0.45], [-s * 0.3, -s * 0.1], [s * 0.05, s * 0.2], [s * 0.55, -s * 0.25], [s, s * 0.3], [s, s], [-s, s]]); g.fill();
      g.fillStyle = c.dark;
      poly(g, [[-s, s * 0.7], [s, s * 0.55], [s, s], [-s, s]]); g.fill();
      g.restore();
      g.strokeStyle = c.main; g.lineWidth = s * 0.08; g.beginPath(); g.arc(0, 0, s * 0.95, 0, TAU); g.stroke();
      break;
    }
    case 'auge': { // Brillenglas mit Spiegelung
      g.fillStyle = c.dark;
      g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      const lens = () => { g.beginPath(); g.moveTo(-s * 0.85, -s * 0.2); g.quadraticCurveTo(0, -s * 0.62, s * 0.85, -s * 0.2); g.quadraticCurveTo(s * 0.9, s * 0.35, s * 0.4, s * 0.38); g.quadraticCurveTo(0, s * 0.1, -s * 0.4, s * 0.38); g.quadraticCurveTo(-s * 0.9, s * 0.35, -s * 0.85, -s * 0.2); g.closePath(); };
      const gr = g.createLinearGradient(-s, -s * 0.5, s, s * 0.4);
      gr.addColorStop(0, c.accent); gr.addColorStop(0.5, c.main); gr.addColorStop(1, '#ff6bd6');
      lens(); g.fillStyle = gr; g.fill();
      g.strokeStyle = c.light; g.lineWidth = s * 0.07; g.stroke();
      g.save(); lens(); g.clip();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      poly(g, [[-s * 0.5, -s * 0.6], [-s * 0.25, -s * 0.6], [-s * 0.6, s * 0.5], [-s * 0.85, s * 0.5]]); g.fill();
      g.restore();
      break;
    }
    case 'schmiede': { // Wappen mit gekreuzten Ski und Funken
      g.fillStyle = c.dark;
      g.beginPath(); g.moveTo(-s * 0.82, -s * 0.85); g.lineTo(s * 0.82, -s * 0.85); g.lineTo(s * 0.82, s * 0.1); g.quadraticCurveTo(s * 0.7, s * 0.7, 0, s); g.quadraticCurveTo(-s * 0.7, s * 0.7, -s * 0.82, s * 0.1); g.closePath(); g.fill();
      g.strokeStyle = c.main; g.lineWidth = s * 0.08; g.stroke();
      g.strokeStyle = c.main; g.lineWidth = s * 0.16;
      g.beginPath(); g.moveTo(-s * 0.45, s * 0.55); g.lineTo(s * 0.4, -s * 0.55); g.stroke();
      g.beginPath(); g.moveTo(s * 0.45, s * 0.55); g.lineTo(-s * 0.4, -s * 0.55); g.stroke();
      g.fillStyle = c.accent;
      for (const [x, y, r] of [[0, -s * 0.12, s * 0.17], [-s * 0.2, -s * 0.48, s * 0.07], [s * 0.24, -s * 0.5, s * 0.06], [0, -s * 0.66, s * 0.05]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
      break;
    }
    case 'rr': // RRacer Studios: Vektor-Nachbau des Original-Logos
      drawRREmblem(g, 0, 0, s);
      break;
    default:
      g.fillStyle = c.main; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
  }
  g.restore();
}

// Firmenname als Schriftzug: RRacer Studios zweifarbig („RRacer“ weiß, „Studios“ rot), sonst in Großbuchstaben
export function drawSponsorName(g, sp, x, y, maxW, size, fill, stroke = null, align = 'left') {
  if (sp.emblem === 'rr') return drawRRWordmark(g, x, y, maxW, size * 1.05, RR_WHITE, RR_RED, align, stroke);
  return drawWordmark(g, sp.name.toUpperCase(), x, y, maxW, size, fill, stroke, align);
}

// Schriftzug waagerecht, in Breite maxW eingepasst
export function drawWordmark(g, text, x, y, maxW, size, fill, stroke = null, align = 'left') {
  g.save();
  g.font = `italic 900 ${size}px ${FONT}`;
  g.textAlign = align; g.textBaseline = 'middle';
  const m = g.measureText(text).width;
  g.translate(x, y);
  if (m > maxW) g.scale(maxW / m, 1);
  if (stroke) { g.lineWidth = Math.max(2, size * 0.16); g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(text, 0, 0); }
  g.fillStyle = fill; g.fillText(text, 0, 0);
  g.restore();
}

// Schriftzug längs des Geräts (gedreht), zentriert bei y
function wordAlong(g, w, h, text, y, maxLen, fill, stroke, size = w * 0.62) {
  g.save();
  g.translate(w / 2, y);
  g.rotate(-Math.PI / 2);
  drawWordmark(g, text, 0, 0, maxLen, size, fill, stroke, 'center');
  g.restore();
}

export function pattern(g, w, h, sp, col, alpha = 0.35) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = col; g.strokeStyle = col;
  const step = Math.max(10, w * 0.25);
  switch (sp.pattern) {
    case 'dots': for (let y = step / 2; y < h; y += step) for (let x = (y / step) % 2 ? step / 2 : 0; x < w + step; x += step) { g.beginPath(); g.arc(x, y, step * 0.18, 0, TAU); g.fill(); } break;
    case 'peaks': g.lineWidth = Math.max(1.5, w * 0.03); for (let y = step; y < h; y += step * 1.6) { g.beginPath(); for (let x = -step; x <= w + step; x += step) g.lineTo(x, y - ((x / step) % 2 ? step * 0.6 : 0)); g.stroke(); } break;
    case 'sparks': g.lineWidth = Math.max(1.5, w * 0.04); for (let i = 0, y = step; y < h; y += step * 1.3, i++) { const x = (i * 37) % w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + step * 0.3, y + step * 0.35); g.lineTo(x - step * 0.05, y + step * 0.4); g.lineTo(x + step * 0.3, y + step * 0.8); g.stroke(); } break;
    case 'waves': g.lineWidth = Math.max(2, w * 0.05); for (let y = step; y < h; y += step * 1.2) { g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, y + Math.sin(x / w * TAU * 1.5) * step * 0.3); g.stroke(); } break;
    case 'stripes': for (let y = -w; y < h; y += step * 1.4) { poly(g, [[0, y], [w, y - w * 0.6], [w, y - w * 0.6 + step * 0.55], [0, y + step * 0.55]]); g.fill(); } break;
    case 'grid': g.lineWidth = 1; for (let y = 0; y < h; y += step * 0.6) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } for (let x = 0; x < w; x += step * 0.6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } break;
    case 'speed': g.lineWidth = Math.max(1.5, w * 0.025); for (let i = 0, y = step * 0.5; y < h + w; y += step * 0.55, i++) { const l = w * (0.3 + ((i * 37) % 50) / 100); const x = ((i * 53) % 100) / 100 * w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y - l * 0.45); g.stroke(); } break;
    case 'chevron': g.lineWidth = Math.max(2, w * 0.07); for (let y = step; y < h; y += step * 1.1) { g.beginPath(); g.moveTo(0, y + w * 0.35); g.lineTo(w / 2, y); g.lineTo(w, y + w * 0.35); g.stroke(); } break;
  }
  g.restore();
}

// Ski-/Board-Grafik eines Sponsor-Skins. which: 'top' | 'base'. Maße: w quer, h entlang des Geräts.
export function paintSponsorGear(g, w, h, sk, which = 'top', kind = 'ski') {
  const sp = sponsorById(sk.sponsor);
  if (!sp) return;
  if (sp.emblem === 'rr') return paintRRGear(g, w, h, sp, !!sk.exclusive, which, kind);
  if (which === 'glow') return;
  const c = sp.colors;
  const board = kind === 'board';
  const lin = (stops) => { const gr = g.createLinearGradient(0, 0, 0, h); stops.forEach(([o, col]) => gr.addColorStop(o, col)); return gr; };
  const name = sp.name.toUpperCase();
  const er = w * (board ? 0.34 : 0.4);
  if (which === 'top') {
    if (!sk.exclusive) {
      g.fillStyle = lin([[0, c.main], [0.62, c.main], [1, c.dark]]); g.fillRect(0, 0, w, h);
      pattern(g, w, h, sp, c.dark, 0.22);
      g.fillStyle = c.dark; g.fillRect(0, h * 0.27, w, h * 0.012); g.fillRect(0, h * 0.83, w, h * 0.012);
      drawEmblem(g, sp, w / 2, h * 0.15, er);
      wordAlong(g, w, h, name, h * 0.55, h * 0.5, c.light, c.dark);
      wordAlong(g, w, h, 'TEAM RIDER', h * 0.91, h * 0.13, c.accent, null, w * 0.3);
    } else {
      // Pro-Modell: dunkel mit Metall-Glanz, Zierlinien in Akzentfarbe, Logo doppelt
      g.fillStyle = lin([[0, c.dark], [0.45, '#2a2f38'], [0.5, '#5d6573'], [0.56, '#2a2f38'], [1, c.dark]]); g.fillRect(0, 0, w, h);
      pattern(g, w, h, sp, c.main, 0.16);
      g.strokeStyle = c.accent; g.lineWidth = Math.max(1.5, w * 0.03);
      g.strokeRect(w * 0.12, h * 0.03, w * 0.76, h * 0.94);
      g.lineWidth = Math.max(1, w * 0.015); g.strokeRect(w * 0.2, h * 0.05, w * 0.6, h * 0.9);
      drawEmblem(g, sp, w / 2, h * 0.14, er);
      drawEmblem(g, sp, w / 2, h * 0.86, er * 0.8);
      wordAlong(g, w, h, name, h * 0.47, h * 0.5, c.accent, '#000000');
      wordAlong(g, w, h, 'PRO', h * 0.72, h * 0.14, c.light, null, w * 0.5);
    }
  } else {
    if (!sk.exclusive) {
      g.fillStyle = c.dark; g.fillRect(0, 0, w, h);
      pattern(g, w, h, sp, c.main, 0.12);
      wordAlong(g, w, h, name, h * 0.45, h * 0.78, c.main, null, w * 0.82);
      drawEmblem(g, sp, w / 2, h * 0.9, er * 0.85);
    } else {
      g.fillStyle = lin([[0, c.main], [1, c.accent]]); g.fillRect(0, 0, w, h);
      wordAlong(g, w, h, name, h * 0.42, h * 0.72, c.dark, null, w * 0.82);
      wordAlong(g, w, h, 'PRO MODELL', h * 0.84, h * 0.24, c.light, c.dark, w * 0.34);
      drawEmblem(g, sp, w / 2, h * 0.08, er * 0.8);
    }
    // Stahlkanten
    const e = Math.max(1.5, w * (board ? 0.018 : 0.035));
    g.fillStyle = '#c9cfd6'; g.fillRect(0, 0, e, h); g.fillRect(w - e, 0, e, h);
  }
}

// RRacer Studios: Ski/Board in Schwarz, Tiefrot und Weiß mit Sicheln, Logo, Schriftzug und Spruch.
// which: 'top' | 'base' | 'glow' (Leuchtschicht des Pro-Modells: nur die roten Linien)
function rrAlong(g, w, y, fn) {
  g.save(); g.translate(w / 2, y); g.rotate(-Math.PI / 2); fn(); g.restore();
}
function rrSwooshes(g, w, h, red, white, board) {
  // große Sichel quer übers Gerät und eine dünne weiße Begleitlinie, dazu eine zweite Sichel zum Ende hin
  drawSpeedSwoosh(g, -w * 0.1, h * 0.2, w * 1.1, h * 0.44, w * 0.5, w * (board ? 0.28 : 0.36), red);
  if (white) drawSpeedSwoosh(g, -w * 0.1, h * 0.235, w * 1.1, h * 0.475, w * 0.5 + w * 0.36, w * 0.07, white);
  drawSpeedSwoosh(g, w * 1.1, h * 0.6, -w * 0.1, h * 0.76, w * 0.45, w * (board ? 0.2 : 0.26), red);
}
function paintRRGear(g, w, h, sp, pro, which, kind) {
  const board = kind === 'board';
  const red = sp.colors.main, hot = sp.proTrim;
  const slogan = sloganFor(sp, pro);
  const edgeLines = (col, lw) => { g.fillStyle = col; g.fillRect(w * 0.06, 0, lw, h); g.fillRect(w * 0.94 - lw, 0, lw, h); };
  if (which === 'glow') {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    if (!pro) return;
    g.save(); g.globalAlpha = 0.75;
    rrSwooshes(g, w, h, hot, null, board);
    g.restore();
    edgeLines(hot, Math.max(1.5, w * 0.035));
    g.fillStyle = hot; g.fillRect(0, h * 0.885, w, Math.max(2, h * 0.006));
    return;
  }
  if (which === 'top') {
    if (pro) {
      carbon(g, 0, 0, w, h, Math.max(4, Math.round(w / 9)));
    } else {
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, '#050506'); gr.addColorStop(0.5, '#1d1d22'); gr.addColorStop(1, '#050506');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      pattern(g, w, h, sp, '#ffffff', 0.06);
    }
    rrSwooshes(g, w, h, pro ? hot : red, pro ? null : '#ffffff', board);
    edgeLines(pro ? hot : red, Math.max(1.5, w * (pro ? 0.035 : 0.025)));
    // Glanzstreifen (Lack)
    const gl = g.createLinearGradient(0, 0, w, 0);
    gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(0.3, 'rgba(255,255,255,0.13)'); gl.addColorStop(0.42, 'rgba(255,255,255,0)');
    g.fillStyle = gl; g.fillRect(0, 0, w, h);
    // Bildmarke an der Spitze, Schriftzug längs, Spruch zum Ende hin
    drawRREmblem(g, w / 2, h * 0.1, w * (board ? 0.46 : 0.5));
    rrAlong(g, w, h * 0.4, () => drawRRWordmark(g, 0, 0, h * 0.3, w * (board ? 0.34 : 0.5), '#ffffff', pro ? hot : red, 'center', '#000000'));
    // GIG groß (weiß mit roter Kontur), darunter „GLÜCK IST GEIL“
    const tag = sp.slogan?.tag || slogan;
    rrAlong(g, w, h * 0.773, () => drawWordmark(g, tag, 0, 0, h * 0.085, w * (board ? 0.42 : 0.62), '#ffffff', pro ? hot : red, 'center'));
    if (sp.slogan?.text) rrAlong(g, w, h * 0.853, () => drawWordmark(g, sp.slogan.text, 0, 0, h * 0.058, w * (board ? 0.16 : 0.24), '#ffffff', '#000000', 'center'));
    if (pro) {
      g.fillStyle = hot; g.fillRect(0, h * 0.885, w, Math.max(2, h * 0.006));
      rrAlong(g, w, h * 0.94, () => drawWordmark(g, 'PRO', 0, 0, h * 0.07, w * 0.5, hot, '#000000', 'center'));
    } else {
      g.fillStyle = red; g.fillRect(0, h * 0.885, w, Math.max(1.5, h * 0.004));
      rrAlong(g, w, h * 0.94, () => drawWordmark(g, 'TEAM', 0, 0, h * 0.07, w * 0.34, '#ffffff', null, 'center'));
    }
  } else {
    // Belag: Team rot mit weißem Schriftzug, Pro schwarz mit glühend roter Schrift
    if (pro) { g.fillStyle = '#08080a'; g.fillRect(0, 0, w, h); }
    else {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#e01010'); gr.addColorStop(1, '#8c0000');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    drawSpeedSwoosh(g, -w * 0.1, h * 0.03, w * 1.1, h * 0.17, w * 0.4, w * 0.2, pro ? hot : '#0a0a0c');
    rrAlong(g, w, h * 0.5, () => drawRRWordmark(g, 0, 0, h * 0.5, w * 0.62, '#ffffff', pro ? hot : '#0a0a0c', 'center'));
    drawRREmblem(g, w / 2, h * 0.875, w * 0.42, { outline: pro ? '#000' : '#5a0000' });
    const e = Math.max(1.5, w * (board ? 0.018 : 0.035));
    g.fillStyle = '#c9cfd6'; g.fillRect(0, 0, e, h); g.fillRect(w - e, 0, e, h);
  }
}

// Logo-Kachel für RRacer Studios: schwarz mit rotem Glimmen, Bildmarke und zweifarbiger Schriftzug wie im Original
function rrLogoTile(g, sp, w, h, banner) {
  g.fillStyle = '#050506'; g.fillRect(0, 0, w, h);
  const rg = g.createRadialGradient(w * 0.5, h * 0.5, h * 0.1, w * 0.5, h * 0.5, w * 0.6);
  rg.addColorStop(0, 'rgba(209,10,10,0.28)'); rg.addColorStop(1, 'rgba(209,10,10,0)');
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
  g.fillStyle = sp.colors.main; g.fillRect(0, h - h * 0.05, w, h * 0.05);
  if (banner) {
    drawRREmblem(g, h * 0.62, h * 0.48, h * 0.56);
    drawRREmblem(g, w - h * 0.62, h * 0.48, h * 0.56);
    const x0 = h * 1.35, x1 = w - h * 1.35;
    drawRRWordmark(g, w / 2, h * 0.38, x1 - x0, h * 0.4, RR_WHITE, RR_RED, 'center');
    drawRRLines(g, x0, x1, h * 0.64, Math.max(1.5, h * 0.03));
    drawWordmark(g, sloganFor(sp, false), w / 2, h * 0.8, (x1 - x0) * 0.6, h * 0.13, '#ffffff', null, 'center');
  } else {
    drawRREmblem(g, h * 0.56, h * 0.48, h * 0.54);
    const x0 = h * 1.12, x1 = w - h * 0.12;
    drawRRWordmark(g, (x0 + x1) / 2, h * 0.43, x1 - x0, h * 0.27, RR_WHITE, RR_RED, 'center');
    drawRRLines(g, x0, x1, h * 0.68, Math.max(1.5, h * 0.025));
  }
}

// Logo-Kachel (Bildmarke + Name) als Canvas. Für Karten, HUD und Start-Banner.
const logoCache = new Map();
export function logoCanvas(sp, w = 360, h = 120, opts = {}) {
  if (!hasDom || !sp) return null;
  const key = `${sp.id}:${w}x${h}:${opts.banner ? 1 : 0}`;
  if (logoCache.has(key)) return logoCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const c = sp.colors;
  if (sp.emblem === 'rr') { rrLogoTile(g, sp, w, h, !!opts.banner); logoCache.set(key, cv); return cv; }
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, c.dark); gr.addColorStop(1, shade(c.dark, 0.25));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = c.main; g.fillRect(0, h - h * 0.08, w, h * 0.08);
  if (opts.banner) {
    pattern(g, w, h, sp, c.main, 0.12);
    drawEmblem(g, sp, h * 0.55, h * 0.47, h * 0.36);
    drawEmblem(g, sp, w - h * 0.55, h * 0.47, h * 0.36);
    drawWordmark(g, sp.name.toUpperCase(), w / 2, h * 0.47, w - h * 2.4, h * 0.46, c.light, null, 'center');
  } else {
    drawEmblem(g, sp, h * 0.5, h * 0.47, h * 0.36);
    drawWordmark(g, sp.name.toUpperCase(), h * 0.95, h * 0.42, w - h * 1.05, h * 0.34, c.light);
    g.font = `700 ${Math.round(h * 0.14)}px Arial, sans-serif`;
    g.fillStyle = c.main; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText((sp.full && sp.full !== sp.name ? sp.full : TYPE_LABEL[sp.type]).toUpperCase(), h * 0.97, h * 0.72, w - h * 1.2);
  }
  logoCache.set(key, cv);
  return cv;
}

export function logoUrl(sp, w, h, opts) {
  const cv = logoCanvas(sp, w, h, opts);
  return cv ? cv.toDataURL() : '';
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(Math.min(255, v + (255 - v) * k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
