#!/bin/sh
# Starts Spokarr as PUID:PGID (default 1000:1000), like linuxserver.io images.
# Docker creates missing bind-mount folders as root – fix the data folder, then drop root.
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  # Some storage refuses chown, even to root (NFS with root_squash). The folder may already belong to
  # PUID, so go on with a warning instead of stopping the container.
  chown "$PUID:$PGID" "${DATA_DIR:-/data}" || echo "Warning: could not hand ${DATA_DIR:-/data} to $PUID:$PGID" >&2
  chown "$PUID:$PGID" "${DATA_DIR:-/data}"/*.json "${DATA_DIR:-/data}"/*.json.tmp 2>/dev/null || true
  # the log keeps its history across a PUID/PGID change only if it moves to the new user as well
  chown -R "$PUID:$PGID" "${DATA_DIR:-/data}/logs" 2>/dev/null || true
  exec su-exec "$PUID:$PGID" "$@"
fi
# started with --user: run as that user
exec "$@"
