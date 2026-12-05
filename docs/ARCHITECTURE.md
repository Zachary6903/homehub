# Architecture

```
 iPad (Safari, Home Screen app)       phones / computers
        │  HTTPS or LAN HTTP, cookie session, SSE for live updates
        ▼
 ┌──────────────────────── homehub container (Node 22) ────────────────────────┐
 │ Fastify 5                                                                   │
 │  ├─ static SPA (web/dist) + service worker                                  │
 │  ├─ /api/*  auth hook → CSRF check → route handler → zod validation         │
 │  ├─ /api/stream  Server-Sent Events ("changed" topics, ping every 25 s)     │
 │  └─ scheduler: timers 2 s · calendar sync 60 s · weather 10 min ·           │
 │               housekeeping hourly · backup daily                            │
 │ better-sqlite3 (WAL) ─ /data/homehub.db        sharp ─ /photos              │
 │ AES-256-GCM secrets ─ key in /config/secret.key                             │
 └─────────────────────────────────────────────────────────────────────────────┘
        │ outbound only
        ├─ Google Calendar API · Microsoft Graph · iCloud/CalDAV · ICS URLs
        ├─ Open-Meteo · api.weather.gov
        ├─ recipe pages (on import; private/LAN addresses blocked)
        └─ Home Assistant (optional, LAN)
```

## Server

- **Single process, single SQLite file.** Household-scale load is tiny. SQLite in WAL mode with `synchronous=NORMAL` gives durable writes and concurrent reads, and backups use SQLite's online backup API.
- **Migrations** (`server/src/migrations.ts`) are versioned and applied at start-up in a transaction. Restores refuse databases from a newer schema.
- **Auth**: random 32-byte session tokens in an `HttpOnly`, `SameSite=Lax` cookie. Only the SHA-256 of the token is stored. Members' sessions last 30 days and displays' 400 days, both sliding. Passwords and PINs are hashed with scrypt. A display can be *elevated* by an adult PIN for 10 minutes; the elevation lives on the session row.
- **Permission levels**: `view` < `household` < `manage` < `admin`, computed from role, read-only flag and elevation. Every route calls `requireLevel`.
- **Live updates**: a mutation calls `publish('tasks', …)`. Connected clients receive `changed` events and invalidate the matching react-query caches. The SSE `hello` carries the server time so timers count against the server clock.
- **Timers** store an absolute `ends_at`, so a reload, a second screen or a restart never drifts. The scheduler flips due timers to `done`.

## Calendar engine (`server/src/calendar/`)

- **Providers** turn each account type into normalized events (`NormEvent`):
  - `ics`: conditional GET, then ical.js expansion of RRULE/EXDATE/RECURRENCE-ID within the window.
  - `caldav`: tsdav; the ctag skips unchanged calendars; iCloud is CalDAV at `caldav.icloud.com`.
  - `google`: Calendar API v3 with `singleEvents=true` for the window; OAuth with PKCE; refresh tokens.
  - `microsoft`: Graph `calendarView`; device-code flow; refresh tokens.
- **Store**: events are upserted by `(calendar_id, uid, instance_key)`, and rows that disappeared inside the sync window are deleted. HomeHub-only fields (assigned members) survive re-syncs.
- **Local calendars** store a simple recurrence rule and are expanded at query time in the household time zone (`lib/tz.ts`), so they're DST-correct.
- **Query/privacy** (`query.ts`): computes the calendars a session may see, masks `busy` calendars to "Busy" blocks for everyone not allowed, removes `private` calendars entirely, and applies per-display hiding.
- **Sync loop**: due accounts sync every 10 minutes with exponential back-off on errors. Auth failures set the status to `reauth` and stop retrying until reconnected.

## Web app

- React 19 SPA built with Vite for `es2020 / safari15 / ios15`. Plain CSS with CSS variables for themes (`data-theme`, `data-style`, `data-season`). No blur effects, to keep older iPads smooth.
- **@tanstack/react-query** holds all server data, persisted to `localStorage` so a display shows the last known state when the network drops. Persisted data is refreshed right after a reload; timers and the session are never restored from cache.
- **Service worker**: caches the app shell and hashed assets, and caches photos (up to 250) for an offline photo frame. API data is never cached by the service worker.
- **Wall display features** live in the app shell: idle screensaver, night dim, timer alarm overlay, event reminders, unlock dialog.

## Data model (main tables)

`members`, `devices`, `sessions`, `pairing_codes`, `settings` (JSON values), `layouts`, `calendar_accounts` (encrypted `secret`), `calendars`, `events`, `tasks`, `chores`, `chore_completions`, `rewards`, `reward_redemptions`, `notes`, `lists`, `list_items`, `item_history`, `recipes`, `meal_plan`, `timers`, `timer_presets`, `countdowns`, `reminders`, `contacts`, `albums`, `photos`, `smart_tiles`, `activity`.
