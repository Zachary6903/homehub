import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Empty, Field, Sheet, Spinner } from '../components/ui';
import { toast } from '../components/Toast';

interface Config { url: string; hasToken: boolean; tiles: { id: number; entity_id: string; name: string; room: string | null; sensitive: number }[] }

export default function SmartHomeAdmin() {
  const q = useQuery({ queryKey: ['smarthome-config'], queryFn: () => api.get<Config>('/api/smarthome/config') });
  const act = useAct();
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [adding, setAdding] = useState(false);
  const [testing, setTesting] = useState(false);
  const c = q.data;
  if (!c) return <Spinner />;
  const save = () => act.mutate(() => api.put('/api/smarthome/config', { url: (url ?? c.url).trim(), token: token || undefined }), { onSuccess: () => { toast('Saved'); setToken(''); setUrl(null); } });
  const test = async () => { setTesting(true); try { const r = await api.post<{ message: string }>('/api/smarthome/test'); toast(`Home Assistant: ${r.message}`); } catch (e) { toast((e as Error).message, 'error'); } finally { setTesting(false); } };
  return (
    <div className="col gap-16" style={{ maxWidth: 900 }}>
      <section className="card col gap-12">
        <h3>Home Assistant connection</h3>
        <p className="small muted">Optional. HomeHub talks to your Home Assistant on your local network using a long-lived access token (Home Assistant › your profile › Security › Long-lived access tokens). The token stays encrypted on the server; wall displays can only use the devices you add below.</p>
        <Field label="Home Assistant address"><input className="input" type="url" placeholder="http://homeassistant.local:8123" value={url ?? c.url} onChange={(e) => setUrl(e.target.value)} /></Field>
        <Field label={c.hasToken ? 'Access token (saved — paste a new one to replace)' : 'Long-lived access token'}><input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <div className="row">
          <button className="btn primary" onClick={save} disabled={url === null && !token}>Save</button>
          {c.url && c.hasToken && <button className="btn" onClick={test} disabled={testing}>{testing ? 'Testing…' : 'Test connection'}</button>}
          {c.url && <button className="btn danger" onClick={() => act.mutate(() => api.put('/api/smarthome/config', { url: '' }), { onSuccess: () => { toast('Disconnected'); setUrl(null); } })}>Disconnect</button>}
        </div>
      </section>
      {c.url && c.hasToken && (
        <section className="card col gap-6">
          <div className="card-head"><h3>Devices on HomeHub</h3><button className="btn sm primary" onClick={() => setAdding(true)}><Plus size={14} />Add device</button></div>
          {c.tiles.length === 0 ? <Empty emoji="💡" title="No devices added" hint="Pick the lights, switches, thermostats and scenes the family should control." /> : c.tiles.map((t) => (
            <div key={t.id} className="list-row">
              <span className="grow col gap-4"><span className="title">{t.name}</span><span className="small muted">{t.entity_id}{t.room ? ` · ${t.room}` : ''}{t.sensitive ? ' · needs an adult to unlock/open' : ''}</span></span>
              <button className="icon-btn" aria-label="Remove" onClick={() => act.mutate(() => api.del(`/api/smarthome/tiles/${t.id}`))}><Trash2 size={18} /></button>
            </div>
          ))}
          <p className="small faint">Locks, garage doors/covers and alarm panels always ask for confirmation, and children need an adult PIN to unlock, open or disarm them.</p>
        </section>
      )}
      {adding && <AddTile existing={new Set(c.tiles.map((t) => t.entity_id))} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddTile({ existing, onClose }: { existing: Set<string>; onClose: () => void }) {
  const q = useQuery({ queryKey: ['ha-entities'], queryFn: () => api.get<{ entityId: string; name: string }[]>('/api/smarthome/entities'), retry: false });
  const act = useAct();
  const [filter, setFilter] = useState('');
  const [room, setRoom] = useState('');
  const list = (q.data ?? []).filter((e) => !existing.has(e.entityId) && `${e.entityId} ${e.name}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Sheet title="Add a device" wide onClose={onClose}>
      {q.error ? <div className="banner error">{(q.error as Error).message}</div> : !q.data ? <Spinner /> : <>
        <div className="form-grid">
          <Field label="Search"><input className="input" autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="kitchen, light., thermostat…" /></Field>
          <Field label="Room (optional)"><input className="input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="Living room" /></Field>
        </div>
        <div className="scroll" style={{ maxHeight: 380 }}>
          {list.slice(0, 80).map((e) => (
            <button key={e.entityId} className="list-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => act.mutate(() => api.post('/api/smarthome/tiles', { entityId: e.entityId, name: e.name.slice(0, 60), room: room || null }), { onSuccess: () => toast(`Added ${e.name}`) })}>
              <span className="grow col gap-4"><span className="title">{e.name}</span><span className="small muted">{e.entityId}</span></span><Plus size={18} />
            </button>
          ))}
          {list.length === 0 && <p className="small faint">No matching devices.</p>}
        </div>
      </>}
    </Sheet>
  );
}
