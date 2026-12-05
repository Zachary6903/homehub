import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Filter, Plus, RefreshCw, Search } from 'lucide-react';
import { api } from '../lib/api';
import { can, memberMap, useCalendars, useEvents, useMe, useMembers, useNow, useSettings } from '../lib/hooks';
import { addDays, DAY, fmtDate, fmtTime, monthName, relDay, sameDay, startOfDay, startOfMonth, startOfWeek, utcDay, weekday, weekdayLetters, ymd, daysBetween } from '../lib/format';
import type { CalEvent } from '../lib/types';
import { Avatar, Empty, Seg, Sheet, Toggle } from '../components/ui';
import { EventEditor } from '../components/EventEditor';
import { EventRow, eventsOnDay, useColorFor, useHiddenFilter } from '../widgets/Widgets';
import { toast } from '../components/Toast';
import { useProfile } from '../App';

type View = 'month' | 'twoweek' | 'week' | 'day' | 'agenda';
const HOUR = 52;

export default function CalendarPage() {
  const s = useSettings();
  const me = useMe().data;
  const weekStart = s?.weekStart ?? 0;
  const [view, setView] = useState<View>(() => (localStorage.getItem('homehub-calview') as View) || (window.innerWidth < 700 ? 'agenda' : 'month'));
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [editing, setEditing] = useState<{ event?: CalEvent | null; start?: Date } | null>(null);
  const [filters, setFilters] = useState(false);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [memberFilter, setMemberFilter] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  useEffect(() => { localStorage.setItem('homehub-calview', view); }, [view]);

  const range = useMemo(() => {
    if (view === 'month') { const a = startOfWeek(startOfMonth(cursor), weekStart); return { from: a, to: addDays(a, 42) }; }
    if (view === 'twoweek') { const a = startOfWeek(cursor, weekStart); return { from: a, to: addDays(a, 14) }; }
    if (view === 'week') { const a = startOfWeek(cursor, weekStart); return { from: a, to: addDays(a, 7) }; }
    if (view === 'day') return { from: cursor, to: addDays(cursor, 1) };
    return { from: cursor, to: addDays(cursor, 45) };
  }, [view, cursor, weekStart]);

  const evQ = useEvents(range.from.getTime(), range.to.getTime());
  const hidden = useHiddenFilter();
  const events = (evQ.data ?? []).filter(hidden).filter((e) => memberFilter == null || e.memberIds.includes(memberFilter));
  const step = (dir: number) => {
    if (view === 'month') setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
    else setCursor(addDays(cursor, dir * (view === 'day' ? 1 : view === 'twoweek' ? 14 : view === 'agenda' ? 30 : 7)));
  };
  const title = view === 'month' ? `${monthName(cursor.getMonth(), window.innerWidth < 1200)} ${cursor.getFullYear()}`
    : view === 'day' ? fmtDate(cursor, 'long')
    : `${monthName(range.from.getMonth(), true)} ${range.from.getDate()} – ${monthName(addDays(range.to, -1).getMonth(), true)} ${addDays(range.to, -1).getDate()}`;

  const syncNow = async () => {
    setSyncing(true);
    try {
      const r = await api.post<{ results: { ok: boolean; error?: string }[] }>('/api/calendar/sync');
      const failed = r.results.filter((x) => !x.ok);
      toast(failed.length ? `Sync finished with ${failed.length} problem(s)` : 'Calendars are up to date', failed.length ? 'error' : 'info');
    } catch (e) { toast((e as Error).message, 'error'); } finally { setSyncing(false); }
  };
  const open = (e: CalEvent) => setEditing({ event: e });
  const create = (start?: Date) => { if (can(me, 'household')) setEditing({ start }); };

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="ellipsis" style={title.length > 12 ? { fontSize: 20 } : undefined}>{title}</h1>
        <div className="row gap-6">
          <button className="icon-btn" aria-label="Previous" onClick={() => step(-1)}><ChevronLeft /></button>
          <button className="btn" onClick={() => setCursor(startOfDay(new Date()))}>Today</button>
          <button className="icon-btn" aria-label="Next" onClick={() => step(1)}><ChevronRight /></button>
        </div>
        <Seg value={view} onChange={setView} options={[{ value: 'month', label: 'Month' }, { value: 'twoweek', label: '2 Wk' }, { value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }, { value: 'agenda', label: 'List' }]} />
        <button className="icon-btn" aria-label="Search" onClick={() => setSearching(true)}><Search size={20} /></button>
        <button className="icon-btn" aria-label="Filter calendars" onClick={() => setFilters(true)} style={memberFilter != null ? { color: 'var(--accent)' } : undefined}><Filter size={20} /></button>
        <button className="icon-btn" aria-label="Sync now" onClick={syncNow} disabled={syncing}><RefreshCw size={20} className={syncing ? 'spin' : ''} /></button>
        {can(me, 'household') && <button className="btn primary" onClick={() => create()}><Plus size={18} />Event</button>}
      </div>
      <div className="page-body">
        {(view === 'month' || view === 'twoweek') && <MonthGrid from={range.from} weeks={view === 'month' ? 6 : 2} focusMonth={view === 'month' ? cursor.getMonth() : null} events={events} onOpen={open} onDay={(d) => { setCursor(d); setView('day'); }} weekStart={weekStart} />}
        {view === 'week' && <TimeGrid days={Array.from({ length: 7 }, (_, i) => addDays(range.from, i))} events={events} onOpen={open} onCreate={create} />}
        {view === 'day' && <DayByPerson day={cursor} events={events} onOpen={open} onCreate={create} />}
        {view === 'agenda' && <Agenda from={range.from} days={45} events={events} onOpen={open} />}
      </div>
      {editing && <EventEditor event={editing.event} initialStart={editing.start} onClose={() => setEditing(null)} />}
      {filters && <Filters onClose={() => setFilters(false)} memberFilter={memberFilter} setMemberFilter={setMemberFilter} />}
      {searching && <SearchSheet q={q} setQ={setQ} onClose={() => setSearching(false)} onOpen={(e) => { setSearching(false); open(e); }} />}
    </div>
  );
}

