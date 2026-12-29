#!/usr/bin/env bash
# Usage: ci-green-scope.sh <ci-scope.sh> <head>, with REPO, PR, HEAD_REPO, HEAD_REF and gh's GH_TOKEN.
# Prints `texts` when <head> differs only in texts from the last commit of this PR with a green CI run, else `full`.
# A green `texts` run is as good a base as a green `full` one: all that is not a text is unchanged since a full green run.
set -euo pipefail

classify=$1 head=$2
full() {
  echo full
  exit 0
}

# Runs come newest first. The head repository matters because forks can share a branch name; GitHub may omit the PRs.
green=$(gh api -X GET "repos/$REPO/actions/workflows/ci.yml/runs" \
  -f event=pull_request -f status=success -f branch="$HEAD_REF" -f per_page=100 |
  jq -r '[.workflow_runs[]
    | select(.head_repository.full_name == env.HEAD_REPO)
    | select(.pull_requests == [] or any(.pull_requests[]; .number == (env.PR | tonumber)))
  ][0].head_sha // ""') || full
[[ "$green" =~ ^[0-9a-f]{40}$ ]] || full
# A force push can leave the green commit out of the checkout.
git cat-file -e "$green^{commit}" 2>/dev/null || git fetch --quiet --no-tags origin "$green" >&2 || full
# Two dots: the trees themselves differ only in these paths.
scope=$(git diff --name-only --no-renames -z "$green" "$head" -- | bash "$classify") || full
[[ "$scope" == docs || "$scope" == texts ]] || full
echo texts
