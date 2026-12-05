import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Phone, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useChores, useCountdowns, useEvents, useMe, useMembers, useReminders, useTasks } from '../lib/hooks';
import { addDays, daysBetween, fmtTime, relDay, startOfDay, today } from '../lib/format';
import type { Countdown, Member, Recurrence, Reminder } from '../lib/types';
import { Avatar, EmojiPicker, Empty, Field, RecurrencePicker, Seg, Sheet, Swatches, confirm } from '../components/ui';

interface Contact { id: number; name: string; phone: string | null; category: string; notes: string | null }

export default function FamilyPage() {
  const [tab, setTab] = useState<'people' | 'reminders' | 'countdowns' | 'contacts'>('people');
  return (
    <div className="page">
      <div className="page-head">
        <h1>Family</h1>
        <Seg value={tab} onChange={setTab} options={[{ value: 'people', label: 'Today' }, { value: 'reminders', label: 'Reminders' }, { value: 'countdowns', label: 'Countdowns' }, { value: 'contacts', label: 'Contacts' }]} />
      </div>
      <div className="page-body scroll">
        {tab === 'people' ? <People /> : tab === 'reminders' ? <Reminders /> : tab === 'countdowns' ? <Countdowns /> : <Contacts />}
      </div>
    </div>
  );
}

/** Each person's day at a glance: schedule, tasks, chores and points. */
function People() {
  const members = useMembers().data ?? [];
  const start = startOfDay(new Date());
  const events = useEvents(start.getTime(), addDays(start, 1).getTime()).data ?? [];
  const tasks = useTasks().data ?? [];
  const chores = useChores().data ?? [];
  if (!members.length) return <Empty emoji="👨‍👩‍👧" title="No family members" />;
  return (
    <div className="chore-cols">
      {members.map((m) => {
        const evs = events.filter((e) => e.memberIds.includes(m.id) && !e.busy).sort((a, b) => a.start - b.start);
        const ts = tasks.filter((t) => t.member_id === m.id && (!t.due_date || t.due_date <= today()));
        const cs = chores.filter((c) => c.dueToday && c.memberIds.includes(m.id));
        const done = cs.filter((c) => c.completions.some((x) => x.memberId === m.id || x.memberId === null)).length;
        return (
          <div key={m.id} className="chore-col">
            <div className="row"><Avatar m={m} size="lg" /><div className="col grow" style={{ gap: 0 }}><span className="strong" style={{ fontSize: 19 }}>{m.name}</span><span className="small muted">⭐ {m.points} points</span></div></div>
            <div className="section-title">Schedule</div>
            {evs.length === 0 ? <span className="small faint">Nothing scheduled</span> : evs.map((e) => <div key={e.id} className="row gap-6 small"><span className="muted tabular" style={{ minWidth: 62 }}>{e.allDay ? 'All day' : fmtTime(e.start)}</span><span className="ellipsis">{e.title}</span></div>)}
            <div className="section-title">Tasks</div>
            {ts.length === 0 ? <span className="small faint">All caught up</span> : ts.slice(0, 5).map((t) => <div key={t.id} className="small ellipsis">• {t.title}</div>)}
            {cs.length > 0 && <>
              <div className="section-title">Chores · {done}/{cs.length}</div>
              <div className="progress"><i style={{ width: `${(done / cs.length) * 100}%`, background: m.color }} /></div>
            </>}
          </div>
        );
      })}
    </div>
  );
}

const REMINDER_CATS: { value: string; label: string; icon: string }[] = [
  { value: 'trash', label: 'Trash', icon: '🗑️' }, { value: 'recycling', label: 'Recycling', icon: '♻️' }, { value: 'maintenance', label: 'Home upkeep', icon: '🔧' },
  { value: 'pet', label: 'Pets', icon: '🐾' }, { value: 'school', label: 'School', icon: '🎒' }, { value: 'custom', label: 'Other', icon: '🔔' },
];

