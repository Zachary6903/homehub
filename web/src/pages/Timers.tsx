import { useEffect, useState } from 'react';
import { Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useMe, useTimers, useNow, useSettings } from '../lib/hooks';
import { clockParts, fmtDate, fmtDuration, ago } from '../lib/format';
import { serverNow } from '../lib/live';
import type { Timer } from '../lib/types';
import { Seg, Sheet, Field } from '../components/ui';
import { audioReady, playChime } from '../lib/sound';
import { toast } from '../components/Toast';

export default function TimersPage() {
  const [tab, setTab] = useState<'timers' | 'stopwatch' | 'clock'>('timers');
  return (
    <div className="page">
      <div className="page-head"><h1>Timers</h1><Seg value={tab} onChange={setTab} options={[{ value: 'timers', label: 'Timers' }, { value: 'stopwatch', label: 'Stopwatch' }, { value: 'clock', label: 'Clock' }]} /></div>
      <div className="page-body scroll">{tab === 'timers' ? <Timers /> : tab === 'stopwatch' ? <Stopwatch /> : <BigClock />}</div>
    </div>
  );
}

function Ring({ t }: { t: Timer }) {
  const [, tick] = useState(0);
  useEffect(() => { if (t.state !== 'running') return; const i = window.setInterval(() => tick((x) => x + 1), 250); return () => window.clearInterval(i); }, [t.state]);
  const left = t.state === 'running' ? Math.max(0, (t.ends_at ?? 0) - serverNow()) : t.state === 'paused' ? t.remaining_ms ?? 0 : 0;
  const frac = t.duration_ms ? left / t.duration_ms : 0;
  const R = 66; const C = 2 * Math.PI * R;
  return (
    <div className="timer-ring">
      <svg width="150" height="150" viewBox="0 0 150 150">
        <circle cx="75" cy="75" r={R} fill="none" stroke="var(--surface-3)" strokeWidth="10" />
        <circle cx="75" cy="75" r={R} fill="none" stroke={t.state === 'done' ? 'var(--danger)' : 'var(--accent)'} strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
      </svg>
      <div className="label">{fmtDuration(left)}</div>
    </div>
  );
}

function Timers() {
  const q = useTimers().data;
  const me = useMe().data;
  const act = useAct();
  const [custom, setCustom] = useState(false);
  const ok = can(me, 'household');
  const start = (ms: number, label = '') => act.mutate(() => api.post('/api/timers', { durationMs: ms, label }));
  const a = (t: Timer, action: string, body?: unknown) => act.mutate(() => api.post(`/api/timers/${t.id}/${action}`, body));
  return (
    <div className="col gap-16">
      {!audioReady() && <div className="banner info">🔔 Tap anywhere once to allow timer sounds on this device. Alerts only play while HomeHub is open and the screen is on.</div>}
      {(q?.active.length ?? 0) > 0 && (
        <div className="timer-grid">
          {q!.active.map((t) => (
            <div key={t.id} className={`card timer-card${t.state === 'done' ? ' timer-done' : ''}`}>
              <div className="strong ellipsis" style={{ maxWidth: '100%' }}>{t.label}</div>
              <Ring t={t} />
              {ok && <div className="row wrap gap-6" style={{ justifyContent: 'center' }}>
                {t.state === 'running' && <button className="icon-btn" aria-label="Pause" onClick={() => a(t, 'pause')}><Pause /></button>}
                {t.state === 'paused' && <button className="icon-btn primary" aria-label="Resume" onClick={() => a(t, 'resume')}><Play /></button>}
                {t.state !== 'done' && <button className="btn sm" onClick={() => a(t, 'add', { ms: 60_000 })}><Plus size={14} />1 min</button>}
                {t.state !== 'done' && <button className="btn sm" onClick={() => a(t, 'add', { ms: 5 * 60_000 })}><Plus size={14} />5</button>}
                <button className="icon-btn" aria-label="Reset" onClick={() => a(t, 'reset')}><RotateCcw size={19} /></button>
                <button className="icon-btn" aria-label={t.state === 'done' ? 'Dismiss' : 'Cancel'} onClick={() => a(t, 'dismiss')}><X /></button>
              </div>}
            </div>
          ))}
        </div>
      )}
      {ok && (
        <div className="card">
          <div className="card-head"><h3>Start a timer</h3><button className="btn sm soft" onClick={() => setCustom(true)}>Custom</button></div>
          <div className="preset-grid">{(q?.presets ?? []).map((p) => <button key={p.id} className="btn" onClick={() => start(p.duration_ms)}>{p.label}</button>)}</div>
        </div>
      )}
      {(q?.history.length ?? 0) > 0 && (
        <div className="card">
          <div className="card-head"><h3>Recent</h3></div>
          {q!.history.slice(0, 8).map((t) => <div key={t.id} className="list-row" style={{ minHeight: 44 }}><span className="grow">{t.label}</span><span className="small muted">{fmtDuration(t.duration_ms)} · {ago(t.created_at)}</span>{ok && <button className="btn sm" onClick={() => start(t.duration_ms, t.label)}>Again</button>}</div>)}
        </div>
      )}
      {custom && <CustomTimer onClose={() => setCustom(false)} onStart={(ms, label) => { start(ms, label); setCustom(false); }} />}
    </div>
  );
}

