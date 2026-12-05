import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, getSetting, j, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { logActivity } from '../lib/activity.js';
import { addDays, dow, occursOn, todayStr, describeRecurrence } from '../lib/dates.js';
import { parse, idParam, dateStr, recurrence, type Recurrence } from '../lib/validate.js';

interface ChoreRow {
  id: number; title: string; icon: string; notes: string | null; member_ids: string; recurrence: string; points: number;
  requires_approval: number; active: number; start_date: string;
}
interface Completion { id: number; chore_id: number; member_id: number | null; date: string; status: 'done' | 'pending'; points: number }

const ChoreBody = z.object({
  title: z.string().trim().min(1).max(120),
  icon: z.string().max(8).default('✨'),
  notes: z.string().max(2000).nullable().optional(),
  memberIds: z.array(z.number().int()).max(20).default([]),
  recurrence,
  points: z.number().int().min(0).max(1000).default(1),
  requiresApproval: z.boolean().default(false),
  startDate: dateStr.optional(),
});

/** Consecutive due dates (ending today/yesterday) on which this person completed the chore. */
function streak(c: ChoreRow, memberId: number | null, today: string, done: Set<string>): number {
  const rec = j<Recurrence>(c.recurrence, { freq: 'daily' });
  let n = 0; let d = today; let first = true;
  for (let i = 0; i < 400; i++) {
    if (d < c.start_date) break;
    if (occursOn(rec, c.start_date, d)) {
      if (done.has(`${memberId ?? 0}|${d}`)) n++;
      else if (!first) break; // today not done yet does not break the streak
      first = false;
    }
    d = addDays(d, -1);
  }
  return n;
}

