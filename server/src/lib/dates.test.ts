import { describe, expect, it } from 'vitest';
import { addDays, nextOccurrence, occursOn } from './dates.js';

describe('recurrence', () => {
  it('daily with interval', () => {
    expect(occursOn({ freq: 'daily', interval: 2 }, '2026-01-01', '2026-01-03')).toBe(true);
    expect(occursOn({ freq: 'daily', interval: 2 }, '2026-01-01', '2026-01-04')).toBe(false);
    expect(occursOn({ freq: 'daily' }, '2026-01-05', '2026-01-04')).toBe(false);
  });
  it('weekly on specific weekdays', () => {
    const r = { freq: 'weekly' as const, byweekday: [1, 3] }; // Mon, Wed
    expect(occursOn(r, '2026-01-01', '2026-01-05')).toBe(true); // Monday
    expect(occursOn(r, '2026-01-01', '2026-01-06')).toBe(false);
  });
  it('biweekly', () => {
    const r = { freq: 'weekly' as const, interval: 2, byweekday: [4] }; // Thu
    expect(occursOn(r, '2026-01-01', '2026-01-01')).toBe(true);
    expect(occursOn(r, '2026-01-01', '2026-01-08')).toBe(false);
    expect(occursOn(r, '2026-01-01', '2026-01-15')).toBe(true);
  });
  it('monthly clamps to month end', () => {
    const r = { freq: 'monthly' as const, bymonthday: 31 };
    expect(occursOn(r, '2026-01-31', '2026-02-28')).toBe(true);
    expect(nextOccurrence(r, '2026-01-31', '2026-01-31')).toBe('2026-02-28');
  });
  it('yearly birthdays on leap day', () => {
    expect(occursOn({ freq: 'yearly' }, '2024-02-29', '2025-02-28')).toBe(true);
  });
  it('addDays crosses DST without drift', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
  });
});
