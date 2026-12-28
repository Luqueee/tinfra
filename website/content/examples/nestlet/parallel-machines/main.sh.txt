#!/bin/sh
set -eu

# Each `run --rm` creates a machine, runs the command and removes the machine.
images="alpine:3.22 debian:stable-slim ubuntu:24.04"

# A host pulls 2 images at a time, so fetch them one by one first.
for image in $images; do nestlet run --rm "$image" true; done

pids=
for image in $images; do
  nestlet run --rm "$image" sh -c '. /etc/os-release && echo "$ID"' > "result-${image%%:*}.txt" &
  pids="$pids $!"
done

status=0
for pid in $pids; do wait "$pid" || status=1; done
for name in alpine debian ubuntu; do
  echo "$name: $(cat "result-$name.txt")"
  rm "result-$name.txt"
done
exit $status
