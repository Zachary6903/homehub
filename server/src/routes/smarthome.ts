import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { decrypt, encrypt, verifyPassword } from '../lib/crypto.js';
import { parse, idParam } from '../lib/validate.js';

/**
 * Optional Home Assistant integration. The long-lived token never leaves the server; displays can only
 * act on entities an admin added as tiles, through a fixed allow-list of services.
 */
const SENSITIVE_DOMAINS = new Set(['lock', 'alarm_control_panel', 'cover']);
const SERVICES: Record<string, string[]> = {
  light: ['turn_on', 'turn_off', 'toggle'], switch: ['turn_on', 'turn_off', 'toggle'], fan: ['turn_on', 'turn_off', 'toggle'],
  input_boolean: ['turn_on', 'turn_off', 'toggle'], scene: ['turn_on'], script: ['turn_on'], climate: ['set_temperature', 'set_hvac_mode'],
  lock: ['lock', 'unlock'], cover: ['open_cover', 'close_cover', 'stop_cover'], media_player: ['media_play_pause', 'volume_up', 'volume_down'],
  vacuum: ['start', 'return_to_base', 'pause'], alarm_control_panel: ['alarm_arm_home', 'alarm_arm_away', 'alarm_disarm'], button: ['press'],
};

function ha(): { url: string; token: string } | null {
  const url = getSetting<string>('ha_url', '');
  const token = decrypt<string>(getSetting<string | null>('ha_token', null));
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

async function haFetch(path: string, init: RequestInit = {}) {
  const c = ha();
  if (!c) throw new HttpError(400, 'Home Assistant is not configured');
  const res = await fetch(`${c.url}${path}`, { ...init, headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000) })
    .catch(() => { throw new HttpError(502, 'Home Assistant is unreachable'); });
  if (res.status === 401) throw new HttpError(502, 'Home Assistant rejected the token');
  if (!res.ok) throw new HttpError(502, `Home Assistant returned ${res.status}`);
  return res.json();
}