function MonthGrid({ from, weeks, focusMonth, events, onOpen, onDay, weekStart }: { from: Date; weeks: number; focusMonth: number | null; events: CalEvent[]; onOpen: (e: CalEvent) => void; onDay: (d: Date) => void; weekStart: number }) {
  const now = useNow(60_000);
  const color = useColorFor();
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(from, i));
  const maxPer = weeks > 2 ? 4 : 9;
  return (
    <div className="month-wrap">
      <div className="month-head">{weekdayLetters(weekStart).map((d) => <div key={d}>{d}</div>)}</div>
      <div className="month-body" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {days.map((d) => {
          const evs = eventsOnDay(events, d);
          return (
            <div key={d.getTime()} className={`mday${focusMonth != null && d.getMonth() !== focusMonth ? ' other' : ''}${sameDay(d, now) ? ' today' : ''}`}>
              <button className="num" onClick={() => onDay(d)} aria-label={`Open ${fmtDate(d)}`}>{d.getDate()}</button>
              {evs.slice(0, maxPer).map((e) => (
                <button key={e.id} className={`mev ${e.allDay ? 'allday' : 'timed'}`} style={e.allDay ? { background: color(e) } : undefined} onClick={() => onOpen(e)}>
                  {!e.allDay && <><span className="dot" style={{ background: color(e) }} /><span className="faint tabular">{fmtTime(e.start, { short: true })}</span></>}
                  <span className="ellipsis">{e.title}</span>
                </button>
              ))}
              {evs.length > maxPer && <button className="more" onClick={() => onDay(d)}>+{evs.length - maxPer} more</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Lay out overlapping timed events side by side. */
function layoutDay(evs: CalEvent[], day: Date) {
  const s = startOfDay(day).getTime();
  const items = evs.filter((e) => !e.allDay).map((e) => ({ e, top: Math.max(0, (e.start - s) / 3600_000), bottom: Math.min(24, (e.end - s) / 3600_000), col: 0, cols: 1 }))
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  const groups: (typeof items)[] = [];
  let cur: typeof items = []; let end = -1;
  for (const it of items) {
    if (it.top >= end && cur.length) { groups.push(cur); cur = []; end = -1; }
    cur.push(it); end = Math.max(end, it.bottom);
  }
  if (cur.length) groups.push(cur);
  for (const g of groups) {
    const colsEnd: number[] = [];
    for (const it of g) {
      let c = colsEnd.findIndex((x) => x <= it.top);
      if (c === -1) { c = colsEnd.length; colsEnd.push(0); }
      colsEnd[c] = it.bottom; it.col = c;
    }
    for (const it of g) it.cols = colsEnd.length;
  }
  return items;
}

function TimeGrid({ days, events, onOpen, onCreate, columns }: { days: Date[]; events: CalEvent[]; onOpen: (e: CalEvent) => void; onCreate: (d: Date) => void; columns?: { label: ReactNode; filter: (e: CalEvent) => boolean }[] }) {
  const now = useNow(60_000);
  const color = useColorFor();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = Math.max(0, (new Date().getHours() - 2) * HOUR); }, []);
  const cols = columns ? columns.map((c) => ({ day: days[0], ...c })) : days.map((d) => ({ day: d, label: null as ReactNode, filter: (_: CalEvent) => true }));
  const tpl = `56px repeat(${cols.length}, minmax(0, 1fr))`;
  return (
    <div className="week">
      <div className="week-head" style={{ gridTemplateColumns: tpl }}>
        <div />
        {cols.map((c, i) => (
          <div key={i} className={`h${!columns && sameDay(c.day, now) ? ' today' : ''}`}>
            {columns ? c.label : <><div className="small muted strong">{weekday(c.day, true)}</div><div className="n">{c.day.getDate()}</div></>}
          </div>
        ))}
      </div>
      <div className="week-allday" style={{ gridTemplateColumns: tpl }}>
        <div className="tiny faint" style={{ padding: '6px 4px', textAlign: 'right' }}>all-day</div>
        {cols.map((c, i) => (
          <div key={i} className="c">
            {eventsOnDay(events, c.day).filter((e) => e.allDay && c.filter(e)).map((e) => (
              <button key={e.id} className="mev allday" style={{ background: color(e) }} onClick={() => onOpen(e)}>{e.title}</button>
            ))}
          </div>
        ))}
      </div>
      <div className="week-scroll" ref={scroller}>
        <div className="week-grid" style={{ gridTemplateColumns: tpl, height: HOUR * 24 }}>
          <div className="hours">{Array.from({ length: 24 }, (_, h) => <div key={h} className="hour">{h === 0 ? '' : fmtTime(new Date(2000, 0, 1, h), { short: true })}</div>)}</div>
          {cols.map((c, i) => {
            const items = layoutDay(eventsOnDay(events, c.day).filter(c.filter), c.day);
            return (
              <div key={i} className="daycol" onClick={(ev) => {
                if (ev.target !== ev.currentTarget) return;
                const y = ev.nativeEvent.offsetY; const d = startOfDay(c.day); d.setMinutes(Math.floor(y / HOUR * 2) * 30); onCreate(d);
              }}>
                {sameDay(c.day, now) && <div className="now-line" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR }} />}
                {items.map(({ e, top, bottom, col, cols: n }) => (
                  <button key={e.id} className="wev" onClick={() => onOpen(e)} style={{
                    top: top * HOUR + 1, height: Math.max(22, (bottom - top) * HOUR - 2), left: `calc(${(col / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)`,
                    background: `${color(e)}22`, borderColor: color(e), color: 'var(--text)',
                  }}>
                    <div className="ellipsis">{e.title}</div>
                    {bottom - top >= 0.9 && <div className="tiny muted">{fmtTime(e.start, { short: true })} – {fmtTime(e.end, { short: true })}</div>}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Day view with one column per family member (plus "Everyone"). */
function DayByPerson({ day, events, onOpen, onCreate }: { day: Date; events: CalEvent[]; onOpen: (e: CalEvent) => void; onCreate: (d: Date) => void }) {
  const members = useMembers().data ?? [];
  const cals = useCalendars().data ?? [];
  const calOwner = new Map(cals.map((c) => [c.id, c.memberId]));
  const ownersOf = (e: CalEvent) => (e.memberIds.length ? e.memberIds : calOwner.get(e.calendarId) ? [calOwner.get(e.calendarId)!] : []);
  const dayEvents = eventsOnDay(events, day);
  const people = members.filter((m) => dayEvents.some((e) => ownersOf(e).includes(m.id)));
  if (window.innerWidth < 700 || people.length === 0) return <TimeGrid days={[day]} events={events} onOpen={onOpen} onCreate={onCreate} />;
  const columns = [
    ...(dayEvents.some((e) => ownersOf(e).length === 0) ? [{ label: <div className="strong" style={{ padding: 6 }}>Everyone</div>, filter: (e: CalEvent) => ownersOf(e).length === 0 }] : []),
    ...people.map((m) => ({ label: <div className="row center" style={{ gap: 6, padding: 4 }}><Avatar m={m} size="sm" /><span className="strong ellipsis">{m.name}</span></div>, filter: (e: CalEvent) => ownersOf(e).includes(m.id) })),
  ];
  return <TimeGrid days={[day]} events={events} onOpen={onOpen} onCreate={onCreate} columns={columns} />;
}

function Agenda({ from, days, events, onOpen }: { from: Date; days: number; events: CalEvent[]; onOpen: (e: CalEvent) => void }) {
  const color = useColorFor();
  const members = memberMap(useMembers().data);
  const list = Array.from({ length: days }, (_, i) => addDays(from, i)).map((d) => ({ d, evs: eventsOnDay(events, d) })).filter((x) => x.evs.length);
  if (!list.length) return <div className="card" style={{ height: '100%' }}><Empty emoji="🗓️" title="Nothing scheduled" hint="Tap + Event to add something" /></div>;
  return (
    <div className="card scroll" style={{ height: '100%' }}>
      {list.map(({ d, evs }) => (
        <div key={d.getTime()} className="agenda-day">
          <div className={`dh${sameDay(d, new Date()) ? ' today' : ''}`}><span className="n">{d.getDate()}</span><span className="w strong muted">{relDay(ymd(d))}{daysBetween(ymd(d), ymd(new Date())) > 6 ? ` · ${weekday(d)}` : ''}</span></div>
          {evs.map((e) => <EventRow key={e.id} e={e} color={color(e)} members={members} onClick={() => onOpen(e)} />)}
        </div>
      ))}
    </div>
  );
}

function Filters({ onClose, memberFilter, setMemberFilter }: { onClose: () => void; memberFilter: number | null; setMemberFilter: (v: number | null) => void }) {
  const cals = useCalendars().data ?? [];
  const members = useMembers().data ?? [];
  const me = useMe().data;
  const { isDisplay, profile } = useProfile();
  const [hidden, setHidden] = useState<number[]>(() => isDisplay ? profile.hiddenCalendars ?? [] : JSON.parse(localStorage.getItem('homehub-hidden-cals') ?? '[]'));
  const toggle = async (id: number) => {
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
    setHidden(next);
    if (isDisplay) {
      try { await api.put('/api/device/profile', { ...profile, hiddenCalendars: next }); } catch { toast('An adult needs to unlock this display to change calendars', 'error'); setHidden(hidden); }
    } else { localStorage.setItem('homehub-hidden-cals', JSON.stringify(next)); window.dispatchEvent(new Event('homehub-profile')); }
  };
  return (
    <Sheet title="Show calendars" onClose={onClose}>
      <div className="section-title">Person</div>
      <div className="row wrap gap-6">
        <button className={`chip${memberFilter == null ? ' on' : ''}`} onClick={() => setMemberFilter(null)}>Everyone</button>
        {members.map((m) => <button key={m.id} className={`chip${memberFilter === m.id ? ' on' : ''}`} style={memberFilter === m.id ? { background: m.color } : undefined} onClick={() => setMemberFilter(m.id)}><Avatar m={m} size="sm" />{m.name}</button>)}
      </div>
      <div className="section-title">Calendars</div>
      <div className="list">
        {cals.map((c) => (
          <div key={c.id} className="list-row">
            <span className="dot" style={{ background: c.color, width: 14, height: 14 }} />
            <span className="grow col gap-4"><span className="title">{c.name}</span><span className="small muted">{c.accountName}{c.masked ? ' · busy/free only' : ''}</span></span>
            <Toggle on={!hidden.includes(c.id)} onChange={() => toggle(c.id)} label={c.name} />
          </div>
        ))}
      </div>
      {me?.auth?.role === 'admin' && <p className="small muted">Connect accounts and set privacy in Admin › Calendars.</p>}
    </Sheet>
  );
}

function SearchSheet({ q, setQ, onClose, onOpen }: { q: string; setQ: (s: string) => void; onClose: () => void; onOpen: (e: CalEvent) => void }) {
  const [term, setTerm] = useState(q);
  const [results, setResults] = useState<CalEvent[] | null>(null);
  const color = useColorFor();
  const members = memberMap(useMembers().data);
  const run = async () => {
    setQ(term);
    if (term.trim().length < 2) return;
    const from = Date.now() - 180 * DAY; const to = Date.now() + 365 * DAY;
    setResults(await api.get<CalEvent[]>(`/api/calendar/events?from=${from}&to=${to}&q=${encodeURIComponent(term.trim())}`));
  };
  useEffect(() => { if (q) void run(); }, []);
  return (
    <Sheet title="Search events" onClose={onClose}>
      <div className="row"><input className="input grow" autoFocus placeholder="Dentist, soccer, birthday…" value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} /><button className="btn primary" onClick={run}>Search</button></div>
      {results && (results.length === 0 ? <Empty emoji="🔍" title="No matching events" /> : (
        <div className="col gap-4">{results.slice(0, 100).map((e) => (
          <div key={e.id}><div className="tiny muted strong">{fmtDate(e.allDay ? utcDay(e.start) : new Date(e.start))}</div><EventRow e={e} color={color(e)} members={members} onClick={() => onOpen(e)} /></div>
        ))}</div>
      ))}
    </Sheet>
  );
}
