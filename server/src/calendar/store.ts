import { db, j } from '../db.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import type { NormEvent, SyncWindow } from './types.js';

export type Provider = 'local' | 'ics' | 'caldav' | 'icloud' | 'google' | 'microsoft';

export interface AccountRow {
  id: number; provider: Provider; name: string; secret: string | null; status: string; last_sync_at: number | null;
  last_error: string | null; next_sync_at: number | null; fail_count: number; sync_interval_min: number; created_at: number;
  /** Set for a person's own account: its calendars belong to them and only they (or an admin) can manage it. */
  owner_member_id: number | null; default_privacy: 'household' | 'busy' | 'private';
}
export interface CalendarRow {
  id: number; account_id: number; remote_id: string; name: string; color: string; member_id: number | null; enabled: number;
  read_only: number; privacy: 'household' | 'busy' | 'private'; allowed_members: string; hidden_devices: string; kind: string; sync_state: string;
}
export interface EventRow {
  id: number; calendar_id: number; uid: string; instance_key: string; master_ref: string | null; title: string; description: string | null;
  location: string | null; start_at: number; end_at: number; all_day: number; rrule: string | null; exdates: string; recurring: number;
  member_ids: string; reminder_min: number | null; etag: string | null; href: string | null; updated_at: number;
}

export const getAccount = (id: number) => db().prepare('SELECT * FROM calendar_accounts WHERE id = ?').get(id) as AccountRow | undefined;
export const getCalendar = (id: number) => db().prepare('SELECT * FROM calendars WHERE id = ?').get(id) as CalendarRow | undefined;
export const accountSecret = <T>(a: AccountRow) => decrypt<T>(a.secret);
export const saveSecret = (accountId: number) => (s: unknown) =>
  db().prepare('UPDATE calendar_accounts SET secret = ? WHERE id = ?').run(encrypt(s), accountId);

export const syncWindow = (): SyncWindow => ({ start: Date.now() - 90 * 86400_000, end: Date.now() + 400 * 86400_000 });

/**
 * Store a provider snapshot for one calendar inside the sync window. Upserts keep HomeHub-only
 * metadata (family member assignment) and the stable row id; anything not returned is deleted.
 */
export function storeEvents(calendarId: number, events: NormEvent[], win: SyncWindow) {
  const stamp = Date.now();
  const seen = new Map<string, NormEvent>();
  for (const e of events) seen.set(`${e.uid}\u0000${e.instanceKey}`, e);
  const up = db().prepare(`INSERT INTO events (calendar_id, uid, instance_key, master_ref, title, description, location, start_at, end_at, all_day,
      recurring, reminder_min, etag, href, updated_at)
    VALUES (@cal, @uid, @ik, @master, @title, @desc, @loc, @start, @end, @allDay, @rec, @rem, @etag, @href, @stamp)
    ON CONFLICT (calendar_id, uid, instance_key) DO UPDATE SET master_ref = excluded.master_ref, title = excluded.title,
      description = excluded.description, location = excluded.location, start_at = excluded.start_at, end_at = excluded.end_at,
      all_day = excluded.all_day, recurring = excluded.recurring, reminder_min = excluded.reminder_min, etag = excluded.etag,
      href = excluded.href, updated_at = excluded.updated_at`);
  let changed = 0;
  db().transaction(() => {
    for (const e of seen.values()) {
      up.run({ cal: calendarId, uid: e.uid, ik: e.instanceKey, master: e.masterRef, title: e.title.slice(0, 500), desc: e.description?.slice(0, 8000) ?? null,
        loc: e.location?.slice(0, 500) ?? null, start: e.start, end: e.end, allDay: e.allDay ? 1 : 0, rec: e.recurring ? 1 : 0,
        rem: e.reminderMin, etag: e.etag, href: e.href, stamp });
    }
    // Inherit member assignments for new occurrences of an already-assigned series.
    db().prepare(`UPDATE events SET member_ids = (SELECT e2.member_ids FROM events e2 WHERE e2.calendar_id = events.calendar_id
        AND e2.master_ref = events.master_ref AND e2.member_ids != '[]' LIMIT 1)
      WHERE calendar_id = ? AND master_ref IS NOT NULL AND member_ids = '[]' AND updated_at = ?
        AND EXISTS (SELECT 1 FROM events e3 WHERE e3.calendar_id = events.calendar_id AND e3.master_ref = events.master_ref AND e3.member_ids != '[]')`)
      .run(calendarId, stamp);
    changed = db().prepare('DELETE FROM events WHERE calendar_id = ? AND updated_at < ? AND end_at >= ? AND start_at <= ?')
      .run(calendarId, stamp, win.start, win.end).changes;
  })();
  return { upserted: seen.size, deleted: changed };
}

export const calState = (c: CalendarRow) => j<Record<string, string | undefined>>(c.sync_state, {});
export const setCalState = (id: number, s: unknown) => db().prepare('UPDATE calendars SET sync_state = ? WHERE id = ?').run(JSON.stringify(s), id);
