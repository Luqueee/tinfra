#!/bin/sh
set -eu

# Run from the directory that holds this script and sample/.
name=coding-workspace-$$
trap 'nestlet rm -f "$name" >/dev/null 2>&1 || true' EXIT

# --network lets npm download packages. The guest can also reach your local network.
nestlet run --network --name "$name" node:22-alpine true
nestlet cp --exclude node_modules sample "$name:/work"

nestlet exec "$name" sh -c 'cd /work && npm install --no-audit --no-fund >/dev/null'
echo "install: ok"
nestlet exec "$name" sh -c 'cd /work && npm run build >/dev/null'
echo "build: ok"
nestlet exec "$name" sh -c 'cd /work && npm test >/dev/null'
echo "test: ok"

nestlet cp "$name:/work/dist/durations.json" ./durations.json
cat durations.json
