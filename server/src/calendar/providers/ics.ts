import { parseIcs } from '../ics.js';
import { ProviderError, providerFetch, type NormEvent, type SyncWindow } from '../types.js';

export interface IcsSecret { url: string }

/** Read-only ICS subscription. Uses ETag / Last-Modified so unchanged feeds are not re-parsed. */
export async function syncIcs(secret: IcsSecret, state: { etag?: string; lastModified?: string }, win: SyncWindow):
  Promise<{ events: NormEvent[] | null; state: typeof state }> {
  const url = secret.url.replace(/^webcal:/i, 'https:');
  const headers: Record<string, string> = { 'User-Agent': 'HomeHub/1.0 (self-hosted calendar)', Accept: 'text/calendar, */*' };
  if (state.etag) headers['If-None-Match'] = state.etag;
  if (state.lastModified) headers['If-Modified-Since'] = state.lastModified;
  const res = await providerFetch(url, { headers });
  if (res.status === 304) return { events: null, state };
  if (res.status === 401 || res.status === 403) throw new ProviderError('The calendar link was refused (it may have been reset)', 'auth');
  if (!res.ok) throw new ProviderError(`Calendar link returned ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new ProviderError('That link did not return an iCalendar file');
  return {
    events: parseIcs(text, win),
    state: { etag: res.headers.get('etag') ?? undefined, lastModified: res.headers.get('last-modified') ?? undefined },
  };
}
