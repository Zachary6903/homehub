import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Plus, RefreshCw, Trash2, Upload, WifiOff } from 'lucide-react';
import { api } from '../lib/api';
import { useAct, useMe, useMembers } from '../lib/hooks';
import { ago } from '../lib/format';
import { Empty, Field, MemberPicker, Seg, Sheet, Spinner, Swatches, ToggleRow, confirm } from '../components/ui';
import { toast } from '../components/Toast';

interface AdminCal { id: number; name: string; color: string; memberId: number | null; enabled: boolean; readOnly: boolean; privacy: 'household' | 'busy' | 'private'; allowedMembers: number[]; hiddenDevices: number[]; kind: string; eventCount: number }
interface Account { id: number; provider: string; name: string; ownerMemberId: number | null; status: string; lastSyncAt: number | null; lastError: string | null; nextSyncAt: number | null; syncIntervalMin: number; detail: string | null; calendars: AdminCal[] }
interface Resp { accounts: Account[]; oauth: { google: { clientId: string; redirectUri: string; hasSecret: boolean } | null; microsoft: { clientId: string; tenant: string } | null } }

const PROVIDER: Record<string, string> = { local: 'HomeHub', ics: 'Subscribed link (ICS)', caldav: 'CalDAV', icloud: 'iCloud', google: 'Google', microsoft: 'Microsoft 365 / Outlook' };
type Privacy = AdminCal['privacy'];
/** Extra fields sent when connecting a new account: whose it is and who sees its calendars. */
interface NewOpts { personal: boolean; privacy: Privacy }

export default function CalendarsAdmin() { return <CalendarAccounts />; }

/**
 * Calendar connections. The admin view manages every account; `personal` shows only the signed-in person's own
 * accounts (Settings › My calendars), whose calendars belong to them.
 */
