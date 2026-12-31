# Plan CI jobs from the change

CI should run only the jobs a change can break, and run everything when in doubt. Tooling only; no package behavior changes.

Phases 1 and 2 are approved for `main`. The later ones change what CI skips or what the rulesets require, so each needs its own approval.

## Phase 1 — Independent fixes

- [x] Windows runs one `go-wasm` job: it installs the tarball once and tests Go 1.25.0 and 1.27.4. It works on the runner's `D:` drive, and the `go-wasm` limit is 15 minutes.
- [x] Runs on `main` are neither cancelled nor replaced by a newer push.
- [x] `go-wasm-scope.sh` includes `packages/tinfra/src/protocols/contracts/`, which the Go sources import.
- [ ] Compare the Windows install time before (5 minutes) and after.

## Phase 2 — Planner in shadow mode

- [x] `ci-plan.sh` lists the jobs a change needs, and the first path that needs each. Unknown paths, an empty list or a list cut short need every job.
- [x] The `scope` job publishes the plan. Nothing is skipped because of it.
- [x] `plan check` fails when a job fails that the plan would have skipped.
- [x] Tests check that every tracked file has a rule and that the planner and `ci.yml` agree on the job of every test file outside `examples/`.
- [ ] Two weeks on `main` and pull requests without a real failure in a job the plan would have skipped.

## Later phases

- **3.** One required `gate` job next to the current required checks.
- **4.** Pack the packages once, for every job that installs them.
- **5.** Skip what the plan leaves out, reuse pull request results on `main` when the tree is identical, and add a `ci:full` label. Version-only manifest changes get a rule of their own; until then they need every job.
