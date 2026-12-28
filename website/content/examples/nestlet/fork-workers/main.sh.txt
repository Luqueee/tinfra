#!/bin/sh
set -eu

base=fork-base-$$
trap 'for name in "$base" "$base-1" "$base-2" "$base-3"; do nestlet rm -f "$name" >/dev/null 2>&1 || true; done' EXIT

nestlet run --name "$base" alpine true
nestlet exec "$base" sh -c 'mkdir /work && echo "prepared once" > /work/base.txt'

# An installed host runs 4 machines at once by default: the base and 3 forks.
for i in 1 2 3; do
  nestlet fork "$base" --name "$base-$i" >/dev/null
  nestlet exec "$base-$i" sh -c "echo 'written by worker-$i' > /work/own.txt && cat /work/base.txt /work/own.txt"
done

echo "base: $(nestlet exec "$base" ls /work)"
