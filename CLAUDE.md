# HomeHub — notes for contributors and coding agents

Self-hosted family calendar and household hub. A Node/Fastify/SQLite server plus a React SPA, shipped as one Docker image for TrueNAS SCALE. The primary client is an iPad 6th gen running Safari 17 at 1024×768 (landscape) on the wall.

## Layout

```
server/            Fastify 5 API + scheduler (TypeScript, NodeNext ESM)
  src/index.ts     entry: opens DB, builds app, prints setup code, starts scheduler, graceful shutdown
  src/app.ts       plugins, security headers, CSRF/auth hook, error handler, static SPA serving
  src/config.ts    all env-driven paths (HOMEHUB_*); defaults to <repo>/.data
  src/db.ts        better-sqlite3 (WAL), settings helpers, staged-restore on startup
  src/migrations.ts  versioned schema; add a NEW version, never edit an applied one
  src/auth.ts      sessions (cookie hh_sid, sha256 stored), roles, levels, PIN elevation
  src/routes/*.ts  one file per area; every handler starts with requireLevel(req, ...)
  src/calendar/    providers (ics, caldav/icloud, google, microsoft), sync engine, query/privacy, service (CRUD)
  src/lib/         crypto (AES-256-GCM, scrypt), SSE bus, tz/date helpers, backups, safefetch (SSRF guard)
web/               React 19 + Vite SPA
  src/App.tsx      shell, nav rail, routes, display features (screensaver, night dim, alarms, reminders)
  src/lib/         api client (sends x-homehub header), react-query hooks, live SSE, theme, format, sound
  src/pages/       one page per module; src/admin/ for admin screens; src/widgets/ for dashboard widgets
  public/sw.js     hand-written service worker (shell + immutable assets + photo cache)
  e2e/             Playwright journey test
desktop/           Electron Windows app: src/main.ts embeds the server (server/src/embedded.ts), tray, LAN toggle;
                   scripts/stage.mjs assembles what ships; `npm run desktop:dist` builds the NSIS installer
android/           Android client (plain Java, no libraries): finds HomeHub on the Wi-Fi and shows it in a WebView
deploy/            package-source.ps1, truenas/prepare-folders.sh, truenas/build-image.sh
docs/              user/admin/ops docs
```

## Commands

- `npm install`, then `npm run build` (web then server), then `npm start`
- `npm test`: server Vitest suite (uses a temp HOMEHUB_ROOT per run)
- `npm run test:e2e`: needs a fresh `npm run build`; runs against server/dist + web/dist on port 3100
- `npm run typecheck`

## Conventions and invariants

- **Permissions**: levels are `view` < `household` < `manage` < `admin`. Displays are `view`/`household`; an adult PIN elevates a display session for 10 minutes. Check permissions on the server; the UI only hides things.
- **CSRF**: every non-GET request needs the `x-homehub: 1` header and a same-origin `Origin`. The web `api` client adds it. `/api/oauth/*` is exempt.
- **Secrets**: integration credentials are stored with `encrypt()` (key in config/secret.key, separate from the DB). Never return secrets from an API, never log them, never put them in the JSON export.
- **Time**: all-day events are stored at UTC midnight. Timed events are stored as UTC ms. Recurrence expands in the household time zone (`lib/tz.ts`). Timers store absolute `ends_at`; clients use the server clock offset from the SSE `hello` event.
- **Live updates**: mutations call `publish(topic)`; clients invalidate the matching react-query keys (`web/src/lib/live.ts` TOPIC_KEYS).
- **iPad Safari 15+ target**: Vite builds for `es2020, safari15, ios15`. No `backdrop-filter` blur, no `:has()`, no container queries, no `structuredClone`, no top-level await in the client bundle. Touch targets are at least 44px.
- **No fake features**: if something can't work (e.g. background alarms on iPadOS), say so in the UI instead of pretending.
- **Storage is tight** (the NAS pool is about 88% full): photos are stored only as resized JPEGs, backups are pruned, logs rotate at 1 MB × 3.
- **Migrations**: append to `migrations.ts`; restores check the schema version and refuse newer databases.

## Testing expectations

Add or extend a test in `server/src/api.test.ts` for any API behavior change, especially permissions and privacy. Keep `npm test`, `npm run typecheck` and `npm run test:e2e` green.
