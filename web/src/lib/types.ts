export type Role = 'admin' | 'adult' | 'child' | 'display';

export interface Theme { mode: 'light' | 'dark' | 'auto'; accent: string; style: string }
export interface DeviceProfile {
  layoutId?: number | null; theme?: Theme; background?: string; idleTimeoutSec?: number; screensaver?: 'photos' | 'clock' | 'off';
  nightMode?: { enabled: boolean; start: string; end: string; dim: number }; hiddenCalendars?: number[]; modules?: string[];
  albumId?: number | null; showSeconds?: boolean;
}
export interface Settings {
  householdName: string; timezone: string; units: 'imperial' | 'metric'; timeFormat: '12h' | '24h'; dateFormat: 'mdy' | 'dmy' | 'ymd';
  weekStart: 0 | 1; location: { name: string; lat: number; lon: number } | null; modules: string[]; rewardsEnabled: boolean;
  defaultLayoutId: number | null; defaultTheme: Theme; photoIntervalSec: number; photoStorageLimitMb: number; backupRetention: number;
  backupHour: number; extraClocks: { label: string; tz: string }[]; smarthomeConfigured: boolean;
}
export interface Me {
  setUp: boolean;
  auth: null | {
    role: Role; readOnly: boolean; elevatedUntil: number | null;
    member: { id: number; name: string; color: string; avatar: string; role: Role } | null;
    device: { id: number; name: string; readOnly: boolean; profile: DeviceProfile } | null;
  };
  settings?: Settings;
}
export interface Member {
  id: number; name: string; color: string; avatar: string; photo: string | null; birthday: string | null; role: 'admin' | 'adult' | 'child';
  points: number; sort: number; hasPassword: number; hasPin: number;
}
export interface Recurrence { freq: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval?: number; byweekday?: number[]; bymonthday?: number; until?: string | null; count?: number | null }
export interface CalEvent {
  id: string; calendarId: number; title: string; description: string | null; location: string | null; start: number; end: number;
  allDay: boolean; recurring: boolean; seriesKey: string | null; memberIds: number[]; reminderMin: number | null; editable: boolean;
  busy: boolean; recurrence: Recurrence | null;
}
export interface Calendar {
  id: number; name: string; color: string; memberId: number | null; provider: string; accountName: string; kind: string;
  privacy: string; masked: boolean; writable: boolean;
}
export interface Task {
  id: number; parent_id: number | null; title: string; notes: string | null; member_id: number | null; due_date: string | null;
  due_time: string | null; priority: number; category: string | null; recurrence: Recurrence | null; completed_at: number | null;
  completed_by: number | null; created_at: number; subtasks?: Task[];
}
export interface Chore {
  id: number; title: string; icon: string; notes: string | null; memberIds: number[]; recurrence: Recurrence; recurrenceText: string;
  points: number; requiresApproval: boolean; startDate: string; dueToday: boolean;
  completions: { id: number; memberId: number | null; status: 'done' | 'pending' }[]; streaks: Record<string, number>;
}
export interface Note {
  id: number; title: string; body: string; color: string; kind: 'sticky' | 'long' | 'announcement'; category: string | null;
  pinned: number; author_id: number | null; private: number; expires_at: number | null; archived: number; created_at: number; updated_at: number;
}
export interface List { id: number; name: string; icon: string; kind: string; open_count: number }
export interface ListItem { id: number; list_id: number; name: string; quantity: string | null; category: string | null; checked: number; created_at: number }
export interface Recipe {
  id: number; title: string; description: string | null; ingredients: string[]; steps: string[]; prep_min: number | null; cook_min: number | null;
  servings: number | null; tags: string[]; source_url: string | null; favorite: number;
}
export interface Meal { id: number; date: string; slot: 'breakfast' | 'lunch' | 'dinner' | 'snack'; recipe_id: number | null; title: string; notes: string | null }
export interface Timer { id: number; label: string; duration_ms: number; ends_at: number | null; remaining_ms: number | null; state: 'running' | 'paused' | 'done' | 'dismissed'; created_at: number; finished_at: number | null }
export interface Countdown { id: number | string; title: string; date: string; icon: string; color: string; birthday?: boolean; age?: number }
export interface Reminder { id: number; title: string; icon: string; category: string; recurrence: Recurrence; recurrenceText: string; start_date: string; next: string | null; dueToday: boolean; dueTomorrow: boolean; doneToday: boolean; notes: string | null }
export interface Layout { id: number; name: string; preset: string | null; widgets: Widget[] }
export interface Widget { id: string; type: string; w: number; h: number; config?: Record<string, unknown> }
export interface Photo { id: number; album_id: number | null; width: number; height: number; favorite: number; caption: string | null; taken_at: number | null; created_at: number }
