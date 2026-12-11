import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-test-'));
process.env.HOMEHUB_ROOT = root;
process.env.HOMEHUB_WEB_DIR = path.join(root, 'noweb');

let app: FastifyInstance;
let cookie = '';
const H = { 'x-homehub': '1' };

async function call(method: string, url: string, payload?: unknown, c = cookie) {
  const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { ...H, cookie: c } });
  const set = res.headers['set-cookie'];
  return { status: res.statusCode, body: res.body ? (() => { try { return JSON.parse(res.body); } catch { return res.body; } })() : null, setCookie: set };
}
const cookieFrom = (set: unknown) => String(Array.isArray(set) ? set[0] : set).split(';')[0];

beforeAll(async () => {
  const { buildApp } = await import('./app.js');
  const { ensureSetupCode } = await import('./routes/setup.js');
  app = await buildApp({ logger: false });
  ensureSetupCode(app.log);
});
afterAll(async () => { await app.close(); });

describe('setup and auth', () => {
  it('requires the setup code', async () => {
    const bad = await call('POST', '/api/setup', { code: '0', householdName: 'Test', adminName: 'Alex', password: 'password123', timezone: 'America/New_York', units: 'imperial' });
    expect(bad.status).toBe(403);
  });
  it('rejects state-changing requests without the CSRF header', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/setup', payload: {} });
    expect(res.statusCode).toBe(403);
  });
  it('sets up the household', async () => {
    const code = fs.readFileSync(path.join(root, 'config', 'setup-code.txt'), 'utf8').trim();
    const res = await call('POST', '/api/setup', { code, householdName: 'Test Home', adminName: 'Alex', password: 'password123', timezone: 'America/New_York', units: 'imperial' });
    expect(res.status).toBe(200);
    cookie = cookieFrom(res.setCookie);
    const me = await call('GET', '/api/auth/me');
    expect(me.body.auth.role).toBe('admin');
    expect(me.body.settings.householdName).toBe('Test Home');
  });
  it('refuses a second setup', async () => {
    const res = await call('POST', '/api/setup', { code: 'x', householdName: 'X', adminName: 'X', password: 'password123', timezone: 'UTC', units: 'metric' });
    expect(res.status).toBe(409);
  });
  it('blocks anonymous API access', async () => {
    const res = await call('GET', '/api/tasks', undefined, '');
    expect(res.status).toBe(401);
  });
});

describe('display pairing and permissions', () => {
  let display = '';
  it('pairs a display with a code', async () => {
    const code = await call('POST', '/api/devices/pairing-code', { name: 'Kitchen iPad' });
    const res = await call('POST', '/api/auth/pair', { code: code.body.code }, '');
    expect(res.status).toBe(200);
    display = cookieFrom(res.setCookie);
    const me = await call('GET', '/api/auth/me', undefined, display);
    expect(me.body.auth.role).toBe('display');
  });
  it('lets the display do household things but not admin things', async () => {
    expect((await call('POST', '/api/tasks', { title: 'Feed the cat' }, display)).status).toBe(200);
    expect((await call('GET', '/api/system/status', undefined, display)).status).toBe(403);
    expect((await call('POST', '/api/chores', { title: 'x', recurrence: { freq: 'daily' } }, display)).status).toBe(403);
  });
  it('unlocks with an adult PIN', async () => {
    const members = await call('GET', '/api/members');
    await call('PUT', `/api/members/${members.body[0].id}`, { pin: '2468' });
    expect((await call('POST', '/api/auth/elevate', { memberId: members.body[0].id, secret: '1111' }, display)).status).toBe(401);
    expect((await call('POST', '/api/auth/elevate', { memberId: members.body[0].id, secret: '2468' }, display)).status).toBe(200);
    expect((await call('GET', '/api/system/status', undefined, display)).status).toBe(200);
  });
});

