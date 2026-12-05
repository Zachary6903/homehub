import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, LayoutGrid, Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useLayouts, useMe, useNotes, useSettings, useWeather } from '../lib/hooks';
import { useProfile, saveLocalProfile } from '../App';
import type { Layout, Widget } from '../lib/types';
import { WidgetCard, WIDGETS } from '../widgets/Widgets';
import { Sheet } from '../components/ui';
import { toast } from '../components/Toast';
import { requestUnlock } from '../components/Unlock';
import { AlertTriangle, Megaphone } from 'lucide-react';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const me = useMe().data!;
  const settings = useSettings();
  const layouts = useLayouts().data ?? [];
  const { profile, isDisplay } = useProfile();
  const act = useAct();
  const layoutId = profile.layoutId ?? settings?.defaultLayoutId ?? layouts[0]?.id;
  const layout = layouts.find((l) => l.id === layoutId) ?? layouts[0];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Widget[]>([]);
  const [picker, setPicker] = useState<'layouts' | 'add' | null>(null);
  const notes = useNotes().data ?? [];
  const announcement = notes.find((n) => n.kind === 'announcement');
  const alerts = useWeather().data?.alerts ?? [];

  useEffect(() => { if (layout && !editing) setDraft(layout.widgets); }, [layout, editing]);
  const widgets = editing ? draft : layout?.widgets ?? [];

  const chooseLayout = async (l: Layout) => {
    setPicker(null);
    if (isDisplay) {
      if (!can(me, 'manage')) { if (!await requestUnlock()) return; }
      act.mutate(() => api.put('/api/device/profile', { ...profile, layoutId: l.id }));
    } else saveLocalProfile({ ...profile, layoutId: l.id });
  };
  const startEdit = async () => {
    if (!can(me, 'manage')) { if (!isDisplay || !await requestUnlock()) { toast('Ask an adult to edit the dashboard', 'error'); return; } }
    setDraft(layout?.widgets ?? []); setEditing(true);
  };
  const save = () => {
    if (!layout) return;
    act.mutate(() => api.put(`/api/layouts/${layout.id}`, { name: layout.name, widgets: draft }), { onSuccess: () => { toast('Layout saved'); setEditing(false); } });
  };
  const upd = (i: number, p: Partial<Widget>) => setDraft(draft.map((w, j) => (j === i ? { ...w, ...p } : w)));
  const move = (i: number, d: number) => { const n = [...draft]; const [x] = n.splice(i, 1); n.splice(Math.max(0, Math.min(n.length, i + d)), 0, x); setDraft(n); };

  return (
    <div className="page">
      <div className="row" style={{ minHeight: 40, gap: 12 }}>
        <div className="grow col gap-4" style={{ minWidth: 0 }}>
          <h2 className="ellipsis" style={{ fontSize: 22 }}>{greeting()}{me.auth?.member ? `, ${me.auth.member.name}` : ''}</h2>
          {!announcement && !alerts.length && <span className="small muted ellipsis">{settings?.householdName}{isDisplay && me.auth?.device ? ` · ${me.auth.device.name}` : ''}</span>}
        </div>
        {announcement && !editing && <div className="banner info ellipsis" style={{ maxWidth: '55%' }}><Megaphone size={16} /><span className="ellipsis">{announcement.title || announcement.body}</span></div>}
        {alerts[0] && !editing && <div className="banner warn ellipsis" style={{ maxWidth: '40%' }}><AlertTriangle size={16} /><span className="ellipsis">{alerts[0].event}</span></div>}
        {editing ? (
          <>
            <button className="btn soft" onClick={() => setPicker('add')}><Plus size={18} />Widget</button>
            <button className="btn" onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn primary" onClick={save}>Save layout</button>
          </>
        ) : (
          <>
            <button className="icon-btn plain" aria-label="Choose layout" onClick={() => setPicker('layouts')}><LayoutGrid size={21} /></button>
            {!me.auth?.readOnly && <button className="icon-btn plain" aria-label="Edit dashboard" onClick={startEdit}><Pencil size={20} /></button>}
          </>
        )}
      </div>
      <div className={`dash${editing ? ' editing' : ''}`}>
        {widgets.map((w, i) => (
          <WidgetCard key={w.id} widget={w}>
            {editing && (
              <div className="w-edit">
                <button className="icon-btn sm" aria-label="Move earlier" onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                <button className="icon-btn sm" aria-label="Move later" onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                <button className="icon-btn sm" aria-label="Narrower" onClick={() => upd(i, { w: Math.max(2, w.w - 1) })}><Minus size={16} /></button>
                <span className="chip sm">{w.w}×{w.h}</span>
                <button className="icon-btn sm" aria-label="Wider" onClick={() => upd(i, { w: Math.min(12, w.w + 1) })}><Plus size={16} /></button>
                <button className="icon-btn sm" aria-label="Change height" onClick={() => upd(i, { h: w.h >= 6 ? 1 : w.h + 1 })}>↕</button>
                <button className="icon-btn sm" aria-label="Remove" onClick={() => setDraft(draft.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
              </div>
            )}
          </WidgetCard>
        ))}
      </div>
      {picker === 'layouts' && (
        <Sheet title="Dashboard layout" onClose={() => setPicker(null)}>
          <div className="col">
            {layouts.map((l) => (
              <button key={l.id} className={`card flat row${l.id === layout?.id ? ' ' : ''}`} style={{ boxShadow: l.id === layout?.id ? 'inset 0 0 0 2px var(--accent)' : undefined }} onClick={() => chooseLayout(l)}>
                <LayoutGrid size={20} /><span className="grow strong">{l.name}</span><span className="small muted">{l.widgets.length} widgets</span>
              </button>
            ))}
          </div>
          <p className="small muted">{isDisplay ? 'This choice applies to this display only.' : 'This choice is remembered on this browser.'} Manage layouts in Settings.</p>
        </Sheet>
      )}
      {picker === 'add' && (
        <Sheet title="Add a widget" onClose={() => setPicker(null)}>
          <div className="member-pick">
            {Object.entries(WIDGETS).map(([type, d]) => (
              <button key={type} onClick={() => { setDraft([...draft, { id: `w${Date.now()}`, type, w: d.w, h: d.h }]); setPicker(null); }}>
                <d.Icon size={26} /><span className="small">{d.label}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
