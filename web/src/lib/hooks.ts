import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, ApiError } from './api';
import { toast } from '../components/Toast';
import type { CalEvent, Calendar, Chore, Countdown, Layout, List, ListItem, Me, Meal, Member, Note, Photo, Recipe, Reminder, Settings, Task, Timer } from './types';

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/api/auth/me'), staleTime: 60_000, retry: 1 });
export const useSettings = (): Settings | undefined => useMe().data?.settings;
export const useMembers = () => useQuery({ queryKey: ['members'], queryFn: () => api.get<Member[]>('/api/members'), staleTime: 60_000 });
export const useCalendars = () => useQuery({ queryKey: ['calendars'], queryFn: () => api.get<Calendar[]>('/api/calendar/calendars'), staleTime: 300_000 });
export const useEvents = (from: number, to: number, enabled = true) =>
  useQuery({ queryKey: ['events', from, to], queryFn: () => api.get<CalEvent[]>(`/api/calendar/events?${qs({ from, to })}`), enabled, staleTime: 60_000, placeholderData: (p) => p });
export const useTasks = (view: 'open' | 'completed' = 'open') => useQuery({ queryKey: ['tasks', view], queryFn: () => api.get<Task[]>(`/api/tasks?view=${view}`) });
export const useChores = (date?: string, all = false) => useQuery({ queryKey: ['chores', date ?? 'today', all], queryFn: () => api.get<Chore[]>(`/api/chores?${qs({ date, all: all || undefined })}`) });
export const useNotes = (archived = false) => useQuery({ queryKey: ['notes', archived], queryFn: () => api.get<Note[]>(`/api/notes?archived=${archived}`) });
export const useLists = () => useQuery({ queryKey: ['lists'], queryFn: () => api.get<List[]>('/api/lists') });
export const useListItems = (id: number | undefined) => useQuery({ queryKey: ['lists', 'items', id], queryFn: () => api.get<ListItem[]>(`/api/lists/${id}/items`), enabled: !!id });
export const useMeals = (from: string, to: string) => useQuery({ queryKey: ['meals', from, to], queryFn: () => api.get<Meal[]>(`/api/meals?${qs({ from, to })}`), placeholderData: (p) => p });
export const useRecipes = () => useQuery({ queryKey: ['recipes'], queryFn: () => api.get<Recipe[]>('/api/recipes') });
export const useTimers = () => useQuery({ queryKey: ['timers'], queryFn: () => api.get<{ serverNow: number; active: Timer[]; history: Timer[]; presets: { id: number; label: string; duration_ms: number }[] }>('/api/timers') });
export const useCountdowns = () => useQuery({ queryKey: ['countdowns'], queryFn: () => api.get<Countdown[]>('/api/countdowns') });
export const useReminders = () => useQuery({ queryKey: ['reminders'], queryFn: () => api.get<Reminder[]>('/api/reminders') });
export const useLayouts = () => useQuery({ queryKey: ['layouts'], queryFn: () => api.get<Layout[]>('/api/layouts'), staleTime: 300_000 });
export const usePhotos = (album?: number | null) => useQuery({ queryKey: ['photos', album ?? 'all'], queryFn: () => api.get<{ photos: Photo[]; albums: { id: number; name: string; count: number }[]; usageBytes: number; limitBytes: number; libraryAvailable: boolean }>(`/api/photos?${qs({ album: album ?? undefined })}`), staleTime: 300_000 });
export interface WeatherResp {
  configured: boolean; location?: string; units?: string; fetchedAt?: number; stale?: boolean; error?: string;
  alerts?: { event: string; severity: string; headline: string; ends: string; description: string }[];
  data?: {
    current: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number; is_day: number; precipitation: number };
    hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: number[]; is_day: number[] };
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; sunrise: string[]; sunset: string[]; uv_index_max: number[] };
  };
}
export const useWeather = () => useQuery({ queryKey: ['weather'], queryFn: () => api.get<WeatherResp>('/api/weather'), staleTime: 10 * 60_000, refetchInterval: 15 * 60_000 });

/** Mutation helper: runs the call, shows errors as toasts, and refreshes the given query keys. */
export function useAct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => fn(),
    onError: (e) => toast((e as ApiError).message ?? 'Something went wrong', 'error'),
    onSettled: () => qc.invalidateQueries(),
  });
}

/** Ticks every `ms`, aligned to the boundary so minute clocks change exactly on the minute. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: number;
    const tick = () => { setNow(new Date()); t = window.setTimeout(tick, ms - (Date.now() % ms) + 5); };
    t = window.setTimeout(tick, ms - (Date.now() % ms) + 5);
    return () => window.clearTimeout(t);
  }, [ms]);
  return now;
}

export function memberMap(members?: Member[]) {
  const m = new Map<number, Member>();
  for (const x of members ?? []) m.set(x.id, x);
  return m;
}

export const can = (me: Me | undefined, level: 'household' | 'manage' | 'admin') => {
  const a = me?.auth;
  if (!a) return false;
  if (a.readOnly) return false;
  if (level === 'household') return true;
  if (level === 'manage') return a.role === 'admin' || a.role === 'adult';
  return a.role === 'admin';
};
