import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Delete, Moon, Sun, X } from 'lucide-react';
import type { Member, Recurrence } from '../lib/types';
import { MEMBER_COLORS } from '../lib/theme';

export function Sheet({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn plain" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---- Promise-based confirm dialog ----
type ConfirmReq = { title: string; message?: string; ok?: string; danger?: boolean; resolve: (v: boolean) => void } | null;
let confirmReq: ConfirmReq = null;
const csubs = new Set<() => void>();
export function confirm(title: string, opts: { message?: string; ok?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => { confirmReq = { title, ...opts, resolve }; csubs.forEach((f) => f()); });
}
export function ConfirmHost() {
  const req = useSyncExternalStore((cb) => { csubs.add(cb); return () => csubs.delete(cb); }, () => confirmReq);
  if (!req) return null;
  const done = (v: boolean) => { req.resolve(v); confirmReq = null; csubs.forEach((f) => f()); };
  return (
    <Sheet title={req.title} onClose={() => done(false)} footer={<>
      <button className="btn" onClick={() => done(false)}>Cancel</button>
      <button className={`btn ${req.danger ? 'danger' : 'primary'}`} onClick={() => done(true)}>{req.ok ?? 'OK'}</button>
    </>}>
      {req.message && <p className="muted">{req.message}</p>}
    </Sheet>
  );
}

export const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) => (
  <button type="button" className={`toggle${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
);

export function ToggleRow({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="row between" style={{ minHeight: 48 }}>
      <div className="col gap-4"><span className="strong">{label}</span>{hint && <span className="small muted">{hint}</span>}</div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => <button key={String(o.value)} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Avatar({ m, size }: { m?: Pick<Member, 'name' | 'color' | 'avatar'> | null; size?: 'sm' | 'lg' | 'xl' }) {
  if (!m) return <span className={`avatar ${size ?? ''}`} style={{ background: 'var(--surface-3)', color: 'var(--muted)' }}>?</span>;
  const emoji = m.avatar && /\p{Extended_Pictographic}/u.test(m.avatar);
  return <span className={`avatar ${size ?? ''}`} style={{ background: m.color }} title={m.name}>{emoji ? m.avatar : (m.avatar || m.name[0]).toUpperCase()}</span>;
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`field ${className ?? ''}`}><span>{label}</span>{children}</label>;
}

export function Empty({ emoji, title, hint, action }: { emoji: string; title: string; hint?: string; action?: ReactNode }) {
  return <div className="empty"><div className="emoji">{emoji}</div><div className="strong" style={{ color: 'var(--text-2)' }}>{title}</div>{hint && <div className="small">{hint}</div>}{action}</div>;
}

export function Swatches({ value, onChange, colors = MEMBER_COLORS }: { value: string; onChange: (c: string) => void; colors?: string[] }) {
  return <div className="swatches">{colors.map((c) => <button key={c} type="button" aria-label={c} className={c === value ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} />)}</div>;
}

export function EmojiPicker({ value, onChange, options }: { value: string; onChange: (e: string) => void; options: string[] }) {
  return <div className="emoji-grid">{options.map((e) => <button key={e} type="button" className={e === value ? 'on' : ''} onClick={() => onChange(e)}>{e}</button>)}</div>;
}

export function MemberPicker({ members, value, onChange, multi = true }: { members: Member[]; value: number[]; onChange: (v: number[]) => void; multi?: boolean }) {
  return (
    <div className="row wrap gap-6">
      {members.map((m) => {
        const on = value.includes(m.id);
        return (
          <button key={m.id} type="button" className={`chip${on ? ' on' : ''}`} style={on ? { background: m.color, color: '#fff' } : undefined}
            onClick={() => onChange(multi ? (on ? value.filter((x) => x !== m.id) : [...value, m.id]) : (on ? [] : [m.id]))}>
            <Avatar m={m} size="sm" />{m.name}
          </button>
        );
      })}
    </div>
  );
}

export function PinPad({ onSubmit, length = 4, error }: { onSubmit: (pin: string) => void; length?: number; error?: string | null }) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const prevErr = useRef(error);
  useEffect(() => {
    if (error && error !== prevErr.current) { setShake(true); setPin(''); window.setTimeout(() => setShake(false), 400); }
    prevErr.current = error;
  }, [error]);
  const press = (d: string) => {
    const next = (pin + d).slice(0, 8);
    setPin(next);
  };
  return (
    <div className="col center" style={{ gap: 6 }}>
      <div className={`pin-dots ${shake ? 'shake' : ''}`}>{Array.from({ length: Math.max(length, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      {error && <div className="error-text">{error}</div>}
      <div className="pinpad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => press(d)}>{d}</button>)}
        <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete"><Delete size={24} /></button>
        <button type="button" onClick={() => press('0')}>0</button>
        <button type="button" onClick={() => { if (pin.length >= 4) { onSubmit(pin); } }} aria-label="Enter" style={{ background: pin.length >= 4 ? 'var(--accent)' : undefined, color: pin.length >= 4 ? 'var(--accent-ink)' : undefined }}><Check size={26} /></button>
      </div>
    </div>
  );
}

/** WMO weather codes → icon + label. */
export function weatherInfo(code: number, isDay = 1): { Icon: typeof Sun; label: string; color: string } {
  if (code === 0) return isDay ? { Icon: Sun, label: 'Clear', color: '#f59e0b' } : { Icon: Moon, label: 'Clear', color: '#818cf8' };
  if (code <= 2) return { Icon: isDay ? CloudSun : Cloud, label: code === 1 ? 'Mostly clear' : 'Partly cloudy', color: '#f59e0b' };
  if (code === 3) return { Icon: Cloud, label: 'Cloudy', color: '#94a3b8' };
  if (code === 45 || code === 48) return { Icon: CloudFog, label: 'Fog', color: '#94a3b8' };
  if (code >= 51 && code <= 57) return { Icon: CloudDrizzle, label: 'Drizzle', color: '#38bdf8' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { Icon: CloudRain, label: code >= 80 ? 'Showers' : 'Rain', color: '#3b82f6' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { Icon: CloudSnow, label: 'Snow', color: '#60a5fa' };
  if (code >= 95) return { Icon: CloudLightning, label: 'Thunderstorms', color: '#8b5cf6' };
  return { Icon: Cloud, label: 'Cloudy', color: '#94a3b8' };
}
export function WeatherIcon({ code, isDay = 1, size = 22 }: { code: number; isDay?: number; size?: number }) {
  const { Icon, color } = weatherInfo(code, isDay);
  return <Icon size={size} color={color} strokeWidth={2} />;
}

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export function RecurrencePicker({ value, onChange, allowNone = true, withEnd = false }: { value: Recurrence | null; onChange: (r: Recurrence | null) => void; allowNone?: boolean; withEnd?: boolean }) {
  const freq = value?.freq ?? 'none';
  return (
    <div className="col">
      <select className="input" value={freq} onChange={(e) => onChange(e.target.value === 'none' ? null : { freq: e.target.value as Recurrence['freq'], interval: 1 })}>
        {allowNone && <option value="none">Does not repeat</option>}
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
        <option value="monthly">Monthly</option>
        <option value="yearly">Yearly</option>
      </select>
      {value && (
        <div className="row wrap">
          <span className="small muted">Every</span>
          <input className="input" style={{ width: 76 }} type="number" min={1} max={99} value={value.interval ?? 1} onChange={(e) => onChange({ ...value, interval: Math.max(1, Number(e.target.value) || 1) })} />
          <span className="small muted">{{ daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)', yearly: 'year(s)' }[value.freq]}</span>
        </div>
      )}
      {value?.freq === 'weekly' && (
        <div className="row gap-6">
          {DAYS.map((d, i) => {
            const on = value.byweekday?.includes(i);
            return <button key={i} type="button" className={`chip${on ? ' on' : ''}`} style={{ width: 40, justifyContent: 'center', padding: 0 }}
              onClick={() => onChange({ ...value, byweekday: on ? value.byweekday!.filter((x) => x !== i) : [...(value.byweekday ?? []), i].sort() })}>{d}</button>;
          })}
        </div>
      )}
      {value && withEnd && (
        <label className="row small muted">Ends
          <input className="input" type="date" style={{ maxWidth: 200 }} value={value.until ?? ''} onChange={(e) => onChange({ ...value, until: e.target.value || null })} />
        </label>
      )}
    </div>
  );
}

export function Spinner() {
  return <div className="empty"><div className="muted small">Loading…</div></div>;
}