export function CalendarAccounts({ personal = false }: { personal?: boolean }) {
  const q = useQuery({ queryKey: ['cal-accounts', personal ? 'mine' : 'all'], queryFn: () => api.get<Resp>(`/api/calendar/accounts${personal ? '?mine=1' : ''}`), refetchInterval: (qq) => qq.state.data?.accounts.some((a) => a.status === 'syncing') ? 3000 : false });
  const members = useMembers().data ?? [];
  const isAdmin = useMe().data?.auth?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [oauth, setOauth] = useState(false);
  const [cal, setCal] = useState<{ c: AdminCal; provider: string } | null>(null);
  const [reconnect, setReconnect] = useState<Account | null>(null);
  const act = useAct();
  useEffect(() => {
    if (params.get('connected')) { toast('Google calendar connected'); setParams({}); }
    else if (params.get('error')) { toast(`Google sign-in failed: ${params.get('error')}`, 'error'); setParams({}); }
  }, [params, setParams]);
  if (!q.data) return <Spinner />;
  const { accounts, oauth: cfg } = q.data;
  const owner = (a: Account) => a.ownerMemberId ? members.find((m) => m.id === a.ownerMemberId)?.name : null;
  return (
    <div className="col gap-16" style={{ maxWidth: 960 }}>
      <div className="row wrap">
        <span className="grow muted">{personal
          ? 'Connect your own Google, Outlook, iCloud or other calendar. Its events show on HomeHub in your color, and you choose who sees the details. Only you and HomeHub administrators can manage these connections.'
          : 'Connect calendars for the whole family. Adults can also connect their own calendars from Settings › My calendars. HomeHub keeps a private copy on your server and checks for changes every few minutes.'}</span>
        {!personal && <button className="btn" onClick={() => setOauth(true)}>Google / Microsoft setup</button>}
        <button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} />{personal ? 'Connect a calendar' : 'Add calendar'}</button>
      </div>
      {personal && accounts.length === 0 && <Empty emoji="📅" title="No calendars connected yet" />}
      {accounts.map((a) => (
        <section key={a.id} className="card col gap-6">
          <div className="row wrap">
            <div className="grow col gap-4">
              <span className="strong" style={{ fontSize: 17 }}>{a.name}</span>
              <span className="small muted">{PROVIDER[a.provider] ?? a.provider}{a.detail ? ` · ${a.detail}` : ''}{!personal && owner(a) ? ` · ${owner(a)}’s own account` : ''}</span>
            </div>
            {a.provider !== 'local' && <>
              <Status a={a} />
              <button className="btn sm" disabled={a.status === 'syncing'} onClick={() => act.mutate(() => api.post(`/api/calendar/accounts/${a.id}/sync`))}><RefreshCw size={14} className={a.status === 'syncing' ? 'spin' : ''} />Sync</button>
              {(a.status === 'reauth' || a.status === 'error') && a.provider !== 'ics' && <button className="btn sm soft" onClick={() => setReconnect(a)}>Reconnect</button>}
              <button className="icon-btn" aria-label="Remove account" onClick={async () => { if (await confirm(`Disconnect ${a.name}?`, { message: 'HomeHub removes its copy of these calendars. Nothing is deleted from your account.', danger: true, ok: 'Disconnect' })) act.mutate(() => api.del(`/api/calendar/accounts/${a.id}`)); }}><Trash2 size={18} /></button>
            </>}
            {a.provider === 'local' && <NewLocalCalendar />}
          </div>
          {a.lastError && a.status !== 'offline' && <div className="banner error small">{a.lastError}</div>}
          {a.calendars.length === 0 ? <span className="small faint">No calendars found in this account.</span> : a.calendars.map((c) => (
            <button key={c.id} className="list-row" style={{ width: '100%', textAlign: 'left', opacity: c.enabled ? 1 : 0.55 }} onClick={() => setCal({ c, provider: a.provider })}>
              <span style={{ width: 14, height: 14, borderRadius: 7, background: c.color, flexShrink: 0 }} />
              <span className="grow col gap-4"><span className="title">{c.name}</span>
                <span className="small muted">{!c.enabled ? 'Hidden from HomeHub' : `${c.eventCount} events · ${c.privacy === 'household' ? 'Everyone sees details' : c.privacy === 'busy' ? 'Shown as “Busy”' : 'Private to chosen people'}`}{c.readOnly ? ' · read-only' : ''}</span></span>
            </button>
          ))}
        </section>
      ))}
      {adding && <AddAccount cfg={cfg} personal={personal} onClose={() => setAdding(false)} onNeedOauth={() => { if (personal) { toast(isAdmin ? 'Set up this sign-in first in Admin › Calendars › Google / Microsoft setup' : 'Ask your HomeHub administrator to set up this sign-in first', 'error'); return; } setAdding(false); setOauth(true); }} isAdmin={isAdmin} />}
      {oauth && <OauthConfig cfg={cfg} onClose={() => setOauth(false)} />}
      {cal && <CalendarEditor c={cal.c} provider={cal.provider} personal={personal} onClose={() => setCal(null)} />}
      {reconnect && <Reconnect a={reconnect} cfg={cfg} onClose={() => setReconnect(null)} />}
    </div>
  );
}

function Status({ a }: { a: Account }) {
  if (a.status === 'syncing') return <span className="chip"><RefreshCw size={13} className="spin" />Syncing</span>;
  if (a.status === 'reauth') return <span className="chip" style={{ color: 'var(--danger)' }}><AlertTriangle size={13} />Needs sign-in</span>;
  if (a.status === 'offline') return <span className="chip" title="Saved events still show. HomeHub syncs again when the internet is back."><WifiOff size={13} />Offline · will sync when connected</span>;
  if (a.status === 'error') return <span className="chip" style={{ color: 'var(--warn)' }}><AlertTriangle size={13} />Error</span>;
  return <span className="chip" title={a.lastSyncAt ? new Date(a.lastSyncAt).toLocaleString() : undefined}><CheckCircle2 size={13} color="var(--ok)" />{a.lastSyncAt ? `Synced ${ago(a.lastSyncAt)}` : 'Waiting'}</span>;
}

function NewLocalCalendar() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#10b981');
  const act = useAct();
  return <>
    <button className="btn sm" onClick={() => setOpen(true)}><Plus size={14} />New calendar</button>
    {open && <Sheet title="New HomeHub calendar" onClose={() => setOpen(false)} footer={<button className="btn primary" disabled={!name.trim()} onClick={() => act.mutate(() => api.post('/api/calendar/calendars', { name, color }), { onSuccess: () => setOpen(false) })}>Create</button>}>
      <input className="input lg" placeholder="Soccer, School, Work shifts…" value={name} onChange={(e) => setName(e.target.value)} />
      <Swatches value={color} onChange={setColor} />
    </Sheet>}
  </>;
}

