// Speichert Einstellungen, Fahrer-Look und Bestenliste lokal im Browser.
// Die Bestenliste ist über ein kleines Interface gekapselt, damit später eine Online-Rangliste andocken kann.

const KEY = 'gipfelsturm.v1';

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function write(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* privat-Modus oder voll: dann eben nur für diese Sitzung */
  }
}

let cache = read();

export const store = {
  get(key, fallback) {
    return cache[key] ?? fallback;
  },
  set(key, value) {
    cache[key] = value;
    write(cache);
  },
};

function cmpFor(by) {
  if (by === 'score') return (a, b) => b.score - a.score;
  if (by === 'dist') return (a, b) => (b.escaped ? 1 : 0) - (a.escaped ? 1 : 0) || b.dist - a.dist || a.time - b.time;
  return (a, b) => a.time - b.time;
}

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
