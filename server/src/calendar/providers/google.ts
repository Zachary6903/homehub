import crypto from 'node:crypto';
import { ProviderError, providerFetch, toRRule, type EventInput, type NormEvent, type RemoteCalendar, type SyncWindow } from '../types.js';
import { msToDate } from '../../lib/tz.js';

export interface GoogleSecret {
  clientId: string; clientSecret: string; redirectUri: string;
  refreshToken: string; accessToken?: string; expiresAt?: number; email?: string;
}

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar openid email';

export function googleAuthUrl(clientId: string, redirectUri: string, state: string, verifier: string) {
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const p = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline',
    prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256', include_granted_scopes: 'true',
  });
  return `${AUTH}?${p}`;
}

export async function googleExchange(clientId: string, clientSecret: string, redirectUri: string, code: string, verifier: string): Promise<GoogleSecret> {
  const res = await providerFetch(TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri }),
  });
  const j = await res.json() as { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error_description?: string; error?: string };
  if (!res.ok || !j.refresh_token) throw new ProviderError(j.error_description ?? j.error ?? 'Google did not return a refresh token', 'auth');
  let email: string | undefined;
  if (j.id_token) {
    try { email = JSON.parse(Buffer.from(j.id_token.split('.')[1], 'base64url').toString()).email; } catch { /* ignore */ }
  }
  return { clientId, clientSecret, redirectUri, refreshToken: j.refresh_token, accessToken: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000, email };
}

async function token(s: GoogleSecret, save: (s: GoogleSecret) => void): Promise<string> {
  if (s.accessToken && s.expiresAt && s.expiresAt > Date.now() + 60_000) return s.accessToken;
  const res = await providerFetch(TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, refresh_token: s.refreshToken, grant_type: 'refresh_token' }),
  });
  const j = await res.json() as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) {
    throw new ProviderError(j.error === 'invalid_grant' ? 'Google access was revoked or expired. Reconnect this account.' : `Google sign-in failed (${j.error ?? res.status})`, 'auth');
  }
  s.accessToken = j.access_token;
  s.expiresAt = Date.now() + (j.expires_in ?? 3600) * 1000;
  save(s);
  return s.accessToken;
}

async function api<T>(s: GoogleSecret, save: (s: GoogleSecret) => void, path: string, init: RequestInit = {}): Promise<T> {
  const t = await token(s, save);
  const res = await providerFetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' } });
  if (res.status === 401) throw new ProviderError('Google rejected the access token. Reconnect this account.', 'auth');
  if (res.status === 403) {
    const body = await res.text();
    if (/rateLimit|quota/i.test(body)) throw new ProviderError('Google rate limit reached', 'rate', 60_000);
    throw new ProviderError('Google denied access to this calendar');
  }
  if (res.status === 404 || res.status === 410) throw new ProviderError('Not found on Google (it may have been deleted)');
  if (!res.ok) throw new ProviderError(`Google returned ${res.status}`);
  return res.status === 204 ? (undefined as T) : (await res.json() as T);
}

export async function listGoogle(s: GoogleSecret, save: (s: GoogleSecret) => void): Promise<RemoteCalendar[]> {
  const j = await api<{ items: { id: string; summary: string; summaryOverride?: string; backgroundColor?: string; accessRole: string }[] }>(s, save, '/users/me/calendarList');
  return j.items.map((c) => ({ remoteId: c.id, name: c.summaryOverride ?? c.summary, color: c.backgroundColor ?? null,
    readOnly: !['owner', 'writer'].includes(c.accessRole) }));
}

interface GEvent {
  id: string; status?: string; summary?: string; description?: string; location?: string; etag?: string; recurringEventId?: string;
  start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string };
  reminders?: { overrides?: { minutes: number }[] };
}

const gTime = (t: { date?: string; dateTime?: string }) => t.date ? Date.parse(`${t.date}T00:00:00Z`) : Date.parse(t.dateTime!);

/** Windowed sync with server-side recurrence expansion (singleEvents=true): exceptions and cancellations are already applied by Google. */
export async function syncGoogle(s: GoogleSecret, save: (s: GoogleSecret) => void, calId: string, win: SyncWindow): Promise<NormEvent[]> {
  const out: NormEvent[] = [];
  let pageToken: string | undefined;
  do {
    const p = new URLSearchParams({ singleEvents: 'true', timeMin: new Date(win.start).toISOString(), timeMax: new Date(win.end).toISOString(),
      maxResults: '2500', showDeleted: 'false' });
    if (pageToken) p.set('pageToken', pageToken);
    const j = await api<{ items: GEvent[]; nextPageToken?: string }>(s, save, `/calendars/${encodeURIComponent(calId)}/events?${p}`);
    for (const e of j.items) {
      if (e.status === 'cancelled' || !e.start) continue;
      out.push({
        uid: e.id, instanceKey: '', masterRef: e.recurringEventId ?? null, title: e.summary ?? '(No title)',
        description: e.description ?? null, location: e.location ?? null, start: gTime(e.start), end: gTime(e.end), allDay: !!e.start.date,
        recurring: !!e.recurringEventId, reminderMin: e.reminders?.overrides?.[0]?.minutes ?? null, etag: e.etag ?? null, href: null,
      });
    }
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

/** mode 'series' patches only descriptive fields of a whole series (times stay as defined by the series). */
function gBody(input: EventInput, tz: string, mode: 'create' | 'single' | 'series') {
  const time = (ms: number) => input.allDay ? { date: msToDate(ms) } : { dateTime: new Date(ms).toISOString(), timeZone: tz };
  return {
    summary: input.title, description: input.description ?? '', location: input.location ?? '',
    ...(mode !== 'series' ? { start: time(input.start), end: time(input.end) } : {}),
    ...(mode === 'create' && input.recurrence ? { recurrence: [`RRULE:${toRRule(input.recurrence)}`] } : {}),
    reminders: input.reminderMin != null ? { useDefault: false, overrides: [{ method: 'popup', minutes: input.reminderMin }] } : { useDefault: true },
  };
}

export async function createGoogle(s: GoogleSecret, save: (s: GoogleSecret) => void, calId: string, input: EventInput, tz: string) {
  const e = await api<GEvent>(s, save, `/calendars/${encodeURIComponent(calId)}/events`, { method: 'POST', body: JSON.stringify(gBody(input, tz, 'create')) });
  return e.id;
}

/** eventId may be an occurrence id (edits just that occurrence) or a series id. */
export async function updateGoogle(s: GoogleSecret, save: (s: GoogleSecret) => void, calId: string, eventId: string, input: EventInput, tz: string, series: boolean) {
  await api(s, save, `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(eventId)}`, { method: 'PATCH', body: JSON.stringify(gBody(input, tz, series ? 'series' : 'single')) });
}

export async function deleteGoogle(s: GoogleSecret, save: (s: GoogleSecret) => void, calId: string, eventId: string) {
  try {
    await api(s, save, `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
  } catch (e) {
    if (!/Not found/.test((e as Error).message)) throw e;
  }
}