function CalendarEditor({ c, provider, personal, onClose }: { c: AdminCal; provider: string; personal: boolean; onClose: () => void }) {
  const members = useMembers().data ?? [];
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api.get<{ id: number; name: string }[]>('/api/devices'), enabled: !personal }).data ?? [];
  const act = useAct();
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState(c);
  const isLocal = provider === 'local' && c.kind === 'normal';
  const save = () => act.mutate(() => api.put(`/api/calendar/calendars/${c.id}`, { name: f.name, color: f.color, enabled: f.enabled, readOnly: f.readOnly, privacy: f.privacy, allowedMembers: f.allowedMembers,
    ...(personal ? {} : { memberId: f.memberId, hiddenDevices: f.hiddenDevices }) }), { onSuccess: onClose });
  const importIcs = async (file: File | undefined) => {
    if (!file) return;
    const form = new FormData(); form.append('file', file, file.name);
    try { const r = await api.upload<{ imported: number }>(`/api/calendar/calendars/${c.id}/import`, form); toast(`Imported ${r.imported} events`); act.mutate(async () => undefined); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <Sheet title={c.name} wide onClose={onClose} footer={<>
      <a className="btn left" href={`/api/calendar/calendars/${c.id}/export.ics`} download><Download size={16} />Export .ics</a>
      {isLocal && <><input ref={fileRef} type="file" accept=".ics,text/calendar" hidden onChange={(e) => importIcs(e.target.files?.[0])} /><button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} />Import .ics</button></>}
      <button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name in HomeHub"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {!personal && <Field label="Belongs to"><select className="input" value={f.memberId ?? ''} onChange={(e) => setF({ ...f, memberId: e.target.value ? Number(e.target.value) : null })}><option value="">Whole family</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>}
      </div>
      <Field label="Color"><Swatches value={f.color} onChange={(color) => setF({ ...f, color })} /></Field>
      <ToggleRow label="Show in HomeHub" on={f.enabled} onChange={(enabled) => setF({ ...f, enabled })} />
      <ToggleRow label="Read-only in HomeHub" hint="Prevent adding or changing events from HomeHub" on={f.readOnly} onChange={(readOnly) => setF({ ...f, readOnly })} />
      <Field label="Who sees event details">
        <Seg value={f.privacy} onChange={(privacy) => setF({ ...f, privacy })} options={PRIVACY_OPTIONS(personal)} />
      </Field>
      {f.privacy !== 'household' && (
        <Field label={f.privacy === 'busy' ? `People who see full details${personal ? ' besides you' : ''} (others see “Busy”)` : `People who can see this calendar${personal ? ' besides you' : ''}`}>
          <MemberPicker members={members} value={f.allowedMembers} onChange={(allowedMembers) => setF({ ...f, allowedMembers })} />
        </Field>
      )}
      {f.privacy !== 'household' && <p className="small muted">Shared wall displays always get the restricted view: “Busy” blocks, or nothing for private calendars.</p>}
      {devices.length > 0 && (
        <Field label="Hide on these displays">
          <div className="row wrap gap-6">{devices.map((d) => { const on = f.hiddenDevices.includes(d.id); return <button key={d.id} className={`chip${on ? ' on' : ''}`} onClick={() => setF({ ...f, hiddenDevices: on ? f.hiddenDevices.filter((x) => x !== d.id) : [...f.hiddenDevices, d.id] })}>{d.name}</button>; })}</div>
        </Field>
      )}
    </Sheet>
  );
}

// ---------------- Adding accounts ----------------
type Kind = 'google' | 'microsoft' | 'icloud' | 'caldav' | 'ics';

const PRIVACY_OPTIONS = (personal: boolean) => [{ value: 'household' as const, label: 'Everyone' }, { value: 'busy' as const, label: 'Others see “Busy”' },
  { value: 'private' as const, label: personal ? 'Only me' : 'Only chosen people' }];

