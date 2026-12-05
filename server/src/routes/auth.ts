import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, j, now } from '../db.js';
import { createSession, destroySession, ELEVATION_MS, HttpError, requireLevel } from '../auth.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { parse } from '../lib/validate.js';
import { isSetUp } from './setup.js';
import { publicSettings } from './settings.js';

const loginLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

interface MemberRow { id: number; name: string; role: string; password_hash: string | null; pin_hash: string | null; archived: number }

export default async function authRoutes(app: FastifyInstance) {
  app.get('/api/auth/me', async (req) => {
    const setUp = isSetUp();
    const a = req.auth;
    if (!a) return { setUp, auth: null };
    const member = a.memberId ? db().prepare('SELECT id, name, color, avatar, role FROM members WHERE id = ?').get(a.memberId) : null;
    const device = a.deviceId ? db().prepare('SELECT id, name, profile, read_only FROM devices WHERE id = ?').get(a.deviceId) as
      { id: number; name: string; profile: string; read_only: number } : null;
    return {
      setUp,
      auth: {
        role: a.role, readOnly: a.readOnly, elevatedUntil: a.elevatedUntil, member,
        device: device ? { id: device.id, name: device.name, readOnly: !!device.read_only, profile: j(device.profile, {}) } : null,
      },
      settings: publicSettings(),
    };
  });

  /** Names and avatars for the sign-in screen (no secrets). */
  app.get('/api/auth/members', async () => {
    if (!isSetUp()) return [];
    return db().prepare(`SELECT id, name, color, avatar, role, password_hash IS NOT NULL AS hasPassword, pin_hash IS NOT NULL AS hasPin
      FROM members WHERE archived = 0 ORDER BY sort, id`).all();
  });

  app.post('/api/auth/login', loginLimit, async (req, reply) => {
    const body = parse(z.object({ memberId: z.number().int(), password: z.string().min(1).max(200) }), req.body);
    const m = db().prepare('SELECT * FROM members WHERE id = ? AND archived = 0').get(body.memberId) as MemberRow | undefined;
    if (!m || !verifyPassword(body.password, m.password_hash)) throw new HttpError(401, 'Incorrect password');
    if (req.auth) destroySession(req, reply);
    createSession(reply, req, { memberId: m.id });
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(req, reply);
    return { ok: true };
  });

  /** Pair this browser as a household display using a code generated in Admin › Devices. */
  app.post('/api/auth/pair', loginLimit, async (req, reply) => {
    const body = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req.body);
    const row = db().prepare('SELECT * FROM pairing_codes WHERE code = ? AND expires_at > ?').get(body.code, now()) as
      { code: string; device_name: string } | undefined;
    if (!row) throw new HttpError(401, 'That pairing code is invalid or has expired');
    const t = now();
    const deviceId = db().transaction(() => {
      db().prepare('DELETE FROM pairing_codes WHERE code = ?').run(body.code);
      const r = db().prepare('INSERT INTO devices (name, profile, created_at, last_seen, user_agent) VALUES (?, ?, ?, ?, ?)')
        .run(row.device_name, '{}', t, t, String(req.headers['user-agent'] ?? '').slice(0, 300));
      return Number(r.lastInsertRowid);
    })();
    if (req.auth) destroySession(req, reply);
    createSession(reply, req, { deviceId });
    return { ok: true, deviceId };
  });

  /** On a display: unlock grown-up features for 10 minutes with an adult's PIN or password. */
  app.post('/api/auth/elevate', loginLimit, async (req) => {
    const a = requireLevel(req, 'view');
    if (!a.deviceId) throw new HttpError(400, 'Only displays need to unlock');
    const body = parse(z.object({ memberId: z.number().int(), secret: z.string().min(1).max(200) }), req.body);
    const m = db().prepare('SELECT * FROM members WHERE id = ? AND archived = 0').get(body.memberId) as MemberRow | undefined;
    if (!m || m.role === 'child') throw new HttpError(403, 'Only adults can unlock settings');
    const ok = verifyPassword(body.secret, m.pin_hash) || verifyPassword(body.secret, m.password_hash);
    if (!ok) throw new HttpError(401, 'Incorrect PIN');
    const until = now() + ELEVATION_MS;
    db().prepare('UPDATE sessions SET elevated_member_id = ?, elevated_until = ? WHERE id = ?').run(m.id, until, a.sessionId);
    return { ok: true, elevatedUntil: until };
  });

  app.post('/api/auth/lock', async (req) => {
    const a = requireLevel(req, 'view');
    db().prepare('UPDATE sessions SET elevated_member_id = NULL, elevated_until = NULL WHERE id = ?').run(a.sessionId);
    return { ok: true };
  });

  /** Verify a PIN without elevating (e.g. parent approval of a chore, sensitive smart home action). */
  app.post('/api/auth/verify-pin', loginLimit, async (req) => {
    requireLevel(req, 'view');
    const body = parse(z.object({ memberId: z.number().int(), secret: z.string().min(1).max(200) }), req.body);
    const m = db().prepare('SELECT * FROM members WHERE id = ? AND archived = 0').get(body.memberId) as MemberRow | undefined;
    if (!m || m.role === 'child') throw new HttpError(403, 'An adult must approve this');
    if (!(verifyPassword(body.secret, m.pin_hash) || verifyPassword(body.secret, m.password_hash))) throw new HttpError(401, 'Incorrect PIN');
    return { ok: true };
  });

  app.post('/api/auth/password', loginLimit, async (req) => {
    const a = requireLevel(req, 'view');
    if (!a.memberId) throw new HttpError(400, 'Sign in as a family member to change a password');
    const body = parse(z.object({ current: z.string(), next: z.string().min(8).max(200) }), req.body);
    const m = db().prepare('SELECT * FROM members WHERE id = ?').get(a.memberId) as MemberRow;
    if (!verifyPassword(body.current, m.password_hash)) throw new HttpError(401, 'Current password is incorrect');
    db().prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(hashPassword(body.next), m.id);
    db().prepare('DELETE FROM sessions WHERE member_id = ? AND id != ?').run(m.id, a.sessionId);
    return { ok: true };
  });
}
