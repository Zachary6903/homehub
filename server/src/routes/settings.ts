import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, getSetting, now, setSetting, j } from '../db.js';
import { requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { parse, idParam } from '../lib/validate.js';
import { config } from '../config.js';
import { presetLayouts } from '../seed.js';

export const MODULES = ['home', 'calendar', 'tasks', 'chores', 'notes', 'lists', 'meals', 'timers', 'photos', 'family', 'smarthome'] as const;

export function publicSettings() {
  return {
    householdName: getSetting('household_name', 'Our Home'),
    timezone: getSetting('timezone', config.tz),
    units: getSetting<'imperial' | 'metric'>('units', 'imperial'),
    timeFormat: getSetting<'12h' | '24h'>('time_format', '12h'),
    dateFormat: getSetting<'mdy' | 'dmy' | 'ymd'>('date_format', 'mdy'),
    weekStart: getSetting<0 | 1>('week_start', 0),
    location: getSetting<{ name: string; lat: number; lon: number } | null>('weather_location', null),
    modules: getSetting<string[]>('modules', MODULES.filter((m) => m !== 'smarthome')),
    rewardsEnabled: getSetting('rewards_enabled', true),
    defaultLayoutId: getSetting<number | null>('default_layout_id', null),
    defaultTheme: getSetting('default_theme', { mode: 'auto', accent: '#6366f1', style: 'default' }),
    photoIntervalSec: getSetting('photo_interval_sec', 20),
    photoStorageLimitMb: getSetting('photo_storage_limit_mb', 2048),
    backupRetention: getSetting('backup_retention', 14),
    backupHour: getSetting('backup_hour', 3),
    extraClocks: getSetting<{ label: string; tz: string }[]>('extra_clocks', []),
    smarthomeConfigured: !!getSetting('ha_url', ''),
  };
}

const SettingsBody = z.object({
  householdName: z.string().trim().min(1).max(80),
  timezone: z.string().min(1).max(80),
  units: z.enum(['imperial', 'metric']),
  timeFormat: z.enum(['12h', '24h']),
  dateFormat: z.enum(['mdy', 'dmy', 'ymd']),
  weekStart: z.union([z.literal(0), z.literal(1)]),
  location: z.object({ name: z.string().max(120), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
  modules: z.array(z.enum(MODULES)),
  rewardsEnabled: z.boolean(),
  defaultLayoutId: z.number().int().nullable(),
  defaultTheme: z.object({ mode: z.enum(['light', 'dark', 'auto']), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/), style: z.string().max(30) }),
  photoIntervalSec: z.number().int().min(5).max(3600),
  photoStorageLimitMb: z.number().int().min(50).max(100000),
  backupRetention: z.number().int().min(1).max(365),
  backupHour: z.number().int().min(0).max(23),
  extraClocks: z.array(z.object({ label: z.string().max(40), tz: z.string().max(80) })).max(4),
}).partial();

const keyMap: Record<string, string> = {
  householdName: 'household_name', timezone: 'timezone', units: 'units', timeFormat: 'time_format', dateFormat: 'date_format',
  weekStart: 'week_start', location: 'weather_location', modules: 'modules', rewardsEnabled: 'rewards_enabled',
  defaultLayoutId: 'default_layout_id', defaultTheme: 'default_theme', photoIntervalSec: 'photo_interval_sec',
  photoStorageLimitMb: 'photo_storage_limit_mb', backupRetention: 'backup_retention', backupHour: 'backup_hour', extraClocks: 'extra_clocks',
};

const Widget = z.object({
  id: z.string().max(40), type: z.string().max(30),
  w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(8),
  config: z.record(z.string(), z.unknown()).optional(),
});
const LayoutBody = z.object({ name: z.string().trim().min(1).max(60), widgets: z.array(Widget).max(30) });

export default async function settingsRoutes(app: FastifyInstance) {
  app.get('/api/settings', async (req) => { requireLevel(req, 'view'); return publicSettings(); });

  app.put('/api/settings', async (req) => {
    requireLevel(req, 'admin');
    const body = parse(SettingsBody, req.body);
    if (body.timezone) new Intl.DateTimeFormat('en-US', { timeZone: body.timezone });
    for (const [k, v] of Object.entries(body)) if (v !== undefined) setSetting(keyMap[k], v);
    publish('settings');
    if (body.location || body.units) publish('weather');
    return publicSettings();
  });

  // Dashboard layouts
  app.get('/api/layouts', async (req) => {
    requireLevel(req, 'view');
    return (db().prepare('SELECT * FROM layouts ORDER BY id').all() as { widgets: string }[]).map((l) => ({ ...l, widgets: j(l.widgets, []) }));
  });
  app.get('/api/layouts/presets', async (req) => { requireLevel(req, 'view'); return presetLayouts; });
  app.post('/api/layouts', async (req) => {
    requireLevel(req, 'manage');
    const b = parse(LayoutBody, req.body);
    const r = db().prepare('INSERT INTO layouts (name, widgets, created_at) VALUES (?, ?, ?)').run(b.name, JSON.stringify(b.widgets), now());
    publish('layouts');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/layouts/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const b = parse(LayoutBody, req.body);
    db().prepare('UPDATE layouts SET name = ?, widgets = ? WHERE id = ?').run(b.name, JSON.stringify(b.widgets), id);
    publish('layouts');
    return { ok: true };
  });
  app.delete('/api/layouts/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const count = db().prepare('SELECT COUNT(*) FROM layouts').pluck().get() as number;
    if (count <= 1) return { ok: false, error: 'Keep at least one layout' };
    db().prepare('DELETE FROM layouts WHERE id = ?').run(id);
    publish('layouts');
    return { ok: true };
  });
}
