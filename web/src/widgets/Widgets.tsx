import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, Bell, CalendarDays, CheckSquare, ChefHat, Clock, Cloud, Gift, Image, Lightbulb, ListChecks, Phone, Plus, ShoppingCart, StickyNote, Timer as TimerIcon,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  can, memberMap, useAct, useCalendars, useChores, useCountdowns, useEvents, useListItems, useLists, useMe, useMeals, useMembers, useNotes,
  useNow, usePhotos, useReminders, useSettings, useTasks, useTimers, useWeather,
} from '../lib/hooks';
import { addDays, clockParts, daysBetween, DAY, fmtDate, fmtDuration, fmtTime, monthName, relDay, sameDay, startOfDay, startOfMonth, startOfWeek, today, utcDay, weekday, weekdayLetters, ymd, ago } from '../lib/format';
import { serverNow } from '../lib/live';
import type { CalEvent, Member, Widget } from '../lib/types';
import { Avatar, Empty, WeatherIcon, weatherInfo } from '../components/ui';
import { EventEditor } from '../components/EventEditor';
import { useQuery } from '@tanstack/react-query';
import { SmartTiles } from '../components/SmartTiles';

export interface WidgetProps { w: number; h: number; config?: Record<string, unknown> }

export const WIDGETS: Record<string, { label: string; Icon: typeof Clock; w: number; h: number; C: (p: WidgetProps) => ReactNode }> = {
  clock: { label: 'Clock & date', Icon: Clock, w: 4, h: 2, C: ClockWidget },
  bigclock: { label: 'Large clock', Icon: Clock, w: 8, h: 4, C: BigClockWidget },
  weather: { label: 'Weather', Icon: Cloud, w: 4, h: 2, C: WeatherWidget },
  month: { label: 'Month calendar', Icon: CalendarDays, w: 8, h: 4, C: MonthWidget },
  agenda: { label: 'Agenda', Icon: CalendarDays, w: 4, h: 4, C: AgendaWidget },
  upcoming: { label: 'Up next', Icon: CalendarDays, w: 4, h: 2, C: UpcomingWidget },
  tasks: { label: 'Tasks', Icon: CheckSquare, w: 4, h: 2, C: TasksWidget },
  chores: { label: 'Chores', Icon: ListChecks, w: 4, h: 2, C: ChoresWidget },
  notes: { label: 'Notes', Icon: StickyNote, w: 4, h: 2, C: NotesWidget },
  grocery: { label: 'Grocery list', Icon: ShoppingCart, w: 4, h: 4, C: GroceryWidget },
  meals: { label: 'Meal plan', Icon: ChefHat, w: 4, h: 2, C: MealsWidget },
  timers: { label: 'Timers', Icon: TimerIcon, w: 4, h: 2, C: TimersWidget },
  photo: { label: 'Family photo', Icon: Image, w: 4, h: 4, C: PhotoWidget },
  countdowns: { label: 'Countdowns & birthdays', Icon: Gift, w: 4, h: 2, C: CountdownsWidget },
  reminders: { label: 'Household reminders', Icon: Bell, w: 4, h: 2, C: RemindersWidget },
  smarthome: { label: 'Smart home', Icon: Lightbulb, w: 8, h: 4, C: SmartHomeWidget },
  contacts: { label: 'Important numbers', Icon: Phone, w: 4, h: 2, C: ContactsWidget },
};

export function WidgetCard({ widget, children, dragging, dropTarget }: { widget: Widget; children?: ReactNode; dragging?: boolean; dropTarget?: boolean }) {
  const def = WIDGETS[widget.type];
  return (
    <section data-wid={widget.id} className={`card w-${widget.type}${widget.h >= 4 ? ' w-tall' : ''}${dragging ? ' dragging' : ''}${dropTarget ? ' drop-target' : ''}`} style={{ gridColumn: `span ${widget.w}`, gridRow: `span ${widget.h}` }}>
      {children}
      {def ? <def.C w={widget.w} h={widget.h} config={widget.config} /> : <Empty emoji="🧩" title="Unknown widget" />}
    </section>
  );
}

function Head({ icon, title, to, right }: { icon: ReactNode; title: string; to?: string; right?: ReactNode }) {
  const inner = <><span className="icon-chip">{icon}</span><h3>{title}</h3></>;
  return <div className="card-head">{to ? <Link to={to} className="row grow" style={{ color: 'inherit', gap: 8 }}>{inner}</Link> : inner}{right}</div>;
}

