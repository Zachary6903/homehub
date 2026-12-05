import { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/**
 * Real-time sync over Server-Sent Events with a watchdog. Safari's EventSource reconnects on its own,
 * but a sleeping iPad can leave a half-open socket, so we also reconnect if no heartbeat arrives.
 */
const TOPIC_KEYS: Record<string, string[][]> = {
  settings: [['me'], ['settings']], devices: [['me'], ['devices']], members: [['members'], ['chores']],
};

type Status = { connected: boolean; online: boolean; serverOffset: number };
let status: Status = { connected: false, online: typeof navigator === 'undefined' ? true : navigator.onLine, serverOffset: 0 };
const subs = new Set<() => void>();
const set = (p: Partial<Status>) => { status = { ...status, ...p }; subs.forEach((f) => f()); };
export const useLiveStatus = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => status);
/** Milliseconds to add to Date.now() to match the server clock (keeps timers in sync across devices). */
export const serverNow = () => Date.now() + status.serverOffset;

let es: EventSource | null = null;
let lastMsg = 0;
let watchdog: number | undefined;
let hadConnection = false;

export function startLive(qc: QueryClient) {
  const connect = () => {
    es?.close();
    es = new EventSource('/api/stream');
    lastMsg = Date.now();
    es.addEventListener('hello', (e) => {
      lastMsg = Date.now();
      try { set({ serverOffset: JSON.parse((e as MessageEvent).data).serverNow - Date.now() }); } catch { /* ignore */ }
      if (hadConnection) qc.invalidateQueries(); // catch up on anything missed while disconnected
      hadConnection = true;
      set({ connected: true });
    });
    es.addEventListener('ping', () => { lastMsg = Date.now(); if (!status.connected) set({ connected: true }); });
    es.addEventListener('changed', (e) => {
      lastMsg = Date.now();
      try {
        const { topics } = JSON.parse((e as MessageEvent).data) as { topics: string[] };
        for (const t of topics) {
          for (const key of TOPIC_KEYS[t] ?? [[t]]) qc.invalidateQueries({ queryKey: key });
        }
      } catch { /* ignore */ }
    });
    es.onerror = () => {
      set({ connected: false });
      if (es?.readyState === EventSource.CLOSED) {
        // Server refused (e.g. session revoked) — let the auth query decide what to show.
        qc.invalidateQueries({ queryKey: ['me'] });
        window.setTimeout(connect, 5000);
      }
    };
  };
  connect();
  window.clearInterval(watchdog);
  watchdog = window.setInterval(() => {
    if (Date.now() - lastMsg > 70_000) { set({ connected: false }); connect(); }
  }, 15_000);
  window.addEventListener('online', () => { set({ online: true }); connect(); });
  window.addEventListener('offline', () => set({ online: false, connected: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - lastMsg > 30_000) connect();
      qc.invalidateQueries();
    }
  });
}

export function stopLive() { es?.close(); es = null; window.clearInterval(watchdog); }
