import type { Recurrence } from './validate.js';
import { getSetting } from '../db.js';
import { config } from '../config.js';

/** Calendar-date helpers working on 'YYYY-MM-DD' strings (no time zone drift). */
export function householdTz(): string {
  return getSetting<string>('timezone', config.tz);
}

export function todayStr(tz = householdTz(), at = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  return p; // en-CA formats as YYYY-MM-DD
}

const toUTC = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (t: number) => new Date(t).toISOString().slice(0, 10);

export const addDays = (s: string, n: number) => fromUTC(toUTC(s) + n * 86400_000);
export const diffDays = (a: string, b: string) => Math.round((toUTC(a) - toUTC(b)) / 86400_000);
export const dow = (s: string) => new Date(toUTC(s)).getUTCDay();
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function occursOn(rec: Recurrence, start: string, date: string): boolean {
  const diff = diffDays(date, start);
  if (diff < 0) return false;
  const interval = rec.interval ?? 1;
  const [sy, sm, sd] = start.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  switch (rec.freq) {
    case 'daily':
      return diff % interval === 0;
    case 'weekly': {
      const days = rec.byweekday?.length ? rec.byweekday : [dow(start)];
      if (!days.includes(dow(date))) return false;
      // Compare weeks starting Sunday
      const weekA = Math.floor((toUTC(date) / 86400_000 + 4) / 7);
      const weekB = Math.floor((toUTC(start) / 86400_000 + 4) / 7);
      return (weekA - weekB) % interval === 0;
    }
    case 'monthly': {
      const months = (y - sy) * 12 + (m - sm);
      if (months % interval !== 0) return false;
      const want = Math.min(rec.bymonthday ?? sd, daysInMonth(y, m));
      return d === want;
    }
    case 'yearly': {
      if ((y - sy) % interval !== 0) return false;
      const want = Math.min(sd, daysInMonth(y, sm));
      return m === sm && d === want;
    }
  }
}

/** Next date strictly after `after` on which the recurrence occurs. */
export function nextOccurrence(rec: Recurrence, start: string, after: string): string | null {
  let d = diffDays(after, start) < 0 ? addDays(start, -1) : after;
  for (let i = 0; i < 3700; i++) {
    d = addDays(d, 1);
    if (occursOn(rec, start, d)) return d;
  }
  return null;
}

export function describeRecurrence(rec: Recurrence): string {
  const n = rec.interval ?? 1;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (rec.freq) {
    case 'daily': return n === 1 ? 'Every day' : `Every ${n} days`;
    case 'weekly': {
      const days = rec.byweekday?.length ? rec.byweekday.map((x) => names[x]).join(', ') : '';
      return (n === 1 ? 'Weekly' : `Every ${n} weeks`) + (days ? ` on ${days}` : '');
    }
    case 'monthly': return (n === 1 ? 'Monthly' : `Every ${n} months`) + (rec.bymonthday ? ` on day ${rec.bymonthday}` : '');
    case 'yearly': return n === 1 ? 'Yearly' : `Every ${n} years`;
  }
}