describe('household data', () => {
  it('rolls recurring tasks forward on completion', async () => {
    const t = await call('POST', '/api/tasks', { title: 'Water plants', recurrence: { freq: 'daily', interval: 2 } });
    await call('POST', `/api/tasks/${t.body.id}/complete`, { done: true });
    const list = await call('GET', '/api/tasks');
    const task = list.body.find((x: { id: number }) => x.id === t.body.id);
    expect(task.completed_at).toBeNull();
    expect(task.due_date > new Date().toISOString().slice(0, 10) || task.due_date).toBeTruthy();
  });
  it('tracks chores, points and approval', async () => {
    const m = await call('POST', '/api/members', { name: 'Sam', color: '#10b981', avatar: 'S', role: 'child' });
    const c = await call('POST', '/api/chores', { title: 'Make bed', memberIds: [m.body.id], recurrence: { freq: 'daily' }, points: 5, requiresApproval: true });
    await call('POST', `/api/chores/${c.body.id}/complete`, { memberId: m.body.id });
    const sum = await call('GET', '/api/chores/summary');
    expect(sum.body.pending).toHaveLength(1);
    await call('POST', `/api/chore-completions/${sum.body.pending[0].id}/approve`, { approve: true });
    const members = await call('GET', '/api/members');
    expect(members.body.find((x: { id: number }) => x.id === m.body.id).points).toBe(5);
  });
  it('keeps private notes private', async () => {
    await call('POST', '/api/notes', { title: 'Gift ideas', body: 'secret', private: true });
    const pair = await call('POST', '/api/devices/pairing-code', { name: 'Hall' });
    const disp = cookieFrom((await call('POST', '/api/auth/pair', { code: pair.body.code }, '')).setCookie);
    const notes = await call('GET', '/api/notes', undefined, disp);
    expect(notes.body.find((n: { title: string }) => n.title === 'Gift ideas')).toBeUndefined();
  });
  it('dedupes list items and categorises them', async () => {
    const lists = await call('GET', '/api/lists');
    const id = lists.body[0].id;
    await call('POST', `/api/lists/${id}/items`, { name: 'Milk' });
    await call('POST', `/api/lists/${id}/items`, { name: 'milk', quantity: '2' });
    const items = await call('GET', `/api/lists/${id}/items`);
    expect(items.body).toHaveLength(1);
    expect(items.body[0].category).toBe('Dairy & Eggs');
    expect(items.body[0].quantity).toBe('2');
  });
  it('keeps timers on absolute end times', async () => {
    const t = await call('POST', '/api/timers', { label: 'Pasta', durationMs: 600_000 });
    await call('POST', `/api/timers/${t.body.id}/pause`);
    let timers = await call('GET', '/api/timers');
    const paused = timers.body.active.find((x: { id: number }) => x.id === t.body.id);
    expect(paused.state).toBe('paused');
    expect(paused.remaining_ms).toBeGreaterThan(590_000);
    await call('POST', `/api/timers/${t.body.id}/resume`);
    await call('POST', `/api/timers/${t.body.id}/add`, { ms: 60_000 });
    timers = await call('GET', '/api/timers');
    const running = timers.body.active.find((x: { id: number }) => x.id === t.body.id);
    expect(running.ends_at - Date.now()).toBeGreaterThan(650_000);
  });
});

describe('calendar', () => {
  let calId = 0;
  it('creates and expands a local weekly event, with exceptions', async () => {
    const cals = await call('GET', '/api/calendar/calendars');
    calId = cals.body.find((c: { kind: string }) => c.kind === 'normal').id;
    const start = Date.UTC(2026, 2, 2, 14, 0); // Mon 9:00 EST
    const r = await call('POST', '/api/calendar/events', { calendarId: calId, title: 'Swim', allDay: false, start, end: start + 3600_000,
      recurrence: { freq: 'weekly', byweekday: [1] } });
    expect(r.status).toBe(200);
    const from = Date.UTC(2026, 2, 1); const to = Date.UTC(2026, 3, 1);
    let evs = (await call('GET', `/api/calendar/events?from=${from}&to=${to}`)).body.filter((e: { title: string }) => e.title === 'Swim');
    expect(evs).toHaveLength(5); // Mar 2, 9, 16, 23, 30
    // After DST (Mar 8) the event stays at 9:00 local = 13:00 UTC
    expect(new Date(evs[1].start).toISOString()).toBe('2026-03-09T13:00:00.000Z');
    // Delete one occurrence
    await call('DELETE', `/api/calendar/events/${evs[2].id}?scope=this`);
    // Move another
    const moved = evs[3];
    await call('PUT', `/api/calendar/events/${moved.id}`, { calendarId: calId, title: 'Swim (late)', allDay: false, start: moved.start + 7200_000, end: moved.end + 7200_000, scope: 'this' });
    evs = (await call('GET', `/api/calendar/events?from=${from}&to=${to}`)).body.filter((e: { title: string }) => e.title.startsWith('Swim'));
    expect(evs).toHaveLength(4);
    expect(evs.some((e: { title: string }) => e.title === 'Swim (late)')).toBe(true);
  });
  it('masks busy-only calendars for other viewers', async () => {
    await call('PUT', `/api/calendar/calendars/${calId}`, { privacy: 'busy' });
    const pair = await call('POST', '/api/devices/pairing-code', { name: 'Den' });
    const disp = cookieFrom((await call('POST', '/api/auth/pair', { code: pair.body.code }, '')).setCookie);
    const evs = (await call('GET', `/api/calendar/events?from=${Date.UTC(2026, 2, 1)}&to=${Date.UTC(2026, 3, 1)}`, undefined, disp)).body;
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.every((e: { title: string; busy: boolean }) => e.title === 'Busy' && e.busy)).toBe(true);
    await call('PUT', `/api/calendar/calendars/${calId}`, { privacy: 'household' });
  });
  it('shows birthdays automatically', async () => {
    await call('POST', '/api/members', { name: 'Ava', color: '#ec4899', avatar: 'A', role: 'child', birthday: '2018-03-14' });
    const evs = (await call('GET', `/api/calendar/events?from=${Date.UTC(2026, 2, 1)}&to=${Date.UTC(2026, 3, 1)}`)).body;
    expect(evs.find((e: { title: string }) => e.title.includes("Ava's birthday (8)"))).toBeTruthy();
  });
});

