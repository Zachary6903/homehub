import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Blinds, Camera, Fan, Gauge, Lightbulb, Lock, LockOpen, Minus, Play, Plus, Power, Shield, Sparkles, Thermometer, ToggleLeft, Tv, Zap } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { can, useMe } from '../lib/hooks';
import { Empty, Sheet, confirm } from './ui';
import { requestUnlock } from './Unlock';
import { toast } from './Toast';

export interface SmartTile {
  id: number; entity_id: string; name: string; room: string | null; sensitive: number; state: string; unit: string | null;
  deviceClass: string | null; temperature: number | null; currentTemperature: number | null; hvacMode: string | null; brightness: number | null;
}

const domainOf = (t: SmartTile) => t.entity_id.split('.')[0];
const ICONS: Record<string, typeof Lightbulb> = {
  light: Lightbulb, switch: Power, fan: Fan, input_boolean: ToggleLeft, scene: Sparkles, script: Play, climate: Thermometer, lock: Lock,
  cover: Blinds, media_player: Tv, vacuum: Zap, alarm_control_panel: Shield, button: Power, sensor: Gauge, binary_sensor: Gauge, camera: Camera,
};

/** Which single-tap action a tile performs, or null when the tile only shows state / opens a panel. */
function tapService(t: SmartTile): string | null {
  const d = domainOf(t);
  if (['light', 'switch', 'fan', 'input_boolean'].includes(d)) return 'toggle';
  if (d === 'scene' || d === 'script') return 'turn_on';
  if (d === 'button') return 'press';
  if (d === 'lock') return t.state === 'locked' ? 'unlock' : 'lock';
  if (d === 'cover') return t.state === 'open' ? 'close_cover' : 'open_cover';
  if (d === 'media_player') return 'media_play_pause';
  if (d === 'vacuum') return t.state === 'cleaning' ? 'return_to_base' : 'start';
  return null;
}

export function useSmartAction() {
  const [busy, setBusy] = useState<number | null>(null);
  const run = async (t: SmartTile, service: string, data?: Record<string, string | number>) => {
    if (t.sensitive && /unlock|open|disarm/.test(service)) {
      const verb = service === 'unlock' ? 'Unlock' : service === 'alarm_disarm' ? 'Disarm' : 'Open';
      if (!await confirm(`${verb} ${t.name}?`, { ok: verb, danger: true })) return;
    }
    setBusy(t.id);
    const call = () => api.post('/api/smarthome/action', { tileId: t.id, service, data });
    try {
      await call();
    } catch (e) {
      // Children and read-only displays need a grown-up for locks, garage doors and alarms.
      if ((e as ApiError).code === 'pin_required' && await requestUnlock()) {
        try { await call(); } catch (e2) { toast((e2 as Error).message, 'error'); }
      } else toast((e as Error).message, 'error');
    } finally { setBusy(null); }
  };
  return { run, busy };
}

