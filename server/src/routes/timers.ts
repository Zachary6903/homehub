import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { parse, idParam } from '../lib/validate.js';

interface TimerRow { id: number; label: string; duration_ms: number; ends_at: number | null; remaining_ms: number | null; state: string }

/** Timers store an absolute end time so every device shows the same countdown, even after reloads or restarts. */
export function finishDueTimers(): boolean {
  const r = db().prepare("UPDATE timers SET state = 'done', finished_at = ends_at WHERE state = 'running' AND ends_at <= ?").run(now());
  // Auto-dismiss finished timers nobody acknowledged after 2 hours.
  db().prepare("UPDATE timers SET state = 'dismissed' WHERE state = 'done' AND finished_at < ?").run(now() - 2 * 3600_000);
  if (r.changes) publish('timers');
  return r.changes > 0;
}

export default async function timerRoutes(app: FastifyInstance) {
  app.get('/api/timers', async (req) => {
    requireLevel(req, 'view');
    finishDueTimers();
    return {
      serverNow: now(),
      active: db().prepare("SELECT * FROM timers WHERE state IN ('running','paused','done') ORDER BY state = 'done' DESC, COALESCE(ends_at, 0)").all(),
      history: db().prepare("SELECT * FROM timers WHERE state = 'dismissed' ORDER BY created_at DESC LIMIT 20").all(),
      presets: db().prepare('SELECT * FROM timer_presets ORDER BY sort, duration_ms').all(),
    };
  });

  app.post('/api/timers', async (req) => {
    requireLevel(req, 'household');
    const b = parse(z.object({ label: z.string().trim().max(60).default(''), durationMs: z.number().int().min(1000).max(48 * 3600_000) }), req.body);
    const t = now();
    const label = b.label || formatDuration(b.durationMs);
    const r = db().prepare("INSERT INTO timers (label, duration_ms, ends_at, state, created_at) VALUES (?, ?, ?, 'running', ?)")
      .run(label, b.durationMs, t + b.durationMs, t);
    publish('timers');
    return { id: Number(r.lastInsertRowid) };
  });

  app.post('/api/timers/:id/:action', async (req) => {
    requireLevel(req, 'household');
    const p = parse(z.object({ id: z.coerce.number().int(), action: z.enum(['pause', 'resume', 'add', 'reset', 'dismiss', 'restart']) }), req.params);
    const b = parse(z.object({ ms: z.number().int().min(-3600_000).max(12 * 3600_000).optional() }).default({}), req.body ?? {});
    const timer = db().prepare('SELECT * FROM timers WHERE id = ?').get(p.id) as TimerRow | undefined;
    if (!timer) throw new HttpError(404, 'Timer not found');
    const t = now();
    const upd = (sets: string, ...vals: unknown[]) => db().prepare(`UPDATE timers SET ${sets} WHERE id = ?`).run(...vals, p.id);
    switch (p.action) {
      case 'pause':
        if (timer.state === 'running') upd("state = 'paused', remaining_ms = ?, ends_at = NULL", Math.max(0, (timer.ends_at ?? t) - t));
        break;
      case 'resume':
        if (timer.state === 'paused') upd("state = 'running', ends_at = ?, remaining_ms = NULL", t + (timer.remaining_ms ?? 0));
        break;
      case 'add': {
        const ms = b.ms ?? 60_000;
        if (timer.state === 'running') upd('ends_at = MAX(ends_at + ?, ?), duration_ms = duration_ms + ?', ms, t + 1000, ms);
        else if (timer.state === 'paused') upd('remaining_ms = MAX(remaining_ms + ?, 1000), duration_ms = duration_ms + ?', ms, ms);
        else if (timer.state === 'done') upd("state = 'running', ends_at = ?, finished_at = NULL", t + Math.max(ms, 1000));
        break;
      }
      case 'reset':
        upd("state = 'paused', remaining_ms = duration_ms, ends_at = NULL, finished_at = NULL");
        break;
      case 'restart':
        upd("state = 'running', ends_at = ? + duration_ms, remaining_ms = NULL, finished_at = NULL", t);
        break;
      case 'dismiss':
        upd("state = 'dismissed', finished_at = COALESCE(finished_at, ?)", t);
        break;
    }
    publish('timers');
    return { ok: true };
  });

  const PresetBody = z.object({ label: z.string().trim().min(1).max(40), durationMs: z.number().int().min(1000).max(48 * 3600_000) });
  app.post('/api/timer-presets', async (req) => {
    requireLevel(req, 'manage');
    const b = parse(PresetBody, req.body);
    db().prepare('INSERT INTO timer_presets (label, duration_ms, sort) VALUES (?, ?, 99)').run(b.label, b.durationMs);
    publish('timers');
    return { ok: true };
  });
  app.delete('/api/timer-presets/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM timer_presets WHERE id = ?').run(id);
    publish('timers');
    return { ok: true };
  });
}

function formatDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return `${Math.round(ms / 1000)} sec timer`;
  if (m < 60) return `${m} min timer`;
  const h = Math.floor(m / 60); const r = m % 60;
  return `${h} hr${r ? ` ${r} min` : ''} timer`;
}
