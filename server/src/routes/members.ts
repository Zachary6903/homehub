import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, j, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { hashPassword, randomDigits } from '../lib/crypto.js';
import { parse, idParam, color, dateStr } from '../lib/validate.js';

const MemberBody = z.object({
  name: z.string().trim().min(1).max(60),
  color,
  avatar: z.string().max(8),
  birthday: dateStr.nullable().optional(),
  role: z.enum(['admin', 'adult', 'child']),
  password: z.string().min(8).max(200).nullable().optional(),
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4–8 digits').nullable().optional(),
  sort: z.number().int().optional(),
});

const publicCols = 'id, name, color, avatar, photo, birthday, role, points, sort, password_hash IS NOT NULL AS hasPassword, pin_hash IS NOT NULL AS hasPin';

export default async function memberRoutes(app: FastifyInstance) {
  app.get('/api/members', async (req) => {
    requireLevel(req, 'view');
    return db().prepare(`SELECT ${publicCols} FROM members WHERE archived = 0 ORDER BY sort, id`).all();
  });

  app.post('/api/members', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(MemberBody, req.body);
    const r = db().prepare(`INSERT INTO members (name, color, avatar, birthday, role, password_hash, pin_hash, sort, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.name, b.color, b.avatar, b.birthday ?? null, b.role,
      b.password ? hashPassword(b.password) : null, b.pin ? hashPassword(b.pin) : null, b.sort ?? 99, now());
    publish('members', 'events');
    return { id: Number(r.lastInsertRowid) };
  });

  app.put('/api/members/:id', async (req) => {
    const a = requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const b = parse(MemberBody.partial(), req.body);
    const cur = db().prepare('SELECT * FROM members WHERE id = ? AND archived = 0').get(id) as { role: string } | undefined;
    if (!cur) throw new HttpError(404, 'Member not found');
    if (cur.role === 'admin' && b.role && b.role !== 'admin') {
      const admins = db().prepare("SELECT COUNT(*) FROM members WHERE role = 'admin' AND archived = 0").pluck().get() as number;
      if (admins <= 1) throw new HttpError(400, 'HomeHub needs at least one administrator');
    }
    const sets: string[] = []; const vals: unknown[] = [];
    const put = (col: string, v: unknown) => { sets.push(`${col} = ?`); vals.push(v); };
    if (b.name !== undefined) put('name', b.name);
    if (b.color !== undefined) put('color', b.color);
    if (b.avatar !== undefined) put('avatar', b.avatar);
    if (b.birthday !== undefined) put('birthday', b.birthday);
    if (b.role !== undefined) put('role', b.role);
    if (b.sort !== undefined) put('sort', b.sort);
    if (b.password !== undefined) put('password_hash', b.password ? hashPassword(b.password) : null);
    if (b.pin !== undefined) put('pin_hash', b.pin ? hashPassword(b.pin) : null);
    if (sets.length) db().prepare(`UPDATE members SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    if (b.password !== undefined) db().prepare('DELETE FROM sessions WHERE member_id = ? AND id != ?').run(id, a.sessionId);
    publish('members', 'events');
    return { ok: true };
  });

  app.delete('/api/members/:id', async (req) => {
    const a = requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    if (id === a.memberId) throw new HttpError(400, 'You cannot remove yourself');
    const m = db().prepare('SELECT role FROM members WHERE id = ?').get(id) as { role: string } | undefined;
    if (m?.role === 'admin') {
      const admins = db().prepare("SELECT COUNT(*) FROM members WHERE role = 'admin' AND archived = 0").pluck().get() as number;
      if (admins <= 1) throw new HttpError(400, 'HomeHub needs at least one administrator');
    }
    db().prepare('UPDATE members SET archived = 1, password_hash = NULL, pin_hash = NULL WHERE id = ?').run(id);
    db().prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
    // Their own calendar connections go too (HomeHub's copy and stored sign-in only; nothing is deleted at the provider).
    db().prepare('DELETE FROM calendar_accounts WHERE owner_member_id = ?').run(id);
    publish('members', 'events', 'chores', 'tasks', 'calendars');
    return { ok: true };
  });

  // ---- Devices (displays) ----
  app.get('/api/devices', async (req) => {
    requireLevel(req, 'admin');
    const rows = db().prepare('SELECT * FROM devices WHERE revoked = 0 ORDER BY id').all() as { profile: string }[];
    return rows.map((r) => ({ ...r, profile: j(r.profile, {}) }));
  });

  app.post('/api/devices/pairing-code', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ name: z.string().trim().min(1).max(60) }), req.body);
    let code = randomDigits(6);
    while (db().prepare('SELECT 1 FROM pairing_codes WHERE code = ?').get(code)) code = randomDigits(6);
    const expires = now() + 15 * 60_000;
    db().prepare('INSERT INTO pairing_codes (code, device_name, expires_at) VALUES (?, ?, ?)').run(code, b.name, expires);
    return { code, expiresAt: expires };
  });

  const Profile = z.object({
    layoutId: z.number().int().nullable().optional(),
    theme: z.object({ mode: z.enum(['light', 'dark', 'auto']), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/), style: z.string().max(30) }).optional(),
    background: z.string().max(200).optional(),
    idleTimeoutSec: z.number().int().min(0).max(86400).optional(),
    screensaver: z.enum(['photos', 'clock', 'off']).optional(),
    nightMode: z.object({ enabled: z.boolean(), start: z.string(), end: z.string(), dim: z.number().min(0).max(0.9) }).optional(),
    hiddenCalendars: z.array(z.number().int()).optional(),
    modules: z.array(z.string()).optional(),
    albumId: z.number().int().nullable().optional(),
    showSeconds: z.boolean().optional(),
  });

  app.put('/api/devices/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ name: z.string().trim().min(1).max(60).optional(), readOnly: z.boolean().optional(), profile: Profile.optional() }), req.body);
    if (b.name) db().prepare('UPDATE devices SET name = ? WHERE id = ?').run(b.name, id);
    if (b.readOnly !== undefined) db().prepare('UPDATE devices SET read_only = ? WHERE id = ?').run(b.readOnly ? 1 : 0, id);
    if (b.profile) db().prepare('UPDATE devices SET profile = ? WHERE id = ?').run(JSON.stringify(b.profile), id);
    publish('devices');
    return { ok: true };
  });

  /** A display may update its own profile while unlocked by an adult. */
  app.put('/api/device/profile', async (req) => {
    const a = requireLevel(req, 'manage');
    if (!a.deviceId) throw new HttpError(400, 'This browser is not a paired display');
    const b = parse(Profile, req.body);
    db().prepare('UPDATE devices SET profile = ? WHERE id = ?').run(JSON.stringify(b), a.deviceId);
    publish('devices');
    return { ok: true };
  });

  app.delete('/api/devices/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    db().prepare('UPDATE devices SET revoked = 1 WHERE id = ?').run(id);
    db().prepare('DELETE FROM sessions WHERE device_id = ?').run(id);
    publish('devices');
    return { ok: true };
  });

  app.get('/api/sessions', async (req) => {
    requireLevel(req, 'admin');
    return db().prepare(`SELECT s.id, s.member_id, s.device_id, s.created_at, s.last_seen, s.user_agent, s.ip, m.name AS member_name, d.name AS device_name
      FROM sessions s LEFT JOIN members m ON m.id = s.member_id LEFT JOIN devices d ON d.id = s.device_id ORDER BY s.last_seen DESC`).all();
  });
  app.delete('/api/sessions/:sid', async (req) => {
    requireLevel(req, 'admin');
    const { sid } = parse(z.object({ sid: z.string().max(100) }), req.params);
    db().prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return { ok: true };
  });
}
