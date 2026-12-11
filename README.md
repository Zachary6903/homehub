# HomeHub

A self-hosted family calendar and household command center. It runs on your own server (built for TrueNAS SCALE) and is designed for a wall-mounted iPad, plus everyone's phones and computers.

Everything stays on your network: no cloud account, no subscription, no router port forwarding.

No server? **[HomeHub for Windows](docs/WINDOWS_APP.md)** runs the whole thing on a PC, works offline, and can share itself with phones and tablets on the same Wi-Fi.

## Features

| Area | What you get |
|---|---|
| **Dashboard** | Widget grid with 6 presets (Family, Command center, Minimal, Kitchen, Photo frame, Smart home) and an on-screen layout editor. Each display can use its own layout. |
| **Calendar** | Month, 2-week, week, day-by-person and list views. Recurring events, assign people, colors, search, filters, ICS import/export. Event reminders appear on open HomeHub screens. |
| **Connected calendars** | Google, Microsoft 365 / Outlook.com, iCloud, any CalDAV server (two-way), and read-only ICS links. Background sync with retry and back-off. Credentials are encrypted on the server. |
| **Privacy** | Per calendar: everyone sees details, others see "Busy", or only chosen people. Calendars can be hidden on specific displays. Private notes never appear on shared displays. |
| **Family** | Profiles with colors, avatars, birthdays, and roles (admin, adult, child). Adults can have a PIN to unlock settings on wall displays. |
| **Tasks** | Subtasks, due dates and times, priorities, categories, repeating tasks, assignments. |
| **Chores** | Per-person board, points, streaks, optional grown-up approval, rewards to redeem. |
| **Notes** | Sticky notes, long notes, pinned announcements on the dashboard, categories, auto-expiry, private notes. |
| **Lists** | Grocery lists grouped by aisle, suggestions from history, quantities, any number of other lists. |
| **Meals** | Weekly planner, recipe box, recipe import from most recipe websites, large-text kitchen view, start timers from steps, ingredients to the shopping list. |
| **Timers** | Multiple named timers stored on the server (they keep counting through reloads and appear on every screen), presets, stopwatch, big clock, world clocks. |
| **Weather** | Open-Meteo forecast (no API key) and US National Weather Service alerts. |
| **Photos** | Upload from any device. Photos are resized on the server (about 300 KB each). Albums, favorites, slideshow, photo-frame screensaver, optional read-only import from an existing library. |
| **Household** | Recurring reminders (trash day, filters, pets), countdowns with automatic birthdays, important phone numbers. |
| **Smart home** | Optional Home Assistant tiles: lights, switches, scenes, thermostats, locks, covers, cameras (snapshots). The token stays on the server; locks, garage doors and alarms need confirmation, and children need an adult PIN. |
| **Wall display mode** | Pair an iPad once with a 6-digit code. Idle screensaver, night dimming, grown-up unlock, offline cache. |
| **Admin** | Setup wizard, members, displays and sessions, calendars, system status, logs, backups, restore, JSON export. |

## Quick start (development)

Requires Node.js 22 or later.

```sh
npm install
npm run build          # builds web/dist and server/dist
npm start              # http://localhost:3000
```

On first start the server prints an 8-digit **setup code** in its log (also saved to `.data/config/setup-code.txt`). Open the web page and enter it to create the first administrator.

For live development run `npm run dev:server` and `npm run dev:web` in two terminals, then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm test` | Server unit and API tests (Vitest) |
| `npm run test:e2e` | Browser end-to-end tests (Playwright; uses the locally installed Microsoft Edge) |
| `npm run typecheck` | TypeScript checks for server and web |

## Deploying on TrueNAS

See **[docs/TRUENAS_DEPLOYMENT.md](docs/TRUENAS_DEPLOYMENT.md)**. In short: copy the source archive to the NAS, build the image with the NAS's own Docker engine, then install `compose.yaml` as a custom app. It is served on port **8088**.

## Documentation

- [Installation](docs/INSTALLATION.md) and [TrueNAS deployment](docs/TRUENAS_DEPLOYMENT.md)
- [HomeHub for Windows](docs/WINDOWS_APP.md) and [Linux](docs/LINUX_APP.md) (no server needed, works offline)
- [Android app](docs/ANDROID_APP.md) and [iPhone/iPad](docs/IPHONE.md)
- [iPad wall display setup](docs/IPAD_SETUP.md)
- [Connecting calendars](docs/CALENDAR_SETUP.md)
- [Admin guide](docs/ADMIN_GUIDE.md) and [User guide](docs/USER_GUIDE.md)
- [Backup and restore](docs/BACKUP_RESTORE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Architecture](docs/ARCHITECTURE.md) and [Security](docs/SECURITY.md)
- [Roadmap and known limitations](docs/ROADMAP.md) and [Changelog](CHANGELOG.md)

## What has and hasn't been verified

Tested:
- Server: 40 automated unit and API tests (recurrence and DST, ICS parsing, auth, permissions, privacy, personal calendars, offline sync handling, chores, timers, backups and export).
- Web: 8 Playwright end-to-end tests in Microsoft Edge at the iPad's 1024×768 landscape size: setup, lists, events, timers and alarm, display pairing and unlock, export.
- Manual click-through in a browser at 1024×768 and 768×1024.
- Docker image built and running as a TrueNAS custom app (TrueNAS 25.04, Docker 27.5), health check passing.
- On the wall iPad (checked by the owner): display pairing, dashboard fits the screen, touch input, timer alarm with sound.
- Linux app: built in Ubuntu under WSL; setup, sign-in and photo upload worked in the packaged app. Android app: installed on an LG Stylo 5, where it found the HomeHub server on the Wi-Fi and opened it.
- Windows app: installer built and installed on Windows 11; setup completed with the app's internet blocked; closing the window keeps it running; a finished timer brings the window back. See [WINDOWS_APP.md](docs/WINDOWS_APP.md) for what wasn't tested.

Not yet verified:
- **The rest of the iPad checklist** in [IPAD_SETUP.md](docs/IPAD_SETUP.md): for example the screensaver, night dimming, the photo frame and a long-running stability test.
- **Live accounts.** Google, Microsoft, iCloud, CalDAV and Home Assistant have not been tested against real accounts. They are written against the providers' documented APIs; ICS parsing is unit-tested.

## Download

From the [Releases](../../releases) page:

| Platform | File | Guide |
|---|---|---|
| Windows 10/11 (64-bit) | `HomeHub-Setup-<version>.exe` | [WINDOWS_APP.md](docs/WINDOWS_APP.md) |
| Linux (64-bit): Ubuntu/Debian | `homehub_<version>_amd64.deb` | [LINUX_APP.md](docs/LINUX_APP.md) |
| Linux (64-bit): other distributions | `HomeHub-<version>-x86_64.AppImage` | [LINUX_APP.md](docs/LINUX_APP.md) |
| Android 7+ (connects to the HomeHub in your home) | `HomeHub-<version>.apk` | [ANDROID_APP.md](docs/ANDROID_APP.md) |
| iPhone / iPad | No download: use Safari › Add to Home Screen | [IPHONE.md](docs/IPHONE.md) |

The Windows installer isn't code-signed, so Windows shows "Windows protected your PC" the first time: click **More info › Run anyway**.

## License

No open-source license has been chosen, so all rights are reserved. You're welcome to download and use the app for your own household!
