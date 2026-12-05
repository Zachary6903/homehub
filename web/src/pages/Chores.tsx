import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Flame, Gift, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useChores, useMe, useMembers, useSettings } from '../lib/hooks';
import { addDays, parseYmd, relDay, today, ymd } from '../lib/format';
import type { Chore, Member, Recurrence } from '../lib/types';
import { Avatar, Empty, EmojiPicker, Field, MemberPicker, RecurrencePicker, Seg, Sheet, ToggleRow, confirm } from '../components/ui';
import { toast } from '../components/Toast';
import { playChime } from '../lib/sound';
import { requestUnlock } from '../components/Unlock';

const ICONS = ['✨', '🛏️', '🍽️', '🧺', '🧹', '🗑️', '🐶', '🐱', '🪴', '🧸', '📚', '🦷', '🚿', '🎒', '🚗', '🧽', '🥗', '🧼'];

export default function ChoresPage() {
  const [date, setDate] = useState(today());
  const [tab, setTab] = useState<'board' | 'rewards' | 'manage'>('board');
  const s = useSettings();
  const me = useMe().data;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Chores</h1>
        <Seg value={tab} onChange={setTab} options={[{ value: 'board', label: 'Board' }, ...(s?.rewardsEnabled ? [{ value: 'rewards' as const, label: 'Rewards' }] : []), { value: 'manage', label: 'Manage' }]} />
        {tab === 'board' && (
          <div className="row gap-6">
            <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(ymd(addDays(parseYmd(date), -1)))}><ChevronLeft /></button>
            <button className="btn" onClick={() => setDate(today())} style={{ minWidth: 110 }}>{relDay(date)}</button>
            <button className="icon-btn" aria-label="Next day" onClick={() => setDate(ymd(addDays(parseYmd(date), 1)))}><ChevronRight /></button>
          </div>
        )}
      </div>
      <div className="page-body scroll">
        {tab === 'board' && <Board date={date} />}
        {tab === 'rewards' && <Rewards />}
        {tab === 'manage' && (can(me, 'manage') ? <Manage /> : <div className="card"><Empty emoji="🔒" title="Grown-ups only" action={<button className="btn primary mt-8" onClick={() => requestUnlock()}>Unlock</button>} /></div>)}
      </div>
    </div>
  );
}

