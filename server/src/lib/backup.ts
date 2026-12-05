import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';
import { db, getSetting, latestSchemaVersion } from '../db.js';

export interface BackupInfo { name: string; size: number; createdAt: number }

export function listBackups(): BackupInfo[] {
  return fs.readdirSync(config.backupsDir).filter((f) => f.endsWith('.db'))
    .map((name) => { const st = fs.statSync(path.join(config.backupsDir, name)); return { name, size: st.size, createdAt: st.mtimeMs }; })
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Consistent online backup using SQLite's backup API (safe while the app is running). */
export async function createBackup(kind: 'auto' | 'manual' = 'manual'): Promise<BackupInfo> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `homehub-${kind}-${stamp}.db`;
  const file = path.join(config.backupsDir, name);
  await db().backup(file);
  pruneBackups();
  const st = fs.statSync(file);
  return { name, size: st.size, createdAt: st.mtimeMs };
}

export function pruneBackups() {
  const keep = getSetting('backup_retention', 14);
  const autos = listBackups().filter((b) => b.name.startsWith('homehub-auto-'));
  for (const b of autos.slice(keep)) fs.rmSync(path.join(config.backupsDir, b.name), { force: true });
  const pre = listBackups().filter((b) => b.name.startsWith('pre-restore-'));
  for (const b of pre.slice(3)) fs.rmSync(path.join(config.backupsDir, b.name), { force: true });
}

export const safeBackupPath = (name: string) => {
  if (!/^[\w.-]+\.db$/.test(name)) return null;
  const p = path.join(config.backupsDir, name);
  return fs.existsSync(p) ? p : null;
};

/** Validate an uploaded database and stage it; it is swapped in on the next start. */
export function stageRestore(buf: Buffer): { schema: number } {
  const tmp = path.join(config.dataDir, `restore-check-${Date.now()}.db`);
  fs.writeFileSync(tmp, buf);
  try {
    const t = new Database(tmp, { readonly: true });
    try {
      const ok = t.pragma('integrity_check', { simple: true });
      if (ok !== 'ok') throw new Error('The backup file is damaged');
      const schema = t.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get() as number;
      if (!schema || schema > latestSchemaVersion) throw new Error('This backup is from a newer HomeHub version');
      const admin = t.prepare("SELECT COUNT(*) FROM members WHERE role = 'admin' AND archived = 0").pluck().get() as number;
      if (!admin) throw new Error('The backup has no administrator account');
      t.close();
      fs.renameSync(tmp, path.join(config.dataDir, 'restore-pending.db'));
      return { schema };
    } finally { if (t.open) t.close(); }
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw new Error((e as Error).message.includes('file is not a database') ? 'That file is not a HomeHub backup' : (e as Error).message);
  }
}

export function dirSize(dir: string): number {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    total += ent.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}
