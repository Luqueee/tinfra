#!/usr/bin/env bash
# Reads NUL-terminated changed paths and prints `docs` (nothing to run), `texts` (no code: the checks that read texts run)
# or `full`.
set -eu

scope=docs
seen=false
while IFS= read -r -d '' path; do
  seen=true
  case "$path" in
    README.md|tooling/architecture/README.md|tooling/distribution/README.md|tooling/policies/README.md|tooling/scaffold/README.md) ;;
    # A test is code wherever it lives: only `full` runs it.
    *[._]test.*[jt]s | *[._]test.*[jt]sx | *[._]spec.*[jt]s | *[._]spec.*[jt]sx) scope=full ;;
    website/*|docs/*|openspec/*|.changeset/*|.agents/*|.coderabbit.yaml) [ "$scope" = full ] || scope=texts ;;
    # Before `*.md`, so that only root Markdown is a text: package READMEs are published.
    */*) scope=full ;;
    *.md) [ "$scope" = full ] || scope=texts ;;
    *) scope=full ;;
  esac
done

if [ -n "${path:-}" ]; then scope=full; fi
if [ "$seen" = false ]; then scope=full; fi
printf '%s\n' "$scope"
