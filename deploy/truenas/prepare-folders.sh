#!/bin/sh
# Create HomeHub's folders on TrueNAS and hand them to the "apps" user (568:568).
# Safe to re-run: it only creates missing folders and never deletes or moves anything.
# Run on the NAS as root:   sudo sh prepare-folders.sh [/mnt/Server/homehub]
set -eu
BASE="${1:-/mnt/Server/homehub}"
APPS_UID=568
APPS_GID=568

case "$BASE" in
  /mnt/*/*) ;;
  *) echo "Refusing: base path must be inside a pool, e.g. /mnt/Server/homehub" >&2; exit 1 ;;
esac

for d in config data photos backups logs imports; do
  p="$BASE/$d"
  if [ -d "$p" ]; then
    echo "exists:  $p"
  else
    mkdir -p "$p"
    echo "created: $p"
  fi
  # Only change ownership of HomeHub's own folders (not recursive into anything else).
  chown "$APPS_UID:$APPS_GID" "$p"
  chmod 750 "$p"
done
# Existing HomeHub files (after a restore or move) must also belong to the apps user.
chown -R "$APPS_UID:$APPS_GID" "$BASE/config" "$BASE/data" "$BASE/photos" "$BASE/backups" "$BASE/logs" "$BASE/imports"
echo "Done. Free space on the pool:"
df -h "$BASE" | tail -1
