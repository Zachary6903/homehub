# Backup and restore

## What HomeHub backs up automatically

- Every night at the configured hour (default 3 AM household time), HomeHub saves a consistent copy of its database to `backups/homehub-auto-<timestamp>.db` using SQLite's online backup. Nobody has to stop using it.
- It keeps the newest **14** backups by default (Admin → System → Backups lets you change the count and the hour). Each is usually well under 5 MB.

The database holds everything except photo files: members, calendars and cached events, tasks, chores, notes, lists, recipes, settings and encrypted account credentials.

## What you should back up yourself

| Folder | Why |
|---|---|
| `/mnt/Server/homehub/data` | The live database (or rely on the copies in `backups`) |
| `/mnt/Server/homehub/backups` | Nightly copies |
| `/mnt/Server/homehub/photos` | Uploaded photos (HomeHub doesn't keep originals) |
| `/mnt/Server/homehub/config/secret.key` | Decrypts saved calendar and Home Assistant credentials |

On TrueNAS, the simplest approach is a **periodic snapshot task** on the `homehub` dataset (Data Protection → Periodic Snapshot Tasks), plus your usual replication or cloud sync. Keep a copy of `secret.key` somewhere private, such as a password manager. **Admin → System → Download encryption key** saves it.

## Restoring

### From the web UI

1. **Admin → System → Backups**: click the restore icon next to a backup, or **Restore from file** to upload a `.db` file you downloaded earlier.
2. HomeHub checks the file (SQLite integrity check, a compatible schema version, at least one administrator), saves the current database as `backups/pre-restore-<timestamp>.db`, and restarts. TrueNAS restarts the container automatically.
3. The page reloads after about 20 seconds. People may need to sign in again.

A backup from a **newer** version of HomeHub can't be restored into an older one. Update HomeHub first.

### By hand (if the web UI won't start)

```sh
# On the NAS shell
cp /mnt/Server/homehub/backups/homehub-auto-<timestamp>.db /mnt/Server/homehub/data/restore-pending.db
chown 568:568 /mnt/Server/homehub/data/restore-pending.db
# Apps → homehub → Restart
```

On start-up HomeHub applies `data/restore-pending.db` the same way, keeping a `pre-restore-*` copy of the old database.

### Moving to a new server

Copy the `config`, `data` and `photos` folders and start HomeHub. If you lose `config/secret.key`, everything else still works, but connected calendar accounts and Home Assistant will need to be reconnected.

## Exporting your data

**Admin → System → Export household data (JSON)** downloads a readable copy of all household data, without passwords, PINs or account tokens. It's for your records or moving to another system; HomeHub restores from `.db` backups, not from the JSON export.
