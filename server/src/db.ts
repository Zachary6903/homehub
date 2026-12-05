import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { migrations } from './migrations.js';

export type DB = Database.Database;

export const dbFile = path.join(config.dataDir, 'homehub.db');
const pendingRestore = path.join(config.dataDir, 'restore-pending.db');

function applyPendingRestore() {
  if (!fs.existsSync(pendingRestore)) return;
  // Keep a copy of the database we are replacing, just in case.
  if (fs.existsSync(dbFile)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(dbFile, path.join(config.backupsDir, `pre-restore-${stamp}.db`));
  }
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.rmSync(dbFile + ext);
  fs.renameSync(pendingRestore, dbFile);
}

export function openDb(file = dbFile): DB {
  if (file === dbFile) applyPendingRestore();
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

export function migrate(db: DB) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at INTEGER)');
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').pluck().all() as number[]);
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(m.version, m.name, Date.now());
    })();
  }
}

export function schemaVersion(db: DB): number {
  return (db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get() as number) ?? 0;
}

export const latestSchemaVersion = migrations[migrations.length - 1].version;

let instance: DB | null = null;
export function db(): DB {
  if (!instance) instance = openDb();
  return instance;
}
export function setDb(d: DB) { instance = d; }

/** Small typed helpers */
export function getSetting<T>(key: string, fallback: T): T {
  const row = db().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return fallback; }
}
export function setSetting(key: string, value: unknown) {
  db().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export const now = () => Date.now();

/** Parse JSON columns safely. */
export function j<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