export default async function choreRoutes(app: FastifyInstance) {
  /** Board for a given day: every active chore, who it's for, and completion state. */
  app.get('/api/chores', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ date: dateStr.optional(), all: z.coerce.boolean().optional() }), req.query);
    const date = q.date ?? todayStr();
    const chores = db().prepare('SELECT * FROM chores WHERE active = 1 ORDER BY id').all() as ChoreRow[];
    const comps = db().prepare('SELECT * FROM chore_completions WHERE date > ? AND date <= ?').all(addDays(date, -400), date) as Completion[];
    return chores.map((c) => {
      const rec = j<Recurrence>(c.recurrence, { freq: 'daily' });
      const memberIds = j<number[]>(c.member_ids, []);
      const mine = comps.filter((x) => x.chore_id === c.id);
      const doneSet = new Set(mine.filter((x) => x.status === 'done').map((x) => `${x.member_id ?? 0}|${x.date}`));
      const todays = mine.filter((x) => x.date === date);
      const shared = memberIds.length === 0;
      const sharedDoneSet = new Set(mine.filter((x) => x.status === 'done').map((x) => `0|${x.date}`));
      return {
        id: c.id, title: c.title, icon: c.icon, notes: c.notes, memberIds, recurrence: rec, recurrenceText: describeRecurrence(rec),
        points: c.points, requiresApproval: !!c.requires_approval, startDate: c.start_date,
        dueToday: occursOn(rec, c.start_date, date),
        completions: todays.map((x) => ({ id: x.id, memberId: x.member_id, status: x.status })),
        streaks: shared ? { 0: streak(c, null, date, sharedDoneSet) }
          : Object.fromEntries(memberIds.map((m) => [m, streak(c, m, date, doneSet)])),
      };
    }).filter((c) => q.all || c.dueToday);
  });

  app.get('/api/chores/summary', async (req) => {
    requireLevel(req, 'view');
    const today = todayStr();
    const weekStart = addDays(today, -((dow(today) - getSetting<number>('week_start', 0) + 7) % 7));
    const rows = db().prepare(`SELECT member_id, COUNT(*) AS done, SUM(points) AS points FROM chore_completions
      WHERE status = 'done' AND date >= ? GROUP BY member_id`).all(weekStart);
    const pending = db().prepare(`SELECT cc.id, cc.date, cc.member_id, c.title, c.icon, c.points FROM chore_completions cc
      JOIN chores c ON c.id = cc.chore_id WHERE cc.status = 'pending' ORDER BY cc.completed_at`).all();
    const history = db().prepare(`SELECT cc.date, cc.member_id, cc.status, cc.points, c.title, c.icon FROM chore_completions cc
      JOIN chores c ON c.id = cc.chore_id ORDER BY cc.completed_at DESC LIMIT 100`).all();
    return { weekStart, perMember: rows, pending, history };
  });

  app.post('/api/chores', async (req) => {
    requireLevel(req, 'manage');
    const b = parse(ChoreBody, req.body);
    const r = db().prepare(`INSERT INTO chores (title, icon, notes, member_ids, recurrence, points, requires_approval, start_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.title, b.icon, b.notes ?? null, JSON.stringify(b.memberIds), JSON.stringify(b.recurrence),
      b.points, b.requiresApproval ? 1 : 0, b.startDate ?? todayStr(), now());
    publish('chores');
    return { id: Number(r.lastInsertRowid) };
  });

  app.put('/api/chores/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(ChoreBody, req.body);
    db().prepare(`UPDATE chores SET title = ?, icon = ?, notes = ?, member_ids = ?, recurrence = ?, points = ?, requires_approval = ?,
      start_date = COALESCE(?, start_date) WHERE id = ?`).run(b.title, b.icon, b.notes ?? null, JSON.stringify(b.memberIds),
      JSON.stringify(b.recurrence), b.points, b.requiresApproval ? 1 : 0, b.startDate ?? null, id);
    publish('chores');
    return { ok: true };
  });

  app.delete('/api/chores/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('UPDATE chores SET active = 0 WHERE id = ?').run(id);
    publish('chores');
    return { ok: true };
  });

  app.post('/api/chores/:id/complete', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ memberId: z.number().int().nullable(), date: dateStr.optional(), done: z.boolean().default(true) }), req.body);
    const c = db().prepare('SELECT * FROM chores WHERE id = ? AND active = 1').get(id) as ChoreRow | undefined;
    if (!c) throw new HttpError(404, 'Chore not found');
    const date = b.date ?? todayStr();
    const memberIds = j<number[]>(c.member_ids, []);
    const shared = memberIds.length === 0;
    if (!shared && (b.memberId == null || !memberIds.includes(b.memberId))) throw new HttpError(400, 'This chore is not assigned to that person');
    const rewards = getSetting('rewards_enabled', true);

    const existing = (shared
      ? db().prepare('SELECT * FROM chore_completions WHERE chore_id = ? AND date = ?').get(id, date)
      : db().prepare('SELECT * FROM chore_completions WHERE chore_id = ? AND date = ? AND member_id = ?').get(id, date, b.memberId)) as Completion | undefined;

    db().transaction(() => {
      if (!b.done) {
        if (!existing) return;
        db().prepare('DELETE FROM chore_completions WHERE id = ?').run(existing.id);
        if (existing.status === 'done' && existing.member_id && existing.points) {
          db().prepare('UPDATE members SET points = MAX(0, points - ?) WHERE id = ?').run(existing.points, existing.member_id);
        }
        return;
      }
      if (existing) return;
      const status = c.requires_approval ? 'pending' : 'done';
      const pts = rewards ? c.points : 0;
      db().prepare('INSERT INTO chore_completions (chore_id, member_id, date, status, points, completed_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, b.memberId, date, status, pts, now());
      if (status === 'done' && b.memberId && pts) db().prepare('UPDATE members SET points = points + ? WHERE id = ?').run(pts, b.memberId);
      logActivity('chore', `${c.icon} ${c.title} ${status === 'pending' ? 'is waiting for approval' : 'done'}`, b.memberId);
    })();
    publish('chores', 'members');
    return { ok: true };
  });

  app.post('/api/chore-completions/:id/approve', async (req) => {
    const a = requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ approve: z.boolean() }), req.body);
    const comp = db().prepare("SELECT * FROM chore_completions WHERE id = ? AND status = 'pending'").get(id) as Completion | undefined;
    if (!comp) throw new HttpError(404, 'Nothing to approve');
    db().transaction(() => {
      if (b.approve) {
        db().prepare("UPDATE chore_completions SET status = 'done', approved_by = ? WHERE id = ?").run(a.memberId, id);
        if (comp.member_id && comp.points) db().prepare('UPDATE members SET points = points + ? WHERE id = ?').run(comp.points, comp.member_id);
      } else {
        db().prepare('DELETE FROM chore_completions WHERE id = ?').run(id);
      }
    })();
    publish('chores', 'members');
    return { ok: true };
  });

  // ---- Rewards ----
  const RewardBody = z.object({ title: z.string().trim().min(1).max(120), icon: z.string().max(8).default('🎁'), cost: z.number().int().min(1).max(100000) });
  app.get('/api/rewards', async (req) => {
    requireLevel(req, 'view');
    return {
      rewards: db().prepare('SELECT * FROM rewards WHERE active = 1 ORDER BY cost').all(),
      redemptions: db().prepare('SELECT * FROM reward_redemptions ORDER BY created_at DESC LIMIT 50').all(),
    };
  });
  app.post('/api/rewards', async (req) => {
    requireLevel(req, 'manage');
    const b = parse(RewardBody, req.body);
    const r = db().prepare('INSERT INTO rewards (title, icon, cost, created_at) VALUES (?, ?, ?, ?)').run(b.title, b.icon, b.cost, now());
    publish('rewards');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/rewards/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(RewardBody, req.body);
    db().prepare('UPDATE rewards SET title = ?, icon = ?, cost = ? WHERE id = ?').run(b.title, b.icon, b.cost, id);
    publish('rewards');
    return { ok: true };
  });
  app.delete('/api/rewards/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('UPDATE rewards SET active = 0 WHERE id = ?').run(id);
    publish('rewards');
    return { ok: true };
  });
  app.post('/api/rewards/:id/redeem', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ memberId: z.number().int() }), req.body);
    const rw = db().prepare('SELECT * FROM rewards WHERE id = ? AND active = 1').get(id) as { title: string; cost: number; icon: string } | undefined;
    if (!rw) throw new HttpError(404, 'Reward not found');
    const pts = db().prepare('SELECT points FROM members WHERE id = ?').pluck().get(b.memberId) as number | undefined;
    if (pts === undefined) throw new HttpError(404, 'Member not found');
    if (pts < rw.cost) throw new HttpError(400, `Needs ${rw.cost - pts} more points`);
    db().transaction(() => {
      db().prepare('UPDATE members SET points = points - ? WHERE id = ?').run(rw.cost, b.memberId);
      db().prepare('INSERT INTO reward_redemptions (reward_id, member_id, title, cost, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, b.memberId, rw.title, rw.cost, now());
    })();
    logActivity('reward', `${rw.icon} Redeemed “${rw.title}”`, b.memberId);
    publish('rewards', 'members');
    return { ok: true };
  });
}
