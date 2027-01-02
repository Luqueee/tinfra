#!/usr/bin/env bash
# Reads NUL-terminated changed paths and prints `job<TAB>first path that needs it` for every CI job the change needs, and
# `unknown<TAB>path` for a path no rule covers, which needs every job.
set -eu

all='static unit browser integration analyzer distribution components go-linux go-arm go-windows'
src='static unit browser integration distribution'
declare -A why=()
seen=false

need() { # reason job...
  local reason=$1 job
  shift
  for job; do [ -n "${why[$job]:-}" ] || why[$job]=$reason; done
}

while IFS= read -r -d '' path; do
  seen=true
  # First match wins, and `*` also matches `/`.
  case "${path/%.test.tsx/.test.ts}" in
    .github/workflows/*|package.json|bun.lock|bunfig.toml|.bun-version|tsconfig*.json|patches/*) jobs=$all ;;
    tooling/architecture/src/validation/project-rules/ci-*.sh) jobs=$all ;;
    tooling/architecture/src/validation/project-rules/go-wasm-scope.sh) jobs=$all ;;
    packages/tinfra/analyzer/*|packages/tinfra/embedded.json|packages/tinfra/src/infrastructure/embedded/*) jobs=$all ;;
    packages/tinfra/src/sources/go/helper/*|packages/*/package.json|packages/*/tsconfig.json) jobs=$all ;;
    tooling/distribution/package.json|tooling/distribution/src/build/*|tooling/distribution/src/process/*) jobs=$all ;;
    tooling/distribution/src/components/*|tooling/distribution/src/consumer/go-wasm/*) jobs=$all ;;
    tooling/distribution/src/consumer/verify-analyzer.sh|tests/distribution/consumer-go-wasm.mjs) jobs=$all ;;
    # Inputs of every build, see build-state.ts.
    tooling/distribution/src/workspaces/*|tooling/policies/registry.json) jobs=$all ;;
    packages/tinfra/test/protocols/clients/web-engines/*.test.ts|packages/cli/test/commands/engines/*.test.ts) jobs='static browser' ;;
    tests/http/browser/*.test.ts) jobs='static browser' ;;
    packages/tinfra/test/sources/ts/*.test.ts|tests/generation/fiber/*.test.ts) jobs='static integration' ;;
    tests/http/go-consumer/*.test.ts|tests/projects/*.test.ts) jobs='static integration' ;;
    packages/*.test.ts|tooling/*.test.ts|tests/distribution/*.test.ts|website/*.test.ts) jobs='static unit' ;;
    packages/tinfra/src/sources/go/*|packages/tinfra/src/sources/core/*) jobs="$src go-linux" ;;
    packages/tinfra/src/protocols/contracts/*) jobs="$src go-linux" ;;
    # The distribution consumers read fixtures under `test/`.
    packages/*/src/*|packages/*/test/*) jobs=$src ;;
    packages/*/typetest/*|packages/*/etc/*) jobs=static ;;
    tests/generation/*|tests/http/*|tests/projects/*) jobs='static unit integration analyzer' ;;
    tests/distribution/*|packages/*/README.md|LICENSE) jobs='static distribution' ;;
    tooling/*/README.md) jobs=static ;;
    tooling/architecture/*|tooling/policies/*|tooling/scaffold/*) jobs='static unit' ;;
    tooling/external/*) jobs='static unit integration' ;;
    tooling/distribution/*) jobs='static unit distribution' ;;
    # consumer/smoke.ts copies the kit sample.
    examples/kit/*) jobs='static browser integration distribution' ;;
    examples/*) jobs='static browser integration' ;;
    website/*|docs/*|openspec/*|.changeset/*|.agents/*|.vscode/*) jobs=static ;;
    # Not all of `.github`: a composite action would be part of CI.
    .github/CODEOWNERS|.github/assets/*) jobs=static ;;
    # Before `*.md`, so that only root Markdown matches it.
    */*) jobs= ;;
    *.md|.coderabbit.yaml|context7.json|.gitignore|.oxfmtrc.json|.oxlintrc.json) jobs=static ;;
    *) jobs= ;;
  esac
  # A file name must not be able to forge a line.
  shown=${path//[[:cntrl:]]/?}
  if [ -z "$jobs" ]; then
    printf 'unknown\t%s\n' "$shown"
    jobs=$all
  fi
  need "$shown" $jobs
done

if [ -n "${path:-}" ]; then need 'input cut short' $all; fi
if [ "$seen" = false ]; then need 'no changed paths' $all; fi

for job in $all; do
  [ -z "${why[$job]:-}" ] || printf '%s\t%s\n' "$job" "${why[$job]}"
done
