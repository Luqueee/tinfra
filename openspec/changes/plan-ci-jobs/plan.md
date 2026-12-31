# Plan CI jobs from the change

CI should run only the jobs a change can break, and run everything when in doubt. Tooling only; no package behavior changes.

Phases 1 to 4 are approved for `main`, except the ruleset change. The later ones change what CI skips or what the rulesets require, so each needs its own approval.

## Phase 1 — Independent fixes

- [x] Windows runs one `go-wasm` job: it installs the tarball once and tests Go 1.25.0 and 1.27.4. It works on the runner's `D:` drive, and the `go-wasm` limit is 15 minutes.
- [x] Runs on `main` are neither cancelled nor replaced by a newer push.
- [x] `go-wasm-scope.sh` includes `packages/tinfra/src/protocols/contracts/`, which the Go sources import.
- [x] Compare the Windows install time: from 5 minutes to 68 seconds in the first run.

## Phase 2 — Planner in shadow mode

- [x] `ci-plan.sh` lists the jobs a change needs, and the first path that needs each. Unknown paths, an empty list or a list cut short need every job.
- [x] The `scope` job publishes the plan. Nothing is skipped because of it.
- [x] `plan check` fails when a job fails that the plan would have skipped.
- [x] Tests check that every tracked file has a rule and that the planner and `ci.yml` agree on the job of every test file outside `examples/`.
- [ ] Two weeks on `main` and pull requests without a real failure in a job the plan would have skipped.

## Phase 3 — Reuse pull request results on `main`

- [x] Every pull request run records the git tree it tested.
- [x] On a push, `ci-reuse.sh` finds a green run of the full checks on the same tree. The push runs only the jobs that run skipped, and everything when in doubt.
- [ ] See a push to `main` reuse a pull request run.

## Phase 4 — One final check

- [x] `gate` fails when a job fails, is cancelled or is skipped although the scope needs it. It runs next to the current required checks.
- [ ] Compare `gate` with the required checks for some days.
- [ ] With approval, require only `gate` and `changeset` (another workflow) in both rulesets. This also makes the `go-wasm` jobs block a merge, which they do not today.

## Later phases

- **5.** Pack the packages once, for every job that installs them.
- **6.** Skip what the plan leaves out and add a `ci:full` label. Version-only manifest changes get a rule of their own; until then they need every job.
