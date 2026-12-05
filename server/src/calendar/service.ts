import crypto from 'node:crypto';
import { db, j, now } from '../db.js';
import { HttpError } from '../auth.js';
import { publish } from '../lib/bus.js';
import { householdTz } from '../lib/dates.js';
import { msToDate, utcToZonedDate, utcToZonedTime, zonedToUtc, dateToMs } from '../lib/tz.js';
import { ProviderError, type EventInput } from './types.js';
import { accountSecret, getAccount, getCalendar, saveSecret, type CalendarRow, type EventRow } from './store.js';
import { syncAccount } from './sync.js';
import { createCalDav, deleteCalDav, updateCalDav, type CalDavSecret } from './providers/caldav.js';
import { createGoogle, deleteGoogle, updateGoogle, type GoogleSecret } from './providers/google.js';
import { createMs, deleteMs, updateMs, type MsSecret } from './providers/microsoft.js';

export type Scope = 'this' | 'series';

function writableCalendar(id: number): { cal: CalendarRow; provider: string; accountId: number } {
  const cal = getCalendar(id);
  if (!cal || !cal.enabled) throw new HttpError(404, 'Calendar not found');
  const acc = getAccount(cal.account_id)!;
  if (cal.read_only || cal.kind !== 'normal' || acc.provider === 'ics') throw new HttpError(400, 'This calendar is read-only');
  if (acc.status === 'reauth') throw new HttpError(400, 'Reconnect this calendar account before editing');
  return { cal, provider: acc.provider, accountId: acc.id };
}

function wrap(e: unknown): never {
  if (e instanceof ProviderError) throw new HttpError(502, e.message, 'provider');
  throw e;
}

/** Parse an event key: "<rowId>" or "<rowId>:<YYYY-MM-DD>" for an occurrence of a local series. */
function loadKey(key: string): { row: EventRow; occDate: string | null } {
  const m = key.match(/^(\d+)(?::(\d{4}-\d{2}-\d{2}))?$/);
  if (!m) throw new HttpError(400, 'This event cannot be changed');
  const row = db().prepare('SELECT * FROM events WHERE id = ?').get(Number(m[1])) as EventRow | undefined;
  if (!row) throw new HttpError(404, 'Event not found (it may have been deleted elsewhere)');
  return { row, occDate: m[2] ?? null };
}

const sync = (accountId: number) => syncAccount(accountId, { force: false }).catch(() => undefined);

export async function createEvent(calendarId: number, input: EventInput, memberIds: number[]) {
  const { cal, provider, accountId } = writableCalendar(calendarId);
  let uid: string;
  try {
    switch (provider) {
      case 'local': {
        uid = crypto.randomUUID();
        const r = db().prepare(`INSERT INTO events (calendar_id, uid, title, description, location, start_at, end_at, all_day, rrule, recurring,
          member_ids, reminder_min, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(cal.id, uid, input.title, input.description,
          input.location, input.start, input.end, input.allDay ? 1 : 0, input.recurrence ? JSON.stringify(input.recurrence) : null,
          input.recurrence ? 1 : 0, JSON.stringify(memberIds), input.reminderMin, now());
        publish('events');
        return { id: String(r.lastInsertRowid) };
      }
      case 'caldav': case 'icloud':
        uid = await createCalDav(accountSecret<CalDavSecret>(getAccount(accountId)!)!, cal.remote_id, input); break;
      case 'google':
        uid = await createGoogle(accountSecret<GoogleSecret>(getAccount(accountId)!)!, saveSecret(accountId), cal.remote_id, input, householdTz()); break;
      case 'microsoft':
        uid = await createMs(accountSecret<MsSecret>(getAccount(accountId)!)!, saveSecret(accountId), cal.remote_id, input, householdTz()); break;
      default: throw new HttpError(400, 'Unsupported calendar');
    }
  } catch (e) { wrap(e); }
  // Mark the calendar changed so the next sync re-reads it, then pull the provider's view immediately.
  db().prepare("UPDATE calendars SET sync_state = '{}' WHERE id = ?").run(cal.id);
  await sync(accountId);
  if (memberIds.length) {
    db().prepare('UPDATE events SET member_ids = ? WHERE calendar_id = ? AND (uid = ? OR master_ref = ?)').run(JSON.stringify(memberIds), cal.id, uid!, uid!);
    publish('events');
  }
  return { ok: true };
}

export async function updateEvent(key: string, input: EventInput, scope: Scope, memberIds?: number[]) {
  const { row, occDate } = loadKey(key);
  const { cal, provider, accountId } = writableCalendar(row.calendar_id);
  const tz = householdTz();
  try {
    if (provider === 'local') {
      const members = JSON.stringify(memberIds ?? j(row.member_ids, []));
      if (row.rrule && scope === 'this' && occDate) {
        // Detach this occurrence: exclude it from the series and store it as its own event.
        const ex = j<string[]>(row.exdates, []);
        db().transaction(() => {
          db().prepare('UPDATE events SET exdates = ? WHERE id = ?').run(JSON.stringify([...new Set([...ex, occDate])]), row.id);
          db().prepare(`INSERT INTO events (calendar_id, uid, instance_key, master_ref, title, description, location, start_at, end_at, all_day,
            recurring, member_ids, reminder_min, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
            .run(cal.id, row.uid, occDate, String(row.id), input.title, input.description, input.location, input.start, input.end,
              input.allDay ? 1 : 0, members, input.reminderMin, now());
        })();
      } else if (row.rrule) {
        // Whole series: keep the series' first date, apply the new time of day and duration.
        const firstDate = row.all_day ? msToDate(row.start_at) : utcToZonedDate(row.start_at, tz);
        const dur = input.end - input.start;
        const start = input.allDay ? dateToMs(firstDate) : zonedToUtc(firstDate, utcToZonedTime(input.start, tz), tz);
        db().prepare(`UPDATE events SET title = ?, description = ?, location = ?, start_at = ?, end_at = ?, all_day = ?, rrule = ?, recurring = ?,
          member_ids = ?, reminder_min = ?, updated_at = ? WHERE id = ?`).run(input.title, input.description, input.location, start, start + dur,
          input.allDay ? 1 : 0, input.recurrence ? JSON.stringify(input.recurrence) : null, input.recurrence ? 1 : 0, members, input.reminderMin, now(), row.id);
      } else {
        db().prepare(`UPDATE events SET title = ?, description = ?, location = ?, start_at = ?, end_at = ?, all_day = ?, rrule = ?, recurring = ?,
          member_ids = ?, reminder_min = ?, updated_at = ? WHERE id = ?`).run(input.title, input.description, input.location, input.start, input.end,
          input.allDay ? 1 : 0, input.recurrence && !row.master_ref ? JSON.stringify(input.recurrence) : null, input.recurrence || row.master_ref ? 1 : 0,
          members, input.reminderMin, now(), row.id);
      }
      publish('events');
      return { ok: true };
    }
    const series = scope === 'series' && !!row.master_ref;
    const target = series ? row.master_ref! : row.uid;
    const acc = getAccount(accountId)!;
    switch (provider) {
      case 'caldav': case 'icloud':
        if (row.recurring) throw new HttpError(400, 'Recurring events from this calendar can only be changed in their original app');
        await updateCalDav(accountSecret<CalDavSecret>(acc)!, cal.remote_id, row.href!, input); break;
      case 'google':
        await updateGoogle(accountSecret<GoogleSecret>(acc)!, saveSecret(accountId), cal.remote_id, target, input, tz, series); break;
      case 'microsoft':
        await updateMs(accountSecret<MsSecret>(acc)!, saveSecret(accountId), target, input, tz, series); break;
    }
  } catch (e) { wrap(e); }
  if (memberIds) setMembers(key, memberIds, scope);
  db().prepare("UPDATE calendars SET sync_state = '{}' WHERE id = ?").run(cal.id);
  await sync(accountId);
  return { ok: true };
}

