import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getSetting, setSetting } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { parse } from '../lib/validate.js';
import { isSetUp } from './setup.js';

/** Open-Meteo (free, no key) for forecasts; api.weather.gov for US severe-weather alerts. Cached server-side. */
const TTL = 15 * 60_000;
interface Cached { fetchedAt: number; key: string; data: unknown; alerts: unknown[] }
let mem: Cached | null = null;

function cacheKey() {
  const loc = getSetting<{ lat: number; lon: number } | null>('weather_location', null);
  return loc ? `${loc.lat.toFixed(3)},${loc.lon.toFixed(3)},${getSetting('units', 'imperial')}` : '';
}

export async function refreshWeather(force = false): Promise<Cached | null> {
  const loc = getSetting<{ lat: number; lon: number; name: string } | null>('weather_location', null);
  if (!loc) return null;
  const key = cacheKey();
  if (!mem) mem = getSetting<Cached | null>('weather_cache', null);
  if (!force && mem && mem.key === key && Date.now() - mem.fetchedAt < TTL) return mem;
  const imperial = getSetting('units', 'imperial') === 'imperial';
  const p = new URLSearchParams({
    latitude: String(loc.lat), longitude: String(loc.lon), timezone: 'auto', forecast_days: '8',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,is_day,precipitation',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max',
    temperature_unit: imperial ? 'fahrenheit' : 'celsius', wind_speed_unit: imperial ? 'mph' : 'kmh', precipitation_unit: imperial ? 'inch' : 'mm',
  });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const data = await res.json();
    let alerts: unknown[] = [];
    try {
      const ar = await fetch(`https://api.weather.gov/alerts/active?point=${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`, {
        headers: { 'User-Agent': 'HomeHub self-hosted family calendar', Accept: 'application/geo+json' }, signal: AbortSignal.timeout(10000) });
      if (ar.ok) {
        const aj = await ar.json() as { features?: { properties: Record<string, string> }[] };
        alerts = (aj.features ?? []).slice(0, 5).map((f) => ({ event: f.properties.event, severity: f.properties.severity,
          headline: f.properties.headline, ends: f.properties.ends ?? f.properties.expires, description: f.properties.description?.slice(0, 1500) }));
      }
    } catch { /* alerts are US-only and best-effort */ }
    mem = { fetchedAt: Date.now(), key, data, alerts };
    setSetting('weather_cache', mem);
    publish('weather');
    return mem;
  } catch (e) {
    if (mem && mem.key === key) return mem; // serve stale data, UI shows its age
    throw e;
  }
}

export default async function weatherRoutes(app: FastifyInstance) {
  app.get('/api/weather', async (req) => {
    requireLevel(req, 'view');
    const loc = getSetting<{ name: string } | null>('weather_location', null);
    if (!loc) return { configured: false };
    try {
      // Answer from the saved forecast straight away and refresh in the background when it's old, so an offline
      // device never waits on a request that can't succeed. Clients reload when the 'weather' update arrives.
      const saved = getSetting<Cached | null>('weather_cache', null);
      const c = saved && saved.key === cacheKey() ? saved : await refreshWeather();
      if (c === saved && Date.now() - saved!.fetchedAt >= TTL) void refreshWeather().catch(() => undefined);
      return { configured: true, location: loc.name, units: getSetting('units', 'imperial'), fetchedAt: c!.fetchedAt,
        stale: Date.now() - c!.fetchedAt > 2 * TTL, data: c!.data, alerts: c!.alerts };
    } catch (e) {
      req.log.warn({ err: (e as Error).message }, 'weather fetch failed');
      return { configured: true, location: loc.name, error: 'Weather is temporarily unavailable' };
    }
  });

  app.get('/api/weather/geocode', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    if (isSetUp()) requireLevel(req, 'admin'); // also used by the first-run wizard
    const q = parse(z.object({ q: z.string().trim().min(2).max(100) }), req.query);
    const isZip = /^\d{5}$/.test(q.q);
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q.q, count: '8', language: 'en', format: 'json', ...(isZip ? { countryCode: 'US' } : {}) })}`,
      { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new HttpError(502, 'Location search is unavailable');
    const j = await res.json() as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone?: string }[] };
    return (j.results ?? []).map((r) => ({ name: [r.name, r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude, timezone: r.timezone }));
  });
}