function AddAccount({ cfg, personal, isAdmin, onClose, onNeedOauth }: { cfg: Resp['oauth']; personal: boolean; isAdmin: boolean; onClose: () => void; onNeedOauth: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [privacy, setPrivacy] = useState<Privacy>('household');
  const opts: NewOpts = { personal, privacy };
  if (!kind) {
    const setupHint = personal ? (isAdmin ? 'Set this up first in Admin › Calendars' : 'Your HomeHub administrator needs to set this up first') : null;
    const choices: { k: Kind; title: string; hint: string }[] = [
      { k: 'google', title: 'Google Calendar', hint: cfg.google ? 'Sign in with Google' : setupHint ?? 'Needs a one-time Google setup' },
      { k: 'microsoft', title: 'Outlook / Microsoft 365', hint: cfg.microsoft ? 'Sign in with Microsoft' : setupHint ?? 'Needs a one-time Microsoft setup' },
      { k: 'icloud', title: 'iCloud Calendar', hint: 'Uses an app-specific password' },
      { k: 'caldav', title: 'Other CalDAV server', hint: 'Nextcloud, Fastmail, Synology, Radicale…' },
      { k: 'ics', title: 'Calendar link (ICS)', hint: 'Read-only: school, sports, holidays' },
    ];
    return (
      <Sheet title={personal ? 'Connect your calendar' : 'Add a calendar'} onClose={onClose}>
        <Field label="Who sees the event details">
          <Seg value={privacy} onChange={setPrivacy} options={PRIVACY_OPTIONS(personal)} />
        </Field>
        <p className="small muted" style={{ marginTop: -4 }}>{privacy === 'household' ? 'Everyone in the family sees your events on HomeHub.' : privacy === 'busy' ? 'Others, and shared wall displays, see only “Busy” at those times.' : personal ? 'Only you see these events when signed in. They don’t appear on shared wall displays.' : 'Only the people you choose see these calendars. They don’t appear on shared wall displays.'} You can change this for each calendar later.</p>
        {choices.map((o) => <button key={o.k} className="list-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => ((o.k === 'google' && !cfg.google) || (o.k === 'microsoft' && !cfg.microsoft)) ? onNeedOauth() : setKind(o.k)}>
          <span className="grow col gap-4"><span className="title">{o.title}</span><span className="small muted">{o.hint}</span></span></button>)}
      </Sheet>
    );
  }
  if (kind === 'google') return <GoogleConnect redirectUri={cfg.google!.redirectUri} accountId={null} opts={opts} onClose={onClose} />;
  if (kind === 'microsoft') return <MicrosoftConnect accountId={null} opts={opts} onClose={onClose} />;
  return <CredentialForm kind={kind} opts={opts} onClose={onClose} />;
}

function CredentialForm({ kind, opts, onClose }: { kind: 'icloud' | 'caldav' | 'ics'; opts: NewOpts; onClose: () => void }) {
  const [f, setF] = useState({ name: kind === 'icloud' ? 'iCloud' : kind === 'ics' ? '' : 'CalDAV', url: '', serverUrl: '', username: '', password: '' });
  const [busy, setBusy] = useState(false);
  const act = useAct();
  const submit = async () => {
    setBusy(true);
    const body = kind === 'ics' ? { provider: 'ics', name: f.name, url: f.url } : kind === 'icloud' ? { provider: 'icloud', name: f.name, username: f.username, password: f.password.trim().toLowerCase() } : { provider: 'caldav', name: f.name, serverUrl: f.serverUrl, username: f.username, password: f.password };
    try { await api.post('/api/calendar/accounts', { ...body, ...opts }); toast('Calendar connected'); act.mutate(async () => undefined); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title={kind === 'icloud' ? 'Connect iCloud' : kind === 'caldav' ? 'Connect a CalDAV server' : 'Subscribe to a calendar link'} onClose={onClose}
      footer={<button className="btn primary" disabled={busy || !f.name.trim()} onClick={submit}>{busy ? 'Connecting…' : 'Connect'}</button>}>
      <Field label="Name in HomeHub"><input className="input" value={f.name} placeholder="Kids’ school" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      {kind === 'ics' && <>
        <Field label="Calendar address (https:// or webcal://)"><input className="input" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
        <p className="small muted">Read-only. Changes appear when the publisher updates the link (HomeHub checks every 10 minutes). The link itself is stored encrypted.</p>
      </>}
      {kind === 'caldav' && <Field label="Server address"><input className="input" type="url" placeholder="https://cloud.example.com/remote.php/dav" value={f.serverUrl} onChange={(e) => setF({ ...f, serverUrl: e.target.value })} /></Field>}
      {kind !== 'ics' && <>
        <Field label={kind === 'icloud' ? 'Apple ID email' : 'Username'}><input className="input" autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label={kind === 'icloud' ? 'App-specific password (xxxx-xxxx-xxxx-xxxx)' : 'Password or app password'}><input className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        {kind === 'icloud' && <p className="small muted">Create one at <a href="https://account.apple.com" target="_blank" rel="noreferrer">account.apple.com</a> › Sign-In and Security › App-Specific Passwords. Never use your main Apple ID password. HomeHub stores it encrypted on your server.</p>}
      </>}
    </Sheet>
  );
}

function GoogleConnect({ redirectUri, accountId, opts, onClose }: { redirectUri: string; accountId: number | null; opts?: NewOpts; onClose: () => void }) {
  const [name, setName] = useState('');
  const [started, setStarted] = useState<{ authUrl: string } | null>(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const act = useAct();
  const loopback = /^http:\/\/(127\.0\.0\.1|localhost)/.test(redirectUri);
  const start = async () => {
    try {
      const r = await api.post<{ authUrl: string }>('/api/calendar/google/start', { name, accountId, ...opts });
      if (!loopback) { window.location.href = r.authUrl; return; }
      setStarted(r);
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const finish = async () => {
    setBusy(true);
    try { await api.post('/api/calendar/google/finish', { url: pasted }); toast('Google calendar connected'); act.mutate(async () => undefined); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Connect Google Calendar" onClose={onClose} footer={!started ? <button className="btn primary" onClick={start}>Continue to Google</button> : <button className="btn primary" disabled={busy || !pasted.includes('code=')} onClick={finish}>{busy ? 'Connecting…' : 'Finish'}</button>}>
      {!started ? <>
        {accountId === null && <Field label="Name in HomeHub (optional)"><input className="input" placeholder="Mom’s Google" value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <p className="small muted">Google shows its own sign-in page. HomeHub asks only for calendar access and stores the access token encrypted on your server.</p>
      </> : <>
        <ol style={{ paddingLeft: 20, lineHeight: 1.7 }}>
          <li><a href={started.authUrl} target="_blank" rel="noreferrer" className="strong">Open Google sign-in <ExternalLink size={14} /></a> and approve access.</li>
          <li>Google then sends you to a page that <b>won’t load</b> (address starts with <span className="kbd">{redirectUri}</span>). That’s expected.</li>
          <li>Copy the <b>entire address</b> from that tab’s address bar and paste it here:</li>
        </ol>
        <textarea className="input" style={{ minHeight: 90 }} placeholder="http://127.0.0.1/?state=…&code=…" value={pasted} onChange={(e) => setPasted(e.target.value)} />
      </>}
    </Sheet>
  );
}

function MicrosoftConnect({ accountId, opts, onClose }: { accountId: number | null; opts?: NewOpts; onClose: () => void }) {
  const [name, setName] = useState('');
  const [flow, setFlow] = useState<{ flowId: string; userCode: string; verificationUri: string } | null>(null);
  const [status, setStatus] = useState<{ status: string; error?: string } | null>(null);
  const act = useAct();
  useEffect(() => {
    if (!flow) return;
    const t = window.setInterval(async () => {
      try {
        const s = await api.get<{ status: string; error?: string }>(`/api/calendar/microsoft/status/${flow.flowId}`);
        setStatus(s);
        if (s.status !== 'pending') { window.clearInterval(t); if (s.status === 'done') { toast('Microsoft calendar connected'); act.mutate(async () => undefined); onClose(); } }
      } catch { /* keep polling */ }
    }, 3000);
    return () => window.clearInterval(t);
  }, [flow]);
  const start = async () => { try { setFlow(await api.post('/api/calendar/microsoft/start', { name, accountId, ...opts })); } catch (e) { toast((e as Error).message, 'error'); } };
  return (
    <Sheet title="Connect Outlook / Microsoft 365" onClose={onClose} footer={!flow ? <button className="btn primary" onClick={start}>Get sign-in code</button> : undefined}>
      {!flow ? <>
        {accountId === null && <Field label="Name in HomeHub (optional)"><input className="input" placeholder="Dad’s work" value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <p className="small muted">You’ll sign in on Microsoft’s own page using a short code. HomeHub never sees your Microsoft password.</p>
      </> : <>
        <p>1. On any phone or computer, open <a className="strong" href={flow.verificationUri} target="_blank" rel="noreferrer">{flow.verificationUri}</a></p>
        <p>2. Enter this code and sign in:</p>
        <div className="code-box">{flow.userCode}</div>
        {status?.status === 'error' ? <div className="banner error">{status.error}</div> : <p className="row small muted"><RefreshCw size={14} className="spin" />Waiting for you to finish signing in…</p>}
      </>}
    </Sheet>
  );
}

function Reconnect({ a, cfg, onClose }: { a: Account; cfg: Resp['oauth']; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const act = useAct();
  if (a.provider === 'google' && cfg.google) return <GoogleConnect redirectUri={cfg.google.redirectUri} accountId={a.id} onClose={onClose} />;
  if (a.provider === 'microsoft') return <MicrosoftConnect accountId={a.id} onClose={onClose} />;
  return (
    <Sheet title={`Reconnect ${a.name}`} onClose={onClose} footer={<button className="btn primary" disabled={!pw} onClick={() => act.mutate(() => api.put(`/api/calendar/accounts/${a.id}`, { password: a.provider === 'icloud' ? pw.trim().toLowerCase() : pw }), { onSuccess: () => { toast('Reconnected'); onClose(); } })}>Save</button>}>
      <Field label={a.provider === 'icloud' ? 'New app-specific password' : 'New password'}><input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
    </Sheet>
  );
}

function OauthConfig({ cfg, onClose }: { cfg: Resp['oauth']; onClose: () => void }) {
  const [g, setG] = useState({ clientId: cfg.google?.clientId ?? '', clientSecret: '', redirectUri: cfg.google?.redirectUri ?? 'http://127.0.0.1' });
  const [m, setM] = useState({ clientId: cfg.microsoft?.clientId ?? '', tenant: cfg.microsoft?.tenant ?? 'common' });
  const act = useAct();
  const save = () => {
    const body: Record<string, unknown> = {};
    if (g.clientId) body.google = { clientId: g.clientId, clientSecret: g.clientSecret || undefined, redirectUri: g.redirectUri };
    if (m.clientId) body.microsoft = m;
    act.mutate(() => api.put('/api/calendar/oauth-config', body), { onSuccess: () => { toast('Saved'); onClose(); } });
  };
  return (
    <Sheet title="Google & Microsoft setup" wide onClose={onClose} footer={<button className="btn primary" onClick={save}>Save</button>}>
      <p className="small muted">Google and Microsoft require each self-hosted app to register its own client. It’s free and takes about 10 minutes; step-by-step instructions are in <b>docs/CALENDAR_SETUP.md</b>. Secrets are stored encrypted on your server.</p>
      <h3>Google</h3>
      <div className="form-grid">
        <Field label="Client ID"><input className="input" value={g.clientId} onChange={(e) => setG({ ...g, clientId: e.target.value })} placeholder="….apps.googleusercontent.com" /></Field>
        <Field label={cfg.google?.hasSecret ? 'Client secret (saved — leave blank to keep)' : 'Client secret'}><input className="input" type="password" autoComplete="off" value={g.clientSecret} onChange={(e) => setG({ ...g, clientSecret: e.target.value })} /></Field>
      </div>
      <Field label="Redirect URI">
        <Seg value={g.redirectUri.startsWith('http://127.0.0.1') ? 'loop' : 'direct'} onChange={(v) => setG({ ...g, redirectUri: v === 'loop' ? 'http://127.0.0.1' : `${window.location.origin}/api/oauth/google/callback` })}
          options={[{ value: 'loop', label: 'Desktop app (copy-paste)' }, { value: 'direct', label: 'Web app (HTTPS only)' }]} />
      </Field>
      <input className="input" value={g.redirectUri} onChange={(e) => setG({ ...g, redirectUri: e.target.value })} />
      {!g.redirectUri.startsWith('http://127.0.0.1') && !g.redirectUri.startsWith('https://') && <div className="banner warn small">Google only accepts web redirects over HTTPS. Use the desktop option unless HomeHub has an HTTPS address (for example through Tailscale Serve).</div>}
      <h3>Microsoft</h3>
      <div className="form-grid">
        <Field label="Application (client) ID"><input className="input" value={m.clientId} onChange={(e) => setM({ ...m, clientId: e.target.value })} placeholder="00000000-0000-0000-0000-000000000000" /></Field>
        <Field label="Tenant"><input className="input" value={m.tenant} onChange={(e) => setM({ ...m, tenant: e.target.value })} /></Field>
      </div>
      <p className="small muted">Enable “Allow public client flows” in the Azure app registration. Use tenant <span className="kbd">common</span> for personal Outlook.com accounts.</p>
      {!cfg.google && !cfg.microsoft && <Empty emoji="🔑" title="Nothing configured yet" />}
    </Sheet>
  );
}
