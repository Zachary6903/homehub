/** Time zone conversion helpers built on Intl (no tz database dependency). */
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmtCache.set(tz, f);
  }
  return f;
}

export function zonedParts(utcMs: number, tz: string) {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(new Date(utcMs))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour === 24 ? 0 : p.hour, mi: p.minute, s: p.second };
}

export function tzOffsetMs(tz: string, utcMs: number): number {
  const z = zonedParts(utcMs, tz);
  return Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi, z.s) - Math.floor(utcMs / 1000) * 1000;
}

/** Wall-clock date ('YYYY-MM-DD') + time ('HH:MM') in `tz` → UTC epoch ms. Handles DST gaps/overlaps. */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off1 = tzOffsetMs(tz, guess);
  let t = guess - off1;
  const off2 = tzOffsetMs(tz, t);
  if (off2 !== off1) t = guess - off2;
  return t;
}

const pad = (n: number) => String(n).padStart(2, '0');
export function utcToZonedDate(utcMs: number, tz: string): string {
  const z = zonedParts(utcMs, tz);
  return `${z.y}-${pad(z.m)}-${pad(z.d)}`;
}
export function utcToZonedTime(utcMs: number, tz: string): string {
  const z = zonedParts(utcMs, tz);
  return `${pad(z.h)}:${pad(z.mi)}`;
}
/** All-day events are stored as UTC midnight of their calendar date. */
export const dateToMs = (date: string) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const msToDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
