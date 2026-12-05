import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MonitorSmartphone, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useLayouts, useMe, useMembers, useSettings } from '../lib/hooks';
import { ago, fmtDate } from '../lib/format';
import type { DeviceProfile, Member, Settings } from '../lib/types';
import { Avatar, EmojiPicker, Empty, Field, Seg, Sheet, Spinner, Swatches, ToggleRow, confirm } from '../components/ui';
import { toast } from '../components/Toast';
import { ACCENTS } from '../lib/theme';
import { NAV } from '../App';

const CalendarsAdmin = lazy(() => import('./Calendars'));
const SystemAdmin = lazy(() => import('./System'));
const SmartHomeAdmin = lazy(() => import('./SmartHomeAdmin'));

const TABS = [
  { to: '/admin', label: 'Household', end: true }, { to: '/admin/members', label: 'Family' }, { to: '/admin/devices', label: 'Displays' },
  { to: '/admin/calendars', label: 'Calendars' }, { to: '/admin/smarthome', label: 'Smart home' }, { to: '/admin/system', label: 'System' },
];

export default function AdminPage() {
  const me = useMe().data;
  if (!can(me, 'admin')) return <div className="page"><div className="card"><Empty emoji="🔒" title="Admins only" hint="Sign in as a HomeHub administrator to manage the household." /></div></div>;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Admin</h1>
        <div className="tabs-inline">{TABS.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `chip${isActive ? ' on' : ''}`}>{t.label}</NavLink>)}</div>
      </div>
      <div className="page-body scroll">
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route index element={<General />} />
            <Route path="members" element={<Members />} />
            <Route path="devices" element={<Devices />} />
            <Route path="calendars" element={<CalendarsAdmin />} />
            <Route path="smarthome" element={<SmartHomeAdmin />} />
            <Route path="system" element={<SystemAdmin />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  );
}