export async function deleteEvent(key: string, scope: Scope) {
  const { row, occDate } = loadKey(key);
  const { cal, provider, accountId } = writableCalendar(row.calendar_id);
  try {
    if (provider === 'local') {
      if (row.rrule && scope === 'this' && occDate) {
        const ex = j<string[]>(row.exdates, []);
        db().prepare('UPDATE events SET exdates = ? WHERE id = ?').run(JSON.stringify([...new Set([...ex, occDate])]), row.id);
      } else if (row.rrule || (scope === 'series' && row.master_ref)) {
        const masterId = row.rrule ? row.id : Number(row.master_ref);
        db().prepare('DELETE FROM events WHERE id = ? OR (calendar_id = ? AND master_ref = ?)').run(masterId, cal.id, String(masterId));
      } else {
        db().prepare('DELETE FROM events WHERE id = ?').run(row.id);
      }
      publish('events');
      return { ok: true };
    }
    const acc = getAccount(accountId)!;
    const series = scope === 'series' && !!row.master_ref;
    switch (provider) {
      case 'caldav': case 'icloud':
        if (row.recurring) throw new HttpError(400, 'Recurring events from this calendar can only be deleted in their original app');
        await deleteCalDav(accountSecret<CalDavSecret>(acc)!, row.href!, row.etag); break;
      case 'google':
        await deleteGoogle(accountSecret<GoogleSecret>(acc)!, saveSecret(accountId), cal.remote_id, series ? row.master_ref! : row.uid); break;
      case 'microsoft':
        await deleteMs(accountSecret<MsSecret>(acc)!, saveSecret(accountId), series ? row.master_ref! : row.uid); break;
    }
  } catch (e) { wrap(e); }
  if (scope === 'series' && row.master_ref) db().prepare('DELETE FROM events WHERE calendar_id = ? AND master_ref = ?').run(cal.id, row.master_ref);
  else db().prepare('DELETE FROM events WHERE id = ?').run(row.id);
  publish('events');
  db().prepare("UPDATE calendars SET sync_state = '{}' WHERE id = ?").run(cal.id);
  void sync(accountId);
  return { ok: true };
}

/** Family-member assignment is HomeHub metadata, so it works even on read-only calendars. */
export function setMembers(key: string, memberIds: number[], scope: Scope = 'series') {
  const { row } = loadKey(key);
  const v = JSON.stringify(memberIds);
  if (scope === 'series' && row.master_ref) {
    db().prepare('UPDATE events SET member_ids = ? WHERE calendar_id = ? AND (master_ref = ? OR uid = ?)').run(v, row.calendar_id, row.master_ref, row.master_ref);
  } else {
    db().prepare('UPDATE events SET member_ids = ? WHERE id = ?').run(v, row.id);
  }
  publish('events');
}
