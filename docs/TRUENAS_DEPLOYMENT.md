# Deploying HomeHub on TrueNAS SCALE

These steps target TrueNAS SCALE 24.10 or later, which runs apps with Docker. HomeHub runs as one container:

| Setting | Value |
|---|---|
| App name | `homehub` |
| Port | host **8088** → container 3000 (`http://<truenas-ip>:8088`) |
| Data | `/mnt/Server/homehub/{config,data,photos,backups,logs,imports}` |
| Runs as | user/group 568 (TrueNAS's built-in `apps` user) |
| Limits | 2 CPUs, 1 GB RAM (it normally uses about 80–150 MB) |
| Disk | Image about 300 MB on the apps pool. Data starts at a few MB; photos are about 300 KB each. |

Nothing gets installed on the TrueNAS operating system itself. The image is built with the Docker engine TrueNAS already runs for apps, inside temporary containers.

## 1. Get the source onto the NAS

On the development PC:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\package-source.ps1
```

This creates `deploy/out/homehub-<version>-<commit>.tar.gz` (about 220 KB) from committed files only.

Copy it to `/mnt/Server/homehub/src/` using whichever method you already have:
- an SMB share that includes `/mnt/Server`, or
- `scp` if SSH is enabled for your admin user, or
- the TrueNAS web Shell (System → Shell), downloading it from wherever you put it.

## 2. Create HomeHub's folders

Open **System → Shell** in the TrueNAS web UI (or SSH in) and run:

```sh
sudo mkdir -p /mnt/Server/homehub/src
cd /mnt/Server/homehub/src
tar -xzf homehub-*.tar.gz deploy/truenas/prepare-folders.sh deploy/truenas/build-image.sh
sudo sh deploy/truenas/prepare-folders.sh /mnt/Server/homehub
```

The script only creates HomeHub's six folders and gives them to the `apps` user. It never deletes anything. It prints the pool's free space at the end.

> **Tip:** Creating `/mnt/Server/homehub` as its own **dataset** (Datasets → Add Dataset) before running the script lets you snapshot and quota HomeHub separately. A 5 GB quota is plenty for most families.

## 3. Build the image

```sh
sudo sh deploy/truenas/build-image.sh /mnt/Server/homehub/src/homehub-<version>-<commit>.tar.gz
```

This downloads the official `node:22-bookworm-slim` base image from Docker Hub, builds HomeHub (3–6 minutes), tags it `homehub:local`, and prunes leftover build layers. You can delete the archive afterwards.

## 4. Install the app

1. **Apps → Discover Apps → ⋮ (top right) → Install via YAML**.
2. Name: `homehub`.
3. Paste the contents of [`compose.yaml`](../compose.yaml). Change `TZ` to your time zone.
4. Save. The app should show **Running** within about 20 seconds, then **Healthy**.

## 5. First-run setup

1. **Apps → homehub → Logs** shows a line like `HomeHub is not set up yet… setup code: 12345678`. The code is also saved in `/mnt/Server/homehub/config/setup-code.txt`.
2. Open `http://<truenas-ip>:8088` from a computer on your network.
3. Enter the setup code, then your household name, your name and an admin password, then time zone and weather location.

The setup code works only until the first administrator exists. HomeHub then deletes it.

## Updating

Repeat steps 1 and 3 with the new archive, then **Apps → homehub → Restart**. Database migrations run automatically on start. HomeHub keeps a nightly backup; for extra safety, click **Admin → System → Back up now** before updating.

## Optional: show photos from an existing library

Edit the app YAML and uncomment both lines:

```yaml
      HOMEHUB_LIBRARY_DIR: /library
      - /mnt/Server/Photos:/library:ro
```

The `:ro` suffix mounts the library **read-only**. HomeHub can't change, move or delete your originals. An admin chooses a folder and a maximum count in **Photos → Import from mounted photo library**; HomeHub stores small resized copies of only those photos. It never copies the whole library.

## Optional: HTTPS and access away from home

HomeHub doesn't need to be reachable from the internet, and you should **not** forward a router port to it. If you want access away from home, use a private VPN such as Tailscale (there's a TrueNAS app) and reach HomeHub at its Tailscale address. If you put it behind HTTPS (for example Tailscale Serve), set `HOMEHUB_SECURE_COOKIES: "true"`. Set `HOMEHUB_TRUST_PROXY: "true"` only when a reverse proxy you control sits in front of it.

## What the container is allowed to do

- Runs as user 568, not root. Root filesystem is read-only. All Linux capabilities are dropped, and `no-new-privileges` is set.
- No Docker socket and no host networking. The only mounts are the six HomeHub folders (plus the optional read-only library).
- Outbound connections: Open-Meteo and api.weather.gov (weather), your connected calendar providers, recipe websites you import from, and your Home Assistant, if configured.
