import type { AuthCtx } from '../auth.js';
import { db, j } from '../db.js';
import { occursOn, addDays, householdTz } from '../lib/dates.js';
import { dateToMs, msToDate, utcToZonedDate, utcToZonedTime, zonedToUtc } from '../lib/tz.js';
import type { SimpleRecurrence } from './types.js';
import type { CalendarRow, EventRow, Provider } from './store.js';

export interface EventOut {
  id: string; calendarId: number; title: string; description: string | null; location: string | null;
  start: number; end: number; allDay: boolean; recurring: boolean; seriesKey: string | null; memberIds: number[];
  reminderMin: number | null; editable: boolean; busy: boolean; recurrence: SimpleRecurrence | null;
}

export interface VisibleCalendar extends CalendarRow { provider: Provider; account_name: string; masked: boolean }

/** Calendars this session may see, with privacy applied (private → owner/allowed only; busy → masked for others). */
export function visibleCalendars(auth: AuthCtx): VisibleCalendar[] {
  const rows = db().prepare(`SELECT c.*, a.provider, a.name AS account_name FROM calendars c JOIN calendar_accounts a ON a.id = c.account_id
    WHERE c.enabled = 1 ORDER BY a.id, c.id`).all() as (CalendarRow & { provider: Provider; account_name: string })[];
  const out: VisibleCalendar[] = [];
  for (const c of rows) {
    if (auth.deviceId && j<number[]>(c.hidden_devices, []).includes(auth.deviceId)) continue;
    const allowed = j<number[]>(c.allowed_members, []);
    const isOwner = auth.memberId != null && (c.member_id === auth.memberId || allowed.includes(auth.memberId));
    if (c.privacy === 'private' && !isOwner) continue;
    out.push({ ...c, masked: c.privacy === 'busy' && !isOwner });
  }
  return out;
}

function editable(c: VisibleCalendar, e: { recurring: boolean }) {
  if (c.read_only || c.masked || c.kind !== 'normal') return false;
  if (c.provider === 'ics') return false;
  if ((c.provider === 'caldav' || c.provider === 'icloud') && e.recurring) return false;
  return true;
}

export function eventsInRange(auth: AuthCtx, from: number, to: number, opts: { q?: string; calendarIds?: number[] } = {}): EventOut[] {
  let cals = visibleCalendars(auth);
  if (opts.calendarIds?.length) cals = cals.filter((c) => opts.calendarIds!.includes(c.id));
  const byId = new Map(cals.map((c) => [c.id, c]));
  const out: EventOut[] = [];
  const tz = householdTz();
  const qFrom = from - 86400_000; const qTo = to + 86400_000; // all-day events are stored at UTC midnight

  const ids = cals.filter((c) => c.kind === 'normal').map((c) => c.id);
  if (ids.length) {
    const rows = db().prepare(`SELECT * FROM events WHERE calendar_id IN (${ids.map(() => '?').join(',')})
      AND start_at < ? AND (rrule IS NOT NULL OR end_at > ?) ORDER BY start_at LIMIT 5000`).all(...ids, qTo, qFrom) as EventRow[];
    for (const r of rows) {
      const c = byId.get(r.calendar_id)!;
      const base = {
        calendarId: r.calendar_id, title: r.title, description: r.description, location: r.location, allDay: !!r.all_day,
        memberIds: j<number[]>(r.member_ids, []), reminderMin: r.reminder_min,
      };
      if (!r.rrule) {
        out.push({ ...base, id: String(r.id), start: r.start_at, end: r.end_at, recurring: !!r.recurring,
          seriesKey: r.master_ref, editable: editable(c, { recurring: !!r.recurring }), busy: false, recurrence: null });
        continue;
      }
      // Local recurring series: expand on the fly in the household time zone.
      const rec = j<SimpleRecurrence>(r.rrule, { freq: 'weekly' });
      const ex = new Set(j<string[]>(r.exdates, []));
      const dur = r.end_at - r.start_at;
      const startDate = r.all_day ? msToDate(r.start_at) : utcToZonedDate(r.start_at, tz);
      const startTime = r.all_day ? '00:00' : utcToZonedTime(r.start_at, tz);
      const lastDate = r.all_day ? msToDate(qTo) : utcToZonedDate(qTo, tz);
      const firstDate = r.all_day ? msToDate(qFrom - dur) : utcToZonedDate(qFrom - dur, tz);
      let n = 0;
      for (let d = startDate, i = 0; d <= lastDate && i < 40000; d = addDays(d, 1), i++) {
        if (rec.until && d > rec.until) break;
        if (!occursOn({ freq: rec.freq, interval: rec.interval, byweekday: rec.byweekday }, startDate, d)) continue;
        n++;
        if (rec.count && n > rec.count) break;
        if (d < firstDate || ex.has(d)) continue;
        const s = r.all_day ? dateToMs(d) : zonedToUtc(d, startTime, tz);
        out.push({ ...base, id: `${r.id}:${d}`, start: s, end: s + dur, recurring: true, seriesKey: String(r.id),
          editable: editable(c, { recurring: false }), busy: false, recurrence: rec });
      }
    }
  }

  // Automatic birthdays calendar from family profiles.
  const bday = cals.find((c) => c.kind === 'birthdays');
  if (bday) {
    const members = db().prepare('SELECT id, name, birthday FROM members WHERE archived = 0 AND birthday IS NOT NULL').all() as { id: number; name: string; birthday: string }[];
    const fromY = new Date(qFrom).getUTCFullYear(); const toY = new Date(qTo).getUTCFullYear();
    for (const m of members) {
      for (let y = fromY; y <= toY; y++) {
        const d = `${y}${m.birthday.slice(4)}`;
        const valid = occursOn({ freq: 'yearly' }, m.birthday, d) ? d : (m.birthday.slice(5) === '02-29' ? `${y}-02-28` : null);
        if (!valid || valid < m.birthday) continue;
        const s = dateToMs(valid);
        if (s >= qTo || s + 86400_000 <= qFrom) continue;
        const age = y - Number(m.birthday.slice(0, 4));
        out.push({ id: `bday:${m.id}:${y}`, calendarId: bday.id, title: `🎂 ${m.name}'s birthday${age > 0 && age < 120 ? ` (${age})` : ''}`,
          description: null, location: null, start: s, end: s + 86400_000, allDay: true, recurring: true, seriesKey: null,
          memberIds: [m.id], reminderMin: null, editable: false, busy: false, recurrence: null });
      }
    }
  }

  const fromD = utcToZonedDate(from, tz); const toD = utcToZonedDate(to - 1, tz);
  let result = out.filter((e) => e.allDay ? (msToDate(e.end) > fromD && msToDate(e.start) <= toD) : (e.end > from && e.start < to));
  // Busy/free masking happens server-side so private details never reach shared screens.
  result = result.map((e) => byId.get(e.calendarId)?.masked
    ? { ...e, title: 'Busy', description: null, location: null, editable: false, busy: true } : e);
  if (opts.q) {
    const q = opts.q.toLowerCase();
    result = result.filter((e) => e.title.toLowerCase().includes(q) || e.location?.toLowerCase().includes(q) || e.description?.toLowerCase().includes(q));
  }
  return result.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
}
