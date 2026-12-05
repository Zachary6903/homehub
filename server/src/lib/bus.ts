import type { ServerResponse } from 'node:http';

/**
 * Server-Sent Events hub. Clients receive small "changed" notifications naming topics
 * and refetch what they need; payloads stay tiny so old iPads stay responsive.
 */
export type Topic = 'tasks' | 'chores' | 'notes' | 'lists' | 'meals' | 'recipes' | 'timers' | 'events' | 'calendars'
  | 'members' | 'settings' | 'photos' | 'weather' | 'countdowns' | 'reminders' | 'devices' | 'layouts' | 'rewards'
  | 'contacts' | 'smarthome';

interface Client { res: ServerResponse; deviceId: number | null }
const clients = new Set<Client>();

export function addClient(res: ServerResponse, deviceId: number | null) {
  const c = { res, deviceId };
  clients.add(c);
  return () => clients.delete(c);
}

export function publish(...topics: Topic[]) {
  const msg = `event: changed\ndata: ${JSON.stringify({ topics })}\n\n`;
  for (const c of clients) {
    try { c.res.write(msg); } catch { clients.delete(c); }
  }
}

export function sendTo(deviceId: number, event: string, data: unknown) {
  for (const c of clients) if (c.deviceId === deviceId) c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function heartbeat() {
  for (const c of clients) {
    try { c.res.write(`event: ping\ndata: ${Date.now()}\n\n`); } catch { clients.delete(c); }
  }
}

export const clientCount = () => clients.size;
