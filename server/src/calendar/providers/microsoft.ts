import { ProviderError, providerFetch, type EventInput, type NormEvent, type RemoteCalendar, type SyncWindow } from '../types.js';
import { msToDate } from '../../lib/tz.js';

export interface MsSecret { clientId: string; tenant: string; refreshToken: string; accessToken?: string; expiresAt?: number; email?: string }

const SCOPE = 'offline_access Calendars.ReadWrite User.Read';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const loginBase = (tenant: string) => `https://login.microsoftonline.com/${encodeURIComponent(tenant || 'common')}/oauth2/v2.0`;

export interface DeviceCode { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number; message: string }

/** Device-code flow: the user opens microsoft.com/devicelogin on any device and types a short code. No redirect URI or HTTPS needed. */
export async function msStartDeviceFlow(clientId: string, tenant: string): Promise<DeviceCode> {
  const res = await providerFetch(`${loginBase(tenant)}/devicecode`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, scope: SCOPE }),
  });
  const j = await res.json() as DeviceCode & { error_description?: string };
  if (!res.ok) throw new ProviderError(j.error_description?.split('\r\n')[0] ?? 'Microsoft refused the request', 'auth');
  return j;
}

export async function msPollDeviceFlow(clientId: string, tenant: string, deviceCode: string): Promise<MsSecret | 'pending' | 'slow_down'> {
  const res = await providerFetch(`${loginBase(tenant)}/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: deviceCode }),
  });
  const j = await res.json() as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (j.error === 'authorization_pending') return 'pending';
  if (j.error === 'slow_down') return 'slow_down';
  if (!res.ok || !j.refresh_token) throw new ProviderError(j.error_description?.split('\r\n')[0] ?? j.error ?? 'Sign-in failed', 'auth');
  const s: MsSecret = { clientId, tenant, refreshToken: j.refresh_token, accessToken: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
  try {
    const me = await (await fetch(`${GRAPH}/me`, { headers: { Authorization: `Bearer ${j.access_token}` } })).json() as { mail?: string; userPrincipalName?: string };
    s.email = me.mail ?? me.userPrincipalName;
  } catch { /* optional */ }
  return s;
}

async function token(s: MsSecret, save: (s: MsSecret) => void): Promise<string> {
  if (s.accessToken && s.expiresAt && s.expiresAt > Date.now() + 60_000) return s.accessToken;
  const res = await providerFetch(`${loginBase(s.tenant)}/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: s.clientId, refresh_token: s.refreshToken, scope: SCOPE }),
  });
  const j = await res.json() as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new ProviderError(j.error === 'invalid_grant' ? 'Microsoft access expired. Reconnect this account.' : `Microsoft sign-in failed (${j.error ?? res.status})`, 'auth');
  s.accessToken = j.access_token;
  if (j.refresh_token) s.refreshToken = j.refresh_token; // Microsoft rotates refresh tokens
  s.expiresAt = Date.now() + (j.expires_in ?? 3600) * 1000;
  save(s);
  return s.accessToken;
}

async function api<T>(s: MsSecret, save: (s: MsSecret) => void, url: string, init: RequestInit = {}): Promise<T> {
  const t = await token(s, save);
  const res = await providerFetch(url.startsWith('http') ? url : `${GRAPH}${url}`, {
    ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', Prefer: 'outlook.timezone="UTC"' },
  });
  if (res.status === 401) throw new ProviderError('Microsoft rejected the access token. Reconnect this account.', 'auth');
  if (res.status === 404) throw new ProviderError('Not found in Microsoft 365 (it may have been deleted)');
  if (!res.ok) throw new ProviderError(`Microsoft Graph returned ${res.status}`);
  return res.status === 204 ? (undefined as T) : (await res.json() as T);
}

export async function listMs(s: MsSecret, save: (s: MsSecret) => void): Promise<RemoteCalendar[]> {
  const j = await api<{ value: { id: string; name: string; hexColor?: string; canEdit: boolean }[] }>(s, save, '/me/calendars?$top=100');
  return j.value.map((c) => ({ remoteId: c.id, name: c.name, color: c.hexColor || null, readOnly: !c.canEdit }));
}

interface MsEvent {
  id: string; subject?: string; bodyPreview?: string; location?: { displayName?: string }; isAllDay: boolean; isCancelled?: boolean;
  start: { dateTime: string }; end: { dateTime: string }; seriesMasterId?: string; type?: string; changeKey?: string;
  isReminderOn?: boolean; reminderMinutesBeforeStart?: number;
}