function Reminders() {
  const list = useReminders().data ?? [];
  const me = useMe().data;
  const act = useAct();
  const [edit, setEdit] = useState<Reminder | 'new' | null>(null);
  return (
    <div className="col">
      {can(me, 'household') && <div className="row"><span className="grow muted">Trash day, filter changes, pet medicine and other things the house needs.</span><button className="btn primary" onClick={() => setEdit('new')}><Plus size={17} />Reminder</button></div>}
      <div className="card">
        {list.length === 0 ? <Empty emoji="🔔" title="No household reminders" /> : list.map((r) => (
          <div key={r.id} className={`list-row${r.doneToday ? ' done' : ''}`}>
            <span style={{ fontSize: 26, width: 36, textAlign: 'center' }}>{r.icon}</span>
            <button className="grow col gap-4" style={{ textAlign: 'left' }} disabled={!can(me, 'household')} onClick={() => setEdit(r)}>
              <span className="title">{r.title}</span>
              <span className="small muted">{r.recurrenceText}{r.next ? ` · next ${relDay(r.next)}` : ''}</span>
            </button>
            {r.dueToday && <span className="chip" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Today</span>}
            {r.dueTomorrow && <span className="chip">Tomorrow</span>}
            {r.dueToday && can(me, 'household') && <button className={`check lg${r.doneToday ? ' on' : ''}`} aria-label="Done" onClick={() => act.mutate(() => api.post(`/api/reminders/${r.id}/done`, { done: !r.doneToday }))}><Check size={18} /></button>}
          </div>
        ))}
      </div>
      {edit && <ReminderEditor r={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ReminderEditor({ r, onClose }: { r: Reminder | null; onClose: () => void }) {
  const act = useAct();
  const [title, setTitle] = useState(r?.title ?? '');
  const [category, setCategory] = useState(r?.category ?? 'trash');
  const [icon, setIcon] = useState(r?.icon ?? '🗑️');
  const [rec, setRec] = useState<Recurrence>(r?.recurrence ?? { freq: 'weekly', interval: 1, byweekday: [new Date().getDay()] });
  const [startDate, setStartDate] = useState(r?.start_date ?? today());
  const [notes, setNotes] = useState(r?.notes ?? '');
  const body = { title, category, icon, recurrence: rec, startDate, notes: notes || null };
  return (
    <Sheet title={r ? 'Edit reminder' : 'New reminder'} onClose={onClose} footer={<>
      {r && <button className="btn danger left" onClick={() => act.mutate(() => api.del(`/api/reminders/${r.id}`), { onSuccess: onClose })}><Trash2 size={16} />Delete</button>}
      <button className="btn primary" disabled={!title.trim()} onClick={() => act.mutate(() => r ? api.put(`/api/reminders/${r.id}`, body) : api.post('/api/reminders', body), { onSuccess: onClose })}>Save</button></>}>
      <input className="input lg" placeholder="Take out the trash" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="row wrap gap-6">{REMINDER_CATS.map((c) => <button key={c.value} className={`chip${category === c.value ? ' on' : ''}`} onClick={() => { setCategory(c.value); setIcon(c.icon); }}>{c.icon} {c.label}</button>)}</div>
      <Field label="Repeats"><RecurrencePicker value={rec} onChange={(v) => v && setRec(v)} allowNone={false} /></Field>
      <Field label="Starting"><input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
      <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Sheet>
  );
}

function Countdowns() {
  const list = useCountdowns().data ?? [];
  const me = useMe().data;
  const [edit, setEdit] = useState<Countdown | 'new' | null>(null);
  return (
    <div className="col">
      {can(me, 'household') && <div className="row"><span className="grow muted">Birthdays from family profiles are added automatically.</span><button className="btn primary" onClick={() => setEdit('new')}><Plus size={17} />Countdown</button></div>}
      {list.length === 0 ? <div className="card"><Empty emoji="🎉" title="Nothing to count down to yet" /></div> : (
        <div className="recipe-grid">
          {list.map((c) => {
            const n = daysBetween(c.date, today());
            return (
              <button key={c.id} className="card col center gap-6" style={{ borderTop: `5px solid ${c.color}` }} disabled={!!c.birthday || !can(me, 'household')} onClick={() => setEdit(c)}>
                <span style={{ fontSize: 40 }}>{c.icon}</span>
                <span className="strong" style={{ fontSize: 17, textAlign: 'center' }}>{c.title}{c.birthday && c.age ? ` (${c.age})` : ''}</span>
                <span style={{ fontSize: 34, fontWeight: 700, fontFamily: 'var(--font-display)' }}>{n === 0 ? 'Today!' : n}</span>
                {n > 0 && <span className="small muted">{n === 1 ? 'day to go' : 'days to go'} · {relDay(c.date)}</span>}
              </button>
            );
          })}
        </div>
      )}
      {edit && <CountdownEditor c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CountdownEditor({ c, onClose }: { c: Countdown | null; onClose: () => void }) {
  const act = useAct();
  const [title, setTitle] = useState(c?.title ?? '');
  const [date, setDate] = useState(c?.date ?? today());
  const [icon, setIcon] = useState(c?.icon ?? '🎉');
  const [color, setColor] = useState(c?.color ?? '#f59e0b');
  const body = { title, date, icon, color };
  return (
    <Sheet title={c ? 'Edit countdown' : 'New countdown'} onClose={onClose} footer={<>
      {c && <button className="btn danger left" onClick={() => act.mutate(() => api.del(`/api/countdowns/${c.id}`), { onSuccess: onClose })}><Trash2 size={16} />Delete</button>}
      <button className="btn primary" disabled={!title.trim()} onClick={() => act.mutate(() => c ? api.put(`/api/countdowns/${c.id}`, body) : api.post('/api/countdowns', body), { onSuccess: onClose })}>Save</button></>}>
      <input className="input lg" placeholder="Beach vacation" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field label="Date"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <EmojiPicker value={icon} onChange={setIcon} options={['🎉', '🏖️', '✈️', '🎄', '🎃', '🎓', '🏕️', '🎢', '⚽', '🎂', '💍', '🏫']} />
      <Swatches value={color} onChange={setColor} />
    </Sheet>
  );
}

const CONTACT_CATS = ['emergency', 'family', 'medical', 'school', 'services', 'general'] as const;

function Contacts() {
  const q = useQuery({ queryKey: ['contacts'], queryFn: () => api.get<Contact[]>('/api/contacts') });
  const me = useMe().data;
  const [edit, setEdit] = useState<Contact | 'new' | null>(null);
  const list = q.data ?? [];
  return (
    <div className="col">
      {can(me, 'manage') && <div className="row"><span className="grow" /><button className="btn primary" onClick={() => setEdit('new')}><Plus size={17} />Contact</button></div>}
      <div className="card">
        {list.length === 0 ? <Empty emoji="☎️" title="No important numbers yet" hint="Add the pediatrician, school, poison control, neighbors…" /> : list.map((c) => (
          <div key={c.id} className="list-row">
            <button className="grow col gap-4" style={{ textAlign: 'left' }} disabled={!can(me, 'manage')} onClick={() => setEdit(c)}>
              <span className="title">{c.category === 'emergency' ? '🚨 ' : ''}{c.name}</span>
              <span className="small muted" style={{ textTransform: 'capitalize' }}>{c.category}{c.notes ? ` · ${c.notes}` : ''}</span>
            </button>
            {c.phone && <a className="btn soft" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} />{c.phone}</a>}
          </div>
        ))}
      </div>
      {edit && <ContactEditor c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ContactEditor({ c, onClose }: { c: Contact | null; onClose: () => void }) {
  const act = useAct();
  const [f, setF] = useState({ name: c?.name ?? '', phone: c?.phone ?? '', category: c?.category ?? 'general', notes: c?.notes ?? '' });
  const body = { ...f, phone: f.phone || null, notes: f.notes || null };
  return (
    <Sheet title={c ? 'Edit contact' : 'New contact'} onClose={onClose} footer={<>
      {c && <button className="btn danger left" onClick={async () => { if (await confirm(`Remove ${c.name}?`, { danger: true, ok: 'Remove' })) act.mutate(() => api.del(`/api/contacts/${c.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Delete</button>}
      <button className="btn primary" disabled={!f.name.trim()} onClick={() => act.mutate(() => c ? api.put(`/api/contacts/${c.id}`, body) : api.post('/api/contacts', body), { onSuccess: onClose })}>Save</button></>}>
      <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Phone"><input className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="Category"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} style={{ textTransform: 'capitalize' }}>{CONTACT_CATS.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Notes"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Sheet>
  );
}

export type { Member };