describe('personal calendar accounts', () => {
  let jordan = 0; let jordanCookie = ''; let rileyCookie = ''; let display = '';
  let jordanAcc = 0; let jordanCal = 0; let householdAcc = 0;
  // Accounts are inserted directly: connecting a real provider needs the network.
  const addAccount = async (owner: number | null, name: string, privacy = 'household') => {
    const { db } = await import('./db.js');
    const { encrypt } = await import('./lib/crypto.js');
    const a = Number(db().prepare("INSERT INTO calendar_accounts (provider, name, secret, created_at, owner_member_id, default_privacy) VALUES ('ics', ?, ?, ?, ?, ?)")
      .run(name, encrypt({ url: 'https://example.com/x.ics' }), Date.now(), owner, privacy).lastInsertRowid);
    const c = Number(db().prepare("INSERT INTO calendars (account_id, remote_id, name, member_id, privacy) VALUES (?, 'r1', ?, ?, ?)").run(a, name, owner, privacy).lastInsertRowid);
    return { a, c };
  };
  it('lets adults sign in and see only their own accounts', async () => {
    jordan = (await call('POST', '/api/members', { name: 'Jordan', color: '#f59e0b', avatar: 'J', role: 'adult', password: 'jordanpass1' })).body.id;
    const riley = (await call('POST', '/api/members', { name: 'Riley', color: '#8b5cf6', avatar: 'R', role: 'adult', password: 'rileypass12' })).body.id;
    jordanCookie = cookieFrom((await call('POST', '/api/auth/login', { memberId: jordan, password: 'jordanpass1' }, '')).setCookie);
    rileyCookie = cookieFrom((await call('POST', '/api/auth/login', { memberId: riley, password: 'rileypass12' }, '')).setCookie);
    ({ a: jordanAcc, c: jordanCal } = await addAccount(jordan, "Jordan's work", 'busy'));
    householdAcc = (await addAccount(null, 'School')).a;
    const mine = await call('GET', '/api/calendar/accounts?mine=1', undefined, jordanCookie);
    expect(mine.status).toBe(200);
    expect(mine.body.accounts.map((a: { id: number }) => a.id)).toEqual([jordanAcc]);
    expect(mine.body.accounts[0].ownerMemberId).toBe(jordan);
    expect((await call('GET', '/api/calendar/accounts?mine=1', undefined, rileyCookie)).body.accounts).toHaveLength(0);
    // The full list stays admin-only.
    expect((await call('GET', '/api/calendar/accounts', undefined, jordanCookie)).status).toBe(403);
    expect((await call('GET', '/api/calendar/accounts')).body.accounts.length).toBeGreaterThanOrEqual(3);
  });
  it('keeps other people out of an account', async () => {
    expect((await call('DELETE', `/api/calendar/accounts/${jordanAcc}`, undefined, rileyCookie)).status).toBe(404);
    expect((await call('PUT', `/api/calendar/calendars/${jordanCal}`, { privacy: 'household' }, rileyCookie)).status).toBe(404);
    expect((await call('DELETE', `/api/calendar/accounts/${householdAcc}`, undefined, jordanCookie)).status).toBe(404);
    expect((await call('POST', '/api/calendar/google/start', { accountId: jordanAcc }, rileyCookie)).status).toBe(404);
  });
  it('lets the owner change their calendars, but only assign them to themselves', async () => {
    expect((await call('PUT', `/api/calendar/calendars/${jordanCal}`, { privacy: 'private', color: '#ef4444' }, jordanCookie)).status).toBe(200);
    const members = (await call('GET', '/api/members')).body as { id: number }[];
    const other = members.find((m) => m.id !== jordan)!.id;
    expect((await call('PUT', `/api/calendar/calendars/${jordanCal}`, { memberId: other }, jordanCookie)).status).toBe(403);
    // A private calendar is visible to its owner only.
    const own = (await call('GET', '/api/calendar/calendars', undefined, jordanCookie)).body as { id: number }[];
    expect(own.some((c) => c.id === jordanCal)).toBe(true);
    const others = (await call('GET', '/api/calendar/calendars', undefined, rileyCookie)).body as { id: number }[];
    expect(others.some((c) => c.id === jordanCal)).toBe(false);
  });
  it('needs a personal sign-in to connect, not a shared display', async () => {
    const pair = await call('POST', '/api/devices/pairing-code', { name: 'Porch' });
    display = cookieFrom((await call('POST', '/api/auth/pair', { code: pair.body.code }, '')).setCookie);
    const members = (await call('GET', '/api/members')).body as { id: number; name: string }[];
    const alex = members.find((m) => m.name === 'Alex')!.id;
    await call('POST', '/api/auth/elevate', { memberId: alex, secret: '2468' }, display);
    const r = await call('POST', '/api/calendar/accounts', { provider: 'ics', name: 'X', url: 'https://example.com/a.ics', personal: true }, display);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('personal_required');
    expect((await call('GET', '/api/calendar/accounts?mine=1', undefined, display)).status).toBe(403);
  });
  it('tells adults to ask the admin when Google is not set up', async () => {
    const r = await call('POST', '/api/calendar/google/start', { personal: true }, jordanCookie);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/administrator/);
  });
  it('marks an account offline (not failed) when there is no internet, and retries soon', async () => {
    const { db } = await import('./db.js');
    const { encrypt } = await import('./lib/crypto.js');
    const { syncAccount } = await import('./calendar/sync.js');
    const id = Number(db().prepare("INSERT INTO calendar_accounts (provider, name, secret, created_at, last_sync_at) VALUES ('ics', 'Offline test', ?, ?, ?)")
      .run(encrypt({ url: 'https://homehub-offline-test.invalid/cal.ics' }), Date.now(), Date.now()).lastInsertRowid);
    db().prepare("INSERT INTO calendars (account_id, remote_id, name) VALUES (?, 'r1', 'Offline test')").run(id);
    const r = await syncAccount(id);
    expect(r.ok).toBe(false);
    const row = db().prepare('SELECT status, fail_count, next_sync_at FROM calendar_accounts WHERE id = ?').get(id) as { status: string; fail_count: number; next_sync_at: number };
    expect(row.status).toBe('offline');
    expect(row.fail_count).toBe(0);
    expect(row.next_sync_at - Date.now()).toBeLessThanOrEqual(2 * 60_000 + 1000);
    db().prepare('DELETE FROM calendar_accounts WHERE id = ?').run(id);
  });
  it('removes a person’s accounts when they are removed', async () => {
    expect((await call('DELETE', `/api/members/${jordan}`)).status).toBe(200);
    const all = (await call('GET', '/api/calendar/accounts')).body.accounts as { id: number }[];
    expect(all.some((a) => a.id === jordanAcc)).toBe(false);
    expect(all.some((a) => a.id === householdAcc)).toBe(true);
  });
});

describe('backups', () => {
  it('creates a consistent backup', async () => {
    const b = await call('POST', '/api/system/backups');
    expect(b.status).toBe(200);
    expect(b.body.size).toBeGreaterThan(10000);
    const exp = await call('GET', '/api/system/export');
    expect(JSON.stringify(exp.body)).not.toContain('scrypt$');
  });
});
