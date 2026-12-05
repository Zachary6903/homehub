import type { FastifyBaseLogger } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, getSetting, now } from './db.js';
import { pruneSessions } from './auth.js';
import { heartbeat, publish } from './lib/bus.js';
import { createBackup, listBackups } from './lib/backup.js';
import { syncDueAccounts } from './calendar/sync.js';
import { finishDueTimers } from './routes/timers.js';
import { refreshWeather } from './routes/weather.js';
import { todayStr } from './lib/dates.js';

const handles: NodeJS.Timeout[] = [];
let lastDay = '';

export function startScheduler(log: FastifyBaseLogger) {
  const every = (ms: number, fn: () => unknown) => {
    handles.push(setInterval(() => { Promise.resolve().then(fn).catch((e) => log.error({ err: e }, 'scheduled job failed')); }, ms));
  };
  every(2_000, finishDueTimers);
  every(25_000, heartbeat);
  every(60_000, () => syncDueAccounts(log));
  every(10 * 60_000, () => refreshWeather().catch(() => undefined));
  every(60 * 60_000, () => {
    pruneSessions();
    // Housekeeping: old activity, finished timers, stale temp files.
    db().prepare('DELETE FROM activity WHERE ts < ?').run(now() - 365 * 86400_000);
    db().prepare("DELETE FROM timers WHERE state = 'dismissed' AND created_at < ?").run(now() - 30 * 86400_000);
    for (const f of fs.readdirSync(config.dataDir)) {
      if (f.startsWith('restore-check-')) fs.rmSync(path.join(config.dataDir, f), { force: true });
    }
    db().pragma('wal_checkpoint(TRUNCATE)');
  });
  every(5 * 60_000, async () => {
    // Daily backup at the configured hour (household time).
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: getSetting('timezone', config.tz), hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const latestAuto = listBackups().find((b) => b.name.startsWith('homehub-auto-'));
    if (hour === getSetting('backup_hour', 3) && (!latestAuto || latestAuto.createdAt < now() - 20 * 3600_000)) {
      const b = await createBackup('auto');
      log.info({ backup: b.name }, 'automatic backup created');
    }
  });
  every(60_000, () => {
    // At midnight, tell screens to refresh day-based data (chores, reminders, agenda).
    const d = todayStr();
    if (lastDay && d !== lastDay) publish('chores', 'reminders', 'tasks', 'events', 'meals', 'countdowns');
    lastDay = d;
  });
  setTimeout(() => void syncDueAccounts(log), 5_000);
}

export function stopScheduler() {
  for (const h of handles) clearInterval(h);
  handles.length = 0;
}
