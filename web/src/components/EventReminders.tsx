import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useEvents, useNow } from '../lib/hooks';
import { fmtTime } from '../lib/format';
import { playChime } from '../lib/sound';
import { desktopAttention } from '../lib/desktop';
import type { CalEvent } from '../lib/types';

const SEEN_KEY = 'homehub-reminded';
const seen = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}'); } catch { return {}; } };

/**
 * On-screen event reminders. They appear (with a chime) on any HomeHub screen that is open when the reminder time
 * arrives. They are not push notifications: a sleeping iPad or closed browser won't show them. Connected calendars
 * also receive the reminder, so phones get their usual alert from Google, iCloud or Outlook.
 */
export function EventReminders() {
  const now = useNow(30_000);
  const hour = Math.floor(now.getTime() / 3600_000) * 3600_000;
  // Look at the next ~25 hours; the window only moves once an hour so the query stays cached.
  const events = useEvents(hour, hour + 26 * 3600_000).data ?? [];
  const [shown, setShown] = useState<CalEvent[]>([]);

  useEffect(() => {
    const t = now.getTime();
    const log = seen();
    const due = events.filter((e) => e.reminderMin !== null && !e.busy && !e.allDay && !log[e.id]
      && t >= e.start - e.reminderMin! * 60_000 && t < e.start + 5 * 60_000);
    if (!due.length) return;
    for (const e of due) log[e.id] = e.start;
    // Forget entries for events that are long over.
    for (const [k, v] of Object.entries(log)) if (v < t - 2 * 86400_000) delete log[k];
    localStorage.setItem(SEEN_KEY, JSON.stringify(log));
    setShown((s) => [...s, ...due]);
    playChime();
    desktopAttention('Coming up', due.map((e) => e.title).join(', '));
  }, [now, events]);

  if (!shown.length) return null;
  return (
    <div style={{ position: 'fixed', top: 'calc(14px + env(safe-area-inset-top))', right: 16, zIndex: 550, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 380 }}>
      {shown.map((e) => {
        const mins = Math.round((e.start - Date.now()) / 60_000);
        return (
          <div key={e.id} className="card row" role="alert" style={{ boxShadow: 'var(--shadow-lg)', borderLeft: '5px solid var(--accent)' }}>
            <Bell size={22} color="var(--accent)" />
            <div className="grow col gap-4" style={{ minWidth: 0 }}>
              <span className="strong ellipsis">{e.title}</span>
              <span className="small muted">{mins > 0 ? `in ${mins} min · ` : 'now · '}{fmtTime(e.start)}{e.location ? ` · ${e.location}` : ''}</span>
            </div>
            <button className="icon-btn" aria-label="Dismiss reminder" onClick={() => setShown((s) => s.filter((x) => x.id !== e.id))}><X size={18} /></button>
          </div>
        );
      })}
    </div>
  );
}
