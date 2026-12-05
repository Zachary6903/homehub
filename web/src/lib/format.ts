import type { Settings } from './types';

/** Date helpers. Devices are expected to run in the household time zone; all-day events use UTC dates. */
export const DAY = 86400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const startOfWeek = (d: Date, weekStart: number) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() - weekStart + 7) % 7)); return x; };
export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
export const daysBetween = (a: string, b: string) => Math.round((parseYmd(a).getTime() - parseYmd(b).getTime()) / DAY);

/** All-day events are stored at UTC midnight; convert to a local Date for that calendar day. */
export const utcDay = (ms: number) => { const d = new Date(ms); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
export const localToUtcDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());

let s12 = true;
let dateOrder: Settings['dateFormat'] = 'mdy';
export function configureFormat(s?: Settings) { if (s) { s12 = s.timeFormat !== '24h'; dateOrder = s.dateFormat; } }
export const is12h = () => s12;

export function fmtTime(ms: number | Date, opts: { short?: boolean } = {}) {
  const d = ms instanceof Date ? ms : new Date(ms);
  if (!s12) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = d.getHours() % 12 || 12;
  const ap = d.getHours() < 12 ? 'am' : 'pm';
  if (opts.short && d.getMinutes() === 0) return `${h}${ap}`;
  return `${h}:${pad(d.getMinutes())}${opts.short ? ap : ` ${ap.toUpperCase()}`}`;
}
export function clockParts(d: Date) {
  if (!s12) return { hm: `${pad(d.getHours())}:${pad(d.getMinutes())}`, ap: '' };
  return { hm: `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`, ap: d.getHours() < 12 ? 'AM' : 'PM' };
}
const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const weekday = (d: Date, short = false) => short ? W[d.getDay()].slice(0, 3) : W[d.getDay()];
export const monthName = (m: number, short = false) => short ? M[m].slice(0, 3) : M[m];
export const weekdayLetters = (start: number) => Array.from({ length: 7 }, (_, i) => W[(i + start) % 7].slice(0, 3));

export function fmtDate(d: Date, style: 'long' | 'medium' | 'short' = 'medium') {
  if (style === 'long') return `${weekday(d)}, ${dateOrder === 'dmy' ? `${d.getDate()} ${monthName(d.getMonth())}` : `${monthName(d.getMonth())} ${d.getDate()}`}`;
  if (style === 'short') return dateOrder === 'dmy' ? `${d.getDate()}/${d.getMonth() + 1}` : dateOrder === 'ymd' ? `${d.getMonth() + 1}-${d.getDate()}` : `${d.getMonth() + 1}/${d.getDate()}`;
  return dateOrder === 'dmy' ? `${weekday(d, true)} ${d.getDate()} ${monthName(d.getMonth(), true)}` : `${weekday(d, true)}, ${monthName(d.getMonth(), true)} ${d.getDate()}`;
}
export function relDay(s: string) {
  const diff = daysBetween(s, today());
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return weekday(parseYmd(s));
  return fmtDate(parseYmd(s));
}
export function fmtDuration(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
export function ago(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} days ago`;
}
export const fmtBytes = (b: number) => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`;
export const toInputDate = (d: Date) => ymd(d);
export const toInputTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const combine = (date: string, time: string) => { const [h, m] = time.split(':').map(Number); const d = parseYmd(date); d.setHours(h, m, 0, 0); return d.getTime(); };
