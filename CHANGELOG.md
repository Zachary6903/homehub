# Changelog

## 1.2.0 — 2026-12-10

- **HomeHub for Windows**: an installable Windows app that runs HomeHub entirely on the PC with no server. It works offline, keeps running in the tray, starts with Windows if you want, and can let phones, tablets and a wall iPad on the same Wi-Fi connect. Setup fills in the setup code itself. Timers and reminders bring the window forward and show a Windows notification. See docs/WINDOWS_APP.md.
- **Offline handling**: when there's no internet, calendar accounts show "Offline · will sync when connected" instead of an error, keep their saved events, don't build up failure back-off, and retry every two minutes. Weather answers from the saved forecast straight away and refreshes in the background.
- **HomeHub for Linux**: the same desktop app as an AppImage and a .deb. It has a window menu (press Alt) for desktops without a tray, and start-at-login through `~/.config/autostart`.
- **HomeHub for Android**: a small app that finds the HomeHub on your Wi-Fi by itself and opens it full screen. It can keep the screen on for a wall tablet and supports photo uploads.
- iPhone and iPad: there's no downloadable app (Apple doesn't allow one outside the App Store). docs/IPHONE.md explains the Add to Home Screen route.
- The setup page accepts a pre-filled code (used by the desktop apps).

## 1.1.0 — 2026-12-05

- **My calendars**: every adult can connect their own Google, Outlook, iCloud, CalDAV or ICS calendar from Settings on their own phone or computer, and choose who sees the details (everyone, "Busy" only, or only them). Only the owner and admins can manage a personal connection. Removing a person disconnects their own calendars.
- **Dashboard editor**: drag widgets to move them and drag the corner to resize, by touch or mouse. Widgets pack into gaps automatically.
- The Quick add button hides while the dashboard is being edited.

## 1.0.0 — 2026-12-05

First release.

- **Dashboard** with widgets, layout presets and an editor, plus per-device layouts.
- **Calendar**: day, week, month and agenda views; local calendars with repeating events; sync with Google, Microsoft, iCloud, CalDAV and ICS feeds; two-way editing where the provider allows it; privacy levels (show, busy only, private) and per-display hiding; ICS export and import.
- **Family profiles** with roles (admin, adult, child), passwords and PINs.
- **Tasks, chores** with points and rewards, **notes** and announcements, **grocery and shopping lists** grouped by aisle, with suggestions.
- **Meals and recipes**: weekly plan, recipe import from URLs, ingredients to the shopping list.
- **Timers**, stopwatch and world clocks. Timers keep running across reloads and screens; the alarm shows full screen.
- **Weather** from Open-Meteo, plus US alerts from the National Weather Service.
- **Photos**: albums, favourites, slideshow, screensaver, optional read-only library import.
- **Family hub**: per-person "today", reminders, countdowns, contacts.
- **Smart home** (optional): Home Assistant tiles with an allow-list of safe actions.
- **Wall display mode**: pairing codes, adult-PIN unlock, view-only displays, screensaver, night dimming, on-screen event reminders.
- **Admin**: setup wizard, members, displays and sessions, calendars, system status, logs, backups with restore, JSON export.
- **Deployment**: Docker image, TrueNAS custom-app YAML, folder and build scripts.
- **Security**: encrypted integration secrets, scrypt hashes, CSRF protection, strict CSP, rate limits, SSRF guard, hardened container.
- **Docs**: installation, TrueNAS, iPad, calendars, admin, user, backup, troubleshooting, architecture, security.