function Board({ date }: { date: string }) {
  const chores = useChores(date).data ?? [];
  const members = useMembers().data ?? [];
  const me = useMe().data;
  const act = useAct();
  const s = useSettings();
  const pending = useQuery({ queryKey: ['chores', 'summary'], queryFn: () => api.get<{ pending: { id: number; title: string; icon: string; member_id: number; points: number; date: string }[]; perMember: { member_id: number; done: number; points: number }[] }>('/api/chores/summary') }).data;

  const toggle = (c: Chore, memberId: number | null) => {
    const done = c.completions.some((x) => x.memberId === memberId || (c.memberIds.length === 0));
    if (!can(me, 'household')) return;
    act.mutate(() => api.post(`/api/chores/${c.id}/complete`, { memberId, date, done: !done }), {
      onSuccess: () => { if (!done) { playChime(); toast(c.requiresApproval ? 'Sent for approval 👍' : `Great job! ${s?.rewardsEnabled && c.points ? `+${c.points} points` : ''}`); } },
    });
  };
  const columns: { m: Member | null; chores: Chore[] }[] = [
    ...members.map((m) => ({ m, chores: chores.filter((c) => c.memberIds.includes(m.id)) })).filter((x) => x.chores.length),
    ...(chores.some((c) => c.memberIds.length === 0) ? [{ m: null, chores: chores.filter((c) => c.memberIds.length === 0) }] : []),
  ];
  const weekPts = new Map((pending?.perMember ?? []).map((p) => [p.member_id, p]));

  if (!chores.length) return <div className="card"><Empty emoji="🧹" title={`No chores ${relDay(date).toLowerCase()}`} hint="Add chores in the Manage tab" /></div>;
  return (
    <div className="col gap-16">
      {!!pending?.pending.length && can(me, 'manage') && (
        <div className="card">
          <div className="card-head"><h3>Waiting for approval</h3></div>
          {pending.pending.map((p) => {
            const m = members.find((x) => x.id === p.member_id);
            return (
              <div key={p.id} className="list-row"><Avatar m={m} /><span className="grow">{p.icon} {p.title} <span className="muted small">· {relDay(p.date)}</span></span>
                <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/chore-completions/${p.id}/approve`, { approve: false }))}>Not yet</button>
                <button className="btn sm primary" onClick={() => act.mutate(() => api.post(`/api/chore-completions/${p.id}/approve`, { approve: true }))}>Approve</button></div>
            );
          })}
        </div>
      )}
      <div className="chore-cols">
        {columns.map(({ m, chores: list }) => {
          const done = list.filter((c) => c.completions.some((x) => m == null || x.memberId === m.id)).length;
          return (
            <div key={m?.id ?? 'shared'} className="chore-col" style={m ? { borderTop: `5px solid ${m.color}` } : undefined}>
              <div className="row">
                {m ? <Avatar m={m} size="lg" /> : <span className="avatar lg" style={{ background: 'var(--surface-3)', color: 'var(--text)' }}>🏠</span>}
                <div className="grow col gap-4">
                  <span className="strong" style={{ fontSize: 18 }}>{m?.name ?? 'Everyone'}</span>
                  <span className="small muted">{done}/{list.length} done{m && s?.rewardsEnabled ? ` · ⭐ ${m.points}` : ''}{m && weekPts.get(m.id) ? ` · ${weekPts.get(m.id)!.done} this week` : ''}</span>
                </div>
                {done === list.length && <span style={{ fontSize: 28 }}>🏆</span>}
              </div>
              <div className="progress"><i style={{ width: `${(done / list.length) * 100}%`, background: m?.color }} /></div>
              {list.map((c) => {
                const comp = c.completions.find((x) => m == null || x.memberId === m.id);
                const streak = c.streaks[String(m?.id ?? 0)] ?? 0;
                return (
                  <button key={c.id} className={`chore-card${comp ? ` ${comp.status}` : ''}`} onClick={() => toggle(c, m?.id ?? (me?.auth?.member?.id ?? members[0]?.id ?? null))}>
                    <span className="ico">{c.icon}</span>
                    <span className="grow col gap-4"><span className="strong">{c.title}</span>
                      <span className="small muted row gap-6">{comp?.status === 'pending' ? 'Waiting for approval' : c.recurrenceText}{streak > 1 && <span className="row gap-4" style={{ color: '#ea580c' }}><Flame size={13} />{streak}</span>}</span></span>
                    {s?.rewardsEnabled && c.points > 0 && <span className="chip sm">⭐ {c.points}</span>}
                    <span className={`check lg${comp?.status === 'done' ? ' on' : ''}`} style={comp?.status === 'pending' ? { borderColor: 'var(--warn)', color: 'var(--warn)' } : undefined}>✓</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Rewards() {
  const q = useQuery({ queryKey: ['rewards'], queryFn: () => api.get<{ rewards: { id: number; title: string; icon: string; cost: number }[]; redemptions: { id: number; member_id: number; title: string; cost: number; created_at: number }[] }>('/api/rewards') });
  const members = (useMembers().data ?? []).slice().sort((a, b) => b.points - a.points);
  const me = useMe().data;
  const act = useAct();
  const [edit, setEdit] = useState<{ id?: number; title: string; icon: string; cost: number } | null>(null);
  const redeem = async (r: { id: number; title: string; cost: number }, m: Member) => {
    if (!can(me, 'manage') && !await requestUnlock()) return;
    if (await confirm(`Redeem “${r.title}” for ${m.name}?`, { message: `Uses ${r.cost} of ${m.points} points.`, ok: 'Redeem' })) act.mutate(() => api.post(`/api/rewards/${r.id}/redeem`, { memberId: m.id }), { onSuccess: () => toast('🎉 Enjoy!') });
  };
  return (
    <div className="two-col">
      <div className="card">
        <div className="card-head"><span className="icon-chip"><Trophy size={16} /></span><h3>Points</h3></div>
        {members.map((m, i) => <div key={m.id} className="list-row"><span className="strong muted" style={{ width: 20 }}>{i + 1}</span><Avatar m={m} /><span className="grow strong">{m.name}</span><span className="strong" style={{ fontSize: 20 }}>⭐ {m.points}</span></div>)}
      </div>
      <div className="card">
        <div className="card-head"><span className="icon-chip"><Gift size={16} /></span><h3>Rewards</h3>{can(me, 'manage') && <button className="btn sm soft" onClick={() => setEdit({ title: '', icon: '🎁', cost: 20 })}><Plus size={16} />Reward</button>}</div>
        {(q.data?.rewards ?? []).length === 0 ? <Empty emoji="🎁" title="No rewards yet" hint="Add things like screen time or a movie night" /> : q.data!.rewards.map((r) => (
          <div key={r.id} className="list-row">
            <span style={{ fontSize: 26 }}>{r.icon}</span><span className="grow col gap-4"><span className="strong">{r.title}</span><span className="small muted">⭐ {r.cost}</span></span>
            <div className="row gap-4">{members.filter((m) => m.points >= r.cost).slice(0, 4).map((m) => <button key={m.id} onClick={() => redeem(r, m)} aria-label={`Redeem for ${m.name}`}><Avatar m={m} /></button>)}</div>
            {can(me, 'manage') && <button className="icon-btn sm plain" onClick={() => setEdit(r)} aria-label="Edit"><Pencil size={16} /></button>}
          </div>
        ))}
        {!!q.data?.redemptions.length && <><div className="section-title mt-16">Recently redeemed</div>{q.data.redemptions.slice(0, 6).map((r) => <div key={r.id} className="small muted">{members.find((m) => m.id === r.member_id)?.name}: {r.title} (−{r.cost})</div>)}</>}
      </div>
      {edit && (
        <Sheet title={edit.id ? 'Edit reward' : 'New reward'} onClose={() => setEdit(null)} footer={<>
          {edit.id && <button className="btn danger left" onClick={() => act.mutate(() => api.del(`/api/rewards/${edit.id}`), { onSuccess: () => setEdit(null) })}><Trash2 size={16} />Delete</button>}
          <button className="btn primary" onClick={() => act.mutate(() => edit.id ? api.put(`/api/rewards/${edit.id}`, edit) : api.post('/api/rewards', edit), { onSuccess: () => setEdit(null) })}>Save</button></>}>
          <input className="input lg" placeholder="Reward" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
          <Field label="Cost in points"><input className="input" type="number" min={1} value={edit.cost} onChange={(e) => setEdit({ ...edit, cost: Number(e.target.value) })} /></Field>
          <EmojiPicker value={edit.icon} onChange={(icon) => setEdit({ ...edit, icon })} options={['🎁', '🍦', '🎮', '📺', '🎬', '🍕', '🧸', '💵', '🏞️', '📱', '🎨', '⭐']} />
        </Sheet>
      )}
    </div>
  );
}

function Manage() {
  const chores = useChores(undefined, true).data ?? [];
  const members = useMembers().data ?? [];
  const [edit, setEdit] = useState<Chore | 'new' | null>(null);
  const history = useQuery({ queryKey: ['chores', 'history'], queryFn: () => api.get<{ history: { date: string; member_id: number; status: string; title: string; icon: string; points: number }[] }>('/api/chores/summary') }).data?.history ?? [];
  return (
    <div className="two-col">
      <div className="card">
        <div className="card-head"><h3>All chores</h3><button className="btn sm primary" onClick={() => setEdit('new')}><Plus size={16} />Chore</button></div>
        {chores.length === 0 ? <Empty emoji="🧽" title="No chores yet" /> : chores.map((c) => (
          <button key={c.id} className="list-row" onClick={() => setEdit(c)}>
            <span style={{ fontSize: 24 }}>{c.icon}</span>
            <span className="grow col gap-4"><span className="title">{c.title}</span><span className="small muted">{c.recurrenceText}{c.requiresApproval ? ' · needs approval' : ''}</span></span>
            <span className="avatar-stack">{c.memberIds.map((id) => <Avatar key={id} m={members.find((m) => m.id === id)} size="sm" />)}</span>
          </button>
        ))}
      </div>
      <div className="card">
        <div className="card-head"><h3>History</h3></div>
        {history.length === 0 ? <Empty emoji="📜" title="Nothing yet" /> : history.slice(0, 40).map((h, i) => (
          <div key={i} className="list-row" style={{ minHeight: 40 }}><Avatar m={members.find((m) => m.id === h.member_id)} size="sm" /><span className="grow small">{h.icon} {h.title}</span><span className="small muted">{relDay(h.date)}{h.status === 'pending' ? ' · pending' : ''}</span></div>
        ))}
      </div>
      {edit && <ChoreEditor chore={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ChoreEditor({ chore, onClose }: { chore: Chore | null; onClose: () => void }) {
  const members = useMembers().data ?? [];
  const act = useAct();
  const [title, setTitle] = useState(chore?.title ?? '');
  const [icon, setIcon] = useState(chore?.icon ?? '✨');
  const [memberIds, setMemberIds] = useState<number[]>(chore?.memberIds ?? []);
  const [rec, setRec] = useState<Recurrence | null>(chore?.recurrence ?? { freq: 'daily' });
  const [points, setPoints] = useState(chore?.points ?? 1);
  const [approval, setApproval] = useState(chore?.requiresApproval ?? false);
  const save = () => {
    if (!title.trim() || !rec) return;
    const body = { title, icon, memberIds, recurrence: rec, points, requiresApproval: approval };
    act.mutate(() => chore ? api.put(`/api/chores/${chore.id}`, body) : api.post('/api/chores', body), { onSuccess: onClose });
  };
  return (
    <Sheet title={chore ? 'Edit chore' : 'New chore'} onClose={onClose} footer={<>
      {chore && <button className="btn danger left" onClick={async () => { if (await confirm('Remove this chore?', { danger: true, ok: 'Remove', message: 'Its history is kept.' })) act.mutate(() => api.del(`/api/chores/${chore.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Remove</button>}
      <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <input className="input lg" placeholder="Make the bed" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field label="Icon"><EmojiPicker value={icon} onChange={setIcon} options={ICONS} /></Field>
      <Field label="Who does it? (none = shared by everyone)"><MemberPicker members={members} value={memberIds} onChange={setMemberIds} /></Field>
      <Field label="How often"><RecurrencePicker value={rec} onChange={setRec} allowNone={false} /></Field>
      <Field label="Points"><input className="input" type="number" min={0} max={1000} value={points} onChange={(e) => setPoints(Number(e.target.value))} /></Field>
      <ToggleRow label="Needs a grown-up’s approval" hint="Points are awarded after approval" on={approval} onChange={setApproval} />
    </Sheet>
  );
}
