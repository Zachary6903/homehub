import type { FastifyBaseLogger } from 'fastify';
import { db, now } from '../db.js';
import { publish } from '../lib/bus.js';
import { ProviderError, type NormEvent, type RemoteCalendar } from './types.js';
import { accountSecret, calState, getAccount, saveSecret, setCalState, storeEvents, syncWindow, type AccountRow, type CalendarRow } from './store.js';
import { syncIcs, type IcsSecret } from './providers/ics.js';
import { listCalDav, syncCalDav, type CalDavSecret } from './providers/caldav.js';
import { listGoogle, syncGoogle, type GoogleSecret } from './providers/google.js';
import { listMs, syncMs, type MsSecret } from './providers/microsoft.js';
import { isNoInternet } from '../lib/offline.js';

const OFFLINE_RETRY_MS = 2 * 60_000;

const running = new Set<number>();

export async function listRemoteCalendars(a: AccountRow): Promise<RemoteCalendar[]> {
  switch (a.provider) {
    case 'ics': return [{ remoteId: 'feed', name: a.name, readOnly: true }];
    case 'caldav': case 'icloud': return listCalDav(accountSecret<CalDavSecret>(a)!);
    case 'google': return listGoogle(accountSecret<GoogleSecret>(a)!, saveSecret(a.id));
    case 'microsoft': return listMs(accountSecret<MsSecret>(a)!, saveSecret(a.id));
    default: return [];
  }
}

const palette = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

/** Bring the account's calendar list in line with the provider, keeping local display settings. */
export async function refreshCalendarList(a: AccountRow, enableNew = true) {
  const remote = await listRemoteCalendars(a);
  const existing = db().prepare('SELECT * FROM calendars WHERE account_id = ?').all(a.id) as CalendarRow[];
  // Calendars found in a person's own account belong to them and start with the privacy they chose when connecting.
  const ins = db().prepare('INSERT INTO calendars (account_id, remote_id, name, color, enabled, read_only, member_id, privacy) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  db().transaction(() => {
    remote.forEach((r, i) => {
      const cur = existing.find((e) => e.remote_id === r.remoteId);
      if (!cur) ins.run(a.id, r.remoteId, r.name, r.color && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : palette[i % palette.length], enableNew ? 1 : 0, r.readOnly ? 1 : 0,
        a.owner_member_id ?? null, a.default_privacy ?? 'household');
      else if (r.readOnly && !cur.read_only) db().prepare('UPDATE calendars SET read_only = 1 WHERE id = ?').run(cur.id);
    });
    for (const e of existing) if (!remote.some((r) => r.remoteId === e.remote_id)) db().prepare('DELETE FROM calendars WHERE id = ?').run(e.id);
  })();
}

async function syncCalendar(a: AccountRow, c: CalendarRow, force: boolean) {
  const win = syncWindow();
  const state = calState(c);
  let events: NormEvent[] | null = null;
  let newState: unknown = state;
  switch (a.provider) {
    case 'ics': {
      const r = await syncIcs(accountSecret<IcsSecret>(a)!, force ? {} : state, win);
      events = r.events; newState = r.state; break;
    }
    case 'caldav': case 'icloud': {
      const r = await syncCalDav(accountSecret<CalDavSecret>(a)!, c.remote_id, force ? {} : state, win, force);
      events = r.events; newState = r.state; break;
    }
    case 'google': events = await syncGoogle(accountSecret<GoogleSecret>(a)!, saveSecret(a.id), c.remote_id, win); break;
    case 'microsoft': events = await syncMs(accountSecret<MsSecret>(a)!, saveSecret(a.id), c.remote_id, win); break;
    default: return;
  }
  if (events) storeEvents(c.id, events, win);
  setCalState(c.id, newState);
}

export async function syncAccount(accountId: number, opts: { force?: boolean; log?: FastifyBaseLogger } = {}): Promise<{ ok: boolean; error?: string }> {
  if (running.has(accountId)) return { ok: true };
  const a = getAccount(accountId);
  if (!a || a.provider === 'local') return { ok: true };
  running.add(accountId);
  try {
    if (opts.force || !a.last_sync_at || (a.last_sync_at < now() - 6 * 3600_000)) await refreshCalendarList(a, false);
    const cals = db().prepare('SELECT * FROM calendars WHERE account_id = ? AND enabled = 1').all(accountId) as CalendarRow[];
    for (const c of cals) await syncCalendar(getAccount(accountId)!, c, !!opts.force);
    db().prepare("UPDATE calendar_accounts SET status = 'ok', last_error = NULL, last_sync_at = ?, fail_count = 0, next_sync_at = ? WHERE id = ?")
      .run(now(), now() + a.sync_interval_min * 60_000, accountId);
    return { ok: true };
  } catch (e) {
    if (isNoInternet(e)) {
      // No internet: keep the saved events, don't count it as a failure, and check again soon so it catches up
      // within a couple of minutes of the connection coming back.
      db().prepare("UPDATE calendar_accounts SET status = 'offline', last_error = 'No internet connection', next_sync_at = ? WHERE id = ?")
        .run(now() + OFFLINE_RETRY_MS, accountId);
      return { ok: false, error: 'No internet connection' };
    }
    const err = e instanceof ProviderError ? e : new ProviderError((e as Error).message ?? 'Unknown error');
    const fails = a.fail_count + 1;
    const backoff = err.retryAfterMs ?? Math.min(60, 2 ** Math.min(fails, 6)) * 60_000;
    db().prepare('UPDATE calendar_accounts SET status = ?, last_error = ?, fail_count = ?, next_sync_at = ? WHERE id = ?')
      .run(err.kind === 'auth' ? 'reauth' : 'error', err.message.slice(0, 500), fails, now() + (err.kind === 'auth' ? 6 * 3600_000 : backoff), accountId);
    opts.log?.warn({ account: a.name, provider: a.provider, err: err.message }, 'calendar sync failed');
    return { ok: false, error: err.message };
  } finally {
    running.delete(accountId);
    publish('events', 'calendars');
  }
}

/** Called every minute by the scheduler. */
export async function syncDueAccounts(log: FastifyBaseLogger) {
  const due = db().prepare("SELECT id FROM calendar_accounts WHERE provider != 'local' AND (next_sync_at IS NULL OR next_sync_at <= ?)").pluck().all(now()) as number[];
  for (const id of due) await syncAccount(id, { log });
}

export const isSyncing = (id: number) => running.has(id);
