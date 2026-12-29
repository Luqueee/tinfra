#!/usr/bin/env bash
# Usage: ci-green-scope.sh <ci-scope.sh> <head>, with REPO, PR, HEAD_REPO, HEAD_REF, GO_WASM and gh's GH_TOKEN.
# Prints `texts` when <head> differs only in texts from the last commit of this PR that passed every check, else `full`.
set -euo pipefail

classify=$1 head=$2
full() {
  echo full
  exit 0
}

# Runs come newest first. The head repository matters because forks can share a branch name; GitHub may omit the PRs.
runs=$(gh api -X GET "repos/$REPO/actions/workflows/ci.yml/runs" \
  -f event=pull_request -f status=success -f branch="$HEAD_REF" -f per_page=100 |
  jq -r '[.workflow_runs[]
    | select(.head_repository.full_name == env.HEAD_REPO)
    | select(.pull_requests == [] or any(.pull_requests[]; .number == (env.PR | tonumber)))
  ][:20][] | [.id, .head_sha] | @tsv') || full
# A green run can be a short one, against another base branch: only its jobs prove that everything ran.
green=
while IFS=$'\t' read -r id sha; do
  jobs=$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100" |
    jq -r '.jobs[] | select(.conclusion == "success") | .name') || full
  grep -qx integration <<< "$jobs" || continue
  [[ "$GO_WASM" == false ]] || grep -qx 'go-wasm package' <<< "$jobs" || continue
  green=$sha
  break
done <<< "$runs"
[[ "$green" =~ ^[0-9a-f]{40}$ ]] || full
# A force push can leave the green commit out of the checkout.
git cat-file -e "$green^{commit}" 2>/dev/null || git fetch --quiet --no-tags origin "$green" >&2 || full
# Two dots: the trees themselves differ only in these paths.
scope=$(git diff --name-only --no-renames -z "$green" "$head" -- | bash "$classify") || full
[[ "$scope" == docs || "$scope" == texts ]] || full
echo texts