const msTime = (dt: string, allDay: boolean) => allDay ? Date.parse(`${dt.slice(0, 10)}T00:00:00Z`) : Date.parse(dt.endsWith('Z') ? dt : `${dt}Z`);

export async function syncMs(s: MsSecret, save: (s: MsSecret) => void, calId: string, win: SyncWindow): Promise<NormEvent[]> {
  const out: NormEvent[] = [];
  const p = new URLSearchParams({
    startDateTime: new Date(win.start).toISOString(), endDateTime: new Date(win.end).toISOString(), $top: '500',
    $select: 'id,subject,bodyPreview,location,isAllDay,isCancelled,start,end,seriesMasterId,type,changeKey,isReminderOn,reminderMinutesBeforeStart',
  });
  let next: string | undefined = `/me/calendars/${encodeURIComponent(calId)}/calendarView?${p}`;
  while (next) {
    const j: { value: MsEvent[]; '@odata.nextLink'?: string } = await api(s, save, next);
    for (const e of j.value) {
      if (e.isCancelled) continue;
      out.push({
        uid: e.id, instanceKey: '', masterRef: e.seriesMasterId ?? null, title: e.subject || '(No title)', description: e.bodyPreview || null,
        location: e.location?.displayName || null, start: msTime(e.start.dateTime, e.isAllDay), end: msTime(e.end.dateTime, e.isAllDay),
        allDay: e.isAllDay, recurring: !!e.seriesMasterId, reminderMin: e.isReminderOn ? e.reminderMinutesBeforeStart ?? null : null,
        etag: e.changeKey ?? null, href: null,
      });
    }
    next = j['@odata.nextLink'];
  }
  return out;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function msBody(input: EventInput, tz: string, mode: 'create' | 'single' | 'series') {
  const t = (ms: number) => input.allDay ? { dateTime: `${msToDate(ms)}T00:00:00`, timeZone: tz } : { dateTime: new Date(ms).toISOString().replace('Z', ''), timeZone: 'UTC' };
  const body: Record<string, unknown> = {
    subject: input.title, body: { contentType: 'text', content: input.description ?? '' }, location: { displayName: input.location ?? '' },
    ...(mode !== 'series' ? { isAllDay: input.allDay, start: t(input.start), end: t(input.end) } : {}),
    isReminderOn: input.reminderMin != null, ...(input.reminderMin != null ? { reminderMinutesBeforeStart: input.reminderMin } : {}),
  };
  if (mode === 'create' && input.recurrence) {
    const r = input.recurrence;
    const startDate = msToDate(input.start);
    const pattern: Record<string, unknown> = { interval: r.interval ?? 1 };
    if (r.freq === 'daily') pattern.type = 'daily';
    if (r.freq === 'weekly') { pattern.type = 'weekly'; pattern.daysOfWeek = (r.byweekday?.length ? r.byweekday : [new Date(input.start).getUTCDay()]).map((d) => DAYS[d]); }
    if (r.freq === 'monthly') { pattern.type = 'absoluteMonthly'; pattern.dayOfMonth = Number(startDate.slice(8, 10)); }
    if (r.freq === 'yearly') { pattern.type = 'absoluteYearly'; pattern.dayOfMonth = Number(startDate.slice(8, 10)); pattern.month = Number(startDate.slice(5, 7)); }
    body.recurrence = {
      pattern,
      range: r.until ? { type: 'endDate', startDate, endDate: r.until } : r.count ? { type: 'numbered', startDate, numberOfOccurrences: r.count } : { type: 'noEnd', startDate },
    };
  }
  return body;
}

export async function createMs(s: MsSecret, save: (s: MsSecret) => void, calId: string, input: EventInput, tz: string) {
  const e = await api<MsEvent>(s, save, `/me/calendars/${encodeURIComponent(calId)}/events`, { method: 'POST', body: JSON.stringify(msBody(input, tz, 'create')) });
  return e.id;
}
export async function updateMs(s: MsSecret, save: (s: MsSecret) => void, eventId: string, input: EventInput, tz: string, series: boolean) {
  await api(s, save, `/me/events/${encodeURIComponent(eventId)}`, { method: 'PATCH', body: JSON.stringify(msBody(input, tz, series ? 'series' : 'single')) });
}
export async function deleteMs(s: MsSecret, save: (s: MsSecret) => void, eventId: string) {
  try { await api(s, save, `/me/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' }); } catch (e) {
    if (!/Not found/.test((e as Error).message)) throw e;
  }
}
