import { describe, expect, it } from 'vitest';
import { zonedToUtc, utcToZonedTime, utcToZonedDate } from './tz.js';

describe('time zones', () => {
  it('converts New York wall time across DST', () => {
    // 9:00 EST (UTC-5) in January, 9:00 EDT (UTC-4) in July
    expect(new Date(zonedToUtc('2026-01-15', '09:00', 'America/New_York')).toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(new Date(zonedToUtc('2026-07-15', '09:00', 'America/New_York')).toISOString()).toBe('2026-07-15T13:00:00.000Z');
  });
  it('handles the spring-forward gap', () => {
    const t = zonedToUtc('2026-03-08', '02:30', 'America/New_York');
    expect(utcToZonedDate(t, 'America/New_York')).toBe('2026-03-08');
  });
  it('round-trips', () => {
    const t = zonedToUtc('2026-11-01', '18:45', 'Europe/London');
    expect(utcToZonedTime(t, 'Europe/London')).toBe('18:45');
  });
});
