import { DAVClient } from 'tsdav';
import { buildIcs, parseIcs, patchIcs } from '../ics.js';
import { ProviderError, type EventInput, type NormEvent, type RemoteCalendar, type SyncWindow } from '../types.js';

export interface CalDavSecret { serverUrl: string; username: string; password: string }
export const ICLOUD_URL = 'https://caldav.icloud.com';

async function client(secret: CalDavSecret) {
  const c = new DAVClient({
    serverUrl: secret.serverUrl,
    credentials: { username: secret.username, password: secret.password },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });
  try {
    await c.login();
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/401|unauthori[sz]ed|invalid credentials/i.test(msg)) throw new ProviderError('The server rejected the username or password', 'auth');
    const err = new ProviderError(`Could not connect to the calendar server: ${msg}`, 'network');
    err.cause = e; // keeps the network error code so an offline PC can be told apart from a bad server address
    throw err;
  }
  return c;
}

type DavCal = Awaited<ReturnType<DAVClient['fetchCalendars']>>[number];

async function findCal(c: DAVClient, remoteId: string): Promise<DavCal> {
  const cals = await c.fetchCalendars();
  const cal = cals.find((x) => x.url === remoteId);
  if (!cal) throw new ProviderError('This calendar no longer exists on the server');
  return cal;
}

export async function listCalDav(secret: CalDavSecret): Promise<RemoteCalendar[]> {
  const c = await client(secret);
  const cals = await c.fetchCalendars();
  return cals
    .filter((x) => !x.components || x.components.includes('VEVENT'))
    .map((x) => ({
      remoteId: x.url,
      name: typeof x.displayName === 'string' ? x.displayName : 'Calendar',
      color: typeof x.calendarColor === 'string' ? x.calendarColor.slice(0, 7) : null,
      readOnly: false,
    }));
}

/** Uses the collection ctag to skip unchanged calendars entirely. */
export async function syncCalDav(secret: CalDavSecret, remoteId: string, state: { ctag?: string }, win: SyncWindow, force = false):
  Promise<{ events: NormEvent[] | null; state: { ctag?: string } }> {
  const c = await client(secret);
  const cal = await findCal(c, remoteId);
  const ctag = (cal.ctag ?? cal.syncToken) as string | undefined;
  if (!force && ctag && state.ctag === ctag) return { events: null, state };
  let objects;
  try {
    objects = await c.fetchCalendarObjects({
      calendar: cal,
      timeRange: { start: new Date(win.start).toISOString(), end: new Date(win.end).toISOString() },
    });
  } catch {
    objects = await c.fetchCalendarObjects({ calendar: cal });
  }
  const events: NormEvent[] = [];
  for (const o of objects) {
    if (!o.data) continue;
    try { events.push(...parseIcs(o.data, win, o.url, o.etag ?? null)); } catch { /* skip malformed object */ }
  }
  return { events, state: { ctag } };
}

export async function createCalDav(secret: CalDavSecret, remoteId: string, input: EventInput) {
  const c = await client(secret);
  const cal = await findCal(c, remoteId);
  const { uid, ics } = buildIcs(input);
  const res = await c.createCalendarObject({ calendar: cal, filename: `${uid}.ics`, iCalString: ics });
  if (!res.ok) throw new ProviderError(`The server refused the new event (${res.status})`);
  return uid;
}

export async function updateCalDav(secret: CalDavSecret, remoteId: string, href: string, input: EventInput) {
  const c = await client(secret);
  const cal = await findCal(c, remoteId);
  const [obj] = await c.fetchCalendarObjects({ calendar: cal, objectUrls: [href] });
  if (!obj?.data) throw new ProviderError('The event was not found on the server (it may have been deleted)');
  const res = await c.updateCalendarObject({ calendarObject: { url: href, data: patchIcs(obj.data, input), etag: obj.etag } });
  if (res.status === 412) throw new ProviderError('This event was changed elsewhere. Sync and try again.');
  if (!res.ok) throw new ProviderError(`The server refused the change (${res.status})`);
}

export async function deleteCalDav(secret: CalDavSecret, href: string, etag: string | null) {
  const c = await client(secret);
  const res = await c.deleteCalendarObject({ calendarObject: { url: href, etag: etag ?? undefined } });
  if (res.status === 412) throw new ProviderError('This event was changed elsewhere. Sync and try again.');
  if (!res.ok && res.status !== 404) throw new ProviderError(`The server refused to delete the event (${res.status})`);
}
