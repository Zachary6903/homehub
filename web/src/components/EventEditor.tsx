import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAct, useCalendars, useMembers } from '../lib/hooks';
import { addDays, combine, localToUtcDay, toInputDate, toInputTime, utcDay, parseYmd, DAY } from '../lib/format';
import type { CalEvent, Recurrence } from '../lib/types';
import { confirm, Field, MemberPicker, RecurrencePicker, Sheet, ToggleRow, Seg } from './ui';
import { toast } from './Toast';

const REMINDERS = [{ v: null, l: 'None' }, { v: 0, l: 'At start' }, { v: 10, l: '10 min before' }, { v: 30, l: '30 min before' }, { v: 60, l: '1 hour before' }, { v: 1440, l: '1 day before' }];

export function EventEditor({ event, initialStart, onClose }: { event?: CalEvent | null; initialStart?: Date; onClose: () => void }) {
  const cals = (useCalendars().data ?? []).filter((c) => c.writable || c.id === event?.calendarId);
  const members = useMembers().data ?? [];
  const act = useAct();
  const isNew = !event;
  const startD = event ? (event.allDay ? utcDay(event.start) : new Date(event.start)) : initialStart ?? (() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d; })();
  const endD = event ? (event.allDay ? addDays(utcDay(event.end), -1) : new Date(event.end)) : new Date(startD.getTime() + 3600_000);

  const [title, setTitle] = useState(event?.title ?? '');
  const [calendarId, setCalendarId] = useState<number>(event?.calendarId ?? cals[0]?.id ?? 0);
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [date, setDate] = useState(toInputDate(startD));
  const [time, setTime] = useState(toInputTime(startD));
  const [endDate, setEndDate] = useState(toInputDate(endD));
  const [endTime, setEndTime] = useState(toInputTime(endD));
  const [location, setLocation] = useState(event?.location ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [memberIds, setMemberIds] = useState<number[]>(event?.memberIds ?? []);
  const [recurrence, setRecurrence] = useState<Recurrence | null>(event?.recurrence ?? null);
  const [reminderMin, setReminderMin] = useState<number | null>(event?.reminderMin ?? null);
  const [scope, setScope] = useState<'this' | 'series'>('this');
  const [busy, setBusy] = useState(false);
  const readOnly = !!event && !event.editable;
  const cal = cals.find((c) => c.id === calendarId);
  const canRecur = isNew || (event?.seriesKey != null && scope === 'series' && cal?.provider === 'local');

  const save = async () => {
    if (!title.trim()) { toast('Add a title', 'error'); return; }
    let start: number; let end: number;
    if (allDay) {
      start = localToUtcDay(parseYmd(date));
      end = localToUtcDay(parseYmd(endDate < date ? date : endDate)) + DAY;
    } else {
      start = combine(date, time);
      end = combine(endDate < date ? date : endDate, endTime);
      if (end <= start) end = start + 3600_000;
    }
    const body = { calendarId, title: title.trim(), description: description || null, location: location || null, allDay, start, end,
      recurrence: canRecur ? recurrence : undefined, reminderMin, memberIds, scope };
    setBusy(true);
    try {
      if (isNew) await api.post('/api/calendar/events', body);
      else await api.put(`/api/calendar/events/${encodeURIComponent(event!.id)}`, body);
      toast(isNew ? 'Event added' : 'Event updated');
      act.mutate(async () => undefined);
      onClose();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const remove = async () => {
    const series = event!.recurring && scope === 'series';
    if (!await confirm(series ? 'Delete every event in this series?' : 'Delete this event?', { ok: 'Delete', danger: true,
      message: cal && cal.provider !== 'local' ? `It will also be removed from ${cal.accountName}.` : undefined })) return;
    setBusy(true);
    try {
      await api.del(`/api/calendar/events/${encodeURIComponent(event!.id)}?scope=${series ? 'series' : 'this'}`);
      toast('Event deleted');
      act.mutate(async () => undefined);
      onClose();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const saveMembersOnly = async () => {
    try { await api.put(`/api/calendar/events/${encodeURIComponent(event!.id)}/members`, { memberIds }); toast('Saved'); act.mutate(async () => undefined); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); }
  };

  if (readOnly) {
    return (
      <Sheet title={event!.title} onClose={onClose} footer={!event!.busy && !event!.id.startsWith('bday') ? <button className="btn primary" onClick={saveMembersOnly}>Save</button> : undefined}>
        <div className="col">
          <div className="row"><span className="dot" style={{ background: cal?.color }} /><span className="muted">{cal?.name ?? 'Calendar'}</span></div>
          <div className="strong">{event!.allDay ? `${toInputDate(utcDay(event!.start))}${event!.end - event!.start > DAY ? ` → ${toInputDate(addDays(utcDay(event!.end), -1))}` : ''} · All day`
            : `${new Date(event!.start).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} – ${new Date(event!.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}</div>
          {event!.location && <div>📍 {event!.location}</div>}
          {event!.description && <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{event!.description}</div>}
          {!event!.busy && !event!.id.startsWith('bday') && <Field label="Who’s involved"><MemberPicker members={members} value={memberIds} onChange={setMemberIds} /></Field>}
          <p className="small faint">{event!.busy ? 'Details are private.' : event!.recurring && (cal?.provider === 'caldav' || cal?.provider === 'icloud') ? 'Recurring events from this calendar can only be edited in their original app.' : 'This calendar is read-only in HomeHub.'}</p>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={isNew ? 'New event' : 'Edit event'} onClose={onClose} footer={<>
      {!isNew && <button className="btn danger left" onClick={remove} disabled={busy}><Trash2 size={18} />Delete</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <input className="input lg" placeholder="What’s happening?" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={isNew} />
      {event?.recurring && (
        <Seg value={scope} onChange={setScope} options={[{ value: 'this', label: 'This event' }, { value: 'series', label: 'All events in series' }]} />
      )}
      {!isNew && scope === 'series' && cal?.provider !== 'local' && <p className="small muted">For whole-series changes, title, notes and location are updated; times stay as set in {cal?.accountName}.</p>}
      <ToggleRow label="All day" on={allDay} onChange={setAllDay} />
      <div className="form-grid">
        <Field label="Starts"><input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} /></Field>
        {!allDay ? <Field label="Time"><input className="input" type="time" value={time} onChange={(e) => {
          const oldDur = combine(endDate, endTime) - combine(date, time);
          setTime(e.target.value);
          const ne = new Date(combine(date, e.target.value) + Math.max(oldDur, 15 * 60_000));
          setEndDate(toInputDate(ne)); setEndTime(toInputTime(ne));
        }} /></Field> : <div />}
        <Field label="Ends"><input className="input" type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} /></Field>
        {!allDay ? <Field label="Time"><input className="input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></Field> : <div />}
      </div>
      <Field label="Calendar">
        <select className="input" value={calendarId} onChange={(e) => setCalendarId(Number(e.target.value))} disabled={!isNew}>
          {cals.map((c) => <option key={c.id} value={c.id}>{c.name}{c.provider !== 'local' ? ` · ${c.accountName}` : ''}</option>)}
        </select>
      </Field>
      <Field label="Who’s involved"><MemberPicker members={members} value={memberIds} onChange={setMemberIds} /></Field>
      {canRecur && <Field label="Repeat"><RecurrencePicker value={recurrence} onChange={setRecurrence} withEnd /></Field>}
      <Field label="Reminder (shown on open HomeHub screens and sent to the connected calendar)">
        <select className="input" value={reminderMin ?? ''} onChange={(e) => setReminderMin(e.target.value === '' ? null : Number(e.target.value))}>
          {REMINDERS.map((r) => <option key={String(r.v)} value={r.v ?? ''}>{r.l}</option>)}
        </select>
      </Field>
      <Field label="Location"><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Add a place" /></Field>
      <Field label="Notes"><textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      {cal && cal.provider !== 'local' && <p className="small faint">Saved to {cal.accountName} and synced to everyone’s devices.</p>}
    </Sheet>
  );
}
