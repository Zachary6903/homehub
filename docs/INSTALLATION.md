# Installation

HomeHub can run anywhere Docker or Node.js 22 runs. For the TrueNAS setup this project targets, follow [TRUENAS_DEPLOYMENT.md](TRUENAS_DEPLOYMENT.md).

## Requirements

- An always-on machine on your home network: a NAS, mini PC or Raspberry Pi 4/5 (arm64 works), with at least 256 MB of free RAM.
- Docker with Compose, **or** Node.js 22+.
- Displays: any modern browser. The wall display target is an iPad 6th generation or newer with Safari.

## Option A: Docker Compose (any Linux host)

```sh
tar -xzf homehub-<version>.tar.gz -C homehub-src
cd homehub-src
docker build -t homehub:local .
# edit compose.yaml: volume paths, TZ, and the "user:" line (any non-root UID that owns the folders)
docker compose up -d
docker compose logs homehub | grep "setup code"
```

Open `http://<host>:8088`.

## Option B: Node.js directly (for development or testing)

```sh
npm install
npm run build
npm start                  # serves on http://localhost:3000, data in ./.data
```

Environment variables are listed in [`.env.example`](../.env.example). The defaults store everything under `./.data`.

## First-run setup

1. Find the 8-digit setup code in the log, or in `config/setup-code.txt`.
2. Open HomeHub in a browser and follow the four-step wizard.
3. Then add family members (**Admin → Family**), pair your wall display ([IPAD_SETUP.md](IPAD_SETUP.md)) and connect calendars ([CALENDAR_SETUP.md](CALENDAR_SETUP.md)).

## Folders

| Folder | Contents | Back up? |
|---|---|---|
| `config` | `secret.key` (encryption key for account credentials), setup code during first run | **Yes**, keep it private |
| `data` | `homehub.db` (SQLite, WAL mode) | Yes (HomeHub also makes nightly copies) |
| `photos` | Resized photos (`full/`, `thumb/`) | Yes, if you care about uploaded photos |
| `backups` | Nightly and manual database backups | Optional (copies of `data`) |
| `logs` | `homehub.log`, rotated at 1 MB × 3 | No |
| `imports` | Reserved for future bulk imports | No |
