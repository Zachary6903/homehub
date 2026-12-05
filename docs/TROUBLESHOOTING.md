# Troubleshooting

Start with **Admin → System** (status, storage, calendar health, logs) or **Apps → homehub → Logs** on TrueNAS.

## Installing and starting

| Symptom | Fix |
|---|---|
| App stays *Deploying* or restarts in a loop | Check the logs. `EACCES: permission denied` means the folders aren't owned by 568: run `deploy/truenas/prepare-folders.sh` again. |
| `pull access denied for homehub` | The image wasn't built on this NAS, or was built under another name. Run `build-image.sh` and keep `pull_policy: never`. |
| Can't find the setup code | It's in the app log and in `/mnt/Server/homehub/config/setup-code.txt`. It's deleted once setup is finished. |
| "Setup code is incorrect" | The code changes on every start until setup is done. Use the newest one from the log. |
| Page won't load from other devices | Use `http://<truenas-ip>:8088`. Check that nothing else uses port 8088 and that the client is on the same network or VPN. |

## Signing in

| Symptom | Fix |
|---|---|
| "Too many requests" | Sign-in and PIN attempts are limited to 10 a minute. Wait a minute. |
| Forgot admin password | Another admin can set a new one in Admin → Family. If you're the only admin, see "Reset the admin password" below. |
| The iPad asks to pair again | Home Screen apps keep their own storage separate from Safari's. Pair inside the Home Screen app. If Safari's website data was cleared, pair again. |
| "An adult needs to unlock this display" | Tap **Locked** in the menu and enter an adult PIN. Adults need a PIN set in Admin → Family. |

### Reset the admin password (last resort)

On the NAS: **Apps → homehub → Stop**, then in **System → Shell**:

```sh
sudo docker run --rm -i --user 568:568 --env HOMEHUB_CONFIG_DIR=/config --env HOMEHUB_DATA_DIR=/data   -v /mnt/Server/homehub/config:/config -v /mnt/Server/homehub/data:/data homehub:local   node server/dist/cli.js list-admins

sudo docker run --rm -i --user 568:568 --env HOMEHUB_CONFIG_DIR=/config --env HOMEHUB_DATA_DIR=/data   -v /mnt/Server/homehub/config:/config -v /mnt/Server/homehub/data:/data homehub:local   node server/dist/cli.js reset-password "Your Name"
```

Type the new password when asked and press Enter, then start the app again. The password is read from the keyboard, so it doesn't end up in shell history.

## Calendars

| Symptom | Fix |
|---|---|
| Account shows **Needs sign-in** | The provider rejected the saved credentials: revoked app password, changed password, or a Google project in *Testing* mode (tokens expire every 7 days; see CALENDAR_SETUP.md). Click **Reconnect**. |
| Google: "Access blocked / app not verified" | Add the account under **Audience → Test users**, or publish the app. |
| Google paste-back says "Paste the full address" | Copy the whole `http://127.0.0.1/?state=…&code=…` address from the tab that failed to load. Codes expire after a few minutes, so start again if it's been a while. |
| Microsoft: "AADSTS7000218" or similar | Turn on **Allow public client flows** in the Azure app registration. |
| iCloud: "Use an app-specific password" | Generate one at account.apple.com. Your normal Apple ID password won't work. |
| Event changes don't appear | Wait for the next sync (10 minutes) or press the sync button on the Calendar page. ICS feeds update only when the publisher updates them. |
| A repeating iCloud/CalDAV event can't be edited | Expected: edit repeating series from those calendars in their original app. |

## Wall display

| Symptom | Fix |
|---|---|
| No timer sound | Tap the screen once after HomeHub loads (Safari rule). Check the iPad's volume and silent switch. Sounds can't play while the screen is off. |
| The "Offline" pill stays | The iPad can't reach the NAS. Check Wi-Fi and that the app is running. Saved data keeps showing meanwhile, and changes made while offline aren't saved. |
| Screen dims or locks | Set iPad Auto-Lock to Never and use Guided Access (see IPAD_SETUP.md). |
| Stale page after an update | Close and reopen the Home Screen app. HomeHub checks for a new version on every load. |

## Photos

| Symptom | Fix |
|---|---|
| "Photo storage limit reached" | Raise the limit in Admin → Household, or delete photos. Check the pool's free space first. |
| HEIC photos from an iPhone fail | Set the iPhone to **Settings → Camera → Formats → Most Compatible**, or share as JPEG. The server's image library may not decode every HEIC variant. |
| Library import button missing | The library mount and `HOMEHUB_LIBRARY_DIR` aren't set. See TRUENAS_DEPLOYMENT.md. |

## Smart home

| Symptom | Fix |
|---|---|
| "Home Assistant is unreachable" | Use an address the NAS can reach (an IP address is safest) and include the port, e.g. `http://192.168.1.20:8123`. |
| "Home Assistant rejected the token" | Create a new long-lived token and paste it in Admin → Smart home. |
| "That action is not allowed" | HomeHub only allows a fixed set of safe actions per device type. |
