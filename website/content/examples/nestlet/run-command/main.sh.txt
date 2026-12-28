#!/bin/sh
set -eu

name=run-command-$$
# Remove the machine when the script ends, also after a failed step.
trap 'nestlet rm -f "$name" >/dev/null 2>&1 || true' EXIT

nestlet run --name "$name" alpine true
nestlet exec "$name" sh -c 'echo "hello from $(uname -s) $(uname -m)"'
