// Speichert Einstellungen und Spielstand lokal im Browser.
// Geräte-Daten (Einstellungen, zuletzt gewählte Strecke) gelten für alle Konten.
// Spielstand-Daten (Münzen, Sterne, Ausrüstung, Bestenliste, Geister) liegen pro Konto in einem eigenen Fach.
// Der Gast nutzt das ursprüngliche Fach, damit alter Fortschritt erhalten bleibt.

const DEVICE_KEY = 'gipfelsturm.v1';
// _ownerAt: Zeitpunkt der letzten Münz-Änderung durch den Owner
export const PROFILE_KEYS = ['coins', 'owned', 'stars', 'medals', 'modeBest', 'look', 'name', 'board', 'sponsor', '_ownerAt'];
export const isProfileKey = (k) => PROFILE_KEYS.includes(k) || k.startsWith('ghost.');
export const profileStorageKey = (accountId) => (accountId ? `gipfelsturm.acc.${accountId}` : DEVICE_KEY);

export function readKey(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

function writeKey(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    /* privat-Modus oder voll: dann eben nur für diese Sitzung */
  }
}

const device = readKey(DEVICE_KEY);
let profileKey = DEVICE_KEY;
let profile = device;
const listeners = new Set();

// Spielstand-Daten ohne Geister (die bleiben auf dem Gerät, sie sind zu groß für die Cloud)
export function pickProfile(obj) {
  const out = {};
  for (const k of PROFILE_KEYS) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export const store = {
  get(key, fallback) {
    return (isProfileKey(key) ? profile : device)[key] ?? fallback;
  },
  set(key, value) {
    if (isProfileKey(key)) {
      profile[key] = value;
      writeKey(profileKey, profile);
      if (!key.startsWith('ghost.')) for (const fn of listeners) fn(key);
    } else {
      device[key] = value;
      writeKey(DEVICE_KEY, device);
    }
  },
  // Spielstand-Fach wechseln (null = Gast)
  useProfile(accountId) {
    profileKey = profileStorageKey(accountId);
    profile = accountId ? readKey(profileKey) : device;
  },
  snapshot() {
    return pickProfile(profile);
  },
  guestSnapshot() {
    return pickProfile(device);
  },
  // ersetzt den Spielstand (Geister bleiben)
  replaceProfile(data) {
    for (const k of PROFILE_KEYS) {
      if (data && data[k] !== undefined) profile[k] = data[k];
      else delete profile[k];
    }
    writeKey(profileKey, profile);
  },
  onChange(fn) {
    listeners.add(fn);
  },
};

export function cmpFor(by) {
  if (by === 'score') return (a, b) => b.score - a.score;
  if (by === 'dist') return (a, b) => (b.escaped ? 1 : 0) - (a.escaped ? 1 : 0) || b.dist - a.dist || a.time - b.time;
  return (a, b) => a.time - b.time;
}
// Sortierung je Bestenlisten-Schlüssel: "adlerkamm" (Rennen), "adlerkamm:tricks", "adlerkamm:avalanche"
export const byForKey = (key) => (key.endsWith(':tricks') ? 'score' : key.endsWith(':avalanche') ? 'dist' : 'time');

export class LocalLeaderboard {
  // by: 'time' (aufsteigend), 'score' oder 'dist' (absteigend; bei Lawine zählt Entkommen zuerst)
  list(key, by = 'time') {
    const all = store.get('board', {})[key] || [];
    return [...all].sort(cmpFor(by)).slice(0, 10);
  }

  best(trackId) {
    const l = this.list(trackId, 'time');
    return l[0] || null;
  }

  // gibt den Rang (1-basiert) zurück
  add(key, entry, by = 'time') {
    const board = store.get('board', {});
    const item = { ...entry, date: Date.now() };
    const arr = [...(board[key] || []), item].sort(cmpFor(by));
    const rank = arr.indexOf(item) + 1;
    board[key] = arr.slice(0, 50);
    store.set('board', board);
    return rank;
  }

  rankFor(trackId, time) {
    const arr = store.get('board', {})[trackId] || [];
    return arr.filter((e) => e.time < time).length + 1;
  }
}
