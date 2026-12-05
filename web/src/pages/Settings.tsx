import { Suspense, lazy, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, LogOut, RotateCcw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { can, useLayouts, useMe, usePhotos, useSettings } from '../lib/hooks';
import { ACCENTS, BACKGROUNDS } from '../lib/theme';
import type { DeviceProfile, Theme } from '../lib/types';
import { NAV, saveLocalProfile, useProfile } from '../App';
import { Field, Seg, Spinner, Swatches, ToggleRow, confirm } from '../components/ui';
import { requestUnlock } from '../components/Unlock';
import { toast } from '../components/Toast';
import { audioReady, playChime } from '../lib/sound';

const CalendarAccounts = lazy(() => import('../admin/Calendars').then((m) => ({ default: m.CalendarAccounts })));

const STYLES = [{ value: 'default', label: 'Classic' }, { value: 'minimal', label: 'Minimal' }, { value: 'colorful', label: 'Colorful' }, { value: 'seasonal', label: 'Seasonal' }];
const IDLE = [{ v: 0, l: 'Never' }, { v: 120, l: '2 min' }, { v: 300, l: '5 min' }, { v: 600, l: '10 min' }, { v: 1800, l: '30 min' }];

export default function SettingsPage() {
  const me = useMe().data;
  const settings = useSettings();
  const { profile, isDisplay } = useProfile();
  const layouts = useLayouts().data ?? [];
  const albums = usePhotos().data?.albums ?? [];
  const qc = useQueryClient();
  const nav = useNavigate();
  const theme: Theme = profile.theme ?? settings?.defaultTheme ?? { mode: 'auto', accent: '#6366f1', style: 'default' };
  const night = profile.nightMode ?? { enabled: false, start: '22:00', end: '06:30', dim: 0.6 };
  const modules = profile.modules ?? settings?.modules ?? NAV.map((n) => n.key);

  /** Displays store their look on the server (so it survives Safari clearing data); personal browsers keep it locally. */
  const save = async (patch: Partial<DeviceProfile>) => {
    const next = { ...profile, ...patch };
    if (!isDisplay) { saveLocalProfile(next); return; }
    if (!can(me, 'manage') && !await requestUnlock()) return;
    try { await api.put('/api/device/profile', next); await qc.invalidateQueries({ queryKey: ['me'] }); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const setTheme = (p: Partial<Theme>) => save({ theme: { ...theme, ...p } });

  return (
    <div className="page">
      <div className="page-head"><h1>Settings</h1></div>
      <div className="page-body scroll col gap-16" style={{ maxWidth: 860 }}>
        <div className="banner info">{isDisplay ? <>These settings apply to this display, <b>{me?.auth?.device?.name}</b>. Changing them needs a grown-up unlock.</> : 'These settings apply to this browser only.'}</div>

        <section className="card col gap-12">
          <h3>Appearance</h3>
          <Field label="Light or dark"><Seg value={theme.mode} onChange={(mode) => setTheme({ mode })} options={[{ value: 'auto', label: 'Auto (by time of day)' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Field>
          <Field label="Style"><Seg value={theme.style || 'default'} onChange={(style) => setTheme({ style })} options={STYLES} /></Field>
          {theme.style !== 'seasonal' && <Field label="Accent color"><Swatches value={theme.accent} onChange={(accent) => setTheme({ accent })} colors={ACCENTS} /></Field>}
          <Field label="Background">
            <div className="row wrap gap-6">{Object.keys(BACKGROUNDS).map((b) => (
              <button key={b} className={`chip${(profile.background ?? 'none') === b ? ' on' : ''}`} onClick={() => save({ background: b })}>
                <span style={{ width: 16, height: 16, borderRadius: 8, background: BACKGROUNDS[b] === 'none' ? 'var(--surface-3)' : BACKGROUNDS[b], display: 'inline-block' }} />{b[0].toUpperCase() + b.slice(1)}
              </button>))}</div>
          </Field>
          {profile.theme && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => save({ theme: undefined })}><RotateCcw size={14} />Use household default</button>}
        </section>

        <section className="card col gap-12">
          <h3>Home screen</h3>
          <Field label="Dashboard layout">
            <select className="input" value={profile.layoutId ?? settings?.defaultLayoutId ?? ''} onChange={(e) => save({ layoutId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Household default</option>
              {layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
          <Field label="Sections shown in the menu">
            <div className="row wrap gap-6">{NAV.filter((n) => n.key !== 'home' && (settings?.modules ?? []).includes(n.key)).map((n) => {
              const on = modules.includes(n.key);
              return <button key={n.key} className={`chip${on ? ' on' : ''}`} onClick={() => save({ modules: on ? modules.filter((m) => m !== n.key) : [...modules, n.key] })}><n.Icon size={14} />{n.label}</button>;
            })}</div>
          </Field>
          {profile.modules && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => save({ modules: undefined })}><RotateCcw size={14} />Show all household sections</button>}
        </section>

        {isDisplay && (
          <section className="card col gap-12">
            <h3>Screensaver &amp; night mode</h3>
            <Field label="When idle, show"><Seg value={profile.screensaver ?? 'photos'} onChange={(screensaver) => save({ screensaver })} options={[{ value: 'photos', label: 'Photo frame' }, { value: 'clock', label: 'Clock' }, { value: 'off', label: 'Nothing' }]} /></Field>
            <Field label="After"><Seg value={profile.idleTimeoutSec ?? 300} onChange={(idleTimeoutSec) => save({ idleTimeoutSec })} options={IDLE.map((x) => ({ value: x.v, label: x.l }))} /></Field>
            {(profile.screensaver ?? 'photos') === 'photos' && (
              <Field label="Photos from">
                <select className="input" value={profile.albumId ?? ''} onChange={(e) => save({ albumId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">All photos</option>{albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
            )}
            <ToggleRow label="Dim the screen at night" hint="Darkens the display overnight. iPadOS controls the real backlight; this only dims what HomeHub shows." on={night.enabled} onChange={(enabled) => save({ nightMode: { ...night, enabled } })} />
            {night.enabled && (
              <div className="form-grid">
                <Field label="From"><input className="input" type="time" value={night.start} onChange={(e) => save({ nightMode: { ...night, start: e.target.value } })} /></Field>
                <Field label="Until"><input className="input" type="time" value={night.end} onChange={(e) => save({ nightMode: { ...night, end: e.target.value } })} /></Field>
                <Field label="Darkness"><input type="range" min={0.2} max={0.85} step={0.05} value={night.dim} onChange={(e) => save({ nightMode: { ...night, dim: Number(e.target.value) } })} /></Field>
              </div>
            )}
          </section>
        )}

        <section className="card col gap-12">
          <h3>Sound</h3>
          <p className="small muted">Timer alarms and chore chimes play only while HomeHub is open on screen. Safari blocks sound until the screen has been tapped once after loading.</p>
          <div className="row"><button className="btn" onClick={() => playChime()}>Play test sound</button><span className="small muted">{audioReady() ? 'Sound is enabled on this device' : 'Tap the button to enable sound'}</span></div>
        </section>

        {!isDisplay && me?.auth?.member && me.auth.member.role !== 'child' && (
          <section className="card col gap-12" id="my-calendars">
            <h3>My calendars</h3>
            <Suspense fallback={<Spinner />}><CalendarAccounts personal /></Suspense>
          </section>
        )}
        {isDisplay && (
          <section className="card col gap-6">
            <h3>My calendars</h3>
            <p className="small muted">To connect your own Google, Outlook or iCloud calendar, sign in to HomeHub on your phone or computer and open <b>Settings › My calendars</b>. Calendar passwords and sign-ins are never entered on the shared wall display.</p>
          </section>
        )}

        <Account isDisplay={isDisplay} onSignedOut={() => nav('/')} />

        {isDisplay && <IpadTips />}
      </div>
    </div>
  );
}

function Account({ isDisplay, onSignedOut }: { isDisplay: boolean; onSignedOut: () => void }) {
  const me = useMe().data;
  const qc = useQueryClient();
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [busy, setBusy] = useState(false);
  const member = me?.auth?.member;
  const logout = async () => {
    if (!await confirm(isDisplay ? 'Unpair this display?' : 'Sign out?', { message: isDisplay ? 'You will need a new pairing code from an admin to use it again.' : undefined, ok: isDisplay ? 'Unpair' : 'Sign out', danger: isDisplay })) return;
    await api.post('/api/auth/logout').catch(() => undefined);
    qc.clear(); localStorage.removeItem('homehub-cache'); onSignedOut(); window.location.reload();
  };
  const change = async () => {
    setBusy(true);
    try { await api.post('/api/auth/password', { current: cur, next }); setCur(''); setNext(''); toast('Password changed. Other devices were signed out.'); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <section className="card col gap-12">
      <h3>{isDisplay ? 'This display' : 'Your account'}</h3>
      {member && <p>Signed in as <b>{member.name}</b> ({member.role})</p>}
      {isDisplay && me?.auth?.device?.readOnly && <p className="small muted">This display is set to view-only by an admin.</p>}
      {member && !isDisplay && (
        <div className="form-grid">
          <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password (8+ characters)"><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <button className="btn" disabled={busy || !cur || next.length < 8} onClick={change} style={{ alignSelf: 'end' }}>Change password</button>
        </div>
      )}
      <div className="row wrap">
        {isDisplay && me?.auth?.elevatedUntil && me.auth.elevatedUntil > Date.now() && <button className="btn" onClick={() => api.post('/api/auth/lock').then(() => qc.invalidateQueries())}><Lock size={16} />Lock now</button>}
        <button className="btn danger" onClick={logout}><LogOut size={16} />{isDisplay ? 'Unpair this display' : 'Sign out'}</button>
      </div>
    </section>
  );
}

function IpadTips() {
  return (
    <section className="card col gap-6">
      <h3>Wall display tips</h3>
      <ul style={{ paddingLeft: 20, lineHeight: 1.6 }}>
        <li>In Safari, tap Share › <b>Add to Home Screen</b> and open HomeHub from that icon for a full-screen app.</li>
        <li>Settings › Display &amp; Brightness › <b>Auto-Lock: Never</b> keeps the screen on while plugged in.</li>
        <li>Settings › Accessibility › <b>Guided Access</b> locks the iPad to HomeHub (triple-click the Home button to start).</li>
        <li>Timer sounds need HomeHub open on screen; iPadOS does not let web apps ring in the background.</li>
        <li>See IPAD_SETUP.md in the HomeHub docs for the full checklist.</li>
      </ul>
    </section>
  );
}
