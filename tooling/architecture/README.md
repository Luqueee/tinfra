# Architecture validator

Checks the canonical policy and registry in `tooling/policies` against workspace source boundaries, dependencies, imports, exports and structural rules. Run `bun run check:architecture`; use `bun tooling/architecture/src/validation/check.ts --json` for machine-readable diagnostics. Validator fixtures live in `test/validation/` and run with `CI=false bun test tooling/architecture/test/validation`.

The validator is under development. Passing results do not replace maintainer review or repository branch protection.

CI uses `src/validation/project-rules/ci-scope.sh` to pick one of three scopes. `docs` (a few READMEs) runs nothing. `texts` (website, docs, OpenSpec, changesets, agent skills, `.coderabbit.yaml` and root Markdown) runs the website build, `verify:checks` and the architecture tests. Unknown or mixed paths, package READMEs (they are published) and test files require `full`.

`texts` applies only to pull requests. There, `ci-green-scope.sh` also selects it when the changes since the last commit of the same PR that passed the full checks are all texts or documentation. Both scripts come from the base commit; missing history or any failure runs the full checks. Pushes to `main` skip only for `docs` or results that can be reused (below), and a weekly scheduled run always runs the full checks.

The `go-wasm` jobs run on a pull request only when `src/validation/project-rules/go-wasm-scope.sh`, also taken from the base commit, finds a change to the Go analyzer, its loader, its packaging or CI itself. They always run in the weekly run, and on `main` unless they already passed on the same tree. Add the path there when the analyzer gains a new input.

A push does not repeat what a pull request already passed on the same git tree. Every pull request run records the tree it tested as an artifact, kept for 7 days. On a push, `ci-reuse.sh`, taken from the previous commit, looks for a green run of the full checks on that tree: the push then runs only the `go-wasm` jobs, or nothing if they passed too. Changes to `.github`, these scripts, `go.mod` or `go.sum` always run everything, and so does any doubt. To force a full run on a push, use **Re-run all jobs**.

The `gate` job gives one result for the whole run. It fails when any job fails or is cancelled, and when a job is skipped although the scope needs it. It is not a required check yet. A new job in `ci.yml` must be added to its `needs`, and to its list of jobs that may be skipped if it does not always run; `ci-gate.test.ts` fails when `needs` misses one.

`src/validation/project-rules/ci-plan.sh` will replace these scopes: from the changed paths it lists the jobs a change needs, and why. It runs in shadow mode. The `scope` job publishes the plan in its summary, but the scopes above still decide what runs. When a job fails that the plan would have skipped, `plan check` (`ci-plan-check.sh`) fails too: widen the rule, unless the failure has nothing to do with the change. A new top-level path or test folder needs a rule there; `ci-plan.test.ts` fails without one.

The **Changeset** workflow uses `src/validation/project-rules/changeset-required.sh`, from the pull request's base, to require a changeset when a pull request changes a package outside its README and tests; a release pull request, which consumes changesets, needs none, and the `no-changeset` label skips the check.

`PROFILE-001` through `PROFILE-006` report missing or invalid profiles, required files, root entries, profile dependencies, package entry points, and test-tree ownership. `MODULE-007` through `MODULE-011` report flat source files, unregistered modules, invalid module barrels, empty modules, and declared module cycles. Existing dependency, naming, import and test separation checks continue to apply. Profiles and edges are reviewed in the existing registry; scaffolding does not register them.

`EFFECT-001` reports prohibited Effect runtime execution outside registered boundaries. `EFFECT-002` reports directly exposed Effect types or values reachable through named public re-exports. `PURE-001` reports selected direct platform I/O in modules declared pure. These checks are syntactic and do not resolve every inferred type, indirect alias, dynamic import or external export graph.
