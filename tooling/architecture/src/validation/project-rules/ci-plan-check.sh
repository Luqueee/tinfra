#!/usr/bin/env bash
# Usage: ci-plan-check.sh <plan-file>, with the JSON of a run's jobs on stdin. Prints `job[ / step]<TAB>owner` for every
# failed job that the plan of ci-plan.sh did not include, and fails if there is one.
set -eu

plan=${1:?usage: ci-plan-check.sh <plan-file>}
if [ ! -s "$plan" ]; then
  echo "ci-plan-check: the plan '$plan' is missing or empty" >&2
  exit 2
fi
planned=$'\n'$(<"$plan")

# GitHub reports a job that ran out of time as `cancelled`. CI runs this only when nobody cancelled the run itself.
failed=$(jq -rs '
  if . == [] then error("no JSON on stdin") else .[].jobs[] end
  | select(.conclusion | IN("failure", "timed_out", "cancelled"))
  | [.name, (first(.steps[]? | select(.conclusion | IN("failure", "timed_out", "cancelled")) | .name) // "")]
  | @tsv')
[ -n "$failed" ] || exit 0

status=0
while IFS=$'\t' read -r name step; do
  case "$name" in
    scope|gate|'plan check') continue ;;
    verify) owner=static; [ "$step" != 'Run unit tests' ] || owner=unit ;;
    browser|integration|analyzer|distribution) owner=$name ;;
    'go-wasm package') owner=distribution; [[ $step != 'Rehearse a component release'* ]] || owner=components ;;
    'go-wasm (ubuntu-24.04, '*) owner=go-linux ;;
    'go-wasm (ubuntu-24.04-arm, '*) owner=go-arm ;;
    'go-wasm (windows-2025, '*) owner=go-windows ;;
    *) owner=unknown ;;
  esac
  # `unknown` is never planned: the plan's `unknown` lines are about paths.
  if [ "$owner" != unknown ] && [[ $planned == *$'\n'"$owner"$'\t'* ]]; then continue; fi
  printf '%s%s\t%s\n' "$name" "${step:+ / $step}" "$owner"
  status=1
done <<<"$failed"
exit "$status"
