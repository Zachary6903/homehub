import { isNoInternet } from '../lib/offline.js';
export interface NormEvent {
  uid: string;            // provider's stable event id (UID / Google id / Graph id)
  instanceKey: string;    // '' for single events, recurrence-id for occurrences
  masterRef: string | null; // id of the series master when this is an occurrence
  title: string;
  description: string | null;
  location: string | null;
  start: number;          // epoch ms (all-day: UTC midnight of the date)
  end: number;
  allDay: boolean;
  recurring: boolean;
  reminderMin: number | null;
  etag: string | null;
  href: string | null;    // CalDAV object URL
}

export interface RemoteCalendar { remoteId: string; name: string; color?: string | null; readOnly: boolean }

export interface EventInput {
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  start: number;          // epoch ms; all-day → UTC midnight
  end: number;            // exclusive
  recurrence: SimpleRecurrence | null;
  reminderMin: number | null;
}

export interface SimpleRecurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  byweekday?: number[];
  until?: string | null;  // YYYY-MM-DD inclusive
  count?: number | null;
}

export interface SyncWindow { start: number; end: number }

export class ProviderError extends Error {
  constructor(message: string, public kind: 'auth' | 'rate' | 'network' | 'other' = 'other', public retryAfterMs?: number) { super(message); }
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export function toRRule(r: SimpleRecurrence): string {
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval && r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === 'weekly' && r.byweekday?.length) parts.push(`BYDAY=${r.byweekday.map((d) => DAYS[d]).join(',')}`);
  if (r.until) parts.push(`UNTIL=${r.until.replace(/-/g, '')}T235959Z`);
  else if (r.count) parts.push(`COUNT=${r.count}`);
  return parts.join(';');
}

/** Retrying fetch for provider APIs: handles 429/5xx with backoff and Retry-After. */
export async function providerFetch(url: string, init: RequestInit = {}, attempts = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        const wait = ra ? ra * 1000 : 1000 * 2 ** i;
        if (i === attempts - 1) {
          throw new ProviderError(`Provider returned ${res.status}`, res.status === 429 ? 'rate' : 'network', wait);
        }
        await new Promise((r) => setTimeout(r, Math.min(wait, 15000)));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      if (e instanceof ProviderError) throw e;
      if (isNoInternet(e)) break; // no point retrying while offline; the sync loop tries again in a couple of minutes
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  const err = new ProviderError(`Network error: ${(lastErr as Error)?.message ?? 'unknown'}`, 'network');
  err.cause = lastErr; // keeps the network error code (see isNoInternet)
  throw err;
}
