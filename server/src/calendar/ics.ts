import ICAL from 'ical.js';
import crypto from 'node:crypto';
import type { EventInput, NormEvent, SyncWindow } from './types.js';
import { toRRule } from './types.js';
import { dateToMs, msToDate } from '../lib/tz.js';

const MAX_OCCURRENCES = 3000;

function timeToMs(t: ICAL.Time): number {
  if (t.isDate) return Date.UTC(t.year, t.month - 1, t.day);
  return t.toJSDate().getTime();
}

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s || null;
}

function reminderOf(vevent: ICAL.Component): number | null {
  const alarm = vevent.getFirstSubcomponent('valarm');
  const trig = alarm?.getFirstPropertyValue('trigger');
  if (trig && trig instanceof ICAL.Duration) return Math.abs(Math.round(trig.toSeconds() / 60));
  return null;
}

/** Parse iCalendar text and expand recurring events into occurrences inside the window. */
export function parseIcs(text: string, win: SyncWindow, href: string | null = null, etag: string | null = null): NormEvent[] {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const vtz of comp.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(vtz); } catch { /* duplicate or malformed tz */ }
  }
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const v of comp.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(v);
    if (!ev.uid) continue;
    if (String(v.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED' && !ev.isRecurrenceException()) continue;
    if (ev.isRecurrenceException()) exceptions.push(ev); else masters.set(ev.uid, ev);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex);
  }

  const out: NormEvent[] = [];
  for (const ev of masters.values()) {
    if (!ev.startDate) continue;
    const base = {
      uid: ev.uid, href, etag,
      reminderMin: reminderOf(ev.component),
    };
    if (!ev.isRecurring()) {
      const start = timeToMs(ev.startDate);
      const end = ev.endDate ? timeToMs(ev.endDate) : start + (ev.startDate.isDate ? 86400_000 : 3600_000);
      if (end < win.start || start > win.end) continue;
      out.push({ ...base, instanceKey: '', masterRef: null, title: str(ev.summary) ?? '(No title)', description: str(ev.description),
        location: str(ev.location), start, end: Math.max(end, start), allDay: ev.startDate.isDate, recurring: false });
      continue;
    }
    const it = ev.iterator();
    let next: ICAL.Time | null;
    let n = 0;
    while ((next = it.next()) && n++ < MAX_OCCURRENCES * 4) {
      const occStart = timeToMs(next);
      if (occStart > win.end) break;
      const d = ev.getOccurrenceDetails(next);
      const start = timeToMs(d.startDate);
      const end = timeToMs(d.endDate);
      if (end < win.start) continue;
      if (String(d.item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') continue;
      out.push({ ...base, instanceKey: d.recurrenceId.toString(), masterRef: ev.uid, title: str(d.item.summary) ?? '(No title)',
        description: str(d.item.description), location: str(d.item.location), start, end: Math.max(end, start),
        allDay: d.startDate.isDate, recurring: true });
      if (out.length > 20000) break;
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utcStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateStamp = (ms: number) => msToDate(ms).replace(/-/g, '');

/** Build a new VCALENDAR for a CalDAV create. */
export function buildIcs(input: EventInput, uid: string = crypto.randomUUID()): { uid: string; ics: string } {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HomeHub//HomeHub Calendar//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${uid}`, `DTSTAMP:${utcStamp(Date.now())}`];
  if (input.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${dateStamp(input.start)}`, `DTEND;VALUE=DATE:${dateStamp(input.end)}`);
  } else {
    lines.push(`DTSTART:${utcStamp(input.start)}`, `DTEND:${utcStamp(input.end)}`);
  }
  lines.push(`SUMMARY:${esc(input.title)}`);
  if (input.description) lines.push(`DESCRIPTION:${esc(input.description)}`);
  if (input.location) lines.push(`LOCATION:${esc(input.location)}`);
  if (input.recurrence) lines.push(`RRULE:${toRRule(input.recurrence)}`);
  if (input.reminderMin != null) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(input.title)}`, `TRIGGER:-PT${input.reminderMin}M`, 'END:VALARM');
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return { uid, ics: lines.join('\r\n') + '\r\n' };
}

/** Update an existing (non-recurring) VEVENT in place, preserving attendees and other properties. */
export function patchIcs(existing: string, input: EventInput): string {
  const comp = new ICAL.Component(ICAL.parse(existing));
  const v = comp.getFirstSubcomponent('vevent');
  if (!v) throw new Error('No event found in calendar object');
  const setTime = (name: string, ms: number) => {
    v.removeAllProperties(name);
    const t = input.allDay ? ICAL.Time.fromDateString(msToDate(ms)) : ICAL.Time.fromJSDate(new Date(ms), true);
    v.addPropertyWithValue(name, t);
  };
  setTime('dtstart', input.start);
  setTime('dtend', input.end);
  v.removeAllProperties('duration');
  v.updatePropertyWithValue('summary', input.title);
  if (input.description) v.updatePropertyWithValue('description', input.description); else v.removeAllProperties('description');
  if (input.location) v.updatePropertyWithValue('location', input.location); else v.removeAllProperties('location');
  v.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
  const seq = Number(v.getFirstPropertyValue('sequence') ?? 0);
  v.updatePropertyWithValue('sequence', seq + 1);
  return comp.toString();
}

export { dateToMs };
