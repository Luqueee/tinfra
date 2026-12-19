#!/usr/bin/env bash
# Reads `git diff --no-renames -U0` of `packages/*/etc/*.api.md` and `.changeset/*.md` and prints `missing` when a public API
# report loses a declaration line but no changeset asks for a breaking bump, `ok` otherwise. The argument is the current
# version: before 1.0 a breaking change bumps the minor (or the major), from 1.0 the major. Doc comment lines do not count,
# a line that is removed and added back in the same report (API Extractor orders declarations by source path, so moving a
# file reorders the report) is not a loss, and a removed line is not proof of a break (a widened signature also replaces
# its line): the reviewer decides.
set -eu

version=${1:?usage: breaking-bump.sh <current-version>}
if [[ "$version" == 0.* ]]; then breaking='minor|major'; else breaking='major'; fi

file=
bumped=false
declare -A removed=() added=()
while IFS= read -r line; do
  case "$line" in
    'diff --git a/'*) file=${line##* b/} ;;
    '+++ '* | '--- '*) ;;
    -*)
      if [[ "$file" == packages/*/etc/*.api.md ]]; then
        text=${line#-}
        trimmed=${text#"${text%%[![:space:]]*}"}
        case "$trimmed" in '' | '*'* | '/**'* | '//'*) ;; *) removed["$file:$text"]=$((${removed["$file:$text"]:-0} + 1)) ;; esac
      fi
      ;;
    +*)
      if [[ "$file" == packages/*/etc/*.api.md ]]; then
        added["$file:${line#+}"]=$((${added["$file:${line#+}"]:-0} + 1))
      fi
      if [[ "$file" == .changeset/*.md && "$file" != .changeset/README.md ]] &&
        [[ "$line" =~ ^\+[[:space:]]*[\'\"]?[^\'\":]+[\'\"]?[[:space:]]*:[[:space:]]*[\'\"]?($breaking)[\'\"]?[[:space:]]*$ ]]; then
        bumped=true
      fi
      ;;
  esac
done

lost=0
for key in "${!removed[@]}"; do
  if [ "${removed[$key]}" -gt "${added[$key]:-0}" ]; then lost=$((lost + 1)); fi
done

if [ "$lost" -gt 0 ] && [ "$bumped" = false ]; then
  printf 'missing\n'
else
  printf 'ok\n'
fi
