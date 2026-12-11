import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Download, FileJson, KeyRound, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { useAct, useSettings } from '../lib/hooks';
import { ago, fmtBytes } from '../lib/format';
import { Field, Spinner, confirm } from '../components/ui';
import { toast } from '../components/Toast';

interface Status {
  version: string; schemaVersion: number; node: string; uptimeSec: number; memory: { rss: number; heapUsed: number }; connectedDisplays: number;
  storage: { database: number; photos: number; backups: number; logs: number; photoLimit: number; disk: { free: number; total: number } | null };
  lastBackup: Backup | null; backupCount: number; calendarAccounts: { id: number; name: string; provider: string; status: string; last_sync_at: number | null; last_error: string | null }[];
  smarthome: boolean; weatherConfigured: boolean; counts: Record<string, number>;
}
interface Backup { name: string; size: number; createdAt: number }
interface LogLine { time?: number; level?: number; msg?: string; err?: { message?: string }; req?: { method?: string; url?: string }; res?: { statusCode?: number } }

const uptime = (s: number) => s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${(s / 3600).toFixed(1)} h` : `${(s / 86400).toFixed(1)} days`;
const LEVEL: Record<number, string> = { 10: 'trace', 20: 'debug', 30: 'info', 40: 'warn', 50: 'error', 60: 'fatal' };

export default function SystemAdmin() {
  const status = useQuery({ queryKey: ['system-status'], queryFn: () => api.get<Status>('/api/system/status'), refetchInterval: 30_000 });
  const s = status.data;
  if (!s) return <Spinner />;
  const disk = s.storage.disk;
  return (
    <div className="col gap-16" style={{ maxWidth: 960 }}>
      <section className="card col gap-12">
        <div className="card-head"><h3>Status</h3><button className="btn sm" onClick={() => status.refetch()}><RefreshCw size={14} />Refresh</button></div>
        <div className="stats">
          <div className="stat"><span className="small muted">Version</span><span className="v">{s.version}</span><span className="small faint">schema v{s.schemaVersion} · Node {s.node}</span></div>
          <div className="stat"><span className="small muted">Running for</span><span className="v">{uptime(s.uptimeSec)}</span></div>
          <div className="stat"><span className="small muted">Memory</span><span className="v">{fmtBytes(s.memory.rss)}</span></div>
          <div className="stat"><span className="small muted">Live screens</span><span className="v">{s.connectedDisplays}</span></div>
          <div className="stat"><span className="small muted">Weather</span><span className="v" style={{ fontSize: 18 }}>{s.weatherConfigured ? 'Configured' : 'Not set'}</span></div>
          <div className="stat"><span className="small muted">Home Assistant</span><span className="v" style={{ fontSize: 18 }}>{s.smarthome ? 'Connected' : 'Off'}</span></div>
        </div>
        {s.calendarAccounts.length > 0 && (
          <table className="data">
            <thead><tr><th>Calendar account</th><th>Status</th><th>Last sync</th></tr></thead>
            <tbody>{s.calendarAccounts.map((a) => <tr key={a.id}><td>{a.name} <span className="faint small">({a.provider})</span></td><td style={{ color: a.status === 'ok' ? undefined : a.status === 'offline' ? 'var(--warn)' : 'var(--danger)' }}>{a.status}{a.last_error ? ` — ${a.last_error}` : ''}</td><td>{a.last_sync_at ? ago(a.last_sync_at) : '—'}</td></tr>)}</tbody>
          </table>
        )}
      </section>

      <section className="card col gap-12">
        <h3>Storage</h3>
        <div className="stats">
          <div className="stat"><span className="small muted">Database</span><span className="v">{fmtBytes(s.storage.database)}</span></div>
          <div className="stat"><span className="small muted">Photos</span><span className="v">{fmtBytes(s.storage.photos)}</span><span className="small faint">limit {fmtBytes(s.storage.photoLimit)}</span></div>
          <div className="stat"><span className="small muted">Backups</span><span className="v">{fmtBytes(s.storage.backups)}</span><span className="small faint">{s.backupCount} files</span></div>
          <div className="stat"><span className="small muted">Logs</span><span className="v">{fmtBytes(s.storage.logs)}</span></div>
          {disk && <div className="stat"><span className="small muted">Free on data volume</span><span className="v">{fmtBytes(disk.free)}</span><span className="small faint">of {fmtBytes(disk.total)}</span></div>}
        </div>
        {disk && disk.free / disk.total < 0.1 && <div className="banner warn">The storage volume is over 90% full. Consider lowering the photo limit or backup retention.</div>}
        <p className="small muted">Counts: {Object.entries(s.counts).map(([k, v]) => `${v} ${k}`).join(' · ')}</p>
      </section>

      <Backups />
      <ExportSection />
      <Logs />
    </div>
  );
}

function Backups() {
  const q = useQuery({ queryKey: ['backups'], queryFn: () => api.get<Backup[]>('/api/system/backups') });
  const settings = useSettings();
  const act = useAct();
  const fileRef = useRef<HTMLInputElement>(null);
  const [retention, setRetention] = useState<number | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const restartWait = () => {
    toast('Restoring… HomeHub is restarting. This page reloads in about 20 seconds.');
    window.setTimeout(() => window.location.reload(), 20_000);
  };
  const restoreFile = async (f: File | undefined) => {
    if (!f) return;
    if (!await confirm('Restore from this file?', { message: 'All current HomeHub data is replaced with the backup. A copy of the current database is saved first. Everyone may need to sign in again.', danger: true, ok: 'Restore' })) return;
    const form = new FormData(); form.append('file', f, f.name);
    try { await api.upload('/api/system/restore', form); restartWait(); } catch (e) { toast((e as Error).message, 'error'); }
    if (fileRef.current) fileRef.current.value = '';
  };
  return (
    <section className="card col gap-12">
      <div className="card-head"><h3>Backups</h3>
        <div className="row gap-6">
          <input ref={fileRef} type="file" accept=".db" hidden onChange={(e) => restoreFile(e.target.files?.[0])} />
          <button className="btn sm" onClick={() => fileRef.current?.click()}><Upload size={14} />Restore from file</button>
          <button className="btn sm primary" onClick={() => act.mutate(() => api.post('/api/system/backups'), { onSuccess: () => toast('Backup created') })}><Database size={14} />Back up now</button>
        </div>
      </div>
      <p className="small muted">HomeHub backs up its database every night and keeps the newest copies. Photos are stored separately in the photos folder; include it in your TrueNAS snapshots. See BACKUP_RESTORE.md.</p>
      {settings && (
        <div className="form-grid">
          <Field label="Daily backup hour (0–23)"><input className="input" type="number" min={0} max={23} value={hour ?? settings.backupHour} onChange={(e) => setHour(Number(e.target.value))} /></Field>
          <Field label="Keep this many backups"><input className="input" type="number" min={1} max={365} value={retention ?? settings.backupRetention} onChange={(e) => setRetention(Number(e.target.value))} /></Field>
          {(hour !== null || retention !== null) && <button className="btn" style={{ alignSelf: 'end' }} onClick={() => act.mutate(() => api.put('/api/settings', { ...(hour !== null ? { backupHour: hour } : {}), ...(retention !== null ? { backupRetention: retention } : {}) }), { onSuccess: () => { toast('Saved'); setHour(null); setRetention(null); } })}>Save</button>}
        </div>
      )}
      <div style={{ overflowX: 'auto' }}>
        <table className="data">
          <thead><tr><th>Backup</th><th>Size</th><th>Created</th><th /></tr></thead>
          <tbody>{(q.data ?? []).map((b) => (
            <tr key={b.name}>
              <td className="small" style={{ wordBreak: 'break-all' }}>{b.name}</td><td className="small">{fmtBytes(b.size)}</td><td className="small">{new Date(b.createdAt).toLocaleString()}</td>
              <td><div className="row gap-6" style={{ justifyContent: 'flex-end' }}>
                <a className="icon-btn" aria-label="Download" href={`/api/system/backups/${encodeURIComponent(b.name)}`} download><Download size={17} /></a>
                <button className="icon-btn" aria-label="Restore" onClick={async () => { if (await confirm('Restore this backup?', { message: 'Current data is replaced. A copy of it is saved first. HomeHub restarts.', danger: true, ok: 'Restore' })) { try { await api.post(`/api/system/backups/${encodeURIComponent(b.name)}/restore`); restartWait(); } catch (e) { toast((e as Error).message, 'error'); } } }}><RotateCcw size={17} /></button>
                <button className="icon-btn" aria-label="Delete" onClick={async () => { if (await confirm('Delete this backup file?', { message: 'This cannot be undone.', danger: true, ok: 'Delete' })) act.mutate(() => api.del(`/api/system/backups/${encodeURIComponent(b.name)}`)); }}><Trash2 size={17} /></button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
        {(q.data ?? []).length === 0 && <p className="small faint">No backups yet.</p>}
      </div>
    </section>
  );
}

function ExportSection() {
  return (
    <section className="card col gap-12">
      <h3>Export &amp; keys</h3>
      <div className="row wrap">
        <a className="btn" href="/api/system/export" download><FileJson size={16} />Export household data (JSON)</a>
        <a className="btn" href="/api/system/secret-key" download onClick={(e) => { if (!window.confirm('The encryption key unlocks saved calendar and Home Assistant credentials. Store it somewhere safe and private. Download it?')) e.preventDefault(); }}><KeyRound size={16} />Download encryption key</a>
      </div>
      <p className="small muted">The JSON export contains your household data without passwords, PINs or account tokens. The encryption key is only needed to move connected accounts to a new server; without it, accounts simply need to be reconnected after a restore.</p>
    </section>
  );
}

function Logs() {
  const [open, setOpen] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const q = useQuery({ queryKey: ['logs'], queryFn: () => api.get<LogLine[]>('/api/system/logs?limit=400'), enabled: open, refetchInterval: open ? 10_000 : false });
  const lines = (q.data ?? []).filter((l) => !errorsOnly || (l.level ?? 30) >= 40).slice().reverse();
  return (
    <section className="card col gap-12">
      <div className="card-head"><h3>Logs</h3>
        <div className="row gap-6">
          {open && <button className={`chip${errorsOnly ? ' on' : ''}`} onClick={() => setErrorsOnly(!errorsOnly)}>Warnings &amp; errors</button>}
          <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show recent logs'}</button>
        </div>
      </div>
      {open && (
        <div style={{ maxHeight: 420, overflowY: 'auto' }}>
          {lines.length === 0 ? <p className="small faint">Nothing to show.</p> : lines.map((l, i) => (
            <div key={i} className="log-line" style={{ color: (l.level ?? 30) >= 50 ? 'var(--danger)' : (l.level ?? 30) >= 40 ? 'var(--warn)' : undefined }}>
              {l.time ? new Date(l.time).toLocaleTimeString() : ''} [{LEVEL[l.level ?? 30] ?? l.level}] {l.msg}{l.req ? ` ${l.req.method} ${l.req.url}` : ''}{l.res ? ` → ${l.res.statusCode}` : ''}{l.err?.message ? ` — ${l.err.message}` : ''}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
