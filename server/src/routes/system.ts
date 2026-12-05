import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { z } from 'zod';
import { config } from '../config.js';
import { db, dbFile, getSetting, schemaVersion } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { clientCount } from '../lib/bus.js';
import { recentLogs } from '../lib/logbuffer.js';
import { createBackup, dirSize, listBackups, safeBackupPath, stageRestore } from '../lib/backup.js';
import { secretKey } from '../lib/crypto.js';
import { parse } from '../lib/validate.js';

const started = Date.now();
const EXPORT_TABLES = ['settings', 'members', 'devices', 'layouts', 'calendars', 'events', 'tasks', 'chores', 'chore_completions', 'rewards',
  'reward_redemptions', 'notes', 'lists', 'list_items', 'recipes', 'meal_plan', 'countdowns', 'reminders', 'contacts', 'albums', 'photos', 'timers', 'activity'];
const SECRET_COLS = new Set(['password_hash', 'pin_hash', 'secret', 'sync_state']);
const SECRET_SETTINGS = new Set(['oauth_config', 'ha_token', 'weather_cache']);

export default async function systemRoutes(app: FastifyInstance) {
  app.get('/api/health', async () => {
    db().prepare('SELECT 1').get();
    return { ok: true, version: config.version, uptimeSec: Math.round((Date.now() - started) / 1000) };
  });

  app.get('/api/system/status', async (req) => {
    requireLevel(req, 'admin');
    const mem = process.memoryUsage();
    const dbSize = ['', '-wal'].reduce((s, ext) => s + (fs.existsSync(dbFile + ext) ? fs.statSync(dbFile + ext).size : 0), 0);
    let disk: { free: number; total: number } | null = null;
    try { const s = fs.statfsSync(config.dataDir); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { /* unsupported */ }
    const accounts = db().prepare("SELECT id, name, provider, status, last_sync_at, last_error FROM calendar_accounts WHERE provider != 'local'").all();
    const backups = listBackups();
    return {
      version: config.version, schemaVersion: schemaVersion(db()), node: process.version, uptimeSec: Math.round((Date.now() - started) / 1000),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed }, connectedDisplays: clientCount(),
      storage: { database: dbSize, photos: dirSize(config.photosDir), backups: dirSize(config.backupsDir), logs: dirSize(config.logsDir),
        photoLimit: getSetting('photo_storage_limit_mb', 2048) * 1024 * 1024, disk },
      lastBackup: backups[0] ?? null, backupCount: backups.length, calendarAccounts: accounts,
      smarthome: !!getSetting('ha_url', ''), weatherConfigured: !!getSetting('weather_location', null),
      counts: Object.fromEntries(['members', 'events', 'tasks', 'notes', 'photos', 'recipes'].map((t) => [t, db().prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get()])),
    };
  });

  app.get('/api/system/logs', async (req) => {
    requireLevel(req, 'admin');
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(600).default(300) }), req.query);
    return recentLogs(q.limit);
  });

  app.get('/api/system/backups', async (req) => { requireLevel(req, 'admin'); return listBackups(); });
  app.post('/api/system/backups', async (req) => { requireLevel(req, 'admin'); return createBackup('manual'); });
  app.get('/api/system/backups/:name', async (req, reply) => {
    requireLevel(req, 'admin');
    const { name } = parse(z.object({ name: z.string().max(120) }), req.params);
    const p = safeBackupPath(name);
    if (!p) throw new HttpError(404, 'Backup not found');
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename="${name}"`).send(fs.createReadStream(p));
  });
  app.delete('/api/system/backups/:name', async (req) => {
    requireLevel(req, 'admin');
    const { name } = parse(z.object({ name: z.string().max(120) }), req.params);
    const p = safeBackupPath(name);
    if (!p) throw new HttpError(404, 'Backup not found');
    fs.rmSync(p);
    return { ok: true };
  });
  app.post('/api/system/backups/:name/restore', async (req) => {
    requireLevel(req, 'admin');
    const { name } = parse(z.object({ name: z.string().max(120) }), req.params);
    const p = safeBackupPath(name);
    if (!p) throw new HttpError(404, 'Backup not found');
    try { stageRestore(fs.readFileSync(p)); } catch (e) { throw new HttpError(400, (e as Error).message); }
    scheduleRestart();
    return { ok: true, restarting: true };
  });
  app.post('/api/system/restore', async (req) => {
    requireLevel(req, 'admin');
    const file = await req.file();
    if (!file) throw new HttpError(400, 'Choose a backup file');
    try { stageRestore(await file.toBuffer()); } catch (e) { throw new HttpError(400, (e as Error).message); }
    scheduleRestart();
    return { ok: true, restarting: true };
  });

  /** Encryption key for connected-account credentials. Needed to restore onto a new server. */
  app.get('/api/system/secret-key', async (req, reply) => {
    requireLevel(req, 'admin');
    return reply.type('text/plain').header('Content-Disposition', 'attachment; filename="homehub-secret.key"').send(secretKey().toString('hex'));
  });

  /** Portable JSON export of household data (no passwords, PINs or tokens). */
  app.get('/api/system/export', async (req, reply) => {
    requireLevel(req, 'admin');
    const out: Record<string, unknown[]> = {};
    for (const t of EXPORT_TABLES) {
      const rows = db().prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
      out[t] = rows.filter((r) => t !== 'settings' || !SECRET_SETTINGS.has(String(r.key)))
        .map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLS.has(k))));
    }
    return reply.header('Content-Disposition', `attachment; filename="homehub-export-${new Date().toISOString().slice(0, 10)}.json"`)
      .send({ exportedAt: new Date().toISOString(), version: config.version, data: out });
  });
}

function scheduleRestart() {
  // The container restart policy brings HomeHub back up; the staged database is applied at startup.
  setTimeout(() => process.kill(process.pid, 'SIGTERM'), 500);
}
