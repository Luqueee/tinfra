#!/usr/bin/env bash
set -eu

# Reads NUL-separated changed paths; prints whether they can affect the packaged Go analyzer.
affected=false
seen=false
while IFS= read -r -d '' path; do
  seen=true
  case "$path" in
    packages/tinfra/analyzer/*|packages/tinfra/embedded.json|packages/tinfra/package.json) affected=true ;;
    packages/tinfra/src/infrastructure/embedded/*) affected=true ;;
    packages/tinfra/src/sources/go/*|packages/tinfra/src/sources/core/*) affected=true ;;
    packages/tinfra/src/protocols/contracts/*) affected=true ;;
    tooling/distribution/package.json|tooling/distribution/src/build/*|tooling/distribution/src/process/*) affected=true ;;
    tooling/distribution/src/components/*) affected=true ;;
    tooling/distribution/src/consumer/go-wasm/*|tooling/distribution/src/consumer/verify-analyzer.sh) affected=true ;;
    tests/distribution/consumer-go-wasm.mjs) affected=true ;;
    package.json|bun.lock|.github/workflows/ci.yml|tooling/architecture/src/validation/project-rules/go-wasm-scope.sh) affected=true ;;
  esac
done

if [ -n "${path:-}" ]; then affected=true; fi
if [ "$seen" = false ]; then affected=true; fi
printf '%s\n' "$affected"
