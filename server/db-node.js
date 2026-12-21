// Node-Treiber für die Datenbank (node:sqlite). Wird vom lokalen Server und den Tests genutzt.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { useDriver } from './db.js';

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  useDriver({ prepare: (sql) => db.prepare(sql), exec: (sql) => db.exec(sql), transaction: null, close: () => db.close() });
  return db;
}
export * from './db.js';