function CustomTimer({ onClose, onStart }: { onClose: () => void; onStart: (ms: number, label: string) => void }) {
  const [h, setH] = useState(0); const [m, setM] = useState(10); const [s, setS] = useState(0); const [label, setLabel] = useState('');
  const ms = ((h * 60 + m) * 60 + s) * 1000;
  return (
    <Sheet title="Custom timer" onClose={onClose} footer={<button className="btn primary" disabled={ms < 1000} onClick={() => onStart(ms, label)}>Start</button>}>
      <Field label="Name"><input className="input" placeholder="Cookies, laundry, homework…" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <div className="row">
        <Field label="Hours"><input className="input lg" type="number" min={0} max={48} value={h} onChange={(e) => setH(Number(e.target.value))} /></Field>
        <Field label="Minutes"><input className="input lg" type="number" min={0} max={59} value={m} onChange={(e) => setM(Number(e.target.value))} /></Field>
        <Field label="Seconds"><input className="input lg" type="number" min={0} max={59} value={s} onChange={(e) => setS(Number(e.target.value))} /></Field>
      </div>
    </Sheet>
  );
}

/** Stopwatch runs locally and survives reloads (start time saved on this device). */
function Stopwatch() {
  const [st, setSt] = useState<{ start: number | null; acc: number; laps: number[] }>(() => { try { return JSON.parse(localStorage.getItem('homehub-sw') ?? '') ; } catch { return { start: null, acc: 0, laps: [] }; } });
  const [, tick] = useState(0);
  useEffect(() => { localStorage.setItem('homehub-sw', JSON.stringify(st)); }, [st]);
  useEffect(() => { if (!st.start) return; const i = window.setInterval(() => tick((x) => x + 1), 47); return () => window.clearInterval(i); }, [st.start]);
  const elapsed = st.acc + (st.start ? Date.now() - st.start : 0);
  const cs = Math.floor((elapsed % 1000) / 10);
  return (
    <div className="card col center" style={{ padding: 40, gap: 24 }}>
      <div className="bigclock" style={{ fontSize: 96 }}>{fmtDuration(Math.floor(elapsed / 1000) * 1000 + 999).replace(/^/, '')}<span style={{ fontSize: 48, color: 'var(--muted)' }}>.{String(cs).padStart(2, '0')}</span></div>
      <div className="row">
        <button className="btn lg" onClick={() => st.start ? setSt({ ...st, laps: [elapsed, ...st.laps] }) : setSt({ start: null, acc: 0, laps: [] })}>{st.start ? 'Lap' : 'Reset'}</button>
        <button className="btn lg primary" style={{ minWidth: 160 }} onClick={() => st.start ? setSt({ ...st, start: null, acc: elapsed }) : setSt({ ...st, start: Date.now() })}>{st.start ? 'Stop' : 'Start'}</button>
      </div>
      {st.laps.length > 0 && <div className="col" style={{ width: '100%', maxWidth: 420 }}>{st.laps.map((l, i) => <div key={i} className="list-row tabular" style={{ minHeight: 40 }}><span className="grow muted">Lap {st.laps.length - i}</span><span className="strong">{fmtDuration(l)}</span></div>)}</div>}
    </div>
  );
}

function BigClock() {
  const now = useNow(1000);
  const s = useSettings();
  const [analog, setAnalog] = useState(false);
  const c = clockParts(now);
  const deg = (v: number, max: number) => (v / max) * 360;
  return (
    <div className="card col center" style={{ padding: 40, gap: 20, minHeight: '100%' }}>
      <Seg value={analog ? 'a' : 'd'} onChange={(v) => setAnalog(v === 'a')} options={[{ value: 'd', label: 'Digital' }, { value: 'a', label: 'Analog' }]} />
      {analog ? (
        <svg width="300" height="300" viewBox="-110 -110 220 220" aria-label="Analog clock">
          <circle r="104" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="3" />
          {Array.from({ length: 12 }, (_, i) => <line key={i} x1="0" y1="-92" x2="0" y2="-82" stroke="var(--muted)" strokeWidth="3" transform={`rotate(${i * 30})`} />)}
          <line x1="0" y1="10" x2="0" y2="-55" stroke="var(--text)" strokeWidth="6" strokeLinecap="round" transform={`rotate(${deg(now.getHours() % 12 + now.getMinutes() / 60, 12)})`} />
          <line x1="0" y1="12" x2="0" y2="-80" stroke="var(--text)" strokeWidth="4" strokeLinecap="round" transform={`rotate(${deg(now.getMinutes() + now.getSeconds() / 60, 60)})`} />
          <line x1="0" y1="16" x2="0" y2="-88" stroke="var(--danger)" strokeWidth="2" transform={`rotate(${deg(now.getSeconds(), 60)})`} />
          <circle r="5" fill="var(--danger)" />
        </svg>
      ) : <div className="bigclock" style={{ fontSize: 150 }}>{c.hm}<span style={{ fontSize: 40, color: 'var(--muted)', marginLeft: 10 }}>{c.ap}</span></div>}
      <div style={{ fontSize: 28, fontWeight: 500 }}>{fmtDate(now, 'long')}</div>
      {!!s?.extraClocks?.length && <div className="row wrap" style={{ gap: 30 }}>{s.extraClocks.map((x) => <div key={x.tz} className="col center gap-4"><span className="muted strong">{x.label}</span><span style={{ fontSize: 30 }}>{new Intl.DateTimeFormat([], { timeZone: x.tz, hour: 'numeric', minute: '2-digit', hour12: s.timeFormat !== '24h' }).format(now)}</span></div>)}</div>}
      <button className="btn sm ghost" onClick={() => { playChime(); toast(audioReady() ? 'Sound is working' : 'Tap again to enable sound'); }}>Test alert sound</button>
    </div>
  );
}
