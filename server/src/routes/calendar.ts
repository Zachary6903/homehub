import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, getSetting, j, now, setSetting } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { parse, idParam, color } from '../lib/validate.js';
import { householdTz } from '../lib/dates.js';
import { eventsInRange, visibleCalendars } from '../calendar/query.js';
import { createEvent, deleteEvent, setMembers, updateEvent } from '../calendar/service.js';
import { isSyncing, refreshCalendarList, syncAccount } from '../calendar/sync.js';
import { getAccount, type AccountRow, type CalendarRow } from '../calendar/store.js';
import { ICLOUD_URL, listCalDav } from '../calendar/providers/caldav.js';
import { syncIcs } from '../calendar/providers/ics.js';
import { googleAuthUrl, googleExchange } from '../calendar/providers/google.js';
import { msPollDeviceFlow, msStartDeviceFlow } from '../calendar/providers/microsoft.js';
import { buildIcs, parseIcs } from '../calendar/ics.js';
import type { EventInput } from '../calendar/types.js';

const Recurrence = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(99).optional(),
  byweekday: z.array(z.number().int().min(0).max(6)).optional(),
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  count: z.number().int().min(1).max(999).nullable().optional(),
});
const EventBody = z.object({
  calendarId: z.number().int(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(8000).nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  allDay: z.boolean(),
  start: z.number().int(),
  end: z.number().int(),
  recurrence: Recurrence.nullable().optional(),
  reminderMin: z.number().int().min(0).max(40320).nullable().optional(),
  memberIds: z.array(z.number().int()).max(20).default([]),
  scope: z.enum(['this', 'series']).default('this'),
}).refine((e) => e.end >= e.start, { message: 'End must be after start', path: ['end'] });

const toInput = (b: z.infer<typeof EventBody>): EventInput => ({
  title: b.title, description: b.description || null, location: b.location || null, allDay: b.allDay, start: b.start,
  end: b.allDay ? Math.max(b.end, b.start + 86400_000) : Math.max(b.end, b.start), recurrence: b.recurrence ?? null, reminderMin: b.reminderMin ?? null,
});

function accountView(a: AccountRow) {
  const s = a.provider === 'local' ? null : decrypt<Record<string, unknown>>(a.secret);
  return {
    id: a.id, provider: a.provider, name: a.name, status: isSyncing(a.id) ? 'syncing' : a.status, lastSyncAt: a.last_sync_at,
    lastError: a.last_error, nextSyncAt: a.next_sync_at, syncIntervalMin: a.sync_interval_min,
    detail: (s?.email as string) ?? (s?.username as string) ?? (a.provider === 'ics' ? String(s?.url ?? '').replace(/\?.*$/, '?…') : null),
  };
}

// ---- OAuth flow state (in memory, short-lived) ----
const googlePending = new Map<string, { verifier: string; name: string; accountId: number | null; created: number }>();
const msFlows = new Map<string, { status: 'pending' | 'done' | 'error'; error?: string; accountId?: number; userCode: string; uri: string; expires: number }>();

interface OAuthConfig { google?: { clientId: string; clientSecret: string; redirectUri: string }; microsoft?: { clientId: string; tenant: string } }
const oauthConfig = () => decrypt<OAuthConfig>(getSetting<string | null>('oauth_config', null)) ?? {};

function saveAccount(provider: string, name: string, secret: unknown, accountId: number | null): number {
  if (accountId) {
    db().prepare("UPDATE calendar_accounts SET secret = ?, status = 'ok', last_error = NULL, fail_count = 0, next_sync_at = NULL WHERE id = ?").run(encrypt(secret), accountId);
    return accountId;
  }
  const r = db().prepare('INSERT INTO calendar_accounts (provider, name, secret, created_at) VALUES (?, ?, ?, ?)').run(provider, name, encrypt(secret), now());
  return Number(r.lastInsertRowid);
}

async function finishGoogle(code: string, state: string): Promise<number> {
  const p = googlePending.get(state);
  if (!p || p.created < now() - 15 * 60_000) throw new HttpError(400, 'This sign-in link has expired. Start again.');
  googlePending.delete(state);
  const cfg = oauthConfig().google;
  if (!cfg) throw new HttpError(400, 'Google is not configured');
  const secret = await googleExchange(cfg.clientId, cfg.clientSecret, cfg.redirectUri, code, p.verifier).catch((e) => { throw new HttpError(400, (e as Error).message); });
  const id = saveAccount('google', p.name || secret.email || 'Google', secret, p.accountId);
  await refreshCalendarList(getAccount(id)!, true);
  void syncAccount(id, { force: true });
  publish('calendars');
  return id;
}

export default async function calendarRoutes(app: FastifyInstance) {
  // ---------------- Events ----------------
  app.get('/api/calendar/events', async (req) => {
    const a = requireLevel(req, 'view');
    const q = parse(z.object({ from: z.coerce.number().int(), to: z.coerce.number().int(), q: z.string().max(100).optional(),
      calendars: z.string().max(500).optional() }), req.query);
    if (q.to - q.from > 400 * 86400_000) throw new HttpError(400, 'Range too large');
    return eventsInRange(a, q.from, q.to, { q: q.q, calendarIds: q.calendars?.split(',').map(Number).filter(Boolean) });
  });

  app.post('/api/calendar/events', async (req) => {
    requireLevel(req, 'household');
    const b = parse(EventBody, req.body);
    return createEvent(b.calendarId, toInput(b), b.memberIds);
  });

  app.put('/api/calendar/events/:key', async (req) => {
    requireLevel(req, 'household');
    const { key } = parse(z.object({ key: z.string().max(60) }), req.params);
    const b = parse(EventBody, req.body);
    return updateEvent(key, toInput(b), b.scope, b.memberIds);
  });

  app.put('/api/calendar/events/:key/members', async (req) => {
    requireLevel(req, 'household');
    const { key } = parse(z.object({ key: z.string().max(60) }), req.params);
    const b = parse(z.object({ memberIds: z.array(z.number().int()).max(20), scope: z.enum(['this', 'series']).default('series') }), req.body);
    setMembers(key, b.memberIds, b.scope);
    return { ok: true };
  });

  app.delete('/api/calendar/events/:key', async (req) => {
    requireLevel(req, 'household');
    const { key } = parse(z.object({ key: z.string().max(60) }), req.params);
    const q = parse(z.object({ scope: z.enum(['this', 'series']).default('this') }), req.query);
    return deleteEvent(key, q.scope);
  });

  // ---------------- Calendars ----------------
  app.get('/api/calendar/calendars', async (req) => {
    const a = requireLevel(req, 'view');
    return visibleCalendars(a).map((c) => ({
      id: c.id, name: c.name, color: c.color, memberId: c.member_id, provider: c.provider, accountName: c.account_name, kind: c.kind,
      privacy: c.privacy, masked: c.masked, writable: !c.read_only && !c.masked && c.kind === 'normal' && c.provider !== 'ics',
    }));
  });

  app.get('/api/calendar/accounts', async (req) => {
    requireLevel(req, 'admin');
    const accounts = db().prepare('SELECT * FROM calendar_accounts ORDER BY id').all() as AccountRow[];
    const cals = db().prepare('SELECT c.*, (SELECT COUNT(*) FROM events e WHERE e.calendar_id = c.id) AS event_count FROM calendars c ORDER BY id').all() as (CalendarRow & { event_count: number })[];
    const cfg = oauthConfig();
    return {
      accounts: accounts.map((a) => ({
        ...accountView(a),
        calendars: cals.filter((c) => c.account_id === a.id).map((c) => ({
          id: c.id, name: c.name, color: c.color, memberId: c.member_id, enabled: !!c.enabled, readOnly: !!c.read_only, privacy: c.privacy,
          allowedMembers: j(c.allowed_members, []), hiddenDevices: j(c.hidden_devices, []), kind: c.kind, eventCount: c.event_count,
        })),
      })),
      oauth: {
        google: cfg.google ? { clientId: cfg.google.clientId, redirectUri: cfg.google.redirectUri, hasSecret: !!cfg.google.clientSecret } : null,
        microsoft: cfg.microsoft ?? null,
      },
    };
  });

  const CalendarPatch = z.object({
    name: z.string().trim().min(1).max(80).optional(), color: color.optional(), memberId: z.number().int().nullable().optional(),
    enabled: z.boolean().optional(), readOnly: z.boolean().optional(), privacy: z.enum(['household', 'busy', 'private']).optional(),
    allowedMembers: z.array(z.number().int()).optional(), hiddenDevices: z.array(z.number().int()).optional(),
  });
  app.put('/api/calendar/calendars/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const b = parse(CalendarPatch, req.body);
    const map: Record<string, [string, (v: unknown) => unknown]> = {
      name: ['name', (v) => v], color: ['color', (v) => v], memberId: ['member_id', (v) => v], enabled: ['enabled', (v) => (v ? 1 : 0)],
      readOnly: ['read_only', (v) => (v ? 1 : 0)], privacy: ['privacy', (v) => v], allowedMembers: ['allowed_members', (v) => JSON.stringify(v)],
      hiddenDevices: ['hidden_devices', (v) => JSON.stringify(v)],
    };
    for (const [k, [col, f]] of Object.entries(map)) {
      const v = (b as Record<string, unknown>)[k];
      if (v !== undefined) db().prepare(`UPDATE calendars SET ${col} = ? WHERE id = ?`).run(f(v), id);
    }
    if (b.enabled) {
      const cal = db().prepare('SELECT account_id FROM calendars WHERE id = ?').get(id) as { account_id: number } | undefined;
      if (cal) { db().prepare("UPDATE calendars SET sync_state = '{}' WHERE id = ?").run(id); void syncAccount(cal.account_id); }
    }
    publish('calendars', 'events');
    return { ok: true };
  });

  app.post('/api/calendar/calendars', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ name: z.string().trim().min(1).max(80), color, memberId: z.number().int().nullable().optional() }), req.body);
    const local = db().prepare("SELECT id FROM calendar_accounts WHERE provider = 'local' ORDER BY id LIMIT 1").pluck().get() as number;
    const r = db().prepare("INSERT INTO calendars (account_id, remote_id, name, color, member_id) VALUES (?, ?, ?, ?, ?)")
      .run(local, crypto.randomUUID(), b.name, b.color, b.memberId ?? null);
    publish('calendars');
    return { id: Number(r.lastInsertRowid) };
  });

  app.delete('/api/calendar/calendars/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const c = db().prepare("SELECT c.kind, a.provider FROM calendars c JOIN calendar_accounts a ON a.id = c.account_id WHERE c.id = ?").get(id) as { kind: string; provider: string } | undefined;
    if (!c) throw new HttpError(404, 'Calendar not found');
    if (c.provider !== 'local' || c.kind !== 'normal') throw new HttpError(400, 'Only HomeHub calendars can be deleted. Disable or disconnect others instead.');
    db().prepare('DELETE FROM calendars WHERE id = ?').run(id);
    publish('calendars', 'events');
    return { ok: true };
  });

  // ---------------- Accounts ----------------
  const NewAccount = z.discriminatedUnion('provider', [
    z.object({ provider: z.literal('ics'), name: z.string().trim().min(1).max(80), url: z.string().trim().max(2000).regex(/^(https?|webcal):\/\//i, 'Enter an https:// or webcal:// link') }),
    z.object({ provider: z.literal('caldav'), name: z.string().trim().min(1).max(80), serverUrl: z.string().url().max(500), username: z.string().max(200), password: z.string().max(500) }),
    z.object({ provider: z.literal('icloud'), name: z.string().trim().min(1).max(80), username: z.string().email().max(200),
      password: z.string().regex(/^[a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4}$/, 'Use an app-specific password (xxxx-xxxx-xxxx-xxxx) from appleid.apple.com') }),
  ]);

  app.post('/api/calendar/accounts', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(NewAccount, req.body);
    let secret: unknown;
    try {
      if (b.provider === 'ics') {
        secret = { url: b.url };
        await syncIcs({ url: b.url }, {}, { start: Date.now(), end: Date.now() + 86400_000 });
      } else {
        secret = { serverUrl: b.provider === 'icloud' ? ICLOUD_URL : b.serverUrl, username: b.username, password: b.password };
        await listCalDav(secret as never);
      }
    } catch (e) {
      throw new HttpError(400, `Could not connect: ${(e as Error).message}`);
    }
    const id = saveAccount(b.provider, b.name, secret, null);
    await refreshCalendarList(getAccount(id)!, true);
    await syncAccount(id, { force: true, log: req.log });
    publish('calendars');
    return { id };
  });

  app.put('/api/calendar/accounts/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ name: z.string().trim().min(1).max(80).optional(), syncIntervalMin: z.number().int().min(5).max(1440).optional(),
      password: z.string().max(500).optional() }), req.body);
    const a = getAccount(id);
    if (!a) throw new HttpError(404, 'Account not found');
    if (b.name) db().prepare('UPDATE calendar_accounts SET name = ? WHERE id = ?').run(b.name, id);
    if (b.syncIntervalMin) db().prepare('UPDATE calendar_accounts SET sync_interval_min = ? WHERE id = ?').run(b.syncIntervalMin, id);
    if (b.password && (a.provider === 'caldav' || a.provider === 'icloud')) {
      const s = { ...decrypt<Record<string, string>>(a.secret)!, password: b.password };
      try { await listCalDav(s as never); } catch (e) { throw new HttpError(400, `Could not connect: ${(e as Error).message}`); }
      saveAccount(a.provider, a.name, s, id);
      void syncAccount(id, { force: true });
    }
    publish('calendars');
    return { ok: true };
  });

  app.delete('/api/calendar/accounts/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    const a = getAccount(id);
    if (!a) throw new HttpError(404, 'Account not found');
    if (a.provider === 'local') throw new HttpError(400, 'The built-in HomeHub account cannot be removed');
    db().prepare('DELETE FROM calendar_accounts WHERE id = ?').run(id); // cascades to calendars and cached events; nothing is deleted at the provider
    publish('calendars', 'events');
    return { ok: true };
  });

  app.post('/api/calendar/accounts/:id/sync', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    return syncAccount(id, { force: true, log: req.log });
  });

  app.post('/api/calendar/sync', async (req) => {
    requireLevel(req, 'household');
    const ids = db().prepare("SELECT id FROM calendar_accounts WHERE provider != 'local'").pluck().all() as number[];
    const results = [];
    for (const id of ids) results.push({ id, ...(await syncAccount(id, { force: true, log: req.log })) });
    return { results };
  });

  // ---------------- OAuth configuration ----------------
  app.put('/api/calendar/oauth-config', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({
      google: z.object({ clientId: z.string().trim().min(10).max(300), clientSecret: z.string().trim().max(300).optional(), redirectUri: z.string().url().max(300) }).nullable().optional(),
      microsoft: z.object({ clientId: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'Application (client) ID is a GUID'), tenant: z.string().trim().max(100).default('common') }).nullable().optional(),
    }), req.body);
    const cfg = oauthConfig();
    if (b.google !== undefined) {
      cfg.google = b.google ? { clientId: b.google.clientId, redirectUri: b.google.redirectUri,
        clientSecret: b.google.clientSecret || cfg.google?.clientSecret || '' } : undefined;
      if (cfg.google && !cfg.google.clientSecret) throw new HttpError(400, 'Enter the client secret');
    }
    if (b.microsoft !== undefined) cfg.microsoft = b.microsoft ?? undefined;
    setSetting('oauth_config', encrypt(cfg));
    return { ok: true };
  });

  app.post('/api/calendar/google/start', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ name: z.string().trim().max(80).default(''), accountId: z.number().int().nullable().optional() }), req.body);
    const cfg = oauthConfig().google;
    if (!cfg) throw new HttpError(400, 'Add your Google OAuth client first (see CALENDAR_SETUP.md)');
    const state = crypto.randomBytes(16).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    googlePending.set(state, { verifier, name: b.name, accountId: b.accountId ?? null, created: now() });
    return { authUrl: googleAuthUrl(cfg.clientId, cfg.redirectUri, state, verifier), state, redirectUri: cfg.redirectUri };
  });

  /** Loopback flow: the user pastes the address their browser ended up on after approving access. */
  app.post('/api/calendar/google/finish', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ url: z.string().max(4000) }), req.body);
    let code: string | null = null; let state: string | null = null;
    try { const u = new URL(b.url.trim()); code = u.searchParams.get('code'); state = u.searchParams.get('state'); } catch { /* not a URL */ }
    if (!code || !state) throw new HttpError(400, 'Paste the full address from the browser bar (it contains code= and state=)');
    return { id: await finishGoogle(code, state) };
  });

  /** Direct redirect flow when HomeHub is served over HTTPS with a public host name (e.g. Tailscale Serve). */
  app.get('/api/oauth/google/callback', async (req, reply) => {
    const q = parse(z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }), req.query);
    requireLevel(req, 'admin');
    if (q.error || !q.code || !q.state) return reply.redirect(`/admin/calendars?error=${encodeURIComponent(q.error ?? 'cancelled')}`);
    try { await finishGoogle(q.code, q.state); } catch (e) { return reply.redirect(`/admin/calendars?error=${encodeURIComponent((e as Error).message)}`); }
    return reply.redirect('/admin/calendars?connected=google');
  });

  app.post('/api/calendar/microsoft/start', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ name: z.string().trim().max(80).default(''), accountId: z.number().int().nullable().optional() }), req.body);
    const cfg = oauthConfig().microsoft;
    if (!cfg) throw new HttpError(400, 'Add your Microsoft application (client) ID first (see CALENDAR_SETUP.md)');
    const dc = await msStartDeviceFlow(cfg.clientId, cfg.tenant).catch((e) => { throw new HttpError(400, (e as Error).message); });
    const flowId = crypto.randomBytes(12).toString('base64url');
    const expires = now() + dc.expires_in * 1000;
    msFlows.set(flowId, { status: 'pending', userCode: dc.user_code, uri: dc.verification_uri, expires });
    // Poll in the background until the user finishes signing in.
    void (async () => {
      let interval = Math.max(dc.interval, 5) * 1000;
      while (now() < expires) {
        await new Promise((r) => setTimeout(r, interval));
        try {
          const r = await msPollDeviceFlow(cfg.clientId, cfg.tenant, dc.device_code);
          if (r === 'pending') continue;
          if (r === 'slow_down') { interval += 5000; continue; }
          const id = saveAccount('microsoft', b.name || r.email || 'Microsoft', r, b.accountId ?? null);
          await refreshCalendarList(getAccount(id)!, !b.accountId);
          void syncAccount(id, { force: true });
          msFlows.set(flowId, { ...msFlows.get(flowId)!, status: 'done', accountId: id });
          publish('calendars');
          return;
        } catch (e) {
          msFlows.set(flowId, { ...msFlows.get(flowId)!, status: 'error', error: (e as Error).message });
          return;
        }
      }
      msFlows.set(flowId, { ...msFlows.get(flowId)!, status: 'error', error: 'The code expired. Start again.' });
    })();
    return { flowId, userCode: dc.user_code, verificationUri: dc.verification_uri, expiresAt: expires };
  });

  app.get('/api/calendar/microsoft/status/:flowId', async (req) => {
    requireLevel(req, 'admin');
    const { flowId } = parse(z.object({ flowId: z.string().max(40) }), req.params);
    const f = msFlows.get(flowId);
    if (!f) throw new HttpError(404, 'Unknown sign-in');
    return f;
  });

  // ---------------- Import / export ----------------
  app.get('/api/calendar/calendars/:id/export.ics', async (req, reply) => {
    const a = requireLevel(req, 'view');
    const { id } = parse(idParam, req.params);
    const cal = visibleCalendars(a).find((c) => c.id === id);
    if (!cal || cal.masked) throw new HttpError(404, 'Calendar not found');
    const evs = eventsInRange(a, Date.now() - 365 * 86400_000, Date.now() + 399 * 86400_000, { calendarIds: [id] });
    const body = evs.map((e) => buildIcs({ title: e.title, description: e.description, location: e.location, allDay: e.allDay, start: e.start,
      end: e.end, recurrence: null, reminderMin: e.reminderMin }, `${e.id}@homehub`).ics.split('\r\n').slice(4, -2).join('\r\n')).join('\r\n');
    const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//HomeHub//EN\r\nX-WR-CALNAME:${cal.name}\r\n${body}\r\nEND:VCALENDAR\r\n`;
    return reply.type('text/calendar; charset=utf-8').header('Content-Disposition', `attachment; filename="${cal.name.replace(/[^\w-]+/g, '_')}.ics"`).send(ics);
  });

  app.post('/api/calendar/calendars/:id/import', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const cal = db().prepare("SELECT c.* FROM calendars c JOIN calendar_accounts a ON a.id = c.account_id WHERE c.id = ? AND a.provider = 'local' AND c.kind = 'normal'").get(id);
    if (!cal) throw new HttpError(400, 'Choose a HomeHub calendar to import into');
    const file = await req.file();
    if (!file) throw new HttpError(400, 'Choose an .ics file');
    const text = (await file.toBuffer()).toString('utf8');
    let events;
    try { events = parseIcs(text, { start: Date.now() - 365 * 86400_000, end: Date.now() + 730 * 86400_000 }); } catch { throw new HttpError(400, 'That file is not a valid calendar'); }
    const ins = db().prepare(`INSERT OR IGNORE INTO events (calendar_id, uid, instance_key, title, description, location, start_at, end_at, all_day, recurring, reminder_min, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    let n = 0;
    db().transaction(() => { for (const e of events) n += ins.run(id, `import:${e.uid}`, e.instanceKey, e.title, e.description, e.location, e.start, e.end, e.allDay ? 1 : 0, e.recurring ? 1 : 0, e.reminderMin, now()).changes; })();
    publish('events');
    return { imported: n };
  });

  app.get('/api/calendar/timezone', async (req) => { requireLevel(req, 'view'); return { timezone: householdTz() }; });
}
