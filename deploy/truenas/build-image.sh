#!/bin/sh
# Build the HomeHub image on the TrueNAS host using its built-in Docker engine.
# Nothing is installed on the TrueNAS OS; the build runs inside throwaway containers.
# Usage (on the NAS):   sudo sh build-image.sh /mnt/Server/homehub/src/homehub-<version>.tar.gz
set -eu
ARCHIVE="${1:?path to the homehub source archive (.tar.gz)}"
VERSION="$(basename "$ARCHIVE" .tar.gz | sed 's/^homehub-//')"
WORK="$(mktemp -d /tmp/homehub-build.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

tar -xzf "$ARCHIVE" -C "$WORK"
docker build --pull -t homehub:local -t "homehub:$VERSION" --build-arg HOMEHUB_VERSION="$VERSION" "$WORK"
# Remove dangling layers from earlier builds to keep the apps pool small.
docker image prune -f >/dev/null
docker images homehub
