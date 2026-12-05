import { describe, expect, it } from 'vitest';
import { buildIcs, parseIcs, patchIcs } from './ics.js';

const win = { start: Date.UTC(2026, 0, 1), end: Date.UTC(2026, 2, 31) };

const sample = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:test
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:STANDARD
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:weekly-1
DTSTART;TZID=America/New_York:20260302T090000
DTEND;TZID=America/New_York:20260302T100000
RRULE:FREQ=WEEKLY;COUNT=4
EXDATE;TZID=America/New_York:20260316T090000
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
UID:weekly-1
RECURRENCE-ID;TZID=America/New_York:20260309T090000
DTSTART;TZID=America/New_York:20260309T110000
DTEND;TZID=America/New_York:20260309T120000
SUMMARY:Standup (moved)
END:VEVENT
BEGIN:VEVENT
UID:allday-1
DTSTART;VALUE=DATE:20260214
DTEND;VALUE=DATE:20260216
SUMMARY:Weekend trip
END:VEVENT
BEGIN:VEVENT
UID:old
DTSTART:20200101T100000Z
DTEND:20200101T110000Z
SUMMARY:Old
END:VEVENT
END:VCALENDAR`;

describe('ICS parsing', () => {
  const events = parseIcs(sample, win);
  it('expands recurrence with EXDATE and overrides', () => {
    const standups = events.filter((e) => e.uid === 'weekly-1');
    expect(standups).toHaveLength(3); // 4 occurrences minus 1 EXDATE
    const moved = standups.find((e) => e.title === 'Standup (moved)')!;
    expect(new Date(moved.start).toISOString()).toBe('2026-03-09T15:00:00.000Z'); // 11:00 EDT
    // First occurrence is before DST (EST, UTC-5)
    expect(new Date(standups[0].start).toISOString()).toBe('2026-03-02T14:00:00.000Z');
    expect(new Set(standups.map((s) => s.instanceKey)).size).toBe(3);
  });
  it('keeps all-day multi-day events as dates', () => {
    const trip = events.find((e) => e.uid === 'allday-1')!;
    expect(trip.allDay).toBe(true);
    expect(trip.start).toBe(Date.UTC(2026, 1, 14));
    expect(trip.end).toBe(Date.UTC(2026, 1, 16));
  });
  it('drops events outside the window', () => {
    expect(events.find((e) => e.uid === 'old')).toBeUndefined();
  });
  it('builds and patches ICS round-trip', () => {
    const { uid, ics } = buildIcs({ title: 'Dentist, Dr. A', description: 'Line1\nLine2', location: null, allDay: false,
      start: Date.UTC(2026, 0, 10, 15), end: Date.UTC(2026, 0, 10, 16), recurrence: null, reminderMin: 30 });
    const parsed = parseIcs(ics, win);
    expect(parsed[0].uid).toBe(uid);
    expect(parsed[0].title).toBe('Dentist, Dr. A');
    expect(parsed[0].reminderMin).toBe(30);
    const patched = patchIcs(ics, { title: 'Dentist', description: null, location: 'Main St', allDay: true,
      start: Date.UTC(2026, 0, 11), end: Date.UTC(2026, 0, 12), recurrence: null, reminderMin: null });
    const p2 = parseIcs(patched, win)[0];
    expect(p2.allDay).toBe(true);
    expect(p2.location).toBe('Main St');
  });
});