export function SmartTiles({ compact }: { compact?: boolean }) {
  const q = useQuery({ queryKey: ['smarthome'], queryFn: () => api.get<{ configured: boolean; error?: string; tiles: SmartTile[] }>('/api/smarthome/states'), refetchInterval: 30_000 });
  const me = useMe().data;
  const { run, busy } = useSmartAction();
  const [panel, setPanel] = useState<SmartTile | null>(null);
  const d = q.data;
  if (!d) return null;
  if (!d.configured) return <Empty emoji="🏠" title="Smart home not connected" hint="An admin can connect Home Assistant in Admin › Smart home." />;
  if (d.error) return <div className="banner error">{d.error}</div>;
  if (!d.tiles.length) return <Empty emoji="💡" title="No devices added" hint="Add devices in Admin › Smart home." />;
  const allowed = can(me, 'household');
  const rooms = compact ? [['', d.tiles] as const] : [...d.tiles.reduce((m, t) => m.set(t.room ?? 'Home', [...(m.get(t.room ?? 'Home') ?? []), t]), new Map<string, SmartTile[]>())];
  const current = panel ? d.tiles.find((t) => t.id === panel.id) ?? panel : null;
  return (
    <>
      {rooms.map(([room, tiles]) => (
        <div key={room} className="col gap-6" style={{ marginBottom: compact ? 0 : 14 }}>
          {room && <div className="section-title">{room}</div>}
          <div className="tiles" style={compact ? { gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))' } : undefined}>
            {tiles.map((t) => {
              const dom = domainOf(t);
              const on = ['on', 'open', 'unlocked', 'playing', 'heat', 'cool', 'heat_cool', 'cleaning', 'triggered'].includes(t.state);
              const Icon = dom === 'lock' && t.state === 'unlocked' ? LockOpen : ICONS[dom] ?? Lightbulb;
              const value = dom === 'sensor' ? `${t.state}${t.unit ? ` ${t.unit}` : ''}` : dom === 'climate' ? `${t.currentTemperature ?? '–'}° · set ${t.temperature ?? '–'}°` : t.state.replace(/_/g, ' ');
              const service = tapService(t);
              const opensPanel = dom === 'climate' || dom === 'camera' || dom === 'alarm_control_panel';
              const interactive = allowed && (service || opensPanel) && t.state !== 'unavailable';
              const body = <>
                <span className="ic">{busy === t.id ? <span className="spin" style={{ display: 'inline-flex' }}><Icon size={20} /></span> : <Icon size={20} />}</span>
                <span className="strong ellipsis">{t.name}</span>
                <span className="small muted ellipsis" style={{ textTransform: 'capitalize' }}>{value}</span>
              </>;
              return interactive
                ? <button key={t.id} className={`tile${on ? ' on' : ''}`} onClick={() => opensPanel ? setPanel(t) : run(t, service!)}>{body}</button>
                : <div key={t.id} className={`tile${on ? ' on' : ''}`} style={t.state === 'unavailable' ? { opacity: 0.55 } : undefined}>{body}</div>;
            })}
          </div>
        </div>
      ))}
      {current && <TilePanel t={current} onClose={() => setPanel(null)} run={run} />}
    </>
  );
}

function TilePanel({ t, onClose, run }: { t: SmartTile; onClose: () => void; run: ReturnType<typeof useSmartAction>['run'] }) {
  const dom = domainOf(t);
  const [snap, setSnap] = useState(() => Date.now());
  if (dom === 'camera') {
    return (
      <Sheet title={t.name} wide onClose={onClose} footer={<button className="btn" onClick={() => setSnap(Date.now())}>Refresh snapshot</button>}>
        <img src={`/api/smarthome/camera/${t.id}?t=${snap}`} alt={t.name} style={{ width: '100%', borderRadius: 14, background: 'var(--surface-3)', minHeight: 200 }} />
        <p className="small muted">Still snapshot from Home Assistant. Live video streaming is not supported in HomeHub.</p>
      </Sheet>
    );
  }
  if (dom === 'alarm_control_panel') {
    return (
      <Sheet title={t.name} onClose={onClose}>
        <p className="strong" style={{ textTransform: 'capitalize' }}>Status: {t.state.replace(/_/g, ' ')}</p>
        <div className="row wrap">
          <button className="btn" onClick={() => run(t, 'alarm_arm_home')}>Arm home</button>
          <button className="btn" onClick={() => run(t, 'alarm_arm_away')}>Arm away</button>
          <button className="btn danger" onClick={() => run(t, 'alarm_disarm')}>Disarm</button>
        </div>
      </Sheet>
    );
  }
  const target = t.temperature ?? 70;
  return (
    <Sheet title={t.name} onClose={onClose}>
      <div className="row between"><span className="muted">Currently</span><span className="strong" style={{ fontSize: 22 }}>{t.currentTemperature ?? '–'}°</span></div>
      <div className="row center" style={{ gap: 24 }}>
        <button className="icon-btn" style={{ width: 64, height: 64 }} aria-label="Lower" onClick={() => run(t, 'set_temperature', { temperature: target - 1 })}><Minus /></button>
        <span style={{ fontSize: 56, fontWeight: 300, fontFamily: 'var(--font-display)' }}>{target}°</span>
        <button className="icon-btn" style={{ width: 64, height: 64 }} aria-label="Raise" onClick={() => run(t, 'set_temperature', { temperature: target + 1 })}><Plus /></button>
      </div>
      <div className="row wrap center">
        {['heat', 'cool', 'heat_cool', 'off'].map((m) => <button key={m} className={`chip${t.hvacMode === m || t.state === m ? ' on' : ''}`} onClick={() => run(t, 'set_hvac_mode', { hvac_mode: m })}>{m === 'heat_cool' ? 'Auto' : m[0].toUpperCase() + m.slice(1)}</button>)}
      </div>
      <p className="small faint">Modes your thermostat doesn’t support will be rejected by Home Assistant.</p>
    </Sheet>
  );
}
