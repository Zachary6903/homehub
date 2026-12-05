import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, j, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { categorize, COMMON_ITEMS, CATEGORIES } from '../lib/grocery.js';
import { nextOccurrence, occursOn, todayStr, addDays, describeRecurrence } from '../lib/dates.js';
import { parse, idParam, dateStr, recurrence, type Recurrence } from '../lib/validate.js';

const NoteBody = z.object({
  title: z.string().max(200).default(''),
  body: z.string().max(20000).default(''),
  color: z.enum(['yellow', 'pink', 'blue', 'green', 'purple', 'orange', 'white']).default('yellow'),
  kind: z.enum(['sticky', 'long', 'announcement']).default('sticky'),
  category: z.string().max(40).nullable().optional(),
  pinned: z.boolean().default(false),
  private: z.boolean().default(false),
  expiresAt: z.number().int().nullable().optional(),
});

export default async function householdRoutes(app: FastifyInstance) {
  // ---------------- Notes ----------------
  app.get('/api/notes', async (req) => {
    const a = requireLevel(req, 'view');
    const q = parse(z.object({ archived: z.coerce.boolean().default(false), q: z.string().max(100).optional() }), req.query);
    const t = now();
    const params: unknown[] = [];
    let where = q.archived ? '(archived = 1 OR (expires_at IS NOT NULL AND expires_at < ?))' : 'archived = 0 AND (expires_at IS NULL OR expires_at >= ?)';
    params.push(t);
    // Private notes are only ever sent to their author (never to shared displays).
    where += ' AND (private = 0 OR author_id = ?)';
    params.push(a.memberId ?? -1);
    if (q.q) { where += ' AND (title LIKE ? OR body LIKE ?)'; params.push(`%${q.q}%`, `%${q.q}%`); }
    return db().prepare(`SELECT * FROM notes WHERE ${where} ORDER BY pinned DESC, kind = 'announcement' DESC, updated_at DESC LIMIT 300`).all(...params);
  });

  app.post('/api/notes', async (req) => {
    const a = requireLevel(req, 'household');
    const b = parse(NoteBody, req.body);
    if (!b.title.trim() && !b.body.trim()) throw new HttpError(400, 'Write something first');
    const t = now();
    const r = db().prepare(`INSERT INTO notes (title, body, color, kind, category, pinned, author_id, private, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.title, b.body, b.color, b.kind, b.category ?? null, b.pinned ? 1 : 0,
      a.memberId, b.private && a.memberId ? 1 : 0, b.expiresAt ?? null, t, t);
    publish('notes');
    return { id: Number(r.lastInsertRowid) };
  });

  app.put('/api/notes/:id', async (req) => {
    const a = requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(NoteBody.partial().extend({ archived: z.boolean().optional() }), req.body);
    const n = db().prepare('SELECT * FROM notes WHERE id = ?').get(id) as { private: number; author_id: number | null } | undefined;
    if (!n || (n.private && n.author_id !== a.memberId)) throw new HttpError(404, 'Note not found');
    const map: Record<string, string> = { title: 'title', body: 'body', color: 'color', kind: 'kind', category: 'category', pinned: 'pinned',
      private: 'private', expiresAt: 'expires_at', archived: 'archived' };
    const sets: string[] = ['updated_at = ?']; const vals: unknown[] = [now()];
    for (const [k, col] of Object.entries(map)) {
      let v = (b as Record<string, unknown>)[k];
      if (v === undefined) continue;
      if (typeof v === 'boolean') v = v ? 1 : 0;
      sets.push(`${col} = ?`); vals.push(v);
    }
    db().prepare(`UPDATE notes SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    publish('notes');
    return { ok: true };
  });

  app.delete('/api/notes/:id', async (req) => {
    const a = requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM notes WHERE id = ? AND (private = 0 OR author_id = ?)').run(id, a.memberId ?? -1);
    publish('notes');
    return { ok: true };
  });

  // ---------------- Lists ----------------
  app.get('/api/lists', async (req) => {
    requireLevel(req, 'view');
    return db().prepare(`SELECT l.*, (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id AND i.checked = 0) AS open_count
      FROM lists l ORDER BY sort, id`).all();
  });
  const ListBody = z.object({ name: z.string().trim().min(1).max(60), icon: z.string().max(8).default('📝'), kind: z.enum(['grocery', 'shopping', 'todo']).default('shopping') });
  app.post('/api/lists', async (req) => {
    requireLevel(req, 'household');
    const b = parse(ListBody, req.body);
    const r = db().prepare('INSERT INTO lists (name, icon, kind, sort, created_at) VALUES (?, ?, ?, 99, ?)').run(b.name, b.icon, b.kind, now());
    publish('lists');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/lists/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(ListBody, req.body);
    db().prepare('UPDATE lists SET name = ?, icon = ?, kind = ? WHERE id = ?').run(b.name, b.icon, b.kind, id);
    publish('lists');
    return { ok: true };
  });
  app.delete('/api/lists/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM lists WHERE id = ?').run(id);
    publish('lists');
    return { ok: true };
  });

  app.get('/api/lists/:id/items', async (req) => {
    requireLevel(req, 'view');
    const { id } = parse(idParam, req.params);
    return db().prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY checked, category, created_at').all(id);
  });

  const ItemBody = z.object({ name: z.string().trim().min(1).max(120), quantity: z.string().max(40).nullable().optional(), category: z.string().max(40).nullable().optional() });

  function addItem(listId: number, name: string, quantity: string | null, category: string | null, by: number | null) {
    const cat = category || categorize(name);
    const key = name.trim().toLowerCase();
    const dup = db().prepare('SELECT id FROM list_items WHERE list_id = ? AND lower(name) = ? AND checked = 0').get(listId, key) as { id: number } | undefined;
    if (dup) {
      if (quantity) db().prepare('UPDATE list_items SET quantity = ? WHERE id = ?').run(quantity, dup.id);
    } else {
      db().prepare('INSERT INTO list_items (list_id, name, quantity, category, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(listId, name.trim(), quantity, cat, by, now());
    }
    db().prepare(`INSERT INTO item_history (key, name, category, uses, last_used) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET uses = uses + 1, last_used = excluded.last_used, category = excluded.category`).run(key, name.trim(), cat, now());
  }
  app.decorate('addListItem', addItem);

  app.post('/api/lists/:id/items', async (req) => {
    const a = requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(ItemBody, req.body);
    if (!db().prepare('SELECT 1 FROM lists WHERE id = ?').get(id)) throw new HttpError(404, 'List not found');
    addItem(id, b.name, b.quantity ?? null, b.category ?? null, a.memberId);
    publish('lists');
    return { ok: true };
  });
  app.put('/api/list-items/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(ItemBody.partial().extend({ checked: z.boolean().optional() }), req.body);
    if (b.name !== undefined) db().prepare('UPDATE list_items SET name = ? WHERE id = ?').run(b.name, id);
    if (b.quantity !== undefined) db().prepare('UPDATE list_items SET quantity = ? WHERE id = ?').run(b.quantity, id);
    if (b.category !== undefined) db().prepare('UPDATE list_items SET category = ? WHERE id = ?').run(b.category, id);
    if (b.checked !== undefined) db().prepare('UPDATE list_items SET checked = ?, checked_at = ? WHERE id = ?').run(b.checked ? 1 : 0, b.checked ? now() : null, id);
    publish('lists');
    return { ok: true };
  });
  app.delete('/api/list-items/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM list_items WHERE id = ?').run(id);
    publish('lists');
    return { ok: true };
  });
  app.post('/api/lists/:id/clear-checked', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM list_items WHERE list_id = ? AND checked = 1').run(id);
    publish('lists');
    return { ok: true };
  });
  app.get('/api/lists/suggestions', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ q: z.string().max(60).default('') }), req.query);
    const term = q.q.trim().toLowerCase();
    const frequent = db().prepare(`SELECT name, category, uses FROM item_history WHERE key LIKE ? ORDER BY uses DESC, last_used DESC LIMIT 12`)
      .all(`%${term}%`) as { name: string; category: string }[];
    const seen = new Set(frequent.map((f) => f.name.toLowerCase()));
    const common = COMMON_ITEMS.filter((c) => c.toLowerCase().includes(term) && !seen.has(c.toLowerCase()))
      .slice(0, 12 - Math.min(frequent.length, 12)).map((name) => ({ name, category: categorize(name) }));
    return { suggestions: [...frequent, ...common].slice(0, 12), categories: CATEGORIES };
  });

  // ---------------- Countdowns ----------------
  const CountdownBody = z.object({ title: z.string().trim().min(1).max(100), date: dateStr, icon: z.string().max(8).default('🎉'), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#f59e0b') });
  app.get('/api/countdowns', async (req) => {
    requireLevel(req, 'view');
    const today = todayStr();
    const custom = db().prepare('SELECT * FROM countdowns WHERE date >= ? ORDER BY date').all(today) as { date: string }[];
    // Birthdays from family profiles become automatic countdowns.
    const members = db().prepare('SELECT id, name, avatar, color, birthday FROM members WHERE archived = 0 AND birthday IS NOT NULL').all() as
      { id: number; name: string; avatar: string; color: string; birthday: string }[];
    const bdays = members.map((m) => {
      const next = nextOccurrence({ freq: 'yearly' }, m.birthday, addDays(today, -1));
      const age = next ? Number(next.slice(0, 4)) - Number(m.birthday.slice(0, 4)) : null;
      return { id: `b${m.id}`, title: `${m.name}'s birthday`, date: next, icon: '🎂', color: m.color, birthday: true, age, memberId: m.id };
    }).filter((b) => b.date);
    return [...custom, ...bdays].sort((x, y) => String(x.date).localeCompare(String(y.date)));
  });
  app.post('/api/countdowns', async (req) => {
    requireLevel(req, 'household');
    const b = parse(CountdownBody, req.body);
    const r = db().prepare('INSERT INTO countdowns (title, date, icon, color, created_at) VALUES (?, ?, ?, ?, ?)').run(b.title, b.date, b.icon, b.color, now());
    publish('countdowns');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/countdowns/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(CountdownBody, req.body);
    db().prepare('UPDATE countdowns SET title = ?, date = ?, icon = ?, color = ? WHERE id = ?').run(b.title, b.date, b.icon, b.color, id);
    publish('countdowns');
    return { ok: true };
  });
  app.delete('/api/countdowns/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM countdowns WHERE id = ?').run(id);
    publish('countdowns');
    return { ok: true };
  });

  // ---------------- Household reminders (trash day, filters, pets…) ----------------
  const ReminderBody = z.object({
    title: z.string().trim().min(1).max(120), icon: z.string().max(8).default('🔔'),
    category: z.enum(['trash', 'recycling', 'maintenance', 'pet', 'school', 'custom']).default('custom'),
    recurrence, startDate: dateStr, notes: z.string().max(2000).nullable().optional(),
  });
  app.get('/api/reminders', async (req) => {
    requireLevel(req, 'view');
    const today = todayStr();
    const rows = db().prepare('SELECT * FROM reminders WHERE active = 1 ORDER BY id').all() as
      { id: number; recurrence: string; start_date: string; last_done: string | null }[];
    return rows.map((r) => {
      const rec = j<Recurrence>(r.recurrence, { freq: 'weekly' });
      const dueToday = occursOn(rec, r.start_date, today);
      const next = dueToday ? today : nextOccurrence(rec, r.start_date, today);
      const tomorrow = addDays(today, 1);
      return { ...r, recurrence: rec, recurrenceText: describeRecurrence(rec), next, dueToday, dueTomorrow: next === tomorrow,
        doneToday: r.last_done === today };
    }).sort((a, b) => String(a.next).localeCompare(String(b.next)));
  });
  app.post('/api/reminders', async (req) => {
    requireLevel(req, 'household');
    const b = parse(ReminderBody, req.body);
    const r = db().prepare('INSERT INTO reminders (title, icon, category, recurrence, start_date, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(b.title, b.icon, b.category, JSON.stringify(b.recurrence), b.startDate, b.notes ?? null, now());
    publish('reminders');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/reminders/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(ReminderBody, req.body);
    db().prepare('UPDATE reminders SET title = ?, icon = ?, category = ?, recurrence = ?, start_date = ?, notes = ? WHERE id = ?')
      .run(b.title, b.icon, b.category, JSON.stringify(b.recurrence), b.startDate, b.notes ?? null, id);
    publish('reminders');
    return { ok: true };
  });
  app.post('/api/reminders/:id/done', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ done: z.boolean() }), req.body);
    db().prepare('UPDATE reminders SET last_done = ? WHERE id = ?').run(b.done ? todayStr() : null, id);
    publish('reminders');
    return { ok: true };
  });
  app.delete('/api/reminders/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('UPDATE reminders SET active = 0 WHERE id = ?').run(id);
    publish('reminders');
    return { ok: true };
  });

  // ---------------- Important contacts ----------------
  const ContactBody = z.object({ name: z.string().trim().min(1).max(100), phone: z.string().max(40).nullable().optional(),
    category: z.enum(['emergency', 'family', 'medical', 'school', 'services', 'general']).default('general'), notes: z.string().max(500).nullable().optional() });
  app.get('/api/contacts', async (req) => {
    requireLevel(req, 'view');
    return db().prepare("SELECT * FROM contacts ORDER BY category = 'emergency' DESC, sort, name").all();
  });
  app.post('/api/contacts', async (req) => {
    requireLevel(req, 'manage');
    const b = parse(ContactBody, req.body);
    const r = db().prepare('INSERT INTO contacts (name, phone, category, notes) VALUES (?, ?, ?, ?)').run(b.name, b.phone ?? null, b.category, b.notes ?? null);
    publish('contacts');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/contacts/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(ContactBody, req.body);
    db().prepare('UPDATE contacts SET name = ?, phone = ?, category = ?, notes = ? WHERE id = ?').run(b.name, b.phone ?? null, b.category, b.notes ?? null, id);
    publish('contacts');
    return { ok: true };
  });
  app.delete('/api/contacts/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM contacts WHERE id = ?').run(id);
    publish('contacts');
    return { ok: true };
  });
}

declare module 'fastify' {
  interface FastifyInstance {
    addListItem: (listId: number, name: string, quantity: string | null, category: string | null, by: number | null) => void;
  }
}