// ---------------- Household settings ----------------
function General() {
  const s = useSettings();
  const layouts = useLayouts().data ?? [];
  const qc = useQueryClient();
  const [f, setF] = useState<Settings | null>(null);
  const [loc, setLoc] = useState('');
  const [results, setResults] = useState<{ name: string; lat: number; lon: number }[]>([]);
  useEffect(() => { if (s && !f) setF(s); }, [s, f]);
  if (!f) return <Spinner />;
  const set = (p: Partial<Settings>) => setF({ ...f, ...p });
  const save = async () => {
    const { smarthomeConfigured: _ignored, ...body } = f;
    try { await api.put('/api/settings', body); await qc.invalidateQueries({ queryKey: ['me'] }); toast('Settings saved'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const search = async () => {
    try { setResults(await api.get(`/api/weather/geocode?q=${encodeURIComponent(loc)}`)); } catch (e) { toast((e as Error).message, 'error'); }
  };
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [f.timezone];
  return (
    <div className="col gap-16" style={{ maxWidth: 900 }}>
      <section className="card col gap-12">
        <h3>Household</h3>
        <div className="form-grid">
          <Field label="Household name"><input className="input" value={f.householdName} onChange={(e) => set({ householdName: e.target.value })} /></Field>
          <Field label="Time zone"><select className="input" value={f.timezone} onChange={(e) => set({ timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
          <Field label="Units"><Seg value={f.units} onChange={(units) => set({ units })} options={[{ value: 'imperial', label: '°F, mph' }, { value: 'metric', label: '°C, km/h' }]} /></Field>
          <Field label="Clock"><Seg value={f.timeFormat} onChange={(timeFormat) => set({ timeFormat })} options={[{ value: '12h', label: '12-hour' }, { value: '24h', label: '24-hour' }]} /></Field>
          <Field label="Dates"><Seg value={f.dateFormat} onChange={(dateFormat) => set({ dateFormat })} options={[{ value: 'mdy', label: 'Jan 5' }, { value: 'dmy', label: '5 Jan' }, { value: 'ymd', label: '2026-01-05' }]} /></Field>
          <Field label="Week starts"><Seg value={f.weekStart} onChange={(weekStart) => set({ weekStart })} options={[{ value: 0, label: 'Sunday' }, { value: 1, label: 'Monday' }]} /></Field>
        </div>
      </section>
      <section className="card col gap-12">
        <h3>Weather location</h3>
        <p className="small muted">{f.location ? `Currently ${f.location.name} (${f.location.lat.toFixed(2)}, ${f.location.lon.toFixed(2)})` : 'Not set — the weather widget stays empty until you choose a place.'} Weather comes from Open-Meteo; US severe-weather alerts from the National Weather Service.</p>
        <div className="row"><input className="input grow" placeholder="City or ZIP code" value={loc} onChange={(e) => setLoc(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} /><button className="btn" onClick={search} disabled={!loc.trim()}>Search</button></div>
        {results.map((r) => <button key={`${r.lat},${r.lon}`} className="list-row" style={{ textAlign: 'left' }} onClick={() => { set({ location: r }); setResults([]); }}>{r.name}</button>)}
      </section>
      <section className="card col gap-12">
        <h3>Features</h3>
        <div className="row wrap gap-6">{NAV.filter((n) => n.key !== 'home').map((n) => {
          const on = f.modules.includes(n.key);
          return <button key={n.key} className={`chip${on ? ' on' : ''}`} onClick={() => set({ modules: on ? f.modules.filter((m) => m !== n.key) : [...f.modules, n.key] })}><n.Icon size={14} />{n.label}</button>;
        })}</div>
        <ToggleRow label="Chore points & rewards" on={f.rewardsEnabled} onChange={(rewardsEnabled) => set({ rewardsEnabled })} />
        <div className="form-grid">
          <Field label="Default dashboard"><select className="input" value={f.defaultLayoutId ?? ''} onChange={(e) => set({ defaultLayoutId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">First layout</option>{layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Photo frame: seconds per photo"><input className="input" type="number" min={5} max={3600} value={f.photoIntervalSec} onChange={(e) => set({ photoIntervalSec: Number(e.target.value) })} /></Field>
          <Field label="Photo storage limit (MB)"><input className="input" type="number" min={50} max={100000} value={f.photoStorageLimitMb} onChange={(e) => set({ photoStorageLimitMb: Number(e.target.value) })} /></Field>
        </div>
      </section>
      <section className="card col gap-12">
        <h3>Default look</h3>
        <p className="small muted">Used by displays and browsers that haven’t picked their own theme.</p>
        <Seg value={f.defaultTheme.mode} onChange={(mode) => set({ defaultTheme: { ...f.defaultTheme, mode } })} options={[{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <Seg value={f.defaultTheme.style || 'default'} onChange={(style) => set({ defaultTheme: { ...f.defaultTheme, style } })} options={[{ value: 'default', label: 'Classic' }, { value: 'minimal', label: 'Minimal' }, { value: 'colorful', label: 'Colorful' }, { value: 'seasonal', label: 'Seasonal' }]} />
        <Swatches value={f.defaultTheme.accent} colors={ACCENTS} onChange={(accent) => set({ defaultTheme: { ...f.defaultTheme, accent } })} />
      </section>
      <section className="card col gap-12">
        <h3>World clocks</h3>
        {f.extraClocks.map((c, i) => (
          <div key={i} className="row">
            <input className="input" style={{ maxWidth: 180 }} value={c.label} placeholder="Grandma" onChange={(e) => set({ extraClocks: f.extraClocks.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
            <select className="input grow" value={c.tz} onChange={(e) => set({ extraClocks: f.extraClocks.map((x, j) => j === i ? { ...x, tz: e.target.value } : x) })}>{zones.map((z) => <option key={z}>{z}</option>)}</select>
            <button className="icon-btn" aria-label="Remove" onClick={() => set({ extraClocks: f.extraClocks.filter((_, j) => j !== i) })}><Trash2 size={18} /></button>
          </div>
        ))}
        {f.extraClocks.length < 4 && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ extraClocks: [...f.extraClocks, { label: '', tz: f.timezone }] })}><Plus size={14} />Add clock</button>}
      </section>
      <div className="row" style={{ position: 'sticky', bottom: 0, paddingBottom: 6 }}><span className="grow" /><button className="btn primary lg" onClick={save}>Save household settings</button></div>
    </div>
  );
}

// ---------------- Family members ----------------
function Members() {
  const members = useMembers().data ?? [];
  const me = useMe().data;
  const [edit, setEdit] = useState<Member | 'new' | null>(null);
  return (
    <div className="col gap-16" style={{ maxWidth: 900 }}>
      <div className="row"><span className="grow muted">Adults with a PIN can unlock settings on wall displays. Adults with a password can sign in on their own phone or computer and connect their calendars in Settings › My calendars. Children can check off chores and tasks but can’t change settings.</span><button className="btn primary" onClick={() => setEdit('new')}><Plus size={17} />Add person</button></div>
      <div className="card">
        {members.map((m) => (
          <button key={m.id} className="list-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setEdit(m)}>
            <Avatar m={m} />
            <span className="grow col gap-4"><span className="title">{m.name}{m.id === me?.auth?.member?.id ? ' (you)' : ''}</span>
              <span className="small muted">{m.role === 'admin' ? 'Administrator' : m.role === 'adult' ? 'Adult' : 'Child'}{m.birthday ? ` · born ${fmtDate(new Date(`${m.birthday}T12:00`), 'medium')}` : ''}</span></span>
            {!!m.hasPassword && <span className="chip"><KeyRound size={13} />Password</span>}
            {!!m.hasPin && <span className="chip">PIN</span>}
          </button>
        ))}
      </div>
      {edit && <MemberEditor m={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function MemberEditor({ m, onClose }: { m: Member | null; onClose: () => void }) {
  const act = useAct();
  const me = useMe().data;
  const [f, setF] = useState({ name: m?.name ?? '', color: m?.color ?? '#3b82f6', avatar: m?.avatar ?? '😀', birthday: m?.birthday ?? '', role: m?.role ?? 'child' as Member['role'] });
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [clearPw, setClearPw] = useState(false);
  const [clearPin, setClearPin] = useState(false);
  const save = () => {
    const body: Record<string, unknown> = { ...f, birthday: f.birthday || null };
    if (password) body.password = password; else if (clearPw) body.password = null;
    if (pin) body.pin = pin; else if (clearPin) body.pin = null;
    act.mutate(() => m ? api.put(`/api/members/${m.id}`, body) : api.post('/api/members', body), { onSuccess: onClose });
  };
  return (
    <Sheet title={m ? `Edit ${m.name}` : 'Add a family member'} onClose={onClose} footer={<>
      {m && m.id !== me?.auth?.member?.id && <button className="btn danger left" onClick={async () => { if (await confirm(`Remove ${m.name}?`, { message: 'Their sign-ins are ended. Past chores and events stay but are no longer assigned to them.', danger: true, ok: 'Remove' })) act.mutate(() => api.del(`/api/members/${m.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Remove</button>}
      <button className="btn primary" disabled={!f.name.trim() || (!!pin && !/^\d{4,8}$/.test(pin)) || (!!password && password.length < 8)} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Birthday (optional)"><input className="input" type="date" value={f.birthday} onChange={(e) => setF({ ...f, birthday: e.target.value })} /></Field>
      </div>
      <Field label="Role"><Seg value={f.role} onChange={(role) => setF({ ...f, role })} options={[{ value: 'child', label: 'Child' }, { value: 'adult', label: 'Adult' }, { value: 'admin', label: 'Administrator' }]} /></Field>
      <Field label="Color"><Swatches value={f.color} onChange={(color) => setF({ ...f, color })} /></Field>
      <Field label="Avatar"><EmojiPicker value={f.avatar} onChange={(avatar) => setF({ ...f, avatar })} options={['😀', '😎', '🤓', '🥳', '👩', '👨', '👧', '👦', '👵', '👴', '🧒', '👶', '🦊', '🐱', '🐶', '🦄', '🐼', '🐸', '⚽', '🎨', '🎸', '🚀', '🌸', '⭐']} /></Field>
      {f.role !== 'child' && (
        <>
          <Field label={m?.hasPassword ? 'New password (leave blank to keep)' : 'Password for signing in on phones and computers (8+ characters)'}>
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {!!m?.hasPassword && !password && <ToggleRow label="Remove password" hint="They won’t be able to sign in on personal devices" on={clearPw} onChange={setClearPw} />}
        </>
      )}
      <Field label={m?.hasPin ? 'New PIN (leave blank to keep)' : f.role === 'child' ? 'PIN (optional, 4–8 digits)' : 'PIN for unlocking wall displays (4–8 digits)'}>
        <input className="input" inputMode="numeric" pattern="\d*" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} />
      </Field>
      {!!m?.hasPin && !pin && <ToggleRow label="Remove PIN" on={clearPin} onChange={setClearPin} />}
    </Sheet>
  );
}

// ---------------- Displays & sessions ----------------
interface Device { id: number; name: string; read_only: number; created_at: number; last_seen: number | null; profile: DeviceProfile }
interface SessionRow { id: string; member_name: string | null; device_name: string | null; created_at: number; last_seen: number; user_agent: string | null; ip: string | null }

function Devices() {
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api.get<Device[]>('/api/devices') });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<SessionRow[]>('/api/sessions') });
  const layouts = useLayouts().data ?? [];
  const act = useAct();
  const [pair, setPair] = useState(false);
  const [edit, setEdit] = useState<Device | null>(null);
  return (
    <div className="col gap-16" style={{ maxWidth: 900 }}>
      <div className="row"><span className="grow muted">Pair a wall display (like the kitchen iPad) once. It stays signed in without anyone’s password.</span><button className="btn primary" onClick={() => setPair(true)}><MonitorSmartphone size={17} />Pair a display</button></div>
      <div className="card">
        {(devices.data ?? []).length === 0 ? <Empty emoji="📱" title="No displays paired yet" /> : devices.data!.map((d) => (
          <button key={d.id} className="list-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setEdit(d)}>
            <MonitorSmartphone size={22} className="muted" />
            <span className="grow col gap-4"><span className="title">{d.name}</span><span className="small muted">{d.last_seen ? `Active ${ago(d.last_seen)}` : 'Never connected'} · {layouts.find((l) => l.id === d.profile.layoutId)?.name ?? 'Default layout'}</span></span>
            {!!d.read_only && <span className="chip">View only</span>}
          </button>
        ))}
      </div>
      <div className="card">
        <div className="card-head"><h3>Signed-in sessions</h3></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead><tr><th>Who</th><th>Device</th><th>Last active</th><th /></tr></thead>
            <tbody>{(sessions.data ?? []).map((s) => (
              <tr key={s.id}>
                <td>{s.device_name ? `🖥️ ${s.device_name}` : s.member_name ?? '—'}</td>
                <td className="small muted">{(s.user_agent ?? '').replace(/^Mozilla\/5\.0 \(([^)]+)\).*$/, '$1').slice(0, 60)}{s.ip ? ` · ${s.ip}` : ''}</td>
                <td className="small">{ago(s.last_seen)}</td>
                <td><button className="btn sm" onClick={async () => { if (await confirm('Sign out this session?', { ok: 'Sign out', danger: true })) act.mutate(() => api.del(`/api/sessions/${encodeURIComponent(s.id)}`)); }}>Sign out</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      {pair && <PairDisplay onClose={() => setPair(false)} />}
      {edit && <DeviceEditor d={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function PairDisplay({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('Kitchen display');
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const create = async () => { try { setCode(await api.post('/api/devices/pairing-code', { name })); } catch (e) { toast((e as Error).message, 'error'); } };
  return (
    <Sheet title="Pair a wall display" onClose={onClose} footer={!code ? <button className="btn primary" disabled={!name.trim()} onClick={create}>Get pairing code</button> : <button className="btn" onClick={onClose}>Done</button>}>
      {!code ? (
        <Field label="Display name"><input className="input lg" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      ) : (
        <>
          <ol style={{ paddingLeft: 20, lineHeight: 1.7 }}>
            <li>On the iPad, open Safari and go to <span className="kbd">{window.location.origin}/display</span></li>
            <li>Choose <b>Wall display</b> and enter this code:</li>
          </ol>
          <div className="code-box">{code.code}</div>
          <p className="small muted center">The code works once and expires at {new Date(code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>
        </>
      )}
    </Sheet>
  );
}

function DeviceEditor({ d, onClose }: { d: Device; onClose: () => void }) {
  const act = useAct();
  const layouts = useLayouts().data ?? [];
  const [name, setName] = useState(d.name);
  const [readOnly, setReadOnly] = useState(!!d.read_only);
  const [layoutId, setLayoutId] = useState<number | null>(d.profile.layoutId ?? null);
  const save = () => act.mutate(() => api.put(`/api/devices/${d.id}`, { name, readOnly, profile: { ...d.profile, layoutId } }), { onSuccess: onClose });
  return (
    <Sheet title={d.name} onClose={onClose} footer={<>
      <button className="btn danger left" onClick={async () => { if (await confirm(`Unpair ${d.name}?`, { message: 'It is signed out immediately and needs a new pairing code to come back.', danger: true, ok: 'Unpair' })) act.mutate(() => api.del(`/api/devices/${d.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Unpair</button>
      <button className="btn primary" onClick={save}>Save</button></>}>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Dashboard layout"><select className="input" value={layoutId ?? ''} onChange={(e) => setLayoutId(e.target.value ? Number(e.target.value) : null)}><option value="">Household default</option>{layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
      <ToggleRow label="View only" hint="Nobody can change anything from this display, even with a PIN" on={readOnly} onChange={setReadOnly} />
      <p className="small muted">Theme, screensaver and night mode are set on the display itself under Settings (after a grown-up unlock).</p>
    </Sheet>
  );
}