export default async function smarthomeRoutes(app: FastifyInstance) {
  app.get('/api/smarthome/config', async (req) => {
    requireLevel(req, 'admin');
    return { url: getSetting('ha_url', ''), hasToken: !!getSetting('ha_token', null), tiles: db().prepare('SELECT * FROM smart_tiles ORDER BY sort, id').all() };
  });

  app.put('/api/smarthome/config', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ url: z.string().url().max(300).or(z.literal('')), token: z.string().max(2000).optional() }), req.body);
    setSetting('ha_url', b.url);
    if (b.token) setSetting('ha_token', encrypt(b.token));
    if (!b.url) setSetting('ha_token', null);
    publish('smarthome', 'settings');
    return { ok: true };
  });

  app.post('/api/smarthome/test', async (req) => {
    requireLevel(req, 'admin');
    const r = await haFetch('/api/') as { message?: string };
    return { ok: true, message: r.message ?? 'Connected' };
  });

  /** Entity picker for admins. */
  app.get('/api/smarthome/entities', async (req) => {
    requireLevel(req, 'admin');
    const states = await haFetch('/api/states') as { entity_id: string; attributes: { friendly_name?: string } }[];
    return states.filter((s) => SERVICES[s.entity_id.split('.')[0]] || /^(sensor|binary_sensor|camera|weather)\./.test(s.entity_id))
      .map((s) => ({ entityId: s.entity_id, name: s.attributes.friendly_name ?? s.entity_id })).sort((a, b) => a.entityId.localeCompare(b.entityId));
  });

  app.post('/api/smarthome/tiles', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ entityId: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/), name: z.string().trim().min(1).max(60), room: z.string().max(40).nullable().optional() }), req.body);
    const sensitive = SENSITIVE_DOMAINS.has(b.entityId.split('.')[0]) ? 1 : 0;
    db().prepare('INSERT OR REPLACE INTO smart_tiles (entity_id, name, room, sensitive, sort) VALUES (?, ?, ?, ?, 99)').run(b.entityId, b.name, b.room ?? null, sensitive);
    publish('smarthome');
    return { ok: true };
  });
  app.delete('/api/smarthome/tiles/:id', async (req) => {
    requireLevel(req, 'admin');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM smart_tiles WHERE id = ?').run(id);
    publish('smarthome');
    return { ok: true };
  });

  /** Current state of configured tiles only. */
  app.get('/api/smarthome/states', async (req) => {
    requireLevel(req, 'view');
    const tiles = db().prepare('SELECT * FROM smart_tiles ORDER BY room, sort, id').all() as { entity_id: string }[];
    if (!ha()) return { configured: false, tiles: [] };
    if (!tiles.length) return { configured: true, tiles: [] };
    try {
      const states = await haFetch('/api/states') as { entity_id: string; state: string; attributes: Record<string, unknown>; last_changed: string }[];
      const map = new Map(states.map((s) => [s.entity_id, s]));
      return { configured: true, tiles: tiles.map((t) => {
        const s = map.get(t.entity_id);
        const attrs = s?.attributes ?? {};
        return { ...t, state: s?.state ?? 'unavailable', unit: attrs.unit_of_measurement ?? null, deviceClass: attrs.device_class ?? null,
          temperature: attrs.temperature ?? null, currentTemperature: attrs.current_temperature ?? null, hvacMode: attrs.hvac_mode ?? null, brightness: attrs.brightness ?? null };
      }) };
    } catch (e) {
      return { configured: true, error: (e as Error).message, tiles: [] };
    }
  });

  app.post('/api/smarthome/action', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const a = requireLevel(req, 'household');
    const b = parse(z.object({ tileId: z.number().int(), service: z.string().max(40), data: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
      pin: z.object({ memberId: z.number().int(), secret: z.string().max(200) }).optional() }), req.body);
    const tile = db().prepare('SELECT * FROM smart_tiles WHERE id = ?').get(b.tileId) as { entity_id: string; sensitive: number } | undefined;
    if (!tile) throw new HttpError(404, 'Device not found');
    const domain = tile.entity_id.split('.')[0];
    if (!SERVICES[domain]?.includes(b.service)) throw new HttpError(400, 'That action is not allowed');
    const risky = tile.sensitive && /unlock|open|disarm/.test(b.service);
    if (risky) {
      const ok = a.role === 'admin' || a.role === 'adult'
        ? true : (() => {
          if (!b.pin) return false;
          const m = db().prepare("SELECT role, pin_hash, password_hash FROM members WHERE id = ? AND archived = 0").get(b.pin.memberId) as { role: string; pin_hash: string | null; password_hash: string | null } | undefined;
          return !!m && m.role !== 'child' && (verifyPassword(b.pin.secret, m.pin_hash) || verifyPassword(b.pin.secret, m.password_hash));
        })();
      if (!ok) throw new HttpError(403, 'An adult PIN is required for this action', 'pin_required');
    }
    const data: Record<string, unknown> = { entity_id: tile.entity_id };
    if (b.data?.temperature !== undefined) data.temperature = Number(b.data.temperature);
    if (b.data?.hvac_mode !== undefined) data.hvac_mode = String(b.data.hvac_mode);
    await haFetch(`/api/services/${domain}/${b.service}`, { method: 'POST', body: JSON.stringify(data) });
    setTimeout(() => publish('smarthome'), 800);
    return { ok: true };
  });

  /** Camera snapshots are proxied so the token stays server-side. */
  app.get('/api/smarthome/camera/:id', async (req, reply) => {
    requireLevel(req, 'view');
    const { id } = parse(idParam, req.params);
    const tile = db().prepare('SELECT entity_id FROM smart_tiles WHERE id = ?').get(id) as { entity_id: string } | undefined;
    const c = ha();
    if (!tile || !c || !tile.entity_id.startsWith('camera.')) throw new HttpError(404, 'Camera not found');
    const res = await fetch(`${c.url}/api/camera_proxy/${tile.entity_id}`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new HttpError(502, 'Camera unavailable');
    reply.header('Cache-Control', 'no-store');
    return reply.type(res.headers.get('content-type') ?? 'image/jpeg').send(Buffer.from(await res.arrayBuffer()));
  });
}
