import { useState } from 'react';
import { Flag, Plus, Repeat, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { can, memberMap, useAct, useMe, useMembers, useTasks } from '../lib/hooks';
import { relDay, today, addDays, ymd, ago } from '../lib/format';
import type { Recurrence, Task } from '../lib/types';
import { Avatar, Empty, Field, MemberPicker, RecurrencePicker, Seg, Sheet, confirm } from '../components/ui';
import { toast } from '../components/Toast';

type Tab = 'today' | 'upcoming' | 'all' | 'done';
const PRI = ['None', 'Low', 'Medium', 'High'];
const PRI_COLOR = ['', '#64748b', '#f59e0b', '#ef4444'];

export default function TasksPage() {
  const [tab, setTab] = useState<Tab>('today');
  const [who, setWho] = useState<number | null>(null);
  const open = useTasks('open').data ?? [];
  const done = useTasks('completed');
  const members = useMembers().data ?? [];
  const mm = memberMap(members);
  const me = useMe().data;
  const [edit, setEdit] = useState<Task | null | 'new'>(null);
  const [quick, setQuick] = useState('');
  const act = useAct();
  const t = today();
  const week = ymd(addDays(new Date(), 7));
  let list = tab === 'done' ? (done.data ?? []) : open.filter((x) => tab === 'all' || (tab === 'today' ? (!x.due_date || x.due_date <= t) : (x.due_date && x.due_date > t && x.due_date <= week)));
  if (who != null) list = list.filter((x) => x.member_id === who);
  const overdue = open.filter((x) => x.due_date && x.due_date < t).length;
  const add = () => { if (!quick.trim()) return; act.mutate(() => api.post('/api/tasks', { title: quick.trim(), memberId: who, dueDate: tab === 'today' ? t : null })); setQuick(''); };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Tasks</h1>
        <Seg value={tab} onChange={setTab} options={[{ value: 'today', label: `Today${overdue ? ` · ${overdue} late` : ''}` }, { value: 'upcoming', label: 'This week' }, { value: 'all', label: 'All' }, { value: 'done', label: 'Done' }]} />
        {can(me, 'household') && <button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} />Task</button>}
      </div>
      <div className="tabs-inline">
        <button className={`chip${who == null ? ' on' : ''}`} onClick={() => setWho(null)}>Everyone</button>
        {members.map((m) => <button key={m.id} className={`chip${who === m.id ? ' on' : ''}`} style={who === m.id ? { background: m.color } : undefined} onClick={() => setWho(m.id)}><Avatar m={m} size="sm" />{m.name}</button>)}
      </div>
      <div className="card fill scroll">
        {can(me, 'household') && tab !== 'done' && (
          <div className="row" style={{ marginBottom: 6 }}>
            <input className="input grow" placeholder="Add a task and press Enter" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <button className="icon-btn primary" aria-label="Add task" onClick={add}><Plus /></button>
          </div>
        )}
        {list.length === 0 ? <Empty emoji={tab === 'done' ? '📦' : '🎉'} title={tab === 'done' ? 'No completed tasks yet' : 'Nothing to do here'} /> : (
          <div className="list">
            {list.map((x) => <TaskRow key={x.id} t={x} member={x.member_id ? mm.get(x.member_id) : undefined} onEdit={() => setEdit(x)} canEdit={can(me, 'household')} />)}
          </div>
        )}
      </div>
      {edit && <TaskEditor task={edit === 'new' ? null : edit} onClose={() => setEdit(null)} defaultMember={who} />}
    </div>
  );
}

