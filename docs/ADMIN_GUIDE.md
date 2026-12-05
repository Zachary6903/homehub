# Admin guide

Admins see **Admin** in the menu. It's only available when signed in as a family member with the Administrator role; wall displays never show it.

## Roles

| Role | Can do |
|---|---|
| **Administrator** | Everything, including Admin: members, displays, calendars, smart home, backups |
| **Adult** | Everyday use plus managing chores, rewards, recipes, contacts, deleting photos; can unlock display settings with a PIN |
| **Child** | Check off chores and tasks, add list items, notes and events; can't change settings or delete shared things |
| **Display** (paired screen) | Everyday household actions; settings need a grown-up PIN unlock (10 minutes). Can be made **view only**. |

## Household (Admin → Household)

Name, time zone, units, clock and date format, week start, weather location, which features are on, chore points and rewards, the default dashboard, photo frame speed, the photo storage limit, the default theme, and up to 4 world clocks. Click **Save household settings** at the bottom.

## Family (Admin → Family)

- Add people with name, color, avatar, birthday (which creates an automatic countdown) and role.
- **Password**: lets adults sign in on their own phones and computers (8+ characters). Signed-in adults can connect their own calendars in **Settings → My calendars**.
- **PIN** (4–8 digits): unlocks settings on wall displays and approves chores. Give every adult a PIN.
- Removing a person ends their sign-ins, disconnects the calendars they connected themselves (HomeHub's copy only; nothing is deleted from their account), and archives them. Their history stays but is no longer assigned to them. HomeHub always keeps at least one administrator.

## Displays (Admin → Displays)

- **Pair a display** creates a one-time 6-digit code (valid 15 minutes). See [IPAD_SETUP.md](IPAD_SETUP.md).
- Click a display to rename it, choose its layout, make it **view only**, or **unpair** it (it's signed out immediately).
- **Signed-in sessions** lists every browser that's signed in. Sign out any you don't recognize.

## Calendars (Admin → Calendars)

Connect household accounts, see and manage the accounts each adult connected themselves (marked "…'s own account"), set Google and Microsoft sign-in up once for everyone, set colors and owners, choose privacy, hide calendars on particular displays, sync now, reconnect, import/export `.ics` and create HomeHub-only calendars. See [CALENDAR_SETUP.md](CALENDAR_SETUP.md).

## Smart home (Admin → Smart home)

Optional Home Assistant connection:
1. In Home Assistant: your profile → **Security → Long-lived access tokens → Create token**.
2. In HomeHub, enter the Home Assistant address (e.g. `http://homeassistant.local:8123`) and paste the token **into the form** (not into chat). Click **Test connection**.
3. **Add device**: pick the entities the family should see and, optionally, a room.

Displays can control **only** the devices you add, and only with safe actions (toggle, scenes, thermostat set-point/mode, lock/unlock, open/close, play/pause, vacuum start/dock, alarm arm/disarm, button press). Unlocking, opening and disarming always ask for confirmation, and need an adult PIN when a child or display triggers them. Cameras show still snapshots fetched through the server.

## System (Admin → System)

- **Status**: version, uptime, memory, connected screens, calendar account health.
- **Storage**: database, photos, backups and logs, plus free space on the data volume. A warning appears when the volume is over 90% full.
- **Backups**: back up now, download, restore, delete; the nightly backup hour and retention. See [BACKUP_RESTORE.md](BACKUP_RESTORE.md).
- **Export**: household data as JSON (no passwords, PINs or tokens), and the encryption key download (keep it private).
- **Logs**: the recent server log, optionally warnings and errors only.

## Dashboard layouts

On the dashboard, tap the **grid icon** to switch layouts, or the **pencil** to edit the current one. While editing:

- **Move**: drag a widget and drop it onto another widget to put it in that spot. The target is outlined while you drag. Drop it on empty space to move it to the end.
- **Resize**: drag the round handle in a widget's bottom-right corner. Sizes snap to the grid, and the size (columns × rows) shows at the top of each widget.
- **Add** with **+ Widget**, **remove** with the trash icon, then **Save layout**, or **Cancel** to undo everything.

Widgets fill gaps automatically, so they never overlap. Layouts are shared, so editing one changes it on every display that uses it. Each display chooses its own layout.
