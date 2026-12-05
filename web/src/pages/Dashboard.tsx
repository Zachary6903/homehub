import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { GripVertical, LayoutGrid, MoveDiagonal2, Pencil, Plus, Trash2 } from 'lucide-react';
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
  // Hide floating buttons (Quick add) while editing so they don't cover a widget's resize corner.
  useEffect(() => { document.body.classList.toggle('dash-editing', editing); return () => document.body.classList.remove('dash-editing'); }, [editing]);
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
  const ed = useGridEditing(setDraft);

  return (
    <div className="page">
      <div className="row" style={{ minHeight: 40, gap: 12 }}>
        <div className="grow col gap-4" style={{ minWidth: 0 }}>
          <h2 className="ellipsis" style={{ fontSize: 22 }}>{greeting()}{me.auth?.member ? `, ${me.auth.member.name}` : ''}</h2>
          {editing && <span className="small muted ellipsis">Drag a widget onto another to move it there. Drag its corner to resize.</span>}
          {!editing && !announcement && !alerts.length && <span className="small muted ellipsis">{settings?.householdName}{isDisplay && me.auth?.device ? ` · ${me.auth.device.name}` : ''}</span>}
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
      <div ref={ed.dashRef} className={`dash${editing ? ' editing' : ''}`}>
        {widgets.map((w) => (
          <WidgetCard key={w.id} widget={w} dragging={editing && ed.ghost?.id === w.id} dropTarget={editing && !!ed.ghost && ed.over === w.id}>
            {editing && <>
              <div className="w-drag" aria-hidden onPointerDown={(e) => ed.dragStart(e, w)}>
                <GripVertical size={18} />
              </div>
              <div className="w-edit">
                <span className="chip sm">{w.w}×{w.h}</span>
                <button className="icon-btn sm" aria-label={`Remove ${WIDGETS[w.type]?.label ?? 'widget'}`} onClick={() => setDraft(draft.filter((x) => x.id !== w.id))}><Trash2 size={16} /></button>
              </div>
              <div className="w-resize" aria-hidden onPointerDown={(e) => ed.resizeStart(e, w)}>
                <MoveDiagonal2 size={18} />
              </div>
            </>}
          </WidgetCard>
        ))}
      </div>
      {ed.ghost && (() => { const d = WIDGETS[widgets.find((x) => x.id === ed.ghost!.id)?.type ?? '']; return (
        <div className="w-ghost" style={{ left: ed.ghost.left, top: ed.ghost.top, width: ed.ghost.width, height: ed.ghost.height }}>
          {d && <><d.Icon size={22} />{d.label}</>}
        </div>); })()}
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

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Touch and mouse editing for the dashboard grid (Pointer Events, so it works with fingers on the iPad).
 * Dragging a widget shows a floating copy under the finger and highlights the widget it is over; letting go puts
 * the dragged widget in that widget's place (or at the end when dropped on empty space). The grid is not reflowed
 * during the drag, so nothing jumps around under the finger. The corner handle resizes in whole grid cells, live.
 */
function useGridEditing(setDraft: (fn: (cur: Widget[]) => Widget[]) => void) {
  const dashRef = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ id: string; left: number; top: number; width: number; height: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drag = useRef<{ id: string; offX: number; offY: number; over: string | null } | null>(null);
  const resize = useRef<{ id: string; x: number; y: number; width: number; height: number; colStep: number; rowStep: number; cols: number; gap: number; rgap: number } | null>(null);

  const cardOf = (e: RPointerEvent) => (e.currentTarget as HTMLElement).closest('.card') as HTMLElement;
  // Moves are followed on window rather than with pointer capture: reordering moves the dragged card in the page,
  // which would release a capture and lose the rest of the gesture.
  // The registered listeners live in a ref so any later render can remove exactly those.
  const listening = useRef<{ move: (e: PointerEvent) => void; up: () => void; cancel: () => void } | null>(null);
  const follow = (move: (e: PointerEvent) => void) => {
    stop();
    const up = () => end(true); const cancel = () => end(false);
    listening.current = { move, up, cancel };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  const stop = () => {
    const l = listening.current;
    if (!l) return;
    window.removeEventListener('pointermove', l.move);
    window.removeEventListener('pointerup', l.up);
    window.removeEventListener('pointercancel', l.cancel);
    listening.current = null;
  };
  useEffect(() => stop, []);

  const dragStart = (e: RPointerEvent, w: Widget) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = cardOf(e).getBoundingClientRect();
    drag.current = { id: w.id, offX: e.clientX - r.left, offY: e.clientY - r.top, over: null };
    setGhost({ id: w.id, left: r.left, top: r.top, width: r.width, height: r.height });
    follow(dragMove);
  };
  const dragMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setGhost((g) => g && { ...g, left: e.clientX - d.offX, top: e.clientY - d.offY });
    // The ghost has pointer-events: none, so this finds what is under the finger.
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const id = (el?.closest('[data-wid]') as HTMLElement | null)?.dataset.wid ?? (el === dashRef.current ? '__end' : null);
    const target = id === d.id ? null : id;
    if (target !== d.over) { d.over = target; setOver(target); }
  };
  const drop = (id: string, target: string) => setDraft((cur) => {
    const from = cur.findIndex((x) => x.id === id);
    const to = target === '__end' ? cur.length - 1 : cur.findIndex((x) => x.id === target);
    if (from < 0 || to < 0 || from === to) return cur;
    const n = [...cur]; const [x] = n.splice(from, 1); n.splice(to, 0, x);
    return n;
  });

  const resizeStart = (e: RPointerEvent, w: Widget) => {
    if (e.button !== 0 || !dashRef.current) return;
    const cs = getComputedStyle(dashRef.current);
    const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((n) => n > 0);
    if (cs.display !== 'grid' || !tracks.length) return; // phone layout is a single column: nothing to resize
    e.preventDefault(); e.stopPropagation();
    const gap = parseFloat(cs.columnGap) || 0; const rgap = parseFloat(cs.rowGap) || 0;
    const r = cardOf(e).getBoundingClientRect();
    follow(resizeMove);
    resize.current = { id: w.id, x: e.clientX, y: e.clientY, width: r.width, height: r.height, colStep: tracks[0] + gap,
      rowStep: (r.height + rgap) / Math.max(1, w.h), cols: tracks.length, gap, rgap };
  };
  const resizeMove = (e: PointerEvent) => {
    const r = resize.current;
    if (!r) return;
    const w = clamp(Math.round((r.width + r.gap + e.clientX - r.x) / r.colStep), 2, r.cols);
    const h = clamp(Math.round((r.height + r.rgap + e.clientY - r.y) / r.rowStep), 1, 6);
    setDraft((cur) => cur.map((x) => (x.id === r.id && (x.w !== w || x.h !== h) ? { ...x, w, h } : x)));
  };

  function end(commit: boolean) {
    stop();
    const d = drag.current;
    if (commit && d?.over) drop(d.id, d.over);
    drag.current = null; resize.current = null; setGhost(null); setOver(null);
  }
  return { dashRef, ghost, over, dragStart, resizeStart };
}
