# Package checks and preview packages

Two checks most libraries now run around publication were missing: a lint of the packed packages, and installable previews before a release. CI and tooling only; no package behavior changes.

## Phase 1 — Lint the packed packages and publish previews

- [x] The `distribution` job runs publint and Are the types wrong? (`esm-only` profile) on every packed archive. Pinned dev dependencies: `publint` 0.3.25, `@arethetypeswrong/cli` 0.18.6.
- [x] **Preview packages** publishes `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces` to pkg.pr.new for pull requests from this repository and commits on `main` that touch them (`pkg-pr-new` 0.0.96, `bun pm pack`). Forks are skipped.
- [x] The distribution README documents both.
- [ ] Install the pkg.pr.new GitHub App on the repository (maintainer) and see a preview published and installed.

## Open questions

- The native analyzer packages are not previewed: a preview of `@tinfra/cli` uses the published `@tinfra/discovery-go-*` of its version.
- `publint --strict` would fail on a suggestion for the analyzer packages (no `"type"` field); the default level is used.