// ---------------- Clock ----------------
function ClockWidget({ w }: WidgetProps) {
  const now = useNow(1000);
  const s = useSettings();
  const c = clockParts(now);
  return (
    <div className="widget-body w-clock" style={{ justifyContent: 'center' }}>
      <div className="time" style={{ fontSize: w <= 3 ? 52 : 66 }}>{c.hm}{c.ap && <small>{c.ap}</small>}</div>
      <div className="date">{fmtDate(now, 'long')}</div>
      {!!s?.extraClocks?.length && (
        <div className="row mt-8 wrap" style={{ gap: 14 }}>
          {s.extraClocks.map((x) => <span key={x.tz} className="small muted"><b style={{ color: 'var(--text-2)' }}>{new Intl.DateTimeFormat([], { timeZone: x.tz, hour: 'numeric', minute: '2-digit', hour12: s.timeFormat !== '24h' }).format(now)}</b> {x.label}</span>)}
        </div>
      )}
    </div>
  );
}

function BigClockWidget({ h }: WidgetProps) {
  const now = useNow(1000);
  const c = clockParts(now);
  return (
    <div className="widget-body" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
      <div className="bigclock" style={{ fontSize: h >= 4 ? 150 : 90 }}>{c.hm}<span style={{ fontSize: 36, marginLeft: 10, fontWeight: 400, color: 'var(--muted)' }}>{c.ap}</span></div>
      <div style={{ fontSize: 30, fontWeight: 500, marginTop: 10, color: 'var(--text-2)' }}>{fmtDate(now, 'long')}</div>
    </div>
  );
}

// ---------------- Weather ----------------
function WeatherWidget({ w, h }: WidgetProps) {
  const q = useWeather();
  const d = q.data;
  if (!d) return <Empty emoji="⛅" title="Loading weather…" />;
  if (!d.configured) return <Empty emoji="⛅" title="Weather not set up" hint="An admin can add your location in Admin › General." />;
  if (!d.data) return <Empty emoji="⛅" title="Weather unavailable" hint={d.error} />;
  const cur = d.data.current; const daily = d.data.daily;
  const info = weatherInfo(cur.weather_code, cur.is_day);
  const days = Math.min(w >= 8 ? 7 : w >= 6 ? 6 : 5, daily.time.length);
  const hourIdx = d.data.hourly.time.findIndex((t) => new Date(t).getTime() > Date.now() - 3600_000);
  return (
    <div className="widget-body w-weather" style={{ gap: 10 }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 12 }}>
          <WeatherIcon code={cur.weather_code} isDay={cur.is_day} size={50} />
          <div>
            <div className="temp">{Math.round(cur.temperature_2m)}°</div>
            <div className="small muted">{info.label} · Feels {Math.round(cur.apparent_temperature)}°</div>
          </div>
        </div>
        <div className="col gap-4 small" style={{ textAlign: 'right', alignItems: 'flex-end' }}>
          <span className="strong">H {Math.round(daily.temperature_2m_max[0])}° L {Math.round(daily.temperature_2m_min[0])}°</span>
          <span className="muted">💧{daily.precipitation_probability_max[0] ?? 0}% · 💨{Math.round(cur.wind_speed_10m)} {d.units === 'imperial' ? 'mph' : 'km/h'}</span>
          <span className="muted ellipsis" style={{ maxWidth: 160 }}>{d.location?.split(',')[0]}</span>
        </div>
      </div>
      {!!d.alerts?.length && <div className="banner warn small"><AlertTriangle size={16} /><span className="ellipsis">{d.alerts[0].event}</span></div>}
      {h >= 3 && hourIdx >= 0 && (
        <div className="hourly">
          {d.data.hourly.time.slice(hourIdx, hourIdx + 12).map((t, i) => (
            <div className="h" key={t}><span className="muted">{i === 0 ? 'Now' : fmtTime(new Date(t), { short: true })}</span>
              <WeatherIcon code={d.data!.hourly.weather_code[hourIdx + i]} isDay={d.data!.hourly.is_day[hourIdx + i]} size={20} />
              <span className="strong">{Math.round(d.data!.hourly.temperature_2m[hourIdx + i])}°</span></div>
          ))}
        </div>
      )}
      <div className="forecast" style={{ marginTop: 'auto' }}>
        {daily.time.slice(0, days).map((t, i) => (
          <div key={t} className={`d${i === 0 ? ' today' : ''}`}>
            <span className="muted strong">{i === 0 ? 'Today' : weekday(new Date(`${t}T12:00`), true)}</span>
            <WeatherIcon code={daily.weather_code[i]} size={22} />
            <span className="strong">{Math.round(daily.temperature_2m_max[i])}°</span>
            <span className="faint">{Math.round(daily.temperature_2m_min[i])}°</span>
          </div>
        ))}
      </div>
      {d.stale && <div className="tiny faint">Updated {ago(d.fetchedAt!)}</div>}
    </div>
  );
}

