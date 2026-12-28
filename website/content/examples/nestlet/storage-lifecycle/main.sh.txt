#!/bin/sh
set -eu

name=storage-$$
directory=$(mktemp -d)
cleanup() {
  nestlet rm -f "$name" >/dev/null 2>&1 || true
  nestlet snapshots rm docs-storage >/dev/null 2>&1 || true
  nestlet volume rm docs-data >/dev/null 2>&1 || true
  rm -rf "$directory"
}
trap cleanup EXIT

# A volume is a host directory that machines can mount.
nestlet volume create docs-data --path "$directory" >/dev/null
nestlet run --volume docs-data:/data --name "$name" alpine true
nestlet exec "$name" sh -c 'echo "in the volume" > /data/report.txt'
nestlet exec "$name" sh -c 'echo "on the machine disk" > /root/notes.txt'

# A disk snapshot holds the machine disk, not the mounted volumes.
nestlet snapshot "$name" docs-storage >/dev/null
nestlet rm -f "$name" >/dev/null

echo "host: $(cat "$directory/report.txt")"
nestlet run --rm --snapshot docs-storage sh -c '
  echo "snapshot: $(cat /root/notes.txt)"
  test -e /data/report.txt || echo "snapshot: no volume data"
'
