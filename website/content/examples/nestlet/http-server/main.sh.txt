#!/bin/sh
set -eu

# The CLI publishes no ports, so this requests the server from inside the machine.
name=http-server-$$
trap 'nestlet rm -f "$name" >/dev/null 2>&1 || true' EXIT

nestlet run --name "$name" python:3.12-alpine true
nestlet exec "$name" sh -c '
  set -e
  echo "hello from the guest" > /srv/index.html
  python -m http.server 8000 --directory /srv >/tmp/server.log 2>&1 &
  server=$!
  tries=0
  until wget -qO /tmp/body http://127.0.0.1:8000/ 2>/dev/null; do
    tries=$((tries + 1))
    [ "$tries" -lt 150 ] || { cat /tmp/server.log >&2; exit 1; }
    sleep 0.2
  done
  cat /tmp/body
  kill "$server"
'
