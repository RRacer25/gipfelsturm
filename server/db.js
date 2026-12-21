// Datenbank (SQLite). Der Treiber ist austauschbar: node:sqlite (server/db-node.js) oder Cloudflare Durable Objects (worker/).

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nick TEXT NOT NULL,
  nick_norm TEXT NOT NULL UNIQUE,
  nick_key TEXT,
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
CREATE INDEX IF NOT EXISTS idx_scores_board ON scores(board)
`;

import { nameKey } from './util.js';

// Ältere Datenbanken bekommen die Spalte nick_key nachträglich (Eindeutigkeit ähnlicher Namen)
function migrate() {
  try {
    driver.prepare('SELECT nick_key FROM accounts LIMIT 1').all();
  } catch {
    driver.exec('ALTER TABLE accounts ADD COLUMN nick_key TEXT');
  }
  const seen = new Set(driver.prepare('SELECT nick_key FROM accounts WHERE nick_key IS NOT NULL').all().map((r) => r.nick_key));
  for (const r of driver.prepare('SELECT id, nick FROM accounts WHERE nick_key IS NULL ORDER BY id').all()) {
    let k = nameKey(r.nick);
    // schon vorhandene, sehr ähnliche Namen behalten ihr Konto (bekommen einen eigenen Schlüssel)
    if (seen.has(k)) k = `${k}#${r.id}`;
    seen.add(k);
    driver.prepare('UPDATE accounts SET nick_key = ? WHERE id = ?').run(k, r.id);
  }
  driver.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_key ON accounts(nick_key)');
}

let driver = null;
// driver: { prepare(sql) -> {get, all, run}, exec(sql), transaction(fn) | null, close() }
export function useDriver(d, { schema = true } = {}) {
  if (driver?.close) driver.close();
  driver = d;
  stmtCache.clear();
  depth = 0;
  if (schema) {
    driver.exec(SCHEMA);
    migrate();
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
