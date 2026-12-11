import { useEffect, useState } from 'react';
import { desktopAttention } from '../lib/desktop';
import { BellRing, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAct, useTimers } from '../lib/hooks';
import { serverNow } from '../lib/live';
import { initAudioUnlock, startAlarm, stopAlarm, audioReady } from '../lib/sound';
import type { Timer } from '../lib/types';

initAudioUnlock();

/**
 * Shows a full-screen alert and plays a chime when any household timer finishes.
 * Works while HomeHub is open on screen; iPadOS does not let web pages sound alarms when asleep or in the background.
 */
export function TimerAlarm() {
  const q = useTimers();
  // Only ring from live data, never from a cached copy restored after a reload.
  const timers = q.isFetchedAfterMount ? q.data : undefined;
  const act = useAct();
  const [, force] = useState(0);
  const [silenced, setSilenced] = useState<Set<number>>(new Set());

  // Wake up exactly when the next running timer ends.
  useEffect(() => {
    const next = timers?.active.filter((t) => t.state === 'running' && t.ends_at).map((t) => t.ends_at! - serverNow()).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const h = window.setTimeout(() => force((x) => x + 1), Math.max(0, next) + 50);
    return () => window.clearTimeout(h);
  }, [timers]);

  const ringing: Timer[] = (timers?.active ?? []).filter((t) =>
    (t.state === 'done' || (t.state === 'running' && t.ends_at! <= serverNow())) && !silenced.has(t.id));

  useEffect(() => {
    if (ringing.length) { startAlarm(); desktopAttention('Timer finished', ringing[0].label); } else stopAlarm();
    return () => stopAlarm();
  }, [ringing.length]);

  if (!ringing.length) return null;
  const t = ringing[0];
  const dismiss = () => { setSilenced((s) => new Set(s).add(t.id)); act.mutate(() => api.post(`/api/timers/${t.id}/dismiss`)); };
  return (
    <div className="alarm-overlay" role="alertdialog" aria-label="Timer finished">
      <BellRing size={72} />
      <h1>{t.label}</h1>
      <p style={{ fontSize: 20, opacity: 0.9 }}>Time’s up!{ringing.length > 1 ? ` (${ringing.length} timers)` : ''}</p>
      {!audioReady() && <p className="small" style={{ opacity: 0.8 }}>Tap the screen once after opening HomeHub to enable sound.</p>}
      <div className="row">
        <button className="btn lg" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }} onClick={() => { setSilenced((s) => new Set(s).add(t.id)); act.mutate(() => api.post(`/api/timers/${t.id}/add`, { ms: 60_000 })); window.setTimeout(() => setSilenced((s) => { const n = new Set(s); n.delete(t.id); return n; }), 2000); }}>
          <Plus size={20} />1 minute
        </button>
        <button className="btn lg" style={{ background: '#fff', color: '#b91c1c', minWidth: 180 }} onClick={dismiss}>Dismiss</button>
      </div>
    </div>
  );
}
