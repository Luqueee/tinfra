# Architecture validator

Checks the canonical policy and registry in `tooling/policies` against workspace source boundaries, dependencies, imports, exports and structural rules. Run `bun run check:architecture`; use `bun tooling/architecture/src/validation/check.ts --json` for machine-readable diagnostics. Validator fixtures live in `test/validation/` and run with `CI=false bun test tooling/architecture/test/validation`.

The validator is under development. Passing results do not replace maintainer review or repository branch protection.

CI uses `src/validation/project-rules/ci-scope.sh` to recognize a small allowlist of documentation-only changes. Unknown or mixed paths require the full checks. Changes to package READMEs also run distribution checks because they can be included in tarballs. Pull requests and pushes use the classifier from the base commit; missing history or classification failures run the full checks. A weekly scheduled run always runs the full checks.

The `go-wasm` jobs run on a pull request only when `src/validation/project-rules/go-wasm-scope.sh`, also taken from the base commit, finds a change to the Go analyzer, its loader, its packaging or CI itself. They always run on `main` and in the weekly run. Add the path there when the analyzer gains a new input.

The **Changeset** workflow uses `src/validation/project-rules/changeset-required.sh`, from the pull request's base, to require a changeset when a pull request changes a package outside its README and tests; a release pull request, which consumes changesets, needs none, and the `no-changeset` label skips the check.

`PROFILE-001` through `PROFILE-006` report missing or invalid profiles, required files, root entries, profile dependencies, package entry points, and test-tree ownership. `MODULE-007` through `MODULE-011` report flat source files, unregistered modules, invalid module barrels, empty modules, and declared module cycles. Existing dependency, naming, import and test separation checks continue to apply. Profiles and edges are reviewed in the existing registry; scaffolding does not register them.

`EFFECT-001` reports prohibited Effect runtime execution outside registered boundaries. `EFFECT-002` reports directly exposed Effect types or values reachable through named public re-exports. `PURE-001` reports selected direct platform I/O in modules declared pure. These checks are syntactic and do not resolve every inferred type, indirect alias, dynamic import or external export graph.
