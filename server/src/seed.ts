import { db, now, setSetting } from './db.js';

export const presetLayouts: { preset: string; name: string; widgets: unknown[] }[] = [
  {
    preset: 'family', name: 'Family Calendar', widgets: [
      { id: 'w1', type: 'clock', w: 4, h: 2 },
      { id: 'w2', type: 'weather', w: 4, h: 2 },
      { id: 'w3', type: 'chores', w: 4, h: 2 },
      { id: 'w4', type: 'month', w: 8, h: 4 },
      { id: 'w5', type: 'agenda', w: 4, h: 4 },
    ],
  },
  {
    preset: 'command', name: 'Household Command Center', widgets: [
      { id: 'w1', type: 'clock', w: 3, h: 2 },
      { id: 'w2', type: 'weather', w: 3, h: 2 },
      { id: 'w3', type: 'timers', w: 3, h: 2 },
      { id: 'w4', type: 'meals', w: 3, h: 2 },
      { id: 'w5', type: 'agenda', w: 4, h: 4 },
      { id: 'w6', type: 'tasks', w: 4, h: 2 },
      { id: 'w7', type: 'grocery', w: 4, h: 4 },
      { id: 'w8', type: 'notes', w: 4, h: 2 },
    ],
  },
  {
    preset: 'minimal', name: 'Minimalist', widgets: [
      { id: 'w1', type: 'bigclock', w: 8, h: 4 },
      { id: 'w2', type: 'weather', w: 4, h: 2 },
      { id: 'w3', type: 'countdowns', w: 4, h: 2 },
      { id: 'w4', type: 'upcoming', w: 12, h: 2 },
    ],
  },
  {
    preset: 'kitchen', name: 'Kitchen Dashboard', widgets: [
      { id: 'w1', type: 'clock', w: 4, h: 2 },
      { id: 'w2', type: 'timers', w: 4, h: 2 },
      { id: 'w3', type: 'weather', w: 4, h: 2 },
      { id: 'w4', type: 'meals', w: 4, h: 4 },
      { id: 'w5', type: 'grocery', w: 4, h: 4 },
      { id: 'w6', type: 'agenda', w: 4, h: 4 },
    ],
  },
  {
    preset: 'photo', name: 'Digital Photo Frame', widgets: [
      { id: 'w1', type: 'photo', w: 8, h: 6 },
      { id: 'w2', type: 'clock', w: 4, h: 2 },
      { id: 'w3', type: 'weather', w: 4, h: 2 },
      { id: 'w4', type: 'upcoming', w: 4, h: 2 },
    ],
  },
  {
    preset: 'smarthome', name: 'Smart Home Dashboard', widgets: [
      { id: 'w1', type: 'clock', w: 4, h: 2 },
      { id: 'w2', type: 'weather', w: 4, h: 2 },
      { id: 'w3', type: 'upcoming', w: 4, h: 2 },
      { id: 'w4', type: 'smarthome', w: 8, h: 4 },
      { id: 'w5', type: 'agenda', w: 4, h: 4 },
    ],
  },
];

export function seedDefaults(householdName: string) {
  const d = db();
  const t = now();
  setSetting('household_name', householdName);
  const ins = d.prepare('INSERT INTO layouts (name, preset, widgets, created_at) VALUES (?, ?, ?, ?)');
  let firstId = 0;
  for (const p of presetLayouts) {
    const r = ins.run(p.name, p.preset, JSON.stringify(p.widgets), t);
    if (!firstId) firstId = Number(r.lastInsertRowid);
  }
  setSetting('default_layout_id', firstId);

  d.prepare('INSERT INTO lists (name, icon, kind, sort, created_at) VALUES (?, ?, ?, ?, ?)').run('Groceries', '🛒', 'grocery', 0, t);
  d.prepare('INSERT INTO lists (name, icon, kind, sort, created_at) VALUES (?, ?, ?, ?, ?)').run('Household', '🏠', 'shopping', 1, t);

  const tp = d.prepare('INSERT INTO timer_presets (label, duration_ms, sort) VALUES (?, ?, ?)');
  [1, 5, 10, 15, 20, 30, 45, 60].forEach((m, i) => tp.run(`${m} min`, m * 60_000, i));

  const acc = d.prepare("INSERT INTO calendar_accounts (provider, name, created_at) VALUES ('local', 'HomeHub', ?)").run(t);
  d.prepare("INSERT INTO calendars (account_id, remote_id, name, color, kind) VALUES (?, 'family', 'Family', '#6366f1', 'normal')")
    .run(acc.lastInsertRowid);
  d.prepare("INSERT INTO calendars (account_id, remote_id, name, color, kind, read_only) VALUES (?, 'birthdays', 'Birthdays', '#ec4899', 'birthdays', 1)")
    .run(acc.lastInsertRowid);
}
