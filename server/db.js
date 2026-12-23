// Datenbank (SQLite). Der Treiber ist austauschbar: node:sqlite (server/db-node.js) oder Cloudflare Durable Objects (worker/).

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nick TEXT NOT NULL,
  nick_norm TEXT NOT NULL UNIQUE,  -- genauer Name (eindeutig, Groß-/Kleinschreibung zählt)
  nick_key TEXT,                   -- Name klein geschrieben (nur zum bequemen Anmelden)
  banned INTEGER NOT NULL DEFAULT 0,
  ban_reason TEXT,
  role TEXT NOT NULL DEFAULT 'player',   -- 'player' oder 'mod' (der Owner ergibt sich aus dem Namen)
  verified INTEGER NOT NULL DEFAULT 0,   -- blauer Haken
  pass_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  device TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS saves (
  account_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scores (
  account_id INTEGER NOT NULL,
  board TEXT NOT NULL,
  time REAL NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  dist REAL NOT NULL DEFAULT 0,
  escaped INTEGER NOT NULL DEFAULT 0,
  medal TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, board)
);
CREATE INDEX IF NOT EXISTS idx_scores_board ON scores(board);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT
)
`;

import { cleanNick, normalizeNick } from './util.js';

// Umstellung älterer Datenbanken: Eindeutig ist nur der genau gleiche Name.
// nick_norm = genauer Name, nick_key = klein geschrieben (ohne Eindeutigkeit).
function migrate() {
  try {
    driver.prepare('SELECT nick_key FROM accounts LIMIT 1').all();
  } catch {
    driver.exec('ALTER TABLE accounts ADD COLUMN nick_key TEXT');
  }
  try {
    driver.prepare('SELECT banned, ban_reason FROM accounts LIMIT 1').all();
  } catch {
    driver.exec('ALTER TABLE accounts ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
    driver.exec('ALTER TABLE accounts ADD COLUMN ban_reason TEXT');
  }
  try {
    driver.prepare('SELECT role, verified FROM accounts LIMIT 1').all();
  } catch {
    driver.exec("ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'player'");
    driver.exec('ALTER TABLE accounts ADD COLUMN verified INTEGER NOT NULL DEFAULT 0');
  }
  driver.exec('DROP INDEX IF EXISTS idx_accounts_key');
  for (const r of driver.prepare('SELECT id, nick, nick_norm, nick_key FROM accounts').all()) {
    const exact = cleanNick(r.nick), lower = normalizeNick(r.nick);
    if (r.nick_norm !== exact || r.nick_key !== lower) driver.prepare('UPDATE accounts SET nick_norm = ?, nick_key = ? WHERE id = ?').run(exact, lower, r.id);
  }
  driver.exec('CREATE INDEX IF NOT EXISTS idx_accounts_lower ON accounts(nick_key)');
}

let driver = null;
// Weitere Module (z. B. server/moderation.js) können eigene Tabellen anlegen/umstellen
const schemaHooks = [];
export function onSchema(fn) { schemaHooks.push(fn); if (driver) fn(driver); }
// driver: { prepare(sql) -> {get, all, run}, exec(sql), transaction(fn) | null, close() }
export function useDriver(d, { schema = true } = {}) {
  if (driver?.close) driver.close();
  driver = d;
  stmtCache.clear();
  depth = 0;
  if (schema) {
    driver.exec(SCHEMA);
    migrate();
    for (const fn of schemaHooks) fn(driver);
  }
  return driver;
}

export function getDb() {
  if (!driver) throw new Error('Datenbank nicht geöffnet');
  return driver;
}

const stmtCache = new Map();
export function q(sql) {
  let s = stmtCache.get(sql);
  if (!s || s.__d !== driver) {
    s = getDb().prepare(sql);
    s.__d = driver;
    stmtCache.set(sql, s);
  }
  return s;
}

let depth = 0;
// Transaktion (bei Durable Objects übernimmt der Treiber, sonst BEGIN/COMMIT)
export function tx(fn) {
  const d = getDb();
  if (d.transaction) {
    if (depth > 0) return fn();
    depth++;
    try { return d.transaction(fn); } finally { depth--; }
  }
  if (depth > 0) return fn();
  d.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    depth--;
    d.exec('COMMIT');
    return r;
  } catch (e) {
    depth--;
    d.exec('ROLLBACK');
    throw e;
  }
}
