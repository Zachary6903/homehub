import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, j, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { logActivity } from '../lib/activity.js';
import { nextOccurrence, todayStr } from '../lib/dates.js';
import { parse, idParam, dateStr, timeStr, recurrence, type Recurrence } from '../lib/validate.js';

const TaskBody = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(5000).nullable().optional(),
  memberId: z.number().int().nullable().optional(),
  dueDate: dateStr.nullable().optional(),
  dueTime: timeStr.nullable().optional(),
  priority: z.number().int().min(0).max(3).optional(),
  category: z.string().max(40).nullable().optional(),
  recurrence: recurrence.nullable().optional(),
  parentId: z.number().int().nullable().optional(),
});

interface TaskRow {
  id: number; parent_id: number | null; title: string; notes: string | null; member_id: number | null; due_date: string | null;
  due_time: string | null; priority: number; category: string | null; recurrence: string | null; completed_at: number | null;
  completed_by: number | null; sort: number; created_at: number;
}

const shape = (t: TaskRow) => ({ ...t, recurrence: j<Recurrence | null>(t.recurrence, null) });

export default async function taskRoutes(app: FastifyInstance) {
  app.get('/api/tasks', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ view: z.enum(['open', 'completed', 'all']).default('open'), member: z.coerce.number().int().optional() }), req.query);
    let where = 'parent_id IS NULL';
    if (q.view === 'open') where += ' AND completed_at IS NULL';
    if (q.view === 'completed') where += ' AND completed_at IS NOT NULL';
    const params: unknown[] = [];
    if (q.member) { where += ' AND member_id = ?'; params.push(q.member); }
    const order = q.view === 'completed' ? 'completed_at DESC LIMIT 200'
      : "due_date IS NULL, due_date, due_time IS NULL, due_time, priority DESC, sort, id";
    const tasks = (db().prepare(`SELECT * FROM tasks WHERE ${where} ORDER BY ${order}`).all(...params) as TaskRow[]).map(shape);
    if (!tasks.length) return [];
    const subs = db().prepare(`SELECT * FROM tasks WHERE parent_id IN (${tasks.map(() => '?').join(',')}) ORDER BY sort, id`)
      .all(...tasks.map((t) => t.id)) as TaskRow[];
    return tasks.map((t) => ({ ...t, subtasks: subs.filter((s) => s.parent_id === t.id).map(shape) }));
  });

  app.post('/api/tasks', async (req) => {
    const a = requireLevel(req, 'household');
    const b = parse(TaskBody, req.body);
    const r = db().prepare(`INSERT INTO tasks (parent_id, title, notes, member_id, due_date, due_time, priority, category, recurrence, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.parentId ?? null, b.title, b.notes ?? null, b.memberId ?? null,
      b.dueDate ?? (b.recurrence ? todayStr() : null), b.dueTime ?? null, b.priority ?? 0, b.category ?? null,
      b.recurrence ? JSON.stringify(b.recurrence) : null, now());
    logActivity('task', `Added task “${b.title}”`, a.memberId);
    publish('tasks');
    return { id: Number(r.lastInsertRowid) };
  });

  app.put('/api/tasks/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(TaskBody.partial(), req.body);
    const map: Record<string, string> = { title: 'title', notes: 'notes', memberId: 'member_id', dueDate: 'due_date', dueTime: 'due_time',
      priority: 'priority', category: 'category', recurrence: 'recurrence' };
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      const v = (b as Record<string, unknown>)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      vals.push(k === 'recurrence' ? (v ? JSON.stringify(v) : null) : v);
    }
    if (sets.length) db().prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    publish('tasks');
    return { ok: true };
  });

  app.post('/api/tasks/:id/complete', async (req) => {
    const a = requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ done: z.boolean(), memberId: z.number().int().nullable().optional() }), req.body);
    const t = db().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!t) throw new HttpError(404, 'Task not found');
    const who = b.memberId ?? a.memberId ?? t.member_id;
    const rec = j<Recurrence | null>(t.recurrence, null);
    if (b.done && rec && !t.parent_id) {
      // Recurring: log the completion and roll forward to the next due date.
      const from = t.due_date ?? todayStr();
      const today = todayStr();
      let next = nextOccurrence(rec, from, from);
      while (next && next < today) next = nextOccurrence(rec, from, next);
      db().transaction(() => {
        db().prepare('UPDATE tasks SET due_date = ? WHERE id = ?').run(next, id);
        db().prepare('UPDATE tasks SET completed_at = NULL WHERE parent_id = ?').run(id);
      })();
      logActivity('task_done', `Completed “${t.title}”`, who);
    } else {
      db().prepare('UPDATE tasks SET completed_at = ?, completed_by = ? WHERE id = ?').run(b.done ? now() : null, b.done ? who : null, id);
      if (b.done) logActivity('task_done', `Completed “${t.title}”`, who);
    }
    publish('tasks');
    return { ok: true };
  });

  app.delete('/api/tasks/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM tasks WHERE id = ?').run(id);
    publish('tasks');
    return { ok: true };
  });

  app.get('/api/activity', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ kind: z.string().max(30).optional(), limit: z.coerce.number().int().max(500).default(100) }), req.query);
    if (q.kind) return db().prepare('SELECT * FROM activity WHERE kind = ? ORDER BY ts DESC LIMIT ?').all(q.kind, q.limit);
    return db().prepare('SELECT * FROM activity ORDER BY ts DESC LIMIT ?').all(q.limit);
  });
}
