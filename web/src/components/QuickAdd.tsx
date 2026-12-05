import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarPlus, CheckSquare, Plus, ShoppingCart, StickyNote, Timer } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useLists, useMe, useMembers } from '../lib/hooks';
import { Field, MemberPicker, Sheet } from './ui';
import { EventEditor } from './EventEditor';
import { toast } from './Toast';

type Mode = null | 'menu' | 'event' | 'task' | 'note' | 'item' | 'timer';

/** One-tap "+" on the dashboard for the most common household actions. */
export function QuickAdd() {
  const loc = useLocation();
  const me = useMe().data;
  const [mode, setMode] = useState<Mode>(null);
  if (!['/dashboard', '/display'].includes(loc.pathname) || !can(me, 'household')) return null;
  const close = () => setMode(null);
  return (
    <>
      <button className="fab" aria-label="Quick add" onClick={() => setMode('menu')}><Plus size={30} /></button>
      {mode === 'menu' && (
        <Sheet title="Add" onClose={close}>
          <div className="member-pick">
            <button onClick={() => setMode('event')}><CalendarPlus size={28} />Event</button>
            <button onClick={() => setMode('task')}><CheckSquare size={28} />Task</button>
            <button onClick={() => setMode('item')}><ShoppingCart size={28} />Grocery</button>
            <button onClick={() => setMode('note')}><StickyNote size={28} />Note</button>
            <button onClick={() => setMode('timer')}><Timer size={28} />Timer</button>
          </div>
        </Sheet>
      )}
      {mode === 'event' && <EventEditor onClose={close} />}
      {mode === 'task' && <QuickTask onClose={close} />}
      {mode === 'note' && <QuickNote onClose={close} />}
      {mode === 'item' && <QuickItem onClose={close} />}
      {mode === 'timer' && <QuickTimer onClose={close} />}
    </>
  );
}

function QuickTask({ onClose }: { onClose: () => void }) {
  const members = useMembers().data ?? [];
  const act = useAct();
  const [title, setTitle] = useState('');
  const [who, setWho] = useState<number[]>([]);
  const [due, setDue] = useState('');
  const save = () => { if (!title.trim()) return; act.mutate(() => api.post('/api/tasks', { title, memberId: who[0] ?? null, dueDate: due || null }), { onSuccess: () => { toast('Task added'); onClose(); } }); };
  return (
    <Sheet title="New task" onClose={onClose} footer={<button className="btn primary" onClick={save}>Add task</button>}>
      <input className="input lg" autoFocus placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <Field label="For"><MemberPicker members={members} value={who} onChange={setWho} multi={false} /></Field>
      <Field label="Due"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
    </Sheet>
  );
}

function QuickNote({ onClose }: { onClose: () => void }) {
  const act = useAct();
  const [body, setBody] = useState('');
  const [color, setColor] = useState('yellow');
  const save = () => { if (!body.trim()) return; act.mutate(() => api.post('/api/notes', { body, color }), { onSuccess: () => { toast('Note posted'); onClose(); } }); };
  return (
    <Sheet title="Quick note" onClose={onClose} footer={<button className="btn primary" onClick={save}>Post note</button>}>
      <textarea className={`input sticky ${color}`} style={{ minHeight: 160, fontSize: 18, border: 0 }} autoFocus placeholder="Leave a note for the family…" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row">{['yellow', 'pink', 'blue', 'green', 'purple', 'orange'].map((c) => <button key={c} className={`color-dot-btn sticky ${c}${c === color ? ' on' : ''}`} style={{ minHeight: 0, padding: 0 }} onClick={() => setColor(c)} aria-label={c} />)}</div>
    </Sheet>
  );
}

function QuickItem({ onClose }: { onClose: () => void }) {
  const lists = useLists().data ?? [];
  const act = useAct();
  const [name, setName] = useState('');
  const [listId, setListId] = useState<number | null>(null);
  const target = listId ?? lists[0]?.id;
  const save = () => { if (!name.trim() || !target) return; act.mutate(() => api.post(`/api/lists/${target}/items`, { name }), { onSuccess: () => { toast(`Added ${name}`); setName(''); } }); };
  return (
    <Sheet title="Add to list" onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      <div className="tabs-inline">{lists.map((l) => <button key={l.id} className={`chip${l.id === target ? ' on' : ''}`} onClick={() => setListId(l.id)}>{l.icon} {l.name}</button>)}</div>
      <div className="row">
        <input className="input lg grow" autoFocus placeholder="Milk, eggs, batteries…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <button className="btn primary lg" onClick={save}>Add</button>
      </div>
    </Sheet>
  );
}

function QuickTimer({ onClose }: { onClose: () => void }) {
  const act = useAct();
  const start = (min: number) => act.mutate(() => api.post('/api/timers', { durationMs: min * 60_000 }), { onSuccess: () => { toast(`${min} minute timer started`); onClose(); } });
  return (
    <Sheet title="Start a timer" onClose={onClose}>
      <div className="preset-grid">{[1, 5, 10, 15, 20, 30, 45, 60].map((m) => <button key={m} className="btn" onClick={() => start(m)}>{m} min</button>)}</div>
    </Sheet>
  );
}
