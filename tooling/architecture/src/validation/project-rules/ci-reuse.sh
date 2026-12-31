#!/usr/bin/env bash
# Usage: ci-reuse.sh <tree> < NUL-terminated changed paths of the push, with REPO and gh's GH_TOKEN.
# Prints `all` when a pull request run passed every job on this tree, `checks` when one passed all but the `go-wasm`
# jobs, else `none`.
set -euo pipefail

none() {
  echo none
  exit 0
}

seen=false
blocked=false
while IFS= read -r -d '' path; do
  seen=true
  case "$path" in
    .github/* | tooling/architecture/src/validation/project-rules/*.sh) blocked=true ;;
    # `main` must run to save the Go caches under their new key: a pull request cannot read those of another one.
    go.mod | */go.mod | go.sum | */go.sum) blocked=true ;;
  esac
done
[[ -z "${path:-}" && "$seen" == true && "$blocked" == false ]] || none
[[ $# == 1 && "$1" =~ ^[0-9a-f]{40}$ ]] || none

name=tested-tree-$1
artifacts=$(gh api "repos/$REPO/actions/artifacts?name=$name&per_page=100") || none
# A fork can upload any tree id, so only runs of this repository count.
ids=$(jq -r --arg name "$name" '[.artifacts[]
  | select(.name == $name and .expired == false)
  | .workflow_run
  | select(.head_repository_id == .repository_id)
  | .id] | unique[]' <<< "$artifacts") || none

best=none
for id in $ids; do
  run=$(gh api "repos/$REPO/actions/runs/$id") || continue
  # Any workflow or event can upload an artifact with this name.
  trusted=$(jq '.path == ".github/workflows/ci.yml" and .event == "pull_request"
    and .status == "completed" and .conclusion == "success"' <<< "$run") || continue
  [[ "$trusted" == true ]] || continue
  jobs=$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100") || continue
  # A green run can be a short one, and `verify` alone skips the unit tests for texts: all five must have run.
  answer=$(jq -r '
    [.jobs[] | select(.conclusion == "success") | .name] as $passed
    | [.jobs[] | select(.name | startswith("go-wasm (")) | .conclusion] as $wasm
    | if ["verify", "browser", "integration", "analyzer", "distribution"] - $passed != [] then "none"
      elif any($passed[]; . == "go-wasm package") and $wasm != [] and all($wasm[]; . == "success") then "all"
      else "checks"
      end' <<< "$jobs") || continue
  case "$answer" in
    all)
      best=all
      break
      ;;
    checks) best=checks ;;
  esac
done
echo "$best"