// ---------------- Calendar helpers ----------------
export function useColorFor() {
  const cals = useCalendars().data ?? [];
  const members = memberMap(useMembers().data);
  const calMap = new Map(cals.map((c) => [c.id, c]));
  return (e: CalEvent) => {
    if (e.memberIds.length === 1 && members.get(e.memberIds[0])) return members.get(e.memberIds[0])!.color;
    const c = calMap.get(e.calendarId);
    if (c?.memberId && members.get(c.memberId)) return members.get(c.memberId)!.color;
    return c?.color ?? '#6366f1';
  };
}
export function useHiddenFilter() {
  const me = useMe().data;
  const hidden = new Set(me?.auth?.device?.profile.hiddenCalendars ?? (() => { try { return JSON.parse(localStorage.getItem('homehub-hidden-cals') ?? '[]') as number[]; } catch { return []; } })());
  return (e: CalEvent) => !hidden.has(e.calendarId);
}
export function eventsOnDay(events: CalEvent[], day: Date) {
  const s = startOfDay(day).getTime(); const e = s + DAY;
  return events.filter((ev) => ev.allDay ? (utcDay(ev.start).getTime() <= s && utcDay(ev.end).getTime() > s) : ev.start < e && ev.end > s)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
}

function MonthWidget() {
  const s = useSettings();
  const now = useNow(60_000);
  const [sel, setSel] = useState<CalEvent | null>(null);
  const first = startOfWeek(startOfMonth(now), s?.weekStart ?? 0);
  const weeks = Math.ceil((daysBetween(ymd(addDays(startOfMonth(now), new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())), ymd(first))) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
  const evQ = useEvents(first.getTime(), addDays(first, weeks * 7).getTime());
  const filter = useHiddenFilter();
  const events = (evQ.data ?? []).filter(filter);
  const color = useColorFor();
  const maxPer = weeks > 5 ? 2 : 3;
  return (
    <div className="widget-body" style={{ margin: -6 }}>
      <div className="row between" style={{ padding: '0 6px 8px' }}>
        <Link to="/calendar" style={{ color: 'inherit' }}><h2 style={{ fontSize: 20 }}>{monthName(now.getMonth())} <span className="muted" style={{ fontWeight: 500 }}>{now.getFullYear()}</span></h2></Link>
      </div>
      <div className="month-wrap bare fill">
        <div className="month-head">{weekdayLetters(s?.weekStart ?? 0).map((d) => <div key={d}>{d}</div>)}</div>
        <div className="month-body" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
          {days.map((d) => {
            const evs = eventsOnDay(events, d);
            return (
              <div key={d.getTime()} className={`mday${d.getMonth() !== now.getMonth() ? ' other' : ''}${sameDay(d, now) ? ' today' : ''}`}>
                <span className="num">{d.getDate()}</span>
                {evs.slice(0, maxPer).map((e) => (
                  <button key={e.id} className={`mev ${e.allDay ? 'allday' : 'timed'}`} style={e.allDay ? { background: color(e) } : undefined} onClick={() => setSel(e)}>
                    {!e.allDay && <span className="dot" style={{ background: color(e) }} />}<span className="ellipsis">{e.title}</span>
                  </button>
                ))}
                {evs.length > maxPer && <span className="more">+{evs.length - maxPer} more</span>}
              </div>
            );
          })}
        </div>
      </div>
      {sel && <EventEditor event={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

export function EventRow({ e, color, members, onClick }: { e: CalEvent; color: string; members: Map<number, Member>; onClick: () => void }) {
  const past = !e.allDay && e.end < Date.now();
  return (
    <button className={`ev-row${past ? ' past' : ''}`} onClick={onClick}>
      <span className="bar" style={{ background: color }} />
      <span className="t">{e.allDay ? 'All day' : fmtTime(e.start, { short: true })}</span>
      <span className="grow col gap-4" style={{ minWidth: 0 }}>
        <span className="title ellipsis">{e.title}</span>
        {(e.location || e.memberIds.length > 0) && (
          <span className="row gap-6 small muted" style={{ minWidth: 0 }}>
            {e.memberIds.length > 0 && <span className="avatar-stack">{e.memberIds.slice(0, 3).map((id) => <Avatar key={id} m={members.get(id)} size="sm" />)}</span>}
            {e.location && <span className="ellipsis">{e.location}</span>}
          </span>
        )}
      </span>
    </button>
  );
}

function AgendaWidget({ h }: WidgetProps) {
  const now = useNow(60_000);
  const start = startOfDay(now);
  const span = h >= 4 ? 7 : 3;
  const evQ = useEvents(start.getTime(), addDays(start, span).getTime());
  const filter = useHiddenFilter();
  const color = useColorFor();
  const members = memberMap(useMembers().data);
  const [sel, setSel] = useState<CalEvent | null>(null);
  const events = (evQ.data ?? []).filter(filter);
  const days = Array.from({ length: span }, (_, i) => addDays(start, i)).map((d) => ({ d, evs: eventsOnDay(events, d) })).filter((x, i) => i === 0 || x.evs.length);
  return (
    <div className="widget-body">
      <Head icon={<CalendarDays size={16} />} title="Agenda" to="/calendar" />
      <div className="scroll fill">
        {days.map(({ d, evs }) => (
          <div key={d.getTime()} className="agenda-day">
            <div className={`dh${sameDay(d, now) ? ' today' : ''}`}><span className="n">{d.getDate()}</span><span className="w strong muted">{relDay(ymd(d))}</span></div>
            {evs.length === 0 ? <div className="small muted" style={{ padding: '2px 10px 6px' }}>Nothing scheduled — enjoy the day!</div>
              : evs.map((e) => <EventRow key={e.id} e={e} color={color(e)} members={members} onClick={() => setSel(e)} />)}
          </div>
        ))}
      </div>
      {sel && <EventEditor event={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

function UpcomingWidget({ w }: WidgetProps) {
  const now = useNow(60_000);
  const evQ = useEvents(now.getTime(), addDays(now, 14).getTime());
  const filter = useHiddenFilter();
  const color = useColorFor();
  const [sel, setSel] = useState<CalEvent | null>(null);
  const evs = (evQ.data ?? []).filter(filter).filter((e) => e.allDay ? utcDay(e.end).getTime() > startOfDay(now).getTime() : e.end > Date.now()).slice(0, w >= 8 ? 4 : w >= 6 ? 3 : 2);
  return (
    <div className="widget-body">
      <Head icon={<CalendarDays size={16} />} title="Up next" to="/calendar" />
      {evs.length === 0 ? <Empty emoji="🌤️" title="Nothing coming up" /> : (
        <div className="fill" style={{ display: 'grid', gridTemplateColumns: `repeat(${evs.length}, minmax(0, 1fr))`, gap: 10 }}>
          {evs.map((e) => {
            const d = e.allDay ? utcDay(e.start) : new Date(e.start);
            return (
              <button key={e.id} className="card flat tight col gap-4" style={{ borderLeft: `4px solid ${color(e)}`, textAlign: 'left' }} onClick={() => setSel(e)}>
                <span className="small strong" style={{ color: color(e) }}>{relDay(ymd(d))}{!e.allDay && ` · ${fmtTime(e.start, { short: true })}`}</span>
                <span className="strong clamp2">{e.title}</span>
                {e.location && <span className="small muted ellipsis">{e.location}</span>}
              </button>
            );
          })}
        </div>
      )}
      {sel && <EventEditor event={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

// ---------------- Tasks ----------------
function TasksWidget() {
  const tasks = useTasks().data ?? [];
  const members = memberMap(useMembers().data);
  const me = useMe().data;
  const act = useAct();
  const t = today();
  const list = tasks.filter((x) => !x.due_date || x.due_date <= t).slice(0, 12);
  const overdue = tasks.filter((x) => x.due_date && x.due_date < t).length;
  return (
    <div className="widget-body">
      <Head icon={<CheckSquare size={16} />} title="Today’s tasks" to="/tasks" right={overdue ? <span className="badge warn">{overdue} late</span> : undefined} />
      {list.length === 0 ? <Empty emoji="✅" title="All caught up" /> : (
        <div className="list scroll fill">
          {list.map((x) => (
            <div key={x.id} className="list-row">
              <button className="check" aria-label="Complete" disabled={!can(me, 'household')} onClick={() => act.mutate(() => api.post(`/api/tasks/${x.id}/complete`, { done: true }))}>✓</button>
              <span className="grow col gap-4"><span className="title ellipsis">{x.title}</span>
                {x.due_date && x.due_date < t && <span className="tiny" style={{ color: 'var(--danger)' }}>Due {relDay(x.due_date)}</span>}</span>
              {x.member_id && <Avatar m={members.get(x.member_id)} size="sm" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Chores ----------------
function ChoresWidget({ w }: WidgetProps) {
  const chores = useChores().data ?? [];
  const members = useMembers().data ?? [];
  const people = members.filter((m) => chores.some((c) => c.memberIds.includes(m.id)));
  const stats = people.map((m) => {
    const mine = chores.filter((c) => c.memberIds.includes(m.id));
    const done = mine.filter((c) => c.completions.some((x) => x.memberId === m.id)).length;
    return { m, done, total: mine.length };
  });
  const shared = chores.filter((c) => c.memberIds.length === 0);
  const sharedDone = shared.filter((c) => c.completions.length).length;
  return (
    <div className="widget-body">
      <Head icon={<ListChecks size={16} />} title="Chores today" to="/chores" />
      {chores.length === 0 ? <Empty emoji="🧹" title="No chores today" /> : (
        <div className="scroll fill col" style={{ gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(stats.length || 1, w >= 6 ? 4 : 2)}, minmax(0, 1fr))`, gap: 10 }}>
            {stats.map(({ m, done, total }) => (
              <Link key={m.id} to="/chores" className="row" style={{ color: 'inherit', gap: 8 }}>
                <Avatar m={m} />
                <span className="grow col gap-4"><span className="small strong ellipsis">{m.name}{done === total && total > 0 ? ' 🎉' : ''}</span>
                  <span className="progress"><i style={{ width: `${total ? (done / total) * 100 : 0}%`, background: m.color }} /></span></span>
                <span className="small muted tabular">{done}/{total}</span>
              </Link>
            ))}
          </div>
          {shared.length > 0 && <div className="small muted">Shared: {sharedDone}/{shared.length} done</div>}
        </div>
      )}
    </div>
  );
}

// ---------------- Notes ----------------
function NotesWidget({ h }: WidgetProps) {
  const notes = useNotes().data ?? [];
  const list = notes.slice(0, h >= 4 ? 6 : 3);
  return (
    <div className="widget-body">
      <Head icon={<StickyNote size={16} />} title="Notes" to="/notes" />
      {list.length === 0 ? <Empty emoji="📝" title="No notes" hint="Tap + to leave one" /> : (
        <div className="scroll fill" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8, alignContent: 'start' }}>
          {list.map((n) => n.kind === 'announcement'
            ? <Link key={n.id} to="/notes" className="announcement small" style={{ gridColumn: '1 / -1' }}><b>📣</b><span className="clamp2">{n.title || n.body}</span></Link>
            : <Link key={n.id} to="/notes" className={`sticky ${n.color}`} style={{ minHeight: 76, padding: '10px 12px' }}>
              {n.title && <span className="strong ellipsis">{n.title}</span>}<span className="small clamp2" style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span></Link>)}
        </div>
      )}
    </div>
  );
}

// ---------------- Grocery ----------------
function GroceryWidget() {
  const lists = useLists().data ?? [];
  const list = lists.find((l) => l.kind === 'grocery') ?? lists[0];
  const items = (useListItems(list?.id).data ?? []).filter((i) => !i.checked);
  const me = useMe().data;
  const act = useAct();
  const [name, setName] = useState('');
  const add = () => { if (name.trim() && list) { act.mutate(() => api.post(`/api/lists/${list.id}/items`, { name })); setName(''); } };
  return (
    <div className="widget-body">
      <Head icon={<ShoppingCart size={16} />} title={list?.name ?? 'Groceries'} to="/lists" right={items.length ? <span className="badge">{items.length}</span> : undefined} />
      {can(me, 'household') && (
        <div className="row" style={{ marginBottom: 6 }}>
          <input className="input grow" style={{ minHeight: 42 }} placeholder="Add an item" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button className="icon-btn primary" onClick={add} aria-label="Add"><Plus size={20} /></button>
        </div>
      )}
      {items.length === 0 ? <Empty emoji="🛒" title="List is empty" /> : (
        <div className="list scroll fill">
          {items.map((i) => (
            <div key={i.id} className="list-row" style={{ minHeight: 44 }}>
              <button className="check" aria-label="Got it" onClick={() => act.mutate(() => api.put(`/api/list-items/${i.id}`, { checked: true }))}>✓</button>
              <span className="grow ellipsis title">{i.name}</span>{i.quantity && <span className="chip sm">{i.quantity}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Meals ----------------
const SLOT_ICON: Record<string, string> = { breakfast: '🥣', lunch: '🥪', dinner: '🍽️', snack: '🍎' };
function MealsWidget({ h }: WidgetProps) {
  const t = today();
  const end = ymd(addDays(new Date(), h >= 4 ? 3 : 1));
  const meals = useMeals(t, end).data ?? [];
  const days = h >= 4 ? 4 : 2;
  return (
    <div className="widget-body">
      <Head icon={<ChefHat size={16} />} title="Meals" to="/meals" />
      {meals.length === 0 ? <Empty emoji="🍽️" title="No meals planned" /> : (
        <div className="scroll fill col" style={{ gap: 8 }}>
          {Array.from({ length: days }, (_, i) => ymd(addDays(new Date(), i))).map((d) => {
            const dm = meals.filter((m) => m.date === d);
            if (!dm.length) return null;
            return (
              <div key={d}>
                <div className="tiny strong muted" style={{ textTransform: 'uppercase', marginBottom: 4 }}>{relDay(d)}</div>
                {dm.map((m) => <Link to={m.recipe_id ? `/meals?recipe=${m.recipe_id}` : '/meals'} key={m.id} className="row" style={{ color: 'inherit', padding: '3px 0' }}><span>{SLOT_ICON[m.slot]}</span><span className="strong ellipsis">{m.title}</span></Link>)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- Timers ----------------
export function TimerCountdown({ endsAt, remaining }: { endsAt: number | null; remaining: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!endsAt) return; const t = window.setInterval(() => tick((x) => x + 1), 250); return () => window.clearInterval(t); }, [endsAt]);
  return <>{fmtDuration(endsAt ? endsAt - serverNow() : remaining ?? 0)}</>;
}
function TimersWidget() {
  const q = useTimers().data;
  const act = useAct();
  const me = useMe().data;
  const active = q?.active ?? [];
  return (
    <div className="widget-body">
      <Head icon={<TimerIcon size={16} />} title="Timers" to="/timers" />
      {active.length === 0 ? (
        can(me, 'household') ? <div className="row wrap gap-6 fill" style={{ alignContent: 'center' }}>{[5, 10, 15, 30].map((m) => <button key={m} className="btn soft grow" onClick={() => act.mutate(() => api.post('/api/timers', { durationMs: m * 60_000 }))}>{m} min</button>)}</div>
          : <Empty emoji="⏱️" title="No timers running" />
      ) : (
        <div className="scroll fill col gap-6">
          {active.map((t) => (
            <div key={t.id} className={`timer-mini${t.state === 'done' ? ' done' : ''}`}>
              <span className="grow col gap-4"><span className="small strong ellipsis">{t.label}</span><span className="tm"><TimerCountdown endsAt={t.state === 'running' ? t.ends_at : null} remaining={t.state === 'done' ? 0 : t.remaining_ms} /></span></span>
              {t.state === 'running' && <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/timers/${t.id}/pause`))}>Pause</button>}
              {t.state === 'paused' && <button className="btn sm soft" onClick={() => act.mutate(() => api.post(`/api/timers/${t.id}/resume`))}>Resume</button>}
              <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/timers/${t.id}/dismiss`))}>{t.state === 'done' ? 'Done' : 'Cancel'}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Photo ----------------
function PhotoWidget({ config }: WidgetProps) {
  const albumId = (config?.albumId as number | undefined) ?? null;
  const photos = usePhotos(albumId).data?.photos ?? [];
  const s = useSettings();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (photos.length < 2) return;
    const t = window.setInterval(() => setI((x) => x + 1), (s?.photoIntervalSec ?? 20) * 1000);
    return () => window.clearInterval(t);
  }, [photos.length, s?.photoIntervalSec]);
  if (!photos.length) return <Empty emoji="🖼️" title="No photos yet" hint="Add some in Photos" />;
  const p = photos[i % photos.length];
  return (
    <Link to="/photos" className="widget-body" style={{ margin: -16, position: 'relative', borderRadius: 'inherit', overflow: 'hidden', background: '#000' }}>
      <img key={p.id} className="photo-fill" src={`/api/photos/${p.id}/full`} alt={p.caption ?? ''} style={{ animation: 'fade 1s' }} />
      {p.caption && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '30px 16px 12px', color: '#fff', background: 'linear-gradient(transparent, rgba(0,0,0,.55))', fontWeight: 600 }}>{p.caption}</div>}
    </Link>
  );
}

// ---------------- Countdowns ----------------
function CountdownsWidget({ h }: WidgetProps) {
  const list = (useCountdowns().data ?? []).slice(0, h >= 4 ? 8 : 4);
  const t = today();
  return (
    <div className="widget-body">
      <Head icon={<Gift size={16} />} title="Countdowns" to="/family" />
      {list.length === 0 ? <Empty emoji="🎉" title="Nothing to count down to" /> : (
        <div className="scroll fill col gap-6">
          {list.map((c) => {
            const n = daysBetween(c.date, t);
            return (
              <div key={c.id} className="row">
                <span style={{ fontSize: 24 }}>{c.icon}</span>
                <span className="grow col gap-4"><span className="strong ellipsis">{c.title}{c.birthday && c.age ? ` · ${c.age}` : ''}</span><span className="small muted">{relDay(c.date)}</span></span>
                <span className="col" style={{ alignItems: 'center', minWidth: 56 }}><span style={{ fontSize: 24, fontWeight: 700, color: c.color }} className="tabular">{n === 0 ? '🎉' : n}</span><span className="tiny muted">{n === 0 ? 'today' : n === 1 ? 'day' : 'days'}</span></span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- Reminders ----------------
function RemindersWidget() {
  const list = (useReminders().data ?? []).filter((r) => r.dueToday || r.dueTomorrow).slice(0, 6);
  const act = useAct();
  return (
    <div className="widget-body">
      <Head icon={<Bell size={16} />} title="Household" to="/family" />
      {list.length === 0 ? <Empty emoji="🏡" title="Nothing due" hint="Trash day, filters and more show here" /> : (
        <div className="list scroll fill">
          {list.map((r) => (
            <div key={r.id} className={`list-row${r.doneToday ? ' done' : ''}`}>
              <span style={{ fontSize: 22 }}>{r.icon}</span>
              <span className="grow col gap-4"><span className="title ellipsis">{r.title}</span><span className="small muted">{r.dueToday ? 'Today' : 'Tomorrow'}</span></span>
              {r.dueToday && <button className={`check${r.doneToday ? ' on' : ''}`} onClick={() => act.mutate(() => api.post(`/api/reminders/${r.id}/done`, { done: !r.doneToday }))}>✓</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Smart home ----------------
function SmartHomeWidget() {
  return (
    <div className="widget-body">
      <Head icon={<Lightbulb size={16} />} title="Home" to="/smarthome" />
      <div className="scroll fill"><SmartTiles compact /></div>
    </div>
  );
}
export { SmartTiles, type SmartTile } from '../components/SmartTiles';

// ---------------- Contacts ----------------
function ContactsWidget() {
  const q = useQuery({ queryKey: ['contacts'], queryFn: () => api.get<{ id: number; name: string; phone: string | null; category: string }[]>('/api/contacts') });
  const list = q.data ?? [];
  return (
    <div className="widget-body">
      <Head icon={<Phone size={16} />} title="Important numbers" to="/family" />
      {list.length === 0 ? <Empty emoji="☎️" title="No contacts saved" /> : (
        <div className="list scroll fill">
          {list.map((c) => <div key={c.id} className="list-row" style={{ minHeight: 44 }}><span className="grow col gap-4"><span className="title ellipsis">{c.category === 'emergency' ? '🚨 ' : ''}{c.name}</span></span><a href={`tel:${c.phone}`} className="strong tabular">{c.phone}</a></div>)}
        </div>
      )}
    </div>
  );
}

export const useWidgetCatalog = () => useMemo(() => Object.entries(WIDGETS).map(([type, d]) => ({ type, ...d })), []);
