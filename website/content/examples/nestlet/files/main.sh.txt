#!/bin/sh
set -eu

name=files-$$
directory=$(mktemp -d)
trap 'nestlet rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$directory"' EXIT

nestlet run --name "$name" alpine true
mkdir "$directory/project"
echo "copied from the host" > "$directory/project/note.txt"

# A directory or a file, in either direction. The image needs sh and tar.
nestlet cp "$directory/project" "$name:/work"
nestlet exec "$name" sh -c 'cat /work/note.txt && echo "written in the guest" > /work/out.txt'
nestlet cp "$name:/work/out.txt" "$directory/out.txt"
cat "$directory/out.txt"
