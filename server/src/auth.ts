import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import { db, now } from './db.js';
import { randomToken, sha256 } from './lib/crypto.js';

export type Role = 'admin' | 'adult' | 'child' | 'display';
export type Level = 'view' | 'household' | 'manage' | 'admin';

export interface AuthCtx {
  sessionId: string;
  memberId: number | null;
  deviceId: number | null;
  role: Role;
  readOnly: boolean;
  elevatedUntil: number | null;
}

declare module 'fastify' {
  interface FastifyRequest { auth?: AuthCtx }
}

export const COOKIE = 'hh_sid';
const USER_TTL = 30 * 86400_000;
const DEVICE_TTL = 400 * 86400_000;
export const ELEVATION_MS = 10 * 60_000;

interface SessionRow {
  id: string; member_id: number | null; device_id: number | null;
  elevated_member_id: number | null; elevated_until: number | null; expires_at: number; last_seen: number;
}

export function createSession(reply: FastifyReply, req: FastifyRequest, opts: { memberId?: number; deviceId?: number }) {
  const token = randomToken();
  const ttl = opts.deviceId ? DEVICE_TTL : USER_TTL;
  const t = now();
  db().prepare(`INSERT INTO sessions (id, member_id, device_id, created_at, expires_at, last_seen, user_agent, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(sha256(token), opts.memberId ?? null, opts.deviceId ?? null, t, t + ttl, t,
    String(req.headers['user-agent'] ?? '').slice(0, 300), req.ip);
  setCookie(reply, token, ttl);
}

function setCookie(reply: FastifyReply, token: string, ttl: number) {
  reply.setCookie(COOKIE, token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: Math.floor(ttl / 1000),
  });
}

export function destroySession(req: FastifyRequest, reply: FastifyReply) {
  if (req.auth) db().prepare('DELETE FROM sessions WHERE id = ?').run(req.auth.sessionId);
  reply.clearCookie(COOKIE, { path: '/' });
}

/** Resolve the session cookie into an auth context (or undefined). */
export function loadAuth(req: FastifyRequest): AuthCtx | undefined {
  const token = req.cookies?.[COOKIE];
  if (!token) return undefined;
  const id = sha256(token);
  const s = db().prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
  const t = now();
  if (!s || s.expires_at < t) return undefined;

  let role: Role = 'display';
  let readOnly = false;
  if (s.member_id) {
    const m = db().prepare('SELECT role, archived FROM members WHERE id = ?').get(s.member_id) as { role: Role; archived: number } | undefined;
    if (!m || m.archived) return undefined;
    role = m.role;
  } else if (s.device_id) {
    const d = db().prepare('SELECT revoked, read_only FROM devices WHERE id = ?').get(s.device_id) as { revoked: number; read_only: number } | undefined;
    if (!d || d.revoked) return undefined;
    readOnly = !!d.read_only;
    if (s.elevated_until && s.elevated_until > t && s.elevated_member_id) {
      const m = db().prepare('SELECT role FROM members WHERE id = ? AND archived = 0').get(s.elevated_member_id) as { role: Role } | undefined;
      if (m) { role = m.role; readOnly = false; }
    }
  } else return undefined;

  // Sliding expiry; touch at most once a minute to limit writes.
  if (t - s.last_seen > 60_000) {
    const ttl = s.device_id ? DEVICE_TTL : USER_TTL;
    db().prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE id = ?').run(t, t + ttl, id);
    if (s.device_id) db().prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(t, s.device_id);
  }
  return {
    sessionId: id, memberId: s.member_id, deviceId: s.device_id, role, readOnly,
    elevatedUntil: s.elevated_until && s.elevated_until > t ? s.elevated_until : null,
  };
}

const rank: Record<Role, number> = { display: 1, child: 1, adult: 2, admin: 3 };
const need: Record<Level, number> = { view: 0, household: 1, manage: 2, admin: 3 };

export function allowed(auth: AuthCtx | undefined, level: Level): boolean {
  if (!auth) return false;
  if (level === 'view') return true;
  if (auth.readOnly) return false;
  return rank[auth.role] >= need[level];
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export function requireLevel(req: FastifyRequest, level: Level): AuthCtx {
  if (!req.auth) throw new HttpError(401, 'Sign in required', 'unauthenticated');
  if (!allowed(req.auth, level)) {
    throw new HttpError(403, req.auth.readOnly ? 'This display is read-only' : 'You do not have permission to do that',
      req.auth.deviceId ? 'elevation_required' : 'forbidden');
  }
  return req.auth;
}

export function pruneSessions() {
  const t = now();
  db().prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db().prepare('DELETE FROM pairing_codes WHERE expires_at < ?').run(t);
}