function TaskRow({ t, member, onEdit, canEdit }: { t: Task; member?: ReturnType<typeof memberMap> extends Map<number, infer M> ? M : never; onEdit: () => void; canEdit: boolean }) {
  const act = useAct();
  const isDone = !!t.completed_at;
  const late = !isDone && t.due_date && t.due_date < today();
  const subs = t.subtasks ?? [];
  return (
    <div className={`list-row${isDone ? ' done' : ''}`} style={{ alignItems: 'flex-start' }}>
      <button className={`check lg${isDone ? ' on' : ''}`} disabled={!canEdit} aria-label={isDone ? 'Mark not done' : 'Complete'}
        onClick={() => act.mutate(() => api.post(`/api/tasks/${t.id}/complete`, { done: !isDone }), { onSuccess: () => !isDone && toast(t.recurrence ? 'Done! Scheduled the next one.' : 'Nice work!') })}>✓</button>
      <button className="grow col gap-4" style={{ textAlign: 'left', minWidth: 0 }} onClick={onEdit}>
        <span className="title" style={{ fontSize: 17 }}>{t.title}</span>
        <span className="row gap-6 small muted wrap">
          {t.priority > 0 && <span className="row gap-4" style={{ color: PRI_COLOR[t.priority] }}><Flag size={13} />{PRI[t.priority]}</span>}
          {t.due_date && <span style={{ color: late ? 'var(--danger)' : undefined }}>{relDay(t.due_date)}{t.due_time ? ` · ${t.due_time}` : ''}</span>}
          {t.recurrence && <span className="row gap-4"><Repeat size={13} />Repeats</span>}
          {t.category && <span className="chip sm">{t.category}</span>}
          {subs.length > 0 && <span>{subs.filter((s) => s.completed_at).length}/{subs.length} steps</span>}
          {isDone && t.completed_at && <span>Completed {ago(t.completed_at)}</span>}
        </span>
        {t.notes && <span className="small faint clamp2">{t.notes}</span>}
      </button>
      {member && <Avatar m={member} />}
    </div>
  );
}

function TaskEditor({ task, onClose, defaultMember }: { task: Task | null; onClose: () => void; defaultMember: number | null }) {
  const members = useMembers().data ?? [];
  const act = useAct();
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [who, setWho] = useState<number[]>(task?.member_id ? [task.member_id] : defaultMember ? [defaultMember] : []);
  const [due, setDue] = useState(task?.due_date ?? '');
  const [time, setTime] = useState(task?.due_time ?? '');
  const [priority, setPriority] = useState(task?.priority ?? 0);
  const [category, setCategory] = useState(task?.category ?? '');
  const [rec, setRec] = useState<Recurrence | null>(task?.recurrence ?? null);
  const [sub, setSub] = useState('');
  const save = () => {
    if (!title.trim()) return;
    const body = { title, notes: notes || null, memberId: who[0] ?? null, dueDate: due || null, dueTime: time || null, priority, category: category || null, recurrence: rec };
    act.mutate(() => task ? api.put(`/api/tasks/${task.id}`, body) : api.post('/api/tasks', body), { onSuccess: onClose });
  };
  const remove = async () => { if (task && await confirm('Delete this task?', { ok: 'Delete', danger: true })) act.mutate(() => api.del(`/api/tasks/${task.id}`), { onSuccess: onClose }); };
  return (
    <Sheet title={task ? 'Edit task' : 'New task'} onClose={onClose} footer={<>
      {task && <button className="btn danger left" onClick={remove}><Trash2 size={18} />Delete</button>}
      <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <input className="input lg" autoFocus={!task} placeholder="Task" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field label="Assigned to"><MemberPicker members={members} value={who} onChange={setWho} multi={false} /></Field>
      <div className="form-grid">
        <Field label="Due date"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Due time"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Priority"><Seg value={priority} onChange={setPriority} options={PRI.map((l, i) => ({ value: i, label: l }))} /></Field>
        <Field label="Category"><input className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Home, School, Errands…" /></Field>
      </div>
      <Field label="Repeat"><RecurrencePicker value={rec} onChange={setRec} /></Field>
      <Field label="Notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {task && (
        <Field label="Steps">
          <div className="list">
            {(task.subtasks ?? []).map((s) => (
              <div key={s.id} className={`list-row${s.completed_at ? ' done' : ''}`} style={{ minHeight: 44 }}>
                <button className={`check${s.completed_at ? ' on' : ''}`} onClick={() => act.mutate(() => api.post(`/api/tasks/${s.id}/complete`, { done: !s.completed_at }))}>✓</button>
                <span className="grow title">{s.title}</span>
                <button className="icon-btn sm plain" aria-label="Remove step" onClick={() => act.mutate(() => api.del(`/api/tasks/${s.id}`))}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
          <div className="row"><input className="input grow" placeholder="Add a step" value={sub} onChange={(e) => setSub(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && sub.trim()) { act.mutate(() => api.post('/api/tasks', { title: sub, parentId: task.id })); setSub(''); } }} /></div>
        </Field>
      )}
    </Sheet>
  );
}
